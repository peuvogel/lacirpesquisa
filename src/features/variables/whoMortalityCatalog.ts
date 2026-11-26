import causeData from './data/whoMortalityCauses.json';
import type { VariableCatalog, VariableDefinition } from './types';

type ObservedCause = readonly [code: string, label: string, firstYear: number, lastYear: number];
type CodeRange = readonly [first: string, last: string, label: string];
const { causes, chapters, blocks, archives } = causeData as unknown as {
  causes: ObservedCause[];
  chapters: CodeRange[];
  blocks: CodeRange[];
  archives: Array<[url: string, sha256: string, bytes: number]>;
};
export const WHO_MORTALITY_FIRST_YEAR = Math.min(...causes.map(([, , first]) => first));

/** Peso dos ZIPs compartilhados entre todos os recortes selecionados da OMS. */
export function estimateWhoMortality(first: number, last: number, variables: readonly VariableDefinition[]) {
  const limites = [WHO_MORTALITY_FIRST_YEAR, 2003, 2008, 2013, 2017, 2021, Infinity];
  const deaths = variables.some(({ coleta }) => coleta.medida !== 'populacao');
  const population = variables.some(({ coleta }) => ['populacao', 'taxa_padronizada'].includes(String(coleta.medida)));
  const parts = deaths ? archives.filter((_, i) => first < limites[i + 1]! && last >= limites[i]!) : [];
  const bytes = parts.reduce((sum, [, , size]) => sum + size, 0) + (population ? 672_770 : 0) + 2_153;
  return { arquivos: parts.length + 1 + Number(population), mb: bytes / 1_000_000 };
}

export interface WhoMortalityEntry {
  variable: VariableDefinition;
  code: string;
  label: string;
  chapter: string;
  block: string;
}

const RAW_DATA = 'https://cdn.who.int/media/docs/default-source/world-health-data-platform/mortality-raw-data/';
const COVERAGE = 'A cobertura e o detalhamento da causa variam por país e ano. Combinações sem código publicado ficam vazias.';
const compactCid = (code: string) => code.toUpperCase().replace(/[.\s]/g, '').replace(/[–—]/g, '-');
const displayCid = (code: string) => code.length === 4 ? `${code.slice(0, 3)}.${code[3]}` : code;
const codeKey = (codes: readonly string[]) => [...new Set(codes.map(compactCid))].sort().join('_');

/** As categorias (3 caracteres) aceitam os subcódigos. Um subcódigo exige a codificação correspondente. */
export function matchesWhoCauseCode(published: string, requested: string): boolean {
  const code = compactCid(published);
  const [start, end] = compactCid(requested).split('-');
  if (!start) return false;
  if (!end) return code.startsWith(start);
  const prefix = code.slice(0, start.length);
  return prefix.length === start.length && prefix >= start && prefix <= end;
}

function makeVariable(label: string, codes: string[], firstYear: number, lastYear: number, existing?: VariableDefinition): VariableDefinition {
  const key = codeKey(codes).toLowerCase().replace(/-/g, '_a_');
  const codeLabel = codes.join(', ').replace(/-/g, '–');
  const externalCauseLimit = codes.some((code) => ['Y34', 'Y349'].includes(compactCid(code)))
    ? ['Y34 e Y34.9 podem representar o total de causas externas em envios sem detalhamento. O coletor deixa o recorte específico vazio nesses casos.'] : [];
  return {
    id: existing?.id ?? `who_obitos_${key}`,
    coluna: existing?.coluna ?? `obitos_oms_${key}`,
    rotulo_pt: existing?.rotulo_pt ?? `Óbitos por ${label} (${codeLabel}, OMS)`,
    descricao_pt: 'Óbitos nacionais registrados por causa básica, de todas as idades, por país e ano.',
    tema: existing?.tema ?? ['internacional'],
    fonte: 'internacional',
    tipo: 'contagem',
    unidade: 'óbitos',
    fonte_primaria: 'OMS, WHO Mortality Database',
    ferramenta_extracao: 'Arquivos de dados brutos do WHO Mortality Database (CID-10)',
    acesso: 'csv-aberto',
    endpoint: RAW_DATA,
    documentacao: 'https://www.who.int/data/data-collection-tools/who-mortality-database',
    ...(codes[0] === 'AAA' ? {} : { codigos: { cid: codes } }),
    niveis_geograficos: ['pais'],
    granularidade_temporal: ['ano'],
    periodo_disponivel: { inicio: String(firstYear), fim: String(lastYear), observacao: 'Intervalo observado na fonte. A disponibilidade depende do país, do ano e da lista de causas.' },
    transformacao: `Total publicado de óbitos nacionais, por país e ano. ${COVERAGE}`,
    limitacoes_pt: [...new Set([COVERAGE, ...externalCauseLimit, ...(existing?.limitacoes_pt ?? [])])],
    chaves_de_ligacao: ['iso3', 'ano'],
    peso_estimado: 'pesado',
    agregacao: 'nao-agrega',
    coleta: { conector: 'who_mortality', causa: codes, medida: 'obitos' },
  };
}

const RATE_DESCRIPTION = 'Taxa de mortalidade padronizada por idade (população-padrão mundial da OMS, Ahmad et al., 2001), por 100 mil habitantes, por país e ano.';

/** Id e coluna da taxa padronizada que acompanha uma variável de óbitos da OMS. */
export function whoRateId(deathId: string): string {
  return deathId.startsWith('who_obitos_') ? deathId.replace(/^who_obitos_/, 'who_taxa_padronizada_') : deathId.replace(/_obitos_oms$/, '_taxa_oms');
}

