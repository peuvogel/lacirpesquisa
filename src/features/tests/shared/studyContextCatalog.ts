import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { profileUfColumn } from '@/geo/brazilianUf';
import { detectDatasetMunicipalities } from '@/geo/municipioNames';
import { CONTINENTS, findWorldLocationColumn, resolveWorldLocation, WORLD_COUNTRIES } from '@/geo/worldLocations';
import { getUfName, UF_LIST } from '@/routes/mapas/ufCodes';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';
import { parseTimeToken, type ParsedTimeToken } from '@/features/tests/advanced/components/geoCoverage';
import { detectTableCids } from './cidDetection';
import type { CidSelection } from './studyContext';

export type LocationCategory = 'detected' | 'popular' | 'brazil-uf' | 'country' | 'macro';

export interface LocationOption {
  id: string;
  label: string;
  meta: string;
  category: LocationCategory;
  isSummary?: boolean;
  popularRank?: number;
  normalized: string;
  exactTokens: readonly string[];
}

export interface LocationSection {
  id: string;
  title: string;
  options: LocationOption[];
}

export type PeriodCategory = 'detected' | 'popular-range' | 'year';

export interface PeriodOption {
  id: string;
  label: string;
  meta: string;
  category: PeriodCategory;
  normalized: string;
}

export interface PeriodSection {
  id: string;
  title: string;
  options: PeriodOption[];
}

export interface DetectedTableStudyContext {
  cids: CidSelection[];
  signature: string;
  groupsLabel?: string;
  locationOptions: LocationOption[];
  studyNote?: string;
  periodOptions: PeriodOption[];
  /** Preenchido quando a base veio do Coletor LACIR (fontes, procedimentos e granularidade). */
  variablesLabel?: string;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-–—/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// PT-BR display names for catalog entries stored in PT-PT or with duplicate labels.
const COUNTRY_PT_BR_NAME_OVERRIDES: Readonly<Record<string, string>> = {
  ARM: 'Armênia',
  CYM: 'Ilhas Cayman',
  CZE: 'República Tcheca',
  EST: 'Estônia',
  IRL: 'Irlanda',
  IRN: 'Irã',
  KEN: 'Quênia',
  LVA: 'Letônia',
  MCO: 'Mônaco',
  MDG: 'Madagascar',
  MKD: 'Macedônia do Norte',
  MUS: 'Maurício',
  NCL: 'Nova Caledônia',
  POL: 'Polônia',
  ROU: 'Romênia',
  SVN: 'Eslovênia',
  SXM: 'Sint Maarten',
  VNM: 'Vietnã',
  YEM: 'Iêmen',
};

const COUNTRY_EXTRA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  BRA: ['br', 'brazil', 'brasil'],
  USA: ['eua', 'us', 'usa', 'estados unidos da america'],
  GBR: ['uk', 'reino unido', 'inglaterra', 'gra bretanha'],
  NLD: ['holanda', 'paises baixos'],
  DEU: ['alemanha', 'germany'],
  CZE: ['republica tcheca', 'chequia', 'tchequia'],
  KOR: ['coreia do sul', 'south korea'],
  PRK: ['coreia do norte', 'north korea'],
  ARE: ['eau', 'emirados arabes'],
};

const POPULAR_UF_ORDER: readonly string[] = [
  'SP', 'RJ', 'MG', 'BA', 'RS', 'PR', 'PE', 'CE', 'DF', 'SC', 'GO', 'PA', 'MA', 'AM',
];

const POPULAR_COUNTRY_ISO3_ORDER: readonly string[] = [
  'BRA', 'USA', 'PRT', 'ARG', 'GBR', 'DEU', 'FRA', 'ESP', 'ITA', 'CAN',
  'JPN', 'CHN', 'AUS', 'MEX', 'CHL', 'COL', 'URY', 'PRY', 'PER', 'IND',
  'KOR', 'CHE', 'NLD', 'SWE', 'ZAF',
];

export function formatCountryDisplayName(iso3: string, fallbackName: string): string {
  return COUNTRY_PT_BR_NAME_OVERRIDES[iso3] ?? fallbackName;
}

const BRAZIL_SUMMARY_OPTIONS: readonly LocationOption[] = [
  {
    id: 'summary:brasil-27-ufs',
    label: 'Brasil (27 UFs)',
    meta: 'Território',
    category: 'popular',
    isSummary: true,
    popularRank: 2,
    normalized: normalizeSearch('Brasil 27 UFs todos os estados unidades da federacao br'),
    exactTokens: ['brasil (27 ufs)', '27 ufs'],
  },
];

