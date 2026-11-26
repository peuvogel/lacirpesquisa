import { matchTaxonomyWord, nearbyIndexFor } from '@/components/ui/topicTree/services/taxonomyNearby';
import { normalizeTaxonomySearch } from '@/components/ui/topicTree/services/taxonomySearch';
import type { AreaItem, SourceDefinition, VariableCatalog, VariableDefinition } from './types';
import { buildWhoMortalityCatalog, matchesWhoCauseCode, whoRateOf, type WhoMortalityEntry } from './whoMortalityCatalog';
import { withSinanAgravos } from './datasus';

let catalogPromise: Promise<VariableCatalog> | undefined;

/** Carrega o catálogo sob demanda (chunk separado; não entra no bundle inicial). */
export function loadVariableCatalog(): Promise<VariableCatalog> {
  catalogPromise ??= import('./catalog.json').then((module) => module.default as unknown as VariableCatalog);
  return catalogPromise;
}

export interface CatalogIndex {
  catalog: VariableCatalog;
  whoMortality: readonly WhoMortalityEntry[];
  byId: ReadonlyMap<string, VariableDefinition>;
  sourceById: ReadonlyMap<string, SourceDefinition>;
  /** Variável → itens de área (patologias/grupos) a que pertence. */
  itemsByVariable: ReadonlyMap<string, readonly AreaItem[]>;
  /** Item de área → variáveis. */
  variablesByItem: ReadonlyMap<string, ReadonlySet<string>>;
  /** Grupo de assuntos → os termos de origem e as variáveis relacionadas. */
  topics: ReadonlyMap<string, { phrases: readonly string[][]; variables: ReadonlySet<string> }>;
}

export function indexCatalog(curated: VariableCatalog): CatalogIndex {
  // Todos os agravos do SINAN entram como área própria (uma variável de notificações por agravo).
  const catalog = withSinanAgravos(curated);
  const whoMortality = buildWhoMortalityCatalog(catalog);
  const itemsByVariable = new Map<string, AreaItem[]>();
  const variablesByItem = new Map<string, Set<string>>();
  const itemsById = new Map<string, AreaItem>();
  for (const area of catalog.areas ?? []) {
    for (const item of area.itens) {
      itemsById.set(item.id, item);
      variablesByItem.set(item.id, new Set(item.variaveis));
      for (const id of item.variaveis) itemsByVariable.set(id, [...(itemsByVariable.get(id) ?? []), item]);
    }
  }
  const itemsWithCid = [...itemsById.values()].filter((item) => item.cids?.length);
  for (const { variable } of whoMortality) {
    const codes = variable.codigos?.cid ?? [];
    if (!codes.length) continue;
    const linked = itemsWithCid.filter((item) => codes.some((code) => item.cids?.some((cid) => matchesWhoCauseCode(code, cid))));
    if (!linked.length) continue;
    itemsByVariable.set(variable.id, [...new Set([...(itemsByVariable.get(variable.id) ?? []), ...linked])]);
    linked.forEach((item) => variablesByItem.get(item.id)?.add(variable.id));
  }
  return {
    catalog,
    whoMortality,
    // Cada causa da OMS também tem a taxa padronizada (fora da busca; aparece nas opções de "Óbitos no mundo").
    byId: new Map([...whoMortality.map(({ variable }) => whoRateOf(variable)), ...catalog.variaveis, ...whoMortality.map(({ variable }) => variable)]
      .map((variable) => [variable.id, variable])),
    sourceById: new Map(catalog.fontes.map((source) => [source.id, source])),
    itemsByVariable,
    variablesByItem,
    topics: new Map((catalog.assuntos_relacionados ?? []).map(({ id, itens }) => {
      const items = itens.flatMap((itemId) => itemsById.get(itemId) ?? []);
      const phrases = [...new Set(items.flatMap((item) => [item.rotulo, ...item.sinonimos]).map((phrase) => searchTerms(phrase).join(' ')))]
        .filter(Boolean).map((phrase) => phrase.split(' '));
      return [id, { phrases, variables: new Set(items.flatMap((item) => [...(variablesByItem.get(item.id) ?? [])])) }];
    })),
  };
}

/** Fecha a seleção sobre `exige`: devolve a seleção acrescida das dependências (ordem estável). */
export function withDependencies(selected: readonly string[], index: CatalogIndex): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const variable = index.byId.get(id);
    if (!variable) return;
    out.push(id);
    for (const dep of variable.exige ?? []) visit(dep);
  };
  selected.forEach(visit);
  return out;
}

export const normalizeSearch = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Texto pesquisável de uma variável (rótulo, descrição, coluna, códigos, fonte e sinônimos das patologias). */
export function searchableText(variable: VariableDefinition, source?: SourceDefinition, items: readonly AreaItem[] = []): string {
  const codes = [
    ...(variable.codigos?.cid ?? []), ...(variable.codigos?.cid ?? []).map((code) => code.replace('.', '')),
    ...(variable.codigos?.sigtap ?? []), ...(variable.codigos?.cbo ?? []),
  ];
  const synonyms = items.flatMap((item) => [item.rotulo, ...item.sinonimos]);
  return normalizeSearch([variable.rotulo_pt, variable.descricao_pt, variable.coluna, variable.id, source?.rotulo ?? '', ...codes, ...synonyms].join(' '));
}

