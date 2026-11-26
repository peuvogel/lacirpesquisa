/**
 * Pacote lacir-coletor (pacote-coletor/). Além de conferir, este arquivo é o gerador:
 *   LACIR_PACOTE=atualizar npx vitest run src/features/variables/collectorPackage.test.ts   copia o motor e as tabelas fixas
 *   LACIR_PACOTE=registrar npx vitest run src/features/variables/collectorPackage.test.ts   depois do `uv publish`: grava data/pacoteColetor.json
 * (npm run coletor:pacote e npm run coletor:registrar fazem isso.)
 * Tamanho da receita de cada cenário: LACIR_PACOTE_TAMANHOS=/caminho/tamanhos.txt npx vitest run … -t "comando fica curto".
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import template from './collector/lacir_coleta.py?raw';
import published from './data/pacoteColetor.json';
import { indexCatalog, type CatalogIndex } from './catalog';
import { applyComparisons, newComparison } from './comparisons';
import {
  applyMergePatch, defaultRecipe, fingerprint, mergePatchDiff, packageData, payloadObject, planPackageRun, publicationRecord,
  type PackageData, type PublishedPackage,
} from './collectorPackage';
import { loadDatasusTables, withDatasus, type DatasusTables } from './datasus';
import { withDiseaseGroups } from './diseases';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT, needsSeats } from './recipe';
import { buildConfig, loadSeats } from './scriptGenerator';
import { loadTerritoryModel, resolveTerritory, rotuloEscolha, ufsDeBusca, type TerritoryModel } from './territorySelection';
import type { CollectionRecipe, TerritoryPick, VariableCatalog } from './types';
import { collectionVariableIds } from './epidemiologicalRates';

const RAIZ = join(__dirname, '..', '..', '..');
const PACOTE = join(RAIZ, 'pacote-coletor');
const MODULO = join(PACOTE, 'src', 'lacir_coletor');
const MODO = process.env.LACIR_PACOTE ?? '';
const COMO_ATUALIZAR = 'rode: npm run coletor:pacote';

const baseIndex = indexCatalog(catalogJson as unknown as VariableCatalog);
let model: TerritoryModel;
let seats: Record<string, [number, number]>;
let tables: DatasusTables;
let data: PackageData;
beforeAll(async () => {
  [model, seats, tables] = await Promise.all([loadTerritoryModel(), loadSeats(), loadDatasusTables()]);
  data = packageData(baseIndex, model, seats);
});

const temUv = (() => { try { execFileSync('uv', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const versaoDoPacote = () => /^version = "([^"]+)"/m.exec(readFileSync(join(PACOTE, 'pyproject.toml'), 'utf-8'))?.[1] ?? '';
const arquivoDeDados = (nome: keyof PackageData) => `${JSON.stringify(data[nome])}\n`;

/** Receita montada como a página monta (território → grupos → UFs de busca). */
function receitaDaPagina(picks: TerritoryPick[], variaveis: string[], idx: CatalogIndex, partial: Partial<CollectionRecipe> = {}): CollectionRecipe {
  const resolved = resolveTerritory(picks, model);
  const base: CollectionRecipe = {
    versao_receita: 1, catalogo_versao: idx.catalog.versao, criada_em: '2026-11-25T23:19:10.669Z', variaveis,
    territorio: { selecoes: picks, municipios: resolved.municipios, referencia: 'residencia', ufs_busca: [], busca_completa: true },
    periodo: { inicio: '2024-01', fim: '2024-12', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 6 },
    saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: { ...DEFAULT_CALENDAR }, comparacoes: [], paises: [], ...partial,
  };
  const applied = applyComparisons(base, model, idx);
  const ufs = [...new Set(applied.territorio.municipios.map((m) => model.municipios.get(m)?.uf).filter((uf): uf is string => Boolean(uf)))];
  return { ...applied, territorio: { ...applied.territorio, ufs_busca: ufsDeBusca(model.ufs.filter((uf) => ufs.includes(uf)), model, true) } };
}

const pick = (tipo: TerritoryPick['tipo'], codigo: string, excluir = false): TerritoryPick => ({ tipo, codigo, rotulo: rotuloEscolha(tipo, codigo, model), ...(excluir ? { excluir } : {}) });
const pleura = [{ id: 'g1', nome: 'Infecções pleurais', itens: ['empiema', 'derrame_pleural'], medidas: ['internacoes' as const] }];