/**
 * Taxa padronizada por idade da mesma causa de uma variável de óbitos da OMS (o script soma óbitos e população por
 * faixa etária e aplica os pesos da população-padrão). Serve a qualquer doença do passo 1, inclusive grupos.
 */
export function whoRateOf(death: VariableDefinition): VariableDefinition {
  const nome = death.rotulo_pt
    .replace(/^Óbitos no mundo: /, '').replace(/^Óbitos por /, '').replace(/, causa básica \(OMS\)$/, '').replace(/ \(OMS\)$/, '');
  return {
    ...death,
    id: whoRateId(death.id),
    coluna: death.coluna.replace(/^obitos_oms_/, 'taxa_oms_'),
    rotulo_pt: `Mortalidade padronizada por ${nome} (/100 mil, população-padrão OMS)`,
    descricao_pt: RATE_DESCRIPTION,
    tipo: 'taxa',
    unidade: 'óbitos por 100 mil habitantes',
    transformacao: `${RATE_DESCRIPTION} Soma os óbitos e a população de cada faixa etária (0–4 … 80–84, 85+). ${COVERAGE}`,
    coleta: { ...death.coleta, medida: 'taxa_padronizada' },
  };
}

/**
 * Óbitos da OMS (WHO Mortality Database) para um conjunto qualquer de CIDs (ex.: um capítulo ou grupo da CID-10
 * escolhido no passo 1). `null` quando a OMS não publica nenhum código desse conjunto (ex.: lesões S00–T98, que não
 * são causa básica).
 */
export function whoCauseVariable(label: string, codes: string[]): VariableDefinition | null {
  const matched = causes.filter(([code]) => code !== 'AAA' && codes.some((filter) => matchesWhoCauseCode(code, filter)));
  if (!matched.length) return null;
  return makeVariable(label, codes, Math.min(...matched.map(([, , start]) => start)), Math.max(...matched.map(([, , , end]) => end)));
}

export function buildWhoMortalityCatalog(catalog: VariableCatalog): WhoMortalityEntry[] {
  if (!catalog.fontes.some(({ id }) => id === 'internacional')) return [];
  const countByCode = new Map(catalog.variaveis.flatMap((variable) =>
    variable.coleta.conector === 'who_mortality' && variable.coleta.medida === 'obitos' && variable.codigos?.cid?.length
      ? [[codeKey(variable.codigos.cid), variable] as const] : []));
  const entries: WhoMortalityEntry[] = causes.map(([raw, label, firstYear, lastYear]) => {
    const category = raw.slice(0, 3);
    const chapter = chapters.find(([start, end]) => category >= start && category <= end)?.[2] ?? 'Outros códigos';
    const block = blocks.find(([start, end]) => category >= start && category <= end);
    const code = displayCid(raw);
    return { variable: makeVariable(label, [code], firstYear, lastYear, countByCode.get(raw)), code, label,
      chapter: raw === 'AAA' ? 'Todas as causas' : chapter,
      block: raw === 'AAA' ? 'Total de óbitos' : block ? `${block[0]}–${block[1]} · ${block[2]}` : 'Outros códigos do capítulo' };
  });

  // Mantém os mesmos recortes CID agrupados que o usuário encontra no DATASUS.
  const seen = new Set(causes.map(([code]) => code));
  for (const variable of catalog.variaveis) {
    if (!['sim', 'sih', 'sinan', 'painel-oncologia'].includes(variable.fonte) || !variable.recorte) continue;
    const codes = variable.codigos?.cid ?? [];
    const key = codeKey(codes);
    if (!key || seen.has(key)) continue;
    const matched = causes.filter(([code]) => codes.some((filter) => matchesWhoCauseCode(code, filter)));
    if (!matched.length || (!key.includes('_') && !key.includes('-'))) continue;
    seen.add(key);
    // Só o nome da doença: o código já aparece ao lado ("C33, C34 · Câncer de traqueia, brônquios e pulmão").
    const label = variable.rotulo_pt.replace(/^[^:]+:\s*/, '').replace(/, (?:causa básica|qualquer menção).*$/, '').replace(/\s*\([A-Z]\d{2}[^()]*\)$/, '');
    entries.push({ variable: makeVariable(label, codes, Math.min(...matched.map(([, , start]) => start)),
      Math.max(...matched.map(([, , , end]) => end)), countByCode.get(key)), code: codes.join(', ').replace(/-/g, '–'), label,
      chapter: 'Recortes do DATASUS', block: 'Grupos de CIDs' });
  }

  // Cada doença do passo 1 com CIDs que a OMS publica ganha a causa com os mesmos códigos ("Óbitos no mundo" da linha).
  for (const area of catalog.areas ?? []) {
    if (area.tipo === 'contexto') continue;
    for (const item of area.itens) {
      const codes = item.cids ?? [];
      const key = codeKey(codes);
      if (!key || seen.has(key)) continue;
      const matched = causes.filter(([code]) => codes.some((filter) => matchesWhoCauseCode(code, filter)));
      if (!matched.length) continue;
      seen.add(key);
      entries.push({ variable: makeVariable(item.rotulo, codes, Math.min(...matched.map(([, , start]) => start)),
        Math.max(...matched.map(([, , , end]) => end)), countByCode.get(key)), code: codes.join(', ').replace(/-/g, '–'), label: item.rotulo,
        chapter: 'Recortes do DATASUS', block: 'Grupos de CIDs' });
    }
  }
  return entries;
}
