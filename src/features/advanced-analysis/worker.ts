import { detectTableCids } from '@/features/tests/shared/cidDetection';
import { detectTableStudyContext } from '@/features/tests/shared/studyContextCatalog';
import { createStudyContextProjection } from '@/features/tests/shared/studyContextProjection';
import type { FigureDataset } from '@/shared/charts/descriptiveChart';
import { readAdvancedXlsxTables } from '@/shared/data-input/xlsxReader';
import { decodeDatasetFile, fingerprintFile, MAX_ANALYSIS_CELLS, profileTable, readDelimitedDataset, summarizeDatasetColumns, type DatasetTable } from './dataset';
import { encodeTable, joinTables } from './join';
import { fitGlm, fitLinear, isBinaryLogistic, usesTrials, validateGlmInput } from './models';
import { fitLogisticGee } from './gee';
import { fitLogisticMixed } from './mixed';
import { fitSurvival } from './survival';
import { distributedLagEffects } from './distributedLag';
import { fitFixedEffectsPoisson } from './panel';
import { modelFigures } from './figures';
import { compileRecipe, parseRecipe, recipeFormula } from './recipe';
import { preflightSummary, summarizeDataset } from './summary';
import { diagnoseSeries } from './timeSeries';
import { splineCurve } from './spline';
import { prepareDailyCaseCrossover } from './environment';
import type { AnalysisRequest, AnalysisResponse, AnalysisSource, AnalysisTerminalLineKind } from './workerProtocol';
import type { CidSelection } from '@/features/tests/shared/studyContext';
import { analysisSheets, isCollectionWorkbook, parseCollectionWorkbook } from '@/features/variables/collectionSchema';
import { collectionStudyContext } from '@/features/variables/collectionReport';
import type { CollectionMetadata } from '@/features/variables/types';

function send(response: AnalysisResponse) {
  self.postMessage(response);
}

function log(kind: AnalysisTerminalLineKind, text: string, detail?: string) {
  send({ type: 'log', kind, text, detail });
}

function isParquet(source: AnalysisSource) {
  return /\.parquet$/i.test(source.file.name);
}

async function readTextOrWorkbook(source: AnalysisSource): Promise<{ table: DatasetTable; sheet?: string; sheets?: string[]; collection?: CollectionMetadata }> {
  if (!/\.xlsx$/i.test(source.file.name)) return { table: await readDelimitedDataset(decodeDatasetFile(source.file)) };
  const { parseWorkerXml } = await import('@/shared/data-input/workerXml');
  const tables = await readAdvancedXlsxTables(source.file, parseWorkerXml);
  const dataSheets = analysisSheets(tables);
  const selected = source.sheetName ? dataSheets.find((table) => table.name === source.sheetName)
    : dataSheets.find((table) => table.name.toLowerCase() === 'dados') ?? dataSheets[0];
  if (!selected) throw new Error('A aba solicitada não foi encontrada na planilha.');
  const [headers, ...candidates] = selected.rows;
  if (!headers) throw new Error('A aba está vazia.');
  const rows = candidates.filter((row) => row.some((value) => value.trim()));
  // Planilha do Coletor de variáveis LACIR: as abas de metadados viajam junto com a análise.
  const collection = isCollectionWorkbook(tables.map(({ name }) => name)) ? parseCollectionWorkbook(tables) ?? undefined : undefined;
  return { table: profileTable(headers, rows, candidates.length - rows.length), sheet: selected.name, sheets: dataSheets.map(({ name }) => name), collection };
}

/** CIDs e contexto: os da coleta (quando houver) prevalecem; os detectados na tabela completam. */
function contextWithCollection<T extends { cids: CidSelection[] }>(detected: { cids: CidSelection[]; context: T }, collection?: CollectionMetadata) {
  if (!collection) return detected;
  const fromCollection = collectionStudyContext(collection);
  const codes = new Set(fromCollection.cids.map(({ code }) => code.replace('.', '')));
  const cids = [...fromCollection.cids, ...detected.cids.filter(({ code }) => !codes.has(code.replace('.', '')))];
  return { cids, context: { ...detected.context, ...fromCollection, cids } };
}

async function readForJoin(source: AnalysisSource, selection?: Set<string>) {
  if (isParquet(source)) {
    const { openParquet } = await import('./parquet');
    const parquet = await openParquet(source.file);
    const headers = parquet.columns.map((column) => column.name).filter((name) => !selection || selection.has(name));
    return { headers, rowsTotal: parquet.rowsTotal, blocks: (async function* () {
      for (const [start, end] of parquet.ranges) yield await parquet.read(headers, start, end);
    })() };
  }
  const { table } = await readTextOrWorkbook(source);
  return { headers: table.columns.map((column) => column.name), rowsTotal: table.rows.length, blocks: (async function* () { yield table.rows; })() };
}