interface Cenario { nome: string; montar: () => { recipe: CollectionRecipe; index: CatalogIndex } }
const CENARIOS: Cenario[] = [
  { nome: 'só o município Serrinha (BA), população e tomógrafos', montar: () => ({ recipe: receitaDaPagina([pick('municipio', '293050')], ['ibge_populacao', 'cnes_tomografos'], baseIndex), index: baseIndex }) },
  { nome: 'Sergipe, J86 e taxas com pessoas-ano', montar: () => {
    const r = receitaDaPagina([pick('uf', 'SE')], ['sih_recorte_j86', 'sim_j86_cb'], baseIndex, { periodo: { inicio: '2020-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    r.saida = { ...r.saida, taxas_epidemiologicas: ['internacoes', 'mortalidade'] };
    return { recipe: r, index: baseIndex };
  } },
  { nome: 'Bahia menos Salvador, microdado do SIH por Região de Saúde', montar: () => {
    const r = receitaDaPagina([pick('uf', 'BA'), pick('municipio', '292740', true)], ['sih_recorte_j86', 'sih_idade_anos', 'sih_sexo'], baseIndex);
    r.saida = { ...r.saida, modo: 'microdado', nivel: 'regiao-saude' };
    return { recipe: r, index: baseIndex };
  } },
  { nome: 'doenças somadas numa coluna (grupo do passo 1)', montar: () => {
    const idx = withDiseaseGroups(withDatasus(baseIndex, tables, [], ['dg_infeccoes_pleurais_internacoes']), pleura);
    return { recipe: receitaDaPagina([pick('uf', 'SE')], ['dg_infeccoes_pleurais_internacoes', 'sih_recorte_j93'], idx, { grupos_doencas: pleura }), index: idx };
  } },
  { nome: 'linhas da CID-10 completa e CNES por ocupação (variáveis geradas no site)', montar: () => {
    const ids = ['cid_j86_internacoes', 'cid_j90_obitos_cb', 'cnes_pf_225240'];
    const idx = withDatasus(baseIndex, tables, ['cid:J86', 'cid:J90'], ids);
    return { recipe: receitaDaPagina([pick('regiao-saude', '29025')], ids, idx), index: idx };
  } },
  { nome: 'comparação de territórios (Bahia × Sergipe), anual', montar: () => {
    const periodo = { inicio: '2019-01', fim: '2023-12', granularidade: 'ano' as const, base_sih: 'competencia' as const, margem_competencias: 0 };
    const comparacao = newComparison('territorio', { recortes: [], periodo, picks: [pick('uf', 'BA'), pick('uf', 'SE')] }, model);
    return { recipe: receitaDaPagina([pick('uf', 'AL')], ['sih_recorte_j86', 'ibge_populacao'], baseIndex, { periodo, comparacoes: [comparacao] }), index: baseIndex };
  } },
  { nome: 'comparação de doenças e de períodos', montar: () => {
    const periodo = { inicio: '2015-01', fim: '2024-12', granularidade: 'ano' as const, base_sih: 'competencia' as const, margem_competencias: 0 };
    const comparacoes = [newComparison('doencas', { recortes: ['sih_recorte_j86', 'sih_recorte_s20_s29'], periodo, picks: [] }, model),
      { ...newComparison('periodo', { recortes: [], periodo, picks: [] }), coluna: 'grupo_periodo' }];
    return { recipe: receitaDaPagina([pick('uf', 'SE')], ['sih_recorte_j86', 'sih_recorte_s20_s29'], baseIndex, { periodo, comparacoes }), index: baseIndex };
  } },
  { nome: 'Brasil e mundo: OMS por continente e país, com sexo', montar: () => {
    const r = receitaDaPagina([pick('brasil', 'BR')], ['sih_recorte_j86', 'who_obitos_j86', 'who_gho_homicidios_100k'], baseIndex, { periodo: { inicio: '2019-01', fim: '2021-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    return { recipe: { ...r, paises: ['BRA', 'ARG'], mundo: { linhas: ['pais', 'continente', 'mundo'], sexo: true } }, index: baseIndex };
  } },
  { nome: 'só mundo, todos os países', montar: () => {
    const r = receitaDaPagina([], ['who_populacao', 'cal_data'], baseIndex, { periodo: { inicio: '2020-01', fim: '2024-12', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 6 } });
    return { recipe: { ...r, mundo: { linhas: ['pais'] } }, index: baseIndex };
  } },
  { nome: 'clima e distância até a internação (sedes), PM2,5', montar: () => ({
    recipe: receitaDaPagina([pick('regiao-saude', '29025')], ['sih_recorte_j86', 'sih_distancia_res_int_km', 'met_temperatura_media_c', 'pm25_media'], baseIndex, { periodo: { inicio: '2022-01', fim: '2022-12', granularidade: 'dia', base_sih: 'competencia', margem_competencias: 0 } }),
    index: baseIndex,
  }) },
  { nome: 'prévia editada, calendário mudado e referência de ocorrência', montar: () => {
    const r = receitaDaPagina([pick('macro-saude', '2917')], ['sih_recorte_j86', 'ibge_populacao', 'deriv_taxa', 'cal_carnaval'], baseIndex);
    r.territorio.referencia = 'ocorrencia';
    r.calendario = { ...r.calendario, janela_feriados: 3, indicadores_binarios: false };
    r.saida = { ...r.saida, colunas_excluidas: ['mes'], colunas_renomeadas: { aih_j86_empiema: 'empiema' } };
    return { recipe: r, index: baseIndex };
  } },
];

function montarCenario(c: Cenario) {
  const { recipe, index } = c.montar();
  const variables = collectionVariableIds(recipe, index).map((id) => index.byId.get(id)!);
  return { index, config: buildConfig({ recipe, index, model, seats: needsSeats(variables) ? seats : undefined, now: new Date('2026-11-25T23:21:00.004Z') }).config };
}
const configDo = (c: Cenario) => montarCenario(c).config;

/** Remonta CONFIGs no Python do pacote (receita.py), a partir das receitas compactas. */
function montarNoPacote(receitas: string[]): unknown[] {
  const codigo = 'import json,sys; sys.path.insert(0, sys.argv[1]); from lacir_coletor.receita import montar_config; '
    + 'print(json.dumps([montar_config(r) for r in json.load(sys.stdin)], ensure_ascii=False))';
  const saida = execFileSync('uv', ['run', '--quiet', '--offline', '--no-project', 'python', '-c', codigo, join(PACOTE, 'src')], { input: JSON.stringify(receitas), encoding: 'utf-8', maxBuffer: 512 * 1024 * 1024 });
  return JSON.parse(saida) as unknown[];
}

const comoPublicado = (): PublishedPackage => publicationRecord(versaoDoPacote() || '0.0.0', data);

describe('pacote lacir-coletor: arquivos', () => {
  it.runIf(MODO === 'atualizar')('gera o motor e as tabelas fixas do pacote', () => {
    mkdirSync(join(MODULO, 'dados'), { recursive: true });
    writeFileSync(join(MODULO, 'motor.py'), template);
    for (const nome of Object.keys(data) as Array<keyof PackageData>) writeFileSync(join(MODULO, 'dados', nome), arquivoDeDados(nome));
  });

  it.runIf(MODO === 'registrar')('registra a versão publicada (depois do uv publish)', () => {
    writeFileSync(join(__dirname, 'data', 'pacoteColetor.json'), `${JSON.stringify(publicationRecord(versaoDoPacote(), data), null, 1)}\n`);
  });

  it('o motor do pacote é o mesmo do script colado', () => {
    expect(readFileSync(join(MODULO, 'motor.py'), 'utf-8') === template, `motor.py desatualizado: ${COMO_ATUALIZAR}`).toBe(true);
  });

  it('as tabelas fixas do pacote estão em dia com o site', () => {
    for (const nome of Object.keys(data) as Array<keyof PackageData>) {
      expect(readFileSync(join(MODULO, 'dados', nome), 'utf-8') === arquivoDeDados(nome), `${nome} desatualizado: ${COMO_ATUALIZAR}`).toBe(true);
    }
  });

  it('a versão é a mesma no pyproject.toml e no __init__.py', () => {
    expect(readFileSync(join(MODULO, '__init__.py'), 'utf-8')).toContain(`__version__ = "${versaoDoPacote()}"`);
  });

  it('as tabelas fixas da versão publicada são as de agora (senão o pacote remontaria outra geografia)', () => {
    const record = published as PublishedPackage;
    if (!record.versao) return;
    expect(record.dados, `geo, sedes, países ou padrões mudaram depois da ${record.versao}: suba a versão em pacote-coletor, publique e rode npm run coletor:registrar`)
      .toEqual(comoPublicado().dados);
  });
});

describe('receita compacta', () => {
  it('Merge Patch: só o que muda vai; aplicar a diferença devolve o original', () => {
    const base = defaultRecipe();
    const alvo = { ...base, periodo: { ...base.periodo, fim: '2023-12' }, paises: ['BRA'], comparacoes: undefined };
    const patch = mergePatchDiff(base, alvo);
    expect(patch).toEqual({ periodo: { fim: '2023-12' }, paises: ['BRA'], comparacoes: null });
    const { comparacoes: _sem, ...esperado } = alvo;
    expect(applyMergePatch(base, patch)).toEqual(esperado);
  });

  it('variável do catálogo publicado vai só pelo id; a que mudou depois da publicação vai inteira', () => {
    const config = configDo(CENARIOS[0]!);
    const record = comoPublicado();
    expect(payloadObject(config, model, record)).not.toHaveProperty('d');
    const alterado = { ...record, variaveis: { ...record.variaveis, ibge_populacao: fingerprint({ antigo: true }) } };
    expect(Object.keys(payloadObject(config, model, alterado).d as object)).toEqual(['ibge_populacao']);
    // Gerada no site (linha da CID-10): vai como diferença de uma variável do catálogo publicado.
    const cid = montarCenario(CENARIOS[4]!);
    const d = payloadObject(cid.config, model, record, cid.index).d as Record<string, Record<string, unknown>>;
    expect(Object.values(d).every((def) => typeof def['@'] === 'string')).toBe(true);
  });

  it('sem pacote publicado, com motor diferente do publicado ou sem compressão no navegador, fica o script colado', async () => {
    const config = configDo(CENARIOS[0]!);
    const record = comoPublicado();
    expect(await planPackageRun(config, model, { ...record, versao: null })).toEqual({ ok: false, motivo: 'nao-publicado' });
    expect(await planPackageRun(config, model, record, undefined, `${template}\n# mudou`)).toEqual({ ok: false, motivo: 'motor-mudou' });
    expect(await planPackageRun(config, model, { ...record, formato: 99 })).toEqual({ ok: false, motivo: 'formato' });
  });

  it('o comando fica curto: algumas centenas de caracteres, não o script inteiro', async () => {
    const tamanhos = await Promise.all(CENARIOS.map(async (c) => {
      const { config, index } = montarCenario(c);
      const plan = await planPackageRun(config, model, comoPublicado(), index);
      if (!plan.ok) throw new Error(`${c.nome}: ${plan.motivo}`);
      return [c.nome, plan.receita.length] as const;
    }));
    if (process.env.LACIR_PACOTE_TAMANHOS) writeFileSync(process.env.LACIR_PACOTE_TAMANHOS, tamanhos.map(([n, k]) => `${String(k).padStart(5)}  ${n}`).join('\n'));
    const porNome = Object.fromEntries(tamanhos);
    expect(porNome['só o município Serrinha (BA), população e tomógrafos']).toBeLessThan(300);
    expect(Math.max(...tamanhos.map(([, n]) => n))).toBeLessThan(3000);
  });
});

describe.skipIf(!temUv)('o pacote remonta o mesmo CONFIG do script colado', () => {
  it('em todos os cenários', async () => {
    const record = comoPublicado();
    const montados = CENARIOS.map(montarCenario);
    const configs = montados.map((m) => m.config);
    const planos = await Promise.all(montados.map(({ config, index }) => planPackageRun(config, model, record, index)));
    const receitas = planos.map((p, i) => { if (!p.ok) throw new Error(`${CENARIOS[i]!.nome}: ${p.motivo}`); return p.receita; });
    const remontados = montarNoPacote(receitas);
    CENARIOS.forEach((c, i) => expect(remontados[i], c.nome).toEqual(JSON.parse(JSON.stringify(configs[i]))));
  }, 120_000);

  it('também quando o catálogo publicado é mais velho que o site (variáveis e fontes vão inteiras)', async () => {
    const record = { ...comoPublicado(), variaveis: {}, fontes: {} };
    const { config, index } = montarCenario(CENARIOS[4]!);
    const plan = await planPackageRun(config, model, record, index);
    if (!plan.ok) throw new Error(plan.motivo);
    expect(montarNoPacote([plan.receita])[0]).toEqual(JSON.parse(JSON.stringify(config)));
  }, 60_000);
});