const BRAZIL_MACRO_OPTIONS: readonly LocationOption[] = [
  { label: 'Região Sudeste', aliases: 'sudeste sp rj mg es', rank: 20 },
  { label: 'Região Nordeste', aliases: 'nordeste ba pe ce ma pb rn al se pi', rank: 21 },
  { label: 'Região Sul', aliases: 'sul rs pr sc', rank: 22 },
  { label: 'Região Norte', aliases: 'norte am pa ro ac rr ap to', rank: 23 },
  { label: 'Região Centro-Oeste', aliases: 'centro oeste df go mt ms', rank: 24 },
].map((entry) => ({
  id: `macro:${normalizeSearch(entry.label)}`,
  label: entry.label,
  meta: 'Macrorregião · Brasil',
  category: 'macro' as const,
  popularRank: entry.rank,
  normalized: normalizeSearch(`${entry.label} ${entry.aliases}`),
  exactTokens: [normalizeSearch(entry.label)],
}));

const WORLD_MACRO_OPTIONS: readonly LocationOption[] = [
  { id: 'world:mundo', label: 'Mundo', meta: 'Global', aliases: 'world global todos os paises', isSummary: true, rank: 60 },
  { id: 'continent:america-latina', label: 'América Latina', meta: 'Região', aliases: 'latam latin america america latina e caribe' },
  { id: 'continent:south-america', label: 'América do Sul', meta: 'Continente', aliases: 'south america america do sul' },
  { id: 'continent:north-america', label: 'América do Norte', meta: 'Continente', aliases: 'north america america do norte' },
  { id: 'continent:europe', label: 'Europa', meta: 'Continente', aliases: 'europe europa' },
  { id: 'continent:asia', label: 'Ásia', meta: 'Continente', aliases: 'asia' },
  { id: 'continent:africa', label: 'África', meta: 'Continente', aliases: 'africa' },
  { id: 'continent:oceania', label: 'Oceania', meta: 'Continente', aliases: 'oceania' },
].map((entry) => ({
  id: entry.id,
  label: entry.label,
  meta: entry.meta,
  category: 'macro' as const,
  isSummary: entry.isSummary,
  popularRank: entry.rank,
  normalized: normalizeSearch(`${entry.label} ${entry.aliases}`),
  exactTokens: [normalizeSearch(entry.label)],
}));

export const BRAZIL_UF_OPTIONS: readonly LocationOption[] = [...UF_LIST]
  .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  .map((uf) => {
    const popularIdx = POPULAR_UF_ORDER.indexOf(uf.sigla);
    return {
      id: `uf:${uf.sigla}`,
      label: uf.name,
      meta: `${uf.sigla} · Estado (Brasil)`,
      category: 'brazil-uf' as const,
      popularRank: popularIdx >= 0 ? 5 + popularIdx : undefined,
      normalized: normalizeSearch(`${uf.name} ${uf.sigla} ${uf.ibgeCode} estado uf brasil`),
      exactTokens: [normalizeSearch(uf.name), uf.sigla.toLowerCase(), uf.ibgeCode],
    };
  });

export const WORLD_COUNTRY_OPTIONS: readonly LocationOption[] = (() => {
  const seenIso3 = new Set<string>();
  const items: LocationOption[] = [];

  for (const country of WORLD_COUNTRIES) {
    if (!country.iso3 || seenIso3.has(country.iso3)) continue;
    seenIso3.add(country.iso3);
    const displayName = formatCountryDisplayName(country.iso3, country.name);
    const continentPt = CONTINENTS[country.continent] ?? 'País';
    const popularIdx = POPULAR_COUNTRY_ISO3_ORDER.indexOf(country.iso3);
    const extraAliases = COUNTRY_EXTRA_ALIASES[country.iso3] ?? [];
    const exactTokens = [
      normalizeSearch(displayName),
      normalizeSearch(country.name),
      country.iso2.toLowerCase(),
      country.iso3.toLowerCase(),
      ...extraAliases.map(normalizeSearch),
    ].filter(Boolean);

    items.push({
      id: `country:${country.iso3}`,
      label: displayName,
      meta: continentPt === 'País' ? 'País' : `País · ${continentPt}`,
      category: 'country',
      popularRank: popularIdx === 0 ? 1 : popularIdx > 0 ? 25 + popularIdx : undefined,
      normalized: normalizeSearch(
        [
          displayName,
          country.name,
          country.iso2,
          country.iso3,
          continentPt,
          ...country.aliases,
          ...extraAliases,
        ].join(' '),
      ),
      exactTokens,
    });
  }

  return items.sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
})();

