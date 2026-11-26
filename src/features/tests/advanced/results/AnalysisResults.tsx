import { PValue } from '@/features/tests/shared/significance';
import { parseAlpha } from '@/features/tests/shared/alpha';
import { buildAiTechnicalReport } from '@/features/advanced-analysis/aiTechnicalReport';
import { StatisticalFigureGallery } from '@/shared/charts/StatisticalFigureGallery';
import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { buildResultsCsv, downloadText } from '@/features/advanced-analysis/exportRun';
import { isBinaryLogistic, MODEL_LABELS, usesTrials } from '@/features/advanced-analysis/models';
import type { AnalysisRun } from '@/features/advanced-analysis/recipe';
import {
  formatCidTag,
  formatStudyContextSubtitle,
  normalizeStudyContextKey,
  readStudyContext,
} from '@/features/tests/shared/studyContext';
import { cn } from '@/lib/utils';
import { useOptionalStatisticsSession } from '@/shared/session/StatisticsSessionProvider';
import { CopyResultsButton } from '@/routes/estatistica/CopyResultsButton';
import { CountUpValue } from '@/routes/estatistica/CountUpValue';
import { GeneralResultsCopyBox } from '@/routes/estatistica/GeneralResultsCopyBox';
import { CollectionMethodsSection } from '@/features/variables/ui/CollectionPanels';
import { InterpretationText } from '@/routes/estatistica/InterpretationText';
import { ChartCanvas } from '@/shared/charts/ChartCanvas';
import { buildPointIntervalChartData } from '@/shared/charts/chartFactories/pointIntervalChart';
import { fmtNumber, fmtP } from '@/shared/format';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import { TableExportActions } from '@/shared/tables/TableExportActions';
import { existingTestFamily } from '../families';
import { type AdvancedTestId } from '../registry';
import { buildAdvancedAnalysisReport } from './advancedReport';
import { panelStyle } from '../components/formControls';
import { MoranDiagnosticsCharts } from './MoranDiagnosticsCharts';
import { SeriesResults } from './SeriesResults';
import { ContrastCurve, SplineResults } from './SplineResults';
import { SummaryResults } from './SummaryResults';
import { SurvivalResults } from './SurvivalResults';

const StudyFlowBuilder = lazy(() => import('@/shared/flow/StudyFlowBuilder').then((module) => ({ default: module.StudyFlowBuilder })));

function StudyFlowSection({ run }: { run: AnalysisRun }) {
  const [open, setOpen] = useState(false);
  return <section className="space-y-3 border-t border-border pt-4" aria-labelledby="study-flow-title">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <h3 id="study-flow-title" className="font-medium">Fluxograma do estudo (estilo PRISMA)</h3>
        <AnalysisInfo title="Fluxograma do estudo" detail="Mostra de onde vieram os dados, quantos registros entraram em cada etapa, quantos foram excluídos e por quê, até a amostra analítica. O preenchimento automático usa as contagens exatas desta execução; edite fontes, critérios e grupos antes de exportar em PNG, SVG ou para o pôster." />
      </div>
      <Button type="button" size="sm" variant={open ? 'ghost' : 'secondary'} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Fechar fluxograma' : 'Montar fluxograma'}
      </Button>
    </div>
    {open && <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Preparando o editor do fluxograma…</p>}>
      <StudyFlowBuilder run={run} />
    </Suspense>}
  </section>;
}