async function readFullTable(source: AnalysisSource) {
  const input = await readForJoin(source);
  if (input.rowsTotal * input.headers.length > MAX_ANALYSIS_CELLS) throw new Error('Uma tabela auxiliar ou principal selecionada excede o limite de células em memória.');
  const rows: string[][] = [];
  for await (const group of input.blocks) for (const row of group) rows.push(row);
  return { headers: input.headers, rows };
}

self.addEventListener('message', async (event: MessageEvent<AnalysisRequest>) => {
  try {
    const { source } = event.data;
    send({ type: 'progress', label: 'Lendo e identificando o arquivo…' });
    if (event.data.action === 'run') log('step', 'Lendo o arquivo e verificando sua integridade…', source.file.name);
    const fingerprint = await fingerprintFile(source.file);
    if (event.data.action === 'join') {
      const { auxiliary, plan } = event.data;
      const auxiliaryFingerprint = await fingerprintFile(auxiliary.file);
      const left = await readFullTable(source);
      const right = await readForJoin(auxiliary, new Set([...plan.keys.map((key) => key.right), ...plan.columns]));
      const joined = await joinTables(left, right.headers, right.blocks, plan, (count) => {
        send({ type: 'progress', label: `Base auxiliar: ${count.toLocaleString('pt-BR')} de ${right.rowsTotal.toLocaleString('pt-BR')} observações lidas…` });
      });
      send({ type: 'joined', value: { csv: encodeTable(joined.headers, joined.rows), audit: {
        ...joined.audit, plan, previous: source.join,
        left: { name: source.file.name, sha256: fingerprint, sheet: source.sheetName },
        right: { name: auxiliary.file.name, sha256: auxiliaryFingerprint, sheet: auxiliary.sheetName },
      } } });
      return;
    }
    if (event.data.action === 'environment') {
      const { exposure, coverage, plan } = event.data;
      const [events, covered, pm25, exposureFingerprint, coverageFingerprint] = await Promise.all([
        readFullTable(source), readFullTable(coverage), readForJoin(exposure, new Set(['code_muni', 'date', 'value'])),
        fingerprintFile(exposure.file), fingerprintFile(coverage.file),
      ]);
      const prepared = await prepareDailyCaseCrossover(events, covered, pm25.headers, pm25.blocks, plan, (count) => {
        send({ type: 'progress', label: `PM2,5: ${count.toLocaleString('pt-BR')} de ${pm25.rowsTotal.toLocaleString('pt-BR')} dias-município lidos…` });
      });
      send({ type: 'environment', value: { csv: encodeTable(prepared.headers, prepared.rows), environment: {
        ...prepared.audit, plan,
        events: { name: source.file.name, sha256: fingerprint },
        exposure: { name: exposure.file.name, sha256: exposureFingerprint },
        coverage: { name: coverage.file.name, sha256: coverageFingerprint },
      } } });
      return;
    }
    let table: DatasetTable;
    let sheet: string | undefined;
    let sheets: string[] | undefined;
    let collection: CollectionMetadata | undefined;
    if (isParquet(source)) {
      if (event.data.action === 'preflight') {
        send({ type: 'preflight-ok' });
        return;
      }
      const { openParquet, readParquetAnalysis } = await import('./parquet');
      const parquet = await openParquet(source.file);
      if (event.data.action === 'inspect') {
        const cidColumns = detectTableCids(parquet.columns.map(({ name }) => name), []).columns;
        const contextProjection = createStudyContextProjection(parquet.columns);
        const metadataColumns = [...new Set([...cidColumns, ...contextProjection.columns.map(({ name }) => name)])];
        const projectionIndices = contextProjection.columns.map(({ name }) => metadataColumns.indexOf(name));
        const cidCounts = new Map<string, ReturnType<typeof detectTableCids>['cids'][number]>();
        if (metadataColumns.length) for (const [start, end] of parquet.ranges) {
          const records = await parquet.read(metadataColumns, start, end);
          const block = detectTableCids(metadataColumns, records);
          contextProjection.add(records.map((row) => projectionIndices.map((index) => row[index] ?? '')));
          for (const cid of block.cids) cidCounts.set(cid.code, { ...cid, count: (cidCounts.get(cid.code)?.count ?? 0) + (cid.count ?? 0) });
          send({ type: 'progress', label: `Identificando contexto: ${end.toLocaleString('pt-BR')} de ${parquet.rowsTotal.toLocaleString('pt-BR')} linhas…` });
        }
        send({ type: 'profile', value: {
          name: source.file.name, fingerprint, rowsTotal: parquet.rowsTotal, emptyRows: 0,
          columns: parquet.columns,
          columnStats: summarizeDatasetColumns(parquet.columns, parquet.previewRows, parquet.rowsTotal <= parquet.previewRows.length),
          previewRows: parquet.previewRows, detectedCids: [...cidCounts.values()].sort((a, b) => a.code.localeCompare(b.code)),
          detectedContext: detectTableStudyContext({ headers: contextProjection.columns.map(({ name }) => name), rows: contextProjection.rows() }),
        } });
        return;
      }
      table = await readParquetAnalysis(parquet, event.data.recipe, (readRows) => {
        send({ type: 'progress', label: `Parquet: ${readRows.toLocaleString('pt-BR')} de ${parquet.rowsTotal.toLocaleString('pt-BR')} linhas lidas…` });
      });
    } else {
      ({ table, sheet, sheets, collection } = await readTextOrWorkbook(source));
    }
    if (event.data.action === 'inspect') {
      const merged = contextWithCollection({
        cids: detectTableCids(table.columns.map(({ name }) => name), table.rows).cids,
        context: detectTableStudyContext({ headers: table.columns.map(({ name }) => name), rows: table.rows, datasetColumns: table.columns }),
      }, collection);
      send({ type: 'profile', value: {
        name: source.file.name, fingerprint, columns: table.columns,
        columnStats: summarizeDatasetColumns(table.columns, table.rows, true),
        detectedCids: merged.cids,
        detectedContext: merged.context,
        rowsTotal: table.rows.length, emptyRows: table.emptyRows, previewRows: table.rows.slice(0, 12), sheet, sheets,
        ...(collection ? { collection } : {}),
      } });
      return;
    }
    const recipe = parseRecipe(JSON.stringify(event.data.recipe));
    if (recipe.sheet !== sheet) throw new Error('A aba selecionada é diferente da aba vinculada à receita.');
    if (event.data.action === 'preflight') {
      if (recipe.summary) {
        preflightSummary(recipe, table, fingerprint);
      } else {
        const compiled = compileRecipe(recipe, table, fingerprint);
        if (compiled.survival) {
          const { y, matrix, terms } = compiled.input;
          if (y.some((value) => value !== 0 && value !== 1)) {
            throw new Error('Sobrevivência requer um indicador explícito de evento (1) ou censura (0).');
          }
          if (terms.length && y.every((value) => value === 0)) {
            throw new Error('É necessário observar eventos para estimar coeficientes de Cox.');
          }
          if (matrix.length !== y.length) throw new Error('A matriz do modelo de Cox contém valores inválidos.');
        } else if (compiled.fixedEffects) {
          validateGlmInput(compiled.input);
        } else if (recipe.model === 'linear') {
          validateGlmInput(compiled.input);
        } else if (recipe.model !== 'logistic-gee' && recipe.model !== 'logistic-mixed') {
          validateGlmInput(compiled.input);
          const total = compiled.input.y.reduce((sum, value) => sum + value, 0);
          const binomial = isBinaryLogistic(recipe.model) || usesTrials(recipe.model);
          const totalTrials = compiled.input.trials?.reduce((sum, value) => sum + value, 0) ?? compiled.input.y.length;
          if (!total || (binomial && total === totalTrials)) {
            throw new Error('O desfecho não tem eventos ou não tem variação para estimação.');
          }
        }
      }
      send({ type: 'preflight-ok' });
      return;
    }
    const runStartedAt = performance.now();
    if (recipe.summary) {
      log('command', `lacir run --method ${recipe.summary.method} --n ${table.rows.length}`);
      log('step', `verify.sha256(${fingerprint.slice(0, 12)}…)`, source.file.name);
      send({ type: 'progress', label: 'Calculando estatísticas e diagnósticos…' });
      log('step', `summary.compute(method=${recipe.summary.method}, outcome=${recipe.outcome})`);
      log('step', 'Calculando testes, resumos e dados dos gráficos…');
      const { result, cohort, figures, figureData } = summarizeDataset(recipe, table, fingerprint, source.file.name);
      log('step', `figures.render(${figures?.length ?? 0} gráfico(s))`);
      log('ok', 'Análise concluída', `${Math.round(performance.now() - runStartedAt)} ms`);
      send({ type: 'result', value: {
        version: 1, engine: 'LACIR Estatística 1.0', executedAt: new Date().toISOString(), dataName: source.file.name,
        recipe, missingPolicy: 'complete-cases', formula: recipeFormula(recipe), cohort,
        references: {}, join: source.join, environment: source.environment, result, figures, figureData,
        ...(collection ? { collection } : {}),
      } });
      return;
    }
    const splineCount = recipe.predictors.filter((term) => Boolean(term.spline)).length;
    const cmdParts = [
      `lacir run --model ${recipe.model}`,
      `--n ${table.rows.length}`,
      `--vars ${recipe.predictors.length}`,
    ];
    if (splineCount > 0) cmdParts.push(`--splines ${splineCount}`);
    if (recipe.interactions.length > 0) cmdParts.push(`--interactions ${recipe.interactions.length}`);
    if (recipe.fixedEffects?.length) cmdParts.push(`--fe ${recipe.fixedEffects.join(',')}`);
    if (recipe.variance !== 'model') cmdParts.push(`--var ${recipe.variance}`);
    log('command', cmdParts.join(' '));
    log('step', `verify.sha256(${fingerprint.slice(0, 12)}…)`, source.file.name);
    send({ type: 'progress', label: 'Aplicando filtros e preparando o modelo…' });
    const compiled = compileRecipe(recipe, table, fingerprint);
    log(
      'step',
      `compile.design(${compiled.formula})`,
      `X[${compiled.input.matrix.length} × ${compiled.input.terms.length}]`,
    );
    const onTrace = (text: string, kind: 'step' | 'iter' | 'ok' = 'iter') => log(kind, text);
    send({ type: 'progress', label: 'Estimando o modelo e seus diagnósticos…' });
    const result = compiled.survival ? fitSurvival(compiled.survival.time, compiled.input.y, compiled.input.matrix, compiled.input.terms, compiled.survival.group, onTrace)
      : compiled.fixedEffects ? fitFixedEffectsPoisson(compiled.input, compiled.fixedEffects, onTrace)
      : recipe.model === 'logistic-gee' ? fitLogisticGee(compiled.input, recipe.geeCorrelation ?? 'exchangeable', onTrace)
        : recipe.model === 'logistic-mixed' ? fitLogisticMixed(compiled.input, onTrace)
          : recipe.model === 'linear' ? fitLinear(compiled.input, onTrace) : fitGlm(compiled.input, onTrace);
    if ('fixedEffects' in result && result.fixedEffects) {
      compiled.cohort.excludedFixedEffects = result.fixedEffects.excluded;
      compiled.cohort.analyzed -= result.fixedEffects.excluded;
      if (compiled.cohort.events !== null) compiled.cohort.events -= result.fixedEffects.excludedEvents;
    }
    const series = compiled.series && 'predictions' in result
      ? diagnoseSeries(compiled.series, compiled.input.y, result.predictions, compiled.input.offset) : undefined;
    if (compiled.splines.length) {
      for (const plan of compiled.splines) {
        log('step', `rcs.curve(${plan.column}, knots=[${plan.knots.join(', ')}], ref=${plan.reference})`);
      }
    }
    const splines = compiled.splines.length ? compiled.splines.map((plan) => splineCurve(plan, result)) : undefined;
    if (compiled.distributedLag) {
      log('step', `dlnm.crossbasis(lags=0..${compiled.distributedLag.plan.columns.length - 1})`);
    }
    const distributedLag = compiled.distributedLag ? distributedLagEffects(compiled.distributedLag, result) : undefined;
    if (compiled.cohort.missing / compiled.cohort.imported > 0.05) {
      result.warnings.push('Mais de 5% da base importada foi excluída por dados ausentes nas variáveis do modelo.');
    }
    const run = {
      version: 1 as const, engine: 'survival' in result ? 'LACIR Sobrevivência 1.0' : 'linear' in result ? 'LACIR MQO 1.0'
        : result.fixedEffects ? 'LACIR PPML 1.0' : result.gee ? 'LACIR GEE 1.0' : result.mixed ? 'LACIR GLMM 1.0' : 'LACIR GLM 1.0',
      executedAt: new Date().toISOString(), dataName: source.file.name,
      recipe, missingPolicy: 'complete-cases' as const, formula: compiled.formula, cohort: compiled.cohort,
      references: compiled.references, join: source.join, environment: source.environment, result, series, splines, distributedLag,
      ...(collection ? { collection } : {}),
    };
    send({ type: 'progress', label: 'Preparando gráficos e relatório…' });
    log('step', 'Preparando gráficos e relatório com os resultados completos…');
    const figures = modelFigures(run, table, compiled.rows, compiled.input.y);
    log('step', `figures.render(${figures.length} gráfico(s))`);
    log('ok', `Modelo estimado (${run.engine})`, `${Math.round(performance.now() - runStartedAt)} ms`);
    const figureData: FigureDataset = {
      headers: table.columns.map(({ name }) => name),
      rows: 'usedRows' in result && result.usedRows ? result.usedRows.map((i) => compiled.rows[i]) : compiled.rows,
      name: source.file.name, version: fingerprint,
      kinds: table.columns.map(({ kind }) => kind === 'numeric' ? 'numeric' : kind === 'date' ? 'time' : 'category'),
      scope: 'Observações incluídas no modelo após filtros e exclusões. Cada gráfico informa os valores válidos nas novas variáveis.',
    };
    send({ type: 'result', value: { ...run, figures, figureData } });
  } catch (error) {
    send({ type: 'error', label: error instanceof Error ? error.message : 'Falha ao processar a análise.' });
  }
});