const ALL_STATIC_LOCATION_OPTIONS: readonly LocationOption[] = [
  ...BRAZIL_SUMMARY_OPTIONS,
  ...BRAZIL_UF_OPTIONS,
  ...BRAZIL_MACRO_OPTIONS,
  ...WORLD_COUNTRY_OPTIONS,
  ...WORLD_MACRO_OPTIONS,
];

const POPULAR_LOCATION_OPTIONS: readonly LocationOption[] = ALL_STATIC_LOCATION_OPTIONS
  .filter((item) => item.popularRank !== undefined)
  .sort((a, b) => (a.popularRank ?? 999) - (b.popularRank ?? 999));

export function getLocationSections(
  query: string,
  detectedOptions: readonly LocationOption[] = [],
  limit = 48,
): LocationSection[] {
  const token = normalizeSearch(query);

  if (!token) {
    const sections: LocationSection[] = [];
    if (detectedOptions.length > 0) {
      sections.push({
        id: 'detected',
        title: 'Detectado na tabela',
        options: [...detectedOptions],
      });
    }
    sections.push(
      {
        id: 'popular',
        title: 'Mais usados',
        options: [...POPULAR_LOCATION_OPTIONS],
      },
      {
        id: 'brazil-ufs',
        title: `Estados do Brasil (${BRAZIL_UF_OPTIONS.length})`,
        options: [...BRAZIL_UF_OPTIONS],
      },
      {
        id: 'world-countries',
        title: `Países do mundo (${WORLD_COUNTRY_OPTIONS.length})`,
        options: [...WORLD_COUNTRY_OPTIONS],
      },
      {
        id: 'macros',
        title: 'Regiões e continentes',
        options: [...BRAZIL_MACRO_OPTIONS, ...WORLD_MACRO_OPTIONS],
      },
    );
    return sections;
  }

  const terms = token.split(' ').filter(Boolean);
  const scored: Array<{ option: LocationOption; score: number }> = [];
  const seenLabels = new Set<string>();

  const consider = (option: LocationOption, isDetected: boolean) => {
    const labelKey = normalizeSearch(option.label);
    if (seenLabels.has(labelKey)) return;
    if (!terms.every((t) => option.normalized.includes(t))) return;
    seenLabels.add(labelKey);

    let score = 0;
    if (option.exactTokens.includes(token)) score += 120;
    else if (labelKey.startsWith(token)) score += 80;
    else if (option.exactTokens.some((tok) => tok.startsWith(token))) score += 65;
    else score += 20;

    if (isDetected) score += 45;
    if (option.popularRank !== undefined) {
      score += Math.max(5, 40 - option.popularRank * 0.5);
    }
    if (option.category === 'brazil-uf') score += 6;
    if (option.category === 'country') score += 4;

    scored.push({ option, score });
  };

  for (const item of detectedOptions) consider(item, true);
  for (const item of ALL_STATIC_LOCATION_OPTIONS) consider(item, false);

  scored.sort((a, b) => b.score - a.score || a.option.label.localeCompare(b.option.label, 'pt-BR'));
  const results = scored.slice(0, limit).map((entry) => entry.option);
  if (results.length === 0) return [];
  return [{ id: 'search', title: 'Resultados', options: results }];
}

export function isSummaryLocationLabel(label: string): boolean {
  const normalized = normalizeSearch(label);
  if (!normalized) return false;
  if (/^brasil \(\d+ ufs?\)$/.test(normalized)) return true;
  if (/^municipios d[eo] /.test(normalized)) return true;
  if (/^\d+ paises$/.test(normalized)) return true;
  return BRAZIL_SUMMARY_OPTIONS.some((opt) => normalizeSearch(opt.label) === normalized)
    || normalized === 'mundo';
}

// ---------------------------------------------------------------------------
// Period / Year catalog
// ---------------------------------------------------------------------------

const CURRENT_YEAR = Math.max(2026, new Date().getFullYear());

