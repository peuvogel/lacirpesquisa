import { resolveBrazilianUf, ufHeaderEvidence } from '@/geo/brazilianUf';
import { resolveMunicipioCode } from '@/geo/municipioNames';
import { CONTINENTS, isWorldLocationColumn, resolveWorldLocation } from '@/geo/worldLocations';
import { describeCid, normalizeCidCode } from '@/features/tests/shared/cidDetection';
import { normalizeHeaderToken } from '@/shared/data-input/parseTabular';
import { axisCategories } from './directEditing';
import type { StatisticalFigure } from './statisticalFigures';

/** Display aliases never replace grouping keys, source records or exported codes. */
export function valueLabels(column: string, values: string[]): Map<string, string> {
  const labels = new Map<string, string>(); const header = normalizeHeaderToken(column);
  const sample = values.filter((value) => value.trim() && !/^(total|sem informa[cç][aã]o|na|n\/a)$/i.test(value)).slice(0, 160);
  if (!sample.length || /^(id|paciente|patient|cnes|cpf|cns)( |$)/.test(header)) return labels;
  const cid = /\b(cid|icd|diagnostico|diagnosis)\b|^diag ?princ?\b|^(cid|icd)10/.test(header)
    || sample.every((value) => !!normalizeCidCode(value)) && sample.some((value) => describeCid(value) !== normalizeCidCode(value));
  const uf = !!ufHeaderEvidence(column) || sample.every((value) => { const found = resolveBrazilianUf(value); return found.status === 'matched' && found.tag !== 'code'; });
  const municipality = /\b(municipio|municipios|codmun\d*|cod mun\d*|cidade)\b/.test(header);
  const world = !uf && isWorldLocationColumn(column, sample);
  for (const raw of new Set(values)) {
    if (cid) {
      const code = normalizeCidCode(raw); if (!code) continue;
      const label = describeCid(code); labels.set(raw, label === code ? raw : `${raw} · ${label}`);
    } else if (uf) {
      const found = resolveBrazilianUf(raw); if (found.status === 'matched') labels.set(raw, `${found.uf.name} (${found.uf.sigla})`);
    } else if (municipality) {
      const found = resolveMunicipioCode(raw); if (found) labels.set(raw, `${found.nome} (${found.ufSigla}) · ${raw}`);
    } else if (world) {
      const found = resolveWorldLocation(raw);
      if (found.kind === 'country') labels.set(raw, `${found.country.name} (${found.country.iso3})`);
      else if (found.kind === 'continent') labels.set(raw, CONTINENTS[found.continent] ?? raw);
      else if (found.kind === 'world') labels.set(raw, 'Mundo');
    }
  }
  return labels;
}
export function readableAxisTitle(raw: string): string {
  const token = normalizeHeaderToken(raw);
  if (/^(?:cid|icd)(?: ?10)?(?: principal| princ)?$|^(?:diag princ|diagnostico principal)$/.test(token)) return /principal|princ/.test(token) ? 'Diagnóstico principal (CID-10)' : 'Diagnóstico (CID-10)';
  if (ufHeaderEvidence(raw)) return /res|residencia/.test(token) ? 'Estado de residência (UF)' : /int|internacao/.test(token) ? 'Estado de internação (UF)' : 'Estado (UF)';
  if (/^(pais|country|iso2|iso3|iso a2|iso a3)$/.test(token)) return 'País';
  if (/^(codmun\d*|cod mun\d*|municipio|codigo municipio)$/.test(token)) return 'Município';
  return raw;
}
export const compactFigureLabel = (raw: string) => raw.length > 52 ? `${raw.slice(0, 49)}…` : raw;
export function figureDisplayLabels(figure: StatisticalFigure) {
  const categories = axisCategories(figure, figure.horizontal ? 'y' : 'x') ?? [];
  const x = valueLabels(figure.descriptiveSpec?.x ?? figure.xLabel, categories);
  const series = valueLabels(figure.descriptiveSpec?.group ?? figure.grupo, figure.series.map(({ name }) => name));
  return { categories: x, series, category: (raw: string | number) => x.get(String(raw)) ?? String(raw), seriesName: (raw: string) => series.get(raw) ?? raw };
}