export function AnalysisResults({ run }: { run: AnalysisRun }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const { result, recipe, cohort } = run;
  const alpha = parseAlpha(recipe.alpha);
  const regression = 'deviance' in result ? result : undefined;
  const linear = 'linear' in result ? result.linear : undefined;
  const summary = 'tabulation' in result ? result.tabulation : undefined;
  const native = !!linear && !recipe.outcomeLog;
  const survival = 'survival' in result ? result.survival : undefined;
  const basisTerms = useMemo(() => new Set([...(run.splines?.flatMap(({ terms }) => terms) ?? []), ...(run.distributedLag?.terms ?? [])]), [run.splines, run.distributedLag]);
  const showRatio = (term: string) => term !== '(Intercept)' && !basisTerms.has(term);
  const effectCount = result.coefficients.filter(({ term }) => showRatio(term)).length;
  const effectLabel = survival ? 'Hazard ratio' : regression?.mixed ? 'Odds ratio condicional' : regression?.gee ? 'Odds ratio marginal'
    : isBinaryLogistic(recipe.model) || usesTrials(recipe.model) ? 'Odds ratio' : linear ? (native ? 'Diferença ajustada' : 'Razão na escala do desfecho') : recipe.offset ? 'Razão de taxas' : 'Razão de médias';
  const effects = useMemo(() => buildPointIntervalChartData({
    intervals: result.coefficients.filter(({ term }) => term !== '(Intercept)' && !basisTerms.has(term)).map(({ beta, ci95, term }) => ({
      label: term, estimate: native ? beta : Math.exp(beta), low: native ? ci95[0] : Math.exp(ci95[0]), high: native ? ci95[1] : Math.exp(ci95[1]),
    })),
    scale: native ? 'linear' : 'logarithmic', referenceValue: native ? 0 : 1, title: 'Medidas de associação', estimateLabel: effectLabel,
    xTitle: native ? effectLabel : `${effectLabel} (escala log)`, intervalLabel: 'IC95%',
  }), [result, effectLabel, basisTerms, native]);
  const variance = summary ? 'Variância e p conforme o procedimento' : survival ? (result.coefficients.length ? 'Verossimilhança parcial · empates de Efron' : 'Kaplan–Meier')
    : regression?.gee ? `Sanduíche por ${recipe.cluster}, sem correção de amostra`
    : regression?.mixed ? `Intercepto aleatório por ${recipe.cluster} · máxima verossimilhança`
      : recipe.variance === 'cluster' ? `HC0 por ${recipe.cluster}, com correção G/(G−1)`
    : recipe.variance === 'hc0' ? 'HC0'
      : recipe.variance === 'hac' ? `HAC Bartlett, defasagem máxima ${recipe.hacLag}, sem pré-branqueamento`
        : recipe.model === 'quasi-binomial' ? 'Variância multiplicada pela dispersão de Pearson · teste t' : 'Variância do modelo';

  const session = useOptionalStatisticsSession();
  const contextKey = recipe.studyId
    ? normalizeStudyContextKey(existingTestFamily(recipe.studyId as AdvancedTestId) ?? recipe.studyId)
    : '';
  const studyContext = contextKey
    ? readStudyContext(session?.visualPreferences ?? {}, contextKey)
    : undefined;
  const contextSubtitle = formatStudyContextSubtitle(studyContext) || undefined;

  const report = useMemo(
    () => buildAdvancedAnalysisReport(run, { effectLabel, varianceLabel: variance, native, basisTerms, studyContext }),
    [run, effectLabel, variance, native, basisTerms, studyContext],
  );

  return <section className={cn(panelStyle, 'lacir-field-enter')} aria-labelledby="advanced-results">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1">
          <h2 id="advanced-results" className="text-xl font-bold tracking-tight text-foreground">Resultado da análise</h2>
          <AnalysisInfo title="Resultado da análise" detail="Confira quantas observações entraram e quais ficaram de fora. O IC95% descreve a incerteza da estimativa. O valor p depende do modelo e não mede o tamanho da associação." />
        </div>
        {recipe.question && <p className="break-words text-sm">{recipe.question}</p>}
        {studyContext && studyContext.cids.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-0.5" aria-label="CID-10 e condições analisadas">
            {studyContext.cids.map((cid, idx) => (
              <li
                key={`${cid.code}-${idx}`}
                className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-foreground"
              >
                {formatCidTag(cid)}
              </li>
            ))}
          </ul>
        )}
        <p className="break-words font-mono text-xs text-muted-foreground">{run.formula}</p>
        <p className="text-sm text-muted-foreground">{MODEL_LABELS[recipe.model]} · {variance} · {run.engine}</p>
        {run.environment && <p className="text-sm text-muted-foreground">Base diária de PM2,5 · {run.environment.strata} estratos preparados para case-crossover.</p>}
      </div>
    </div>
    <GeneralResultsCopyBox
      title={report.title}
      subtitle={contextSubtitle ? `${contextSubtitle} · ${run.formula}` : run.formula}
      metrics={report.cards}
      copyText={report.clipboardText}
    >
      <div className="space-y-3">
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          {report.cards.map((metric) => (
            <article
              key={metric.label}
              aria-label={metric.label}
              tabIndex={0}
              className="lacir-result-metric flex flex-col justify-start py-1 pr-2"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-muted-foreground">{metric.label}</p>
                {metric.helpDetail ? <AnalysisInfo title={metric.helpTitle ?? metric.label} detail={metric.helpDetail} /> : null}
              </div>
              <p className="mt-1 text-lg font-bold leading-tight text-foreground tabular-nums">
                <CountUpValue value={metric.value} />
              </p>
              {metric.hint ? <p className="mt-1 text-xs text-muted-foreground">{metric.hint}</p> : null}
            </article>
          ))}
        </div>
        {report.sampleSummary && (
          <p className="text-xs text-muted-foreground">{report.sampleSummary}</p>
        )}
      </div>
    </GeneralResultsCopyBox>
    <p className="text-xs text-muted-foreground">α = {(alpha * 100).toLocaleString('pt-BR')}% · valores p menores que α aparecem em verde · IC95%.</p>
    {regression && !regression.mixed && !regression.gee && <p className="text-sm text-muted-foreground">
      Zeros observados: {fmtNumber(regression.observedZeros, 0)}. Zeros esperados pelo modelo: {fmtNumber(regression.expectedZeros, 1)}.
      {' '}Graus de liberdade residuais: {regression.dfResid}.
    </p>}
    {regression?.gee && <p className="text-sm text-muted-foreground">Correlação de trabalho {regression.gee.correlation === 'exchangeable' ? 'permutável' : 'independente'} · {fmtNumber(regression.gee.pairs, 0)} pares no mesmo grupo.</p>}
    {regression?.mixed && <p className="text-sm text-muted-foreground">Integração por quadratura adaptativa de Gauss–Hermite com {regression.mixed.quadraturePoints} pontos.</p>}
    {Object.keys(run.references).length > 0 && <p className="break-words text-sm text-muted-foreground">
      Categorias de referência: {Object.entries(run.references).map(([column, level]) => `${column} = ${level}`).join(' · ')}
    </p>}
    {regression?.fixedEffects && <p className="break-words text-sm text-muted-foreground">
      Efeitos fixos absorvidos {regression.fixedEffects.columns.map((column, index) => `${column} (${regression.fixedEffects!.levels[index]} níveis)`).join(' · ')}.
      {' '}{regression.fixedEffects.excludedEvents} eventos entre as observações removidas pelos efeitos fixos.
    </p>}
    {result.warnings.length > 0 && <ul className="list-disc space-y-1 rounded-md border border-amber-500/30 bg-amber-500/10 py-3 pl-7 pr-4 text-sm">
      {result.warnings.map((warning) => <li key={warning}>{warning}</li>)}
    </ul>}
    {!!result.coefficients.length && <div className="space-y-1.5">
      <div className="flex justify-end">
        <TableExportActions
          table={{
            title: `Coeficientes · ${report.title}`,
            subtitle: contextSubtitle,
            filename: 'lacir-coeficientes',
            headers: ['Termo', 'β', 'Erro-padrão', effectLabel, 'IC95%', 'p'],
            rows: result.coefficients.map(({ term, beta, se, p, ci95 }) => [
              term,
              fmtNumber(beta),
              fmtNumber(se),
              basisTerms.has(term) ? '—' : fmtNumber(native ? beta : Math.exp(beta)),
              basisTerms.has(term) ? '—' : ci95.map((value) => fmtNumber(native ? value : Math.exp(value))).join(' a '),
              fmtP(p),
            ]),
          }}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[38rem] text-left text-sm tabular-nums">
          <thead className="border-b border-border text-muted-foreground"><tr>
            {['Termo', 'β', 'Erro-padrão', effectLabel, 'IC95%', 'p'].map((header) => <th key={header} className="px-2 py-2">{header}</th>)}
          </tr></thead>
          <tbody>{result.coefficients.map(({ term, beta, se, p, ci95 }) => <tr key={term} className="border-b border-border">
            {[term, fmtNumber(beta), fmtNumber(se), basisTerms.has(term) ? '—' : fmtNumber(native ? beta : Math.exp(beta)),
              basisTerms.has(term) ? '—' : ci95.map((value) => fmtNumber(native ? value : Math.exp(value))).join(' a ')].map((value, i) => <td key={i} className="px-2 py-2">{value}</td>)}<td className="px-2 py-2"><PValue value={p} alpha={alpha} /></td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>}
    {summary?.moran && <MoranDiagnosticsCharts moran={summary.moran} contextSubtitle={contextSubtitle} />}
    {!!run.figures?.length && <StatisticalFigureGallery key={run.executedAt} figures={run.figures} data={run.figureData ?? null} contextSubtitle={contextSubtitle} />}
    {!run.figures?.length && effectCount > 0 && <ChartCanvas type="scatter" {...effects} height={Math.max(280, effectCount * 26)} ariaLabel={`Gráfico de ${effectLabel} e intervalo de confiança`} onCanvasReady={(value) => { canvas.current = value; }} />}
    {summary && <SummaryResults alpha={alpha} showCurve={!run.figures?.length && !summary.moran} tabulation={summary} method={recipe.summary?.method ?? ''} />}
    {run.series && <SeriesResults showChart={!run.figures?.length} series={run.series} />}
    {survival && recipe.survival && <SurvivalResults alpha={alpha} showChart={!run.figures?.length} summary={survival} plan={recipe.survival} />}
    {!run.figures?.length && run.splines?.map((curve, index) => <SplineResults key={curve.column} curve={curve} effect={effectLabel} index={index + 1} />)}
    {!run.figures?.length && run.distributedLag && <>
      <ContrastCurve points={run.distributedLag.byLag} effect={effectLabel} xLabel="Defasagem (dias)" title="Associação por defasagem"
        description={`Exposição de ${fmtNumber(run.distributedLag.contrast)} versus ${fmtNumber(run.distributedLag.reference)} · IC95% pontual`}
        filename="lacir-dlnm-por-defasagem" />
      <ContrastCurve points={run.distributedLag.cumulative} effect={effectLabel} xLabel={run.environment ? 'PM2,5 (µg/m³)' : 'Exposição'}
        title="Associação acumulada na janela"
        description={`Concentração mantida de 0 a ${run.distributedLag.columns.length - 1} dias · referência ${fmtNumber(run.distributedLag.reference)} · IC95% pontual`}
        filename="lacir-dlnm-acumulado" />
    </>}
    <StudyFlowSection run={run} />
    {run.collection && <CollectionMethodsSection collection={run.collection} />}
    {!!result.coefficients.length && <p className="text-sm text-muted-foreground">A medida compara as categorias indicadas ou uma unidade da variável na escala escolhida. A interpretação da associação depende do desenho do estudo, dos ajustes e da qualidade dos dados.</p>}
    <InterpretationText paragraphs={report.interpretation} />
    <div className="flex flex-wrap gap-2">
      <CopyResultsButton title={report.title} metrics={report.copyMetrics} interpretation={report.interpretation} label="Copiar para IA"
        aiReport={() => buildAiTechnicalReport(run, { alpha, studyContext, onScreenSummary: report.clipboardText })} />
      {!!result.coefficients.length && <Button type="button" variant="secondary" onClick={() => downloadText('lacir-coeficientes.csv', buildResultsCsv(run), 'text/csv;charset=utf-8')}>Coeficientes CSV</Button>}
      {!run.figures?.length && effectCount > 0 && <Button type="button" variant="outline" onClick={() => {
        if (!canvas.current) return;
        const link = document.createElement('a');
        link.download = 'lacir-associacoes.png';
        link.href = canvas.current.toDataURL('image/png');
        link.click();
      }}>Gráfico PNG</Button>}
    </div>
  </section>;
}