const POPULAR_PERIOD_RANGES: readonly PeriodOption[] = [
  { label: '2020–2025', meta: 'Últimos 6 anos' },
  { label: '2015–2025', meta: 'Última década' },
  { label: '2010–2025', meta: 'Série longa (16 anos)' },
  { label: '2020–2024', meta: 'Período recente' },
  { label: '2015–2024', meta: '10 anos' },
  { label: '2010–2024', meta: '15 anos' },
  { label: '2019–2023', meta: '5 anos' },
  { label: '2010–2019', meta: 'Pré-pandemia' },
  { label: '2020–2022', meta: 'Pandemia COVID-19' },
  { label: '2000–2025', meta: 'Série histórica' },
  { label: `2021–${CURRENT_YEAR}`, meta: 'Recorte recente' },
  { label: `2010–${CURRENT_YEAR}`, meta: 'Até o ano atual' },
].map((entry) => ({
  id: `range:${entry.label}`,
  label: entry.label,
  meta: entry.meta,
  category: 'popular-range' as const,
  normalized: normalizeSearch(`${entry.label} ${entry.meta}`),
}));

export const YEAR_OPTIONS: readonly PeriodOption[] = Array.from(
  { length: CURRENT_YEAR - 1970 + 1 },
  (_, index) => {
    const year = String(CURRENT_YEAR - index);
    return {
      id: `year:${year}`,
      label: year,
      meta: 'Ano',
      category: 'year' as const,
      normalized: year,
    };
  },
);

export function getPeriodSections(
  query: string,
  detectedOptions: readonly PeriodOption[] = [],
  limit = 40,
): PeriodSection[] {
  const token = normalizeSearch(query);

  if (!token) {
    const sections: PeriodSection[] = [];
    if (detectedOptions.length > 0) {
      sections.push({
        id: 'detected-period',
        title: 'Detectado na tabela',
        options: [...detectedOptions],
      });
    }
    sections.push(
      {
        id: 'popular-periods',
        title: 'Períodos mais usados',
        options: [...POPULAR_PERIOD_RANGES],
      },
      {
        id: 'years',
        title: 'Anos',
        options: [...YEAR_OPTIONS],
      },
    );
    return sections;
  }

  const terms = token.split(' ').filter(Boolean);
  const seen = new Set<string>();
  const matches: PeriodOption[] = [];

  const consider = (item: PeriodOption) => {
    const key = normalizeSearch(item.label);
    if (seen.has(key)) return;
    if (!terms.every((t) => item.normalized.includes(t))) return;
    seen.add(key);
    matches.push(item);
  };

  for (const item of detectedOptions) consider(item);
  for (const item of POPULAR_PERIOD_RANGES) consider(item);
  for (const item of YEAR_OPTIONS) consider(item);

  if (matches.length === 0) return [];
  return [{ id: 'search-period', title: 'Períodos e anos', options: matches.slice(0, limit) }];
}

// ---------------------------------------------------------------------------
// Automatic detection from active dataset table (states, countries, years)
// ---------------------------------------------------------------------------

const MISSING_RE = /^(?:na|n\/a|nan|null|none|-|--|\.\.\.)$/i;
const TIME_HEADER_RE = /^(?:ano|year|compet|competencia|data|date|mes|month|periodo|period|trimestre|semestre|quarter|tempo|time)\b|(?:\b(?:ano|year|compet|data|periodo)\b)/;
const YEAR_ONLY_RE = /^(?:19|20|21)\d{2}$/;

function isMissingCell(raw: string | undefined): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  return !trimmed || MISSING_RE.test(trimmed);
}