/** Busca com todos os termos (AND), insensível a acentos. */
export function matchesQuery(text: string, query: string): boolean {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return terms.every((term) => text.includes(term));
}

/** Mantém o código equivalente com ou sem separadores. */
function searchParts(text: string) {
  const codes = text.replace(/\b([a-z]\d{2})\.(\d{1,2})\b/gi, '$1$2')
    .replace(/\b(\d{2})\.(\d{2})\.(\d{2})\.(\d{3})-(\d)\b/g, '$1$2$3$4$5');
  return normalizeTaxonomySearch(codes).split(' ').filter(Boolean);
}

const CONNECTORS = new Set(['a', 'ao', 'aos', 'as', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos', 'o', 'os', 'ou', 'para', 'pela', 'pelas', 'pelo', 'pelos', 'por', 'pra', 'um', 'uma']);

function searchTerms(text: string): string[] {
  const withoutCodeLabels = text.replace(/\bcid(?:[\s-]*10)?[\s:]+(?=[a-z]\d{2}(?:\.?\d{1,2})?\b)/gi, '')
    .replace(/\bsigtap[\s:]+(?=\d{10}\b|\d{2}\.\d{2}\.\d{2}\.\d{3}-\d\b)/gi, '');
  const parts = searchParts(withoutCodeLabels);
  // Preserve qualificadores que mudam o diagnóstico, como “com” e “sem”.
  const significant = parts.filter((part) => !CONNECTORS.has(part));
  return significant.length ? significant : parts;
}

/** Termos relacionados nas árvores restritas a uma parte do catálogo. */
export function relatedSearchAliases(index: CatalogIndex, variableId: string): string[] {
  return [...index.topics.values()].flatMap(({ phrases, variables }) => variables.has(variableId) ? phrases.map((phrase) => phrase.join(' ')) : []);
}

/** As duas buscas do coletor usam a mesma ordem: texto, aproximações e assuntos relacionados. */
const searchPools = new WeakMap<CatalogIndex, VariableDefinition[]>();
const WHO_GENERIC_TERMS = new Set(['oms', 'who', 'mortality', 'database', 'cid', '10', 'mortalidade', 'obito', 'obitos', 'internacional', 'doenca', 'doencas', 'causa', 'causas', 'basica', 'nacional', 'nacionais']);

export function searchVariables(index: CatalogIndex, query: string): VariableDefinition[] {
  const terms = searchTerms(query);
  if (!terms.length) return query.trim() ? [] : index.catalog.variaveis;
  let pool = searchPools.get(index);
  if (!pool) {
    const curated = new Set(index.catalog.variaveis.map(({ id }) => id));
    pool = [...index.catalog.variaveis, ...index.whoMortality.map(({ variable }) => variable).filter(({ id }) => !curated.has(id))];
    searchPools.set(index, pool);
  }
  // Consultas genéricas continuam no catálogo principal. O seletor da OMS permite navegar por toda a CID-10.
  const corpus = terms.some((term) => term.length >= 3 && !WHO_GENERIC_TERMS.has(term)) ? pool : index.catalog.variaveis;
  const dictionary = nearbyIndexFor(corpus, (source) => source.map((variable) => ({
    id: variable.id,
    label: searchParts(variable.rotulo_pt).join(' '),
    aliases: searchParts(searchableText(variable, index.sourceById.get(variable.fonte), index.itemsByVariable.get(variable.id))),
  })));
  const memo = new Map<string, Map<string, number>>();
  const matches = terms.map((term) => {
    if (!/^[a-z]{4,}$/.test(term)) return new Map<string, number>();
    const words = matchTaxonomyWord(dictionary, term, memo);
    const best = Math.min(...words.values());
    return new Map([...words].filter(([, cost]) => cost <= best + 2));
  });

  const relatedByPosition = terms.map(() => new Set<string>());
  for (const { phrases, variables } of index.topics.values()) {
    for (const phrase of phrases) {
      for (let start = 0; start <= terms.length - phrase.length; start += 1) {
        if (!phrase.every((word, i) => terms[start + i] === word || matches[start + i]?.has(word))) continue;
        for (let i = start; i < start + phrase.length; i += 1) {
          for (const id of variables) relatedByPosition[i]!.add(id);
        }
      }
    }
  }

  const ranked: Array<{ variable: VariableDefinition; score: number }> = [];
  for (let position = 0; position < corpus.length; position += 1) {
    const variable = corpus[position]!;
    const expandedWho = position >= index.catalog.variaveis.length;
    const words = dictionary.forms[position]!;
    const name = words[0]!.split(' ');
    const scores = terms.map((term, i) => {
      if (name.includes(term)) return 0;
      if (words.includes(term)) return 1;
      if (words.some((word) => word.includes(term))) return 2;
      const approximations = matches[i]!;
      const fuzzy = Math.min(...words.map((word) => approximations.get(word) ?? Infinity));
      if (Number.isFinite(fuzzy) && (!expandedWho || fuzzy <= 6)) return 3 + fuzzy / 20;
      return relatedByPosition[i]!.has(variable.id) ? 5 : Infinity;
    });
    if (scores.every(Number.isFinite)) ranked.push({ variable, score: scores.reduce((a, b) => a + b, 0) });
  }
  return ranked.sort((a, b) => a.score - b.score).map(({ variable }) => variable);
}