function detectTableTimePeriod(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  datasetColumns?: readonly DatasetColumn[],
): { studyNote?: string; periodOptions: PeriodOption[] } {
  if (!headers.length || !rows.length) return { periodOptions: [] };

  const sampleLimit = Math.min(rows.length, 200);
  let bestIdx = -1;
  let bestScore = 0;

  for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
    const header = headers[colIdx] ?? '';
    const headerToken = normalizeHeaderToken(header);
    const headerMatches = TIME_HEADER_RE.test(headerToken);
    const isDateKind = datasetColumns?.[colIdx]?.kind === 'date';

    let nonEmpty = 0;
    let parsedCount = 0;
    let nonYearDateCount = 0;
    let reasonableYearCount = 0;

    for (let r = 0; r < sampleLimit; r += 1) {
      const cell = rows[r]?.[colIdx];
      if (isMissingCell(cell)) continue;
      nonEmpty += 1;
      const parsed = parseTimeToken(cell);
      if (parsed) {
        parsedCount += 1;
        if (!YEAR_ONLY_RE.test(cell!.trim())) {
          nonYearDateCount += 1;
        } else {
          const y = Number(cell!.trim());
          if (y >= 1950 && y <= CURRENT_YEAR + 5) reasonableYearCount += 1;
        }
      }
    }

    if (nonEmpty === 0) continue;
    const ratio = parsedCount / nonEmpty;
    if (ratio < 0.75) continue;

    // Require header or date-kind for plain 4-digit integers so counts like 1980 don't false-trigger.
    if (nonYearDateCount === 0 && !headerMatches && !isDateKind) continue;
    if (nonYearDateCount === 0 && reasonableYearCount / nonEmpty < 0.75) continue;

    let score = ratio * 10;
    if (isDateKind) score += 6;
    if (headerMatches) score += 5;
    if (/^(?:ano|year)$/.test(headerToken)) score += 3;
    if (nonYearDateCount > 0) score += 2;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = colIdx;
    }
  }

  if (bestIdx < 0) return { periodOptions: [] };

  const colName = headers[bestIdx]!;
  let minTime: ParsedTimeToken | undefined;
  let maxTime: ParsedTimeToken | undefined;
  const distinctYears = new Set<number>();

  for (const row of rows) {
    const parsed = parseTimeToken(row[bestIdx]);
    if (!parsed) continue;
    if (!minTime || parsed.sortKey < minTime.sortKey) minTime = parsed;
    if (!maxTime || parsed.sortKey > maxTime.sortKey) maxTime = parsed;
    const year = Math.floor(parsed.sortKey / 10000);
    if (year >= 1900 && year <= 2100) distinctYears.add(year);
  }

  if (!minTime || !maxTime) return { periodOptions: [] };

  const exactRange = minTime.label === maxTime.label
    ? minTime.label
    : `${minTime.label}–${maxTime.label}`;
  const sortedYears = [...distinctYears].sort((a, b) => a - b);
  const yearRange = sortedYears.length > 0
    ? (sortedYears[0] === sortedYears[sortedYears.length - 1]
      ? String(sortedYears[0])
      : `${sortedYears[0]}–${sortedYears[sortedYears.length - 1]}`)
    : exactRange;

  // Prefer the concise year range when spanning multiple years, and keep the
  // exact date/month range as an extra selectable option right below it.
  const primaryLabel = sortedYears.length ? yearRange : exactRange;
  const options: PeriodOption[] = [];
  const seen = new Set<string>();

  const pushDetected = (label: string, meta: string) => {
    const key = normalizeSearch(label);
    if (seen.has(key)) return;
    seen.add(key);
    options.push({
      id: `detected-period:${label}`,
      label,
      meta,
      category: 'detected',
      normalized: normalizeSearch(`${label} ${meta} ${colName}`),
    });
  };

  pushDetected(primaryLabel, `Da tabela · coluna ${colName}`);
  if (exactRange !== primaryLabel) {
    pushDetected(exactRange, `Recorte exato · ${colName}`);
  }
  if (yearRange !== primaryLabel && yearRange !== exactRange) {
    pushDetected(yearRange, `Anos na tabela · ${colName}`);
  }

  // The selector lists the actual years, including series longer than six years.
  if (sortedYears.length >= 2) {
    for (const year of [...sortedYears].reverse()) {
      pushDetected(String(year), `Ano na tabela · ${colName}`);
    }
  }

  return {
    studyNote: primaryLabel,
    periodOptions: options,
  };
}

function detectTableLocations(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  datasetColumns?: readonly DatasetColumn[],
): { groupsLabel?: string; locationOptions: LocationOption[] } {
  if (!headers.length || !rows.length) return { locationOptions: [] };

  // 1. Detect Brazilian UFs
  const ufSet = new Set<string>();
  for (let i = 0; i < headers.length; i += 1) {
    const geo = datasetColumns?.[i]?.geography ?? profileUfColumn(headers[i]!, rows, i);
    if (geo?.kind === 'uf') {
      for (const sigla of geo.states) ufSet.add(sigla);
    }
  }

  // Fallback to Brazilian municipalities when no explicit UF column exists
  let fromMunicipalities = false;
  if (ufSet.size === 0) {
    const colsForMuni: DatasetColumn[] = datasetColumns
      ? [...datasetColumns]
      : headers.map((name) => ({ name, kind: 'categorical', missing: null }));
    const muniCols = detectDatasetMunicipalities(colsForMuni, rows);
    if (muniCols.length > 0) {
      fromMunicipalities = true;
      for (const col of muniCols) {
        for (const muni of col.municipalities) {
          if (muni.ufSigla) ufSet.add(muni.ufSigla);
        }
      }
    }
  }

  // 2. Detect World Countries / Continents
  const colObjs = headers.map((name) => ({ name }));
  const worldColIdx = findWorldLocationColumn(colObjs, rows);
  const countryMap = new Map<string, string>(); // iso3 -> PT-BR display name
  const continentSet = new Set<string>();

  if (worldColIdx >= 0) {
    for (const row of rows) {
      const cell = row[worldColIdx];
      if (!cell || !cell.trim()) continue;
      const resolved = resolveWorldLocation(cell);
      if (resolved.kind === 'country') {
        countryMap.set(resolved.country.iso3, formatCountryDisplayName(resolved.country.iso3, resolved.country.name));
      } else if (resolved.kind === 'continent') {
        const pt = CONTINENTS[resolved.continent] ?? resolved.continent;
        continentSet.add(pt);
      }
    }
  }

  const detectedOptions: LocationOption[] = [];
  let groupsLabel: string | undefined;

  // Multi-country tables take precedence over UF if >= 2 countries exist;
  // otherwise Brazilian UFs (more granular than "Brasil") take precedence.
  const preferCountries = countryMap.size >= 2 || (ufSet.size === 0 && (countryMap.size > 0 || continentSet.size > 0));

  if (preferCountries) {
    const sortedCountries = [...countryMap.entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
    if (sortedCountries.length > 0) {
      if (sortedCountries.length === 1) {
        groupsLabel = sortedCountries[0]![1];
      } else if (sortedCountries.length <= 4) {
        groupsLabel = sortedCountries.map(([, name]) => name).join(', ');
      } else {
        groupsLabel = `${sortedCountries.length} países`;
      }

      if (sortedCountries.length > 1) {
        detectedOptions.push({
          id: 'detected:countries-summary',
          label: groupsLabel,
          meta: 'Todos os países da tabela',
          category: 'detected',
          isSummary: true,
          normalized: normalizeSearch(`${groupsLabel} paises tabela`),
          exactTokens: [normalizeSearch(groupsLabel)],
        });
      }

      for (const [iso3, name] of sortedCountries.slice(0, 30)) {
        detectedOptions.push({
          id: `detected:country:${iso3}`,
          label: name,
          meta: 'Na tabela · País',
          category: 'detected',
          normalized: normalizeSearch(`${name} ${iso3} pais tabela`),
          exactTokens: [normalizeSearch(name), iso3.toLowerCase()],
        });
      }
    } else if (continentSet.size > 0) {
      const continents = [...continentSet].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      groupsLabel = continents.join(', ');
      for (const name of continents) {
        detectedOptions.push({
          id: `detected:continent:${normalizeSearch(name)}`,
          label: name,
          meta: 'Na tabela · Continente',
          category: 'detected',
          normalized: normalizeSearch(`${name} continente tabela`),
          exactTokens: [normalizeSearch(name)],
        });
      }
    }
  } else if (ufSet.size > 0) {
    const sortedUfs = [...ufSet].sort((a, b) => getUfName(a).localeCompare(getUfName(b), 'pt-BR'));
    if (fromMunicipalities) {
      groupsLabel = sortedUfs.length === 1
        ? `Municípios de ${getUfName(sortedUfs[0]!)}`
        : `Municípios do Brasil (${sortedUfs.length} UFs)`;
      detectedOptions.push({
        id: 'detected:muni-summary',
        label: groupsLabel,
        meta: 'Da tabela',
        category: 'detected',
        isSummary: true,
        normalized: normalizeSearch(`${groupsLabel} municipios brasil tabela`),
        exactTokens: [normalizeSearch(groupsLabel)],
      });
    } else {
      if (sortedUfs.length === 1) {
        groupsLabel = getUfName(sortedUfs[0]!);
      } else if (sortedUfs.length <= 4) {
        groupsLabel = sortedUfs.map(getUfName).join(', ');
      } else {
        groupsLabel = `Brasil (${sortedUfs.length} UFs)`;
      }

      if (sortedUfs.length > 1) {
        detectedOptions.push({
          id: 'detected:ufs-summary',
          label: groupsLabel,
          meta: sortedUfs.length === 27 ? 'Todas as UFs na tabela' : 'UFs na tabela',
          category: 'detected',
          isSummary: true,
          normalized: normalizeSearch(`${groupsLabel} brasil ufs estados tabela`),
          exactTokens: [normalizeSearch(groupsLabel)],
        });
      }
    }

    for (const sigla of sortedUfs) {
      const name = getUfName(sigla);
      detectedOptions.push({
        id: `detected:uf:${sigla}`,
        label: name,
        meta: `${sigla} · Na tabela`,
        category: 'detected',
        normalized: normalizeSearch(`${name} ${sigla} uf estado tabela`),
        exactTokens: [normalizeSearch(name), sigla.toLowerCase()],
      });
    }
  }

  return { groupsLabel, locationOptions: detectedOptions };
}

function detectComparisonGroups(headers: readonly string[], rows: readonly (readonly string[])[]) {
  const option = (label: string, column: string, isSummary = false): LocationOption => ({
    id: `detected:group:${column}:${label}`, label, meta: `Na tabela · ${column}`, category: 'detected', isSummary,
    normalized: normalizeSearch(`${label} ${column}`), exactTokens: [normalizeSearch(label)],
  });
  for (let index = 0; index < headers.length; index++) {
    const header = normalizeHeaderToken(headers[index]);
    if (!/^(?:grupo|grupos|group|groups|sexo|sex|genero|gender|braco|arm|tratamento|treatment|categoria|category|regiao|region)(?: (?:de|do|da|comparacao|estudo|tratamento|exposicao))*$/.test(header)) continue;
    const values = new Set<string>(); let numericOnly = true;
    for (const row of rows) {
      const value = row[index]?.trim(); if (isMissingCell(value)) continue;
      values.add(value!); if (!Number.isFinite(Number(value!.replace(',', '.')))) numericOnly = false;
      if (values.size > 30) break;
    }
    if (values.size < 2 || values.size > 30 || numericOnly && values.size > 5) continue;
    const labels = [...values].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
    const groupsLabel = labels.length <= 4 ? labels.join(', ') : `${labels.length} grupos (${headers[index]})`;
    return { groupsLabel, locationOptions: [option(groupsLabel, headers[index], true), ...labels.map((label) => option(label, headers[index]))] };
  }
  // Wide tables explicitly naming the compared samples (Grupo A / Grupo B).
  const wide = headers.filter((header, index) => /^(?:grupo|group) \S/.test(normalizeHeaderToken(header))
    && rows.some((row) => !isMissingCell(row[index]))
    && rows.filter((row) => !isMissingCell(row[index])).every((row) => Number.isFinite(Number(row[index].replace(',', '.')))));
  if (wide.length >= 2 && wide.length <= 12) {
    const groupsLabel = wide.join(', ');
    return { groupsLabel, locationOptions: [option(groupsLabel, 'colunas comparadas', true), ...wide.map((label) => option(label, 'colunas comparadas'))] };
  }
  return { groupsLabel: undefined, locationOptions: [] as LocationOption[] };
}

/**
 * Inspects the active dataset table to automatically infer geographic scope
 * (Brazilian states/municipalities or world countries) and temporal range (years/dates).
 */
export function detectTableStudyContext({
  headers,
  rows,
  datasetColumns,
}: {
  headers: readonly string[];
  rows?: readonly (readonly string[])[];
  datasetColumns?: readonly DatasetColumn[];
}): DetectedTableStudyContext {
  const safeRows = rows ?? [];
  if (headers.length === 0 || safeRows.length === 0) {
    return {
      signature: '',
      cids: [],
      locationOptions: [],
      periodOptions: [],
    };
  }

  const geography = detectTableLocations(headers, safeRows, datasetColumns);
  const location = geography.groupsLabel ? geography : detectComparisonGroups(headers, safeRows);
  const period = detectTableTimePeriod(headers, safeRows, datasetColumns);
  const detectedCids = detectTableCids(headers, safeRows);

  const signature = [
    headers.join('|'),
    safeRows.length,
    location.groupsLabel ?? '',
    period.studyNote ?? '',
    detectedCids.signature,
  ].join('::');

  return {
    signature,
    cids: detectedCids.cids,
    groupsLabel: location.groupsLabel,
    locationOptions: location.locationOptions,
    studyNote: period.studyNote,
    periodOptions: period.periodOptions,
  };
}
