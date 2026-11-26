import type { FeatureCollection, MultiLineString } from 'geojson';
import { mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { loadMesoTopo, loadMuniTopo } from '@/geo/loadGeoAsset';
import { macrorregiaoDaUf, UF_CODIGO_IBGE, type TerritoryModel } from './territorySelection';
import type { OutputLevel } from './types';

type BoundaryCollection = FeatureCollection<MultiLineString>;
const siglaByCode = new Map(Object.entries(UF_CODIGO_IBGE).map(([uf, code]) => [code, uf]));
const cache = new WeakMap<TerritoryModel, Map<OutputLevel, Promise<BoundaryCollection>>>();

function boundaries(topology: Topology, groupOf: (code: string) => string, exterior = true): MultiLineString {
  const units = Object.values(topology.objects)[0] as GeometryCollection<{ codarea: string }>;
  return mesh(topology, units, (a, b) => {
    const ga = groupOf(String((a.properties as { codarea?: string } | undefined)?.codarea ?? ''));
    const gb = groupOf(String((b.properties as { codarea?: string } | undefined)?.codarea ?? ''));
    return a === b ? exterior && Boolean(ga) : ga !== gb;
  });
}

function collection(geometries: MultiLineString[]): BoundaryCollection {
  return { type: 'FeatureCollection', features: geometries.map((geometry) => ({ type: 'Feature', properties: {}, geometry })) };
}

const ufOf = (code: string) => siglaByCode.get(code.slice(0, 2)) ?? '';

async function nationalBoundaries(model: TerritoryModel, level: OutputLevel): Promise<BoundaryCollection> {
  const national = await loadMesoTopo();
  if (level === 'brasil') return collection([boundaries(national, () => 'Brasil')]);
  if (level === 'macrorregiao') return collection([boundaries(national, (code) => macrorregiaoDaUf(ufOf(code)))]);

  const states = boundaries(national, ufOf);
  if (level === 'uf') return collection([states]);
  const subdivisions = await Promise.all(model.ufs.map(async (uf) => {
    const topology = await loadMuniTopo(UF_CODIGO_IBGE[uf]!);
    return boundaries(topology, (code) => {
      const id = code.slice(0, 6);
      const municipality = model.municipios.get(id);
      if (level === 'regiao-saude') return municipality?.regiao ?? '';
      if (level === 'macro-saude') return municipality?.macro ?? '';
      return id;
    }, false);
  }));
  return collection([states, ...subdivisions]);
}

export async function loadTerritoryBoundaries(model: TerritoryModel, level: OutputLevel, selected: ReadonlySet<string>): Promise<BoundaryCollection> {
  if (level === 'brasil' && selected.size > 0 && selected.size < model.municipios.size) {
    const counts = new Map<string, { selected: number; total: number }>();
    for (const [code, { uf }] of model.municipios) {
      const count = counts.get(uf) ?? { selected: 0, total: 0 };
      count.total += 1;
      if (selected.has(code)) count.selected += 1;
      counts.set(uf, count);
    }
    const full = new Set(model.ufs.filter((uf) => counts.get(uf)?.selected === counts.get(uf)?.total));
    const partial = model.ufs.filter((uf) => !full.has(uf) && (counts.get(uf)?.selected ?? 0) > 0);
    const fullOutline = full.size ? [boundaries(await loadMesoTopo(), (code) => full.has(ufOf(code)) ? 'seleção' : '')] : [];
    const partialOutlines = await Promise.all(partial.map(async (uf) => {
      const topology = await loadMuniTopo(UF_CODIGO_IBGE[uf]!);
      return boundaries(topology, (code) => selected.has(code.slice(0, 6)) ? 'seleção' : '');
    }));
    return collection([...fullOutline, ...partialOutlines]);
  }

  const normal = level === 'registro' ? 'municipio' : level;
  const levels = cache.get(model) ?? new Map<OutputLevel, Promise<BoundaryCollection>>();
  cache.set(model, levels);
  let result = levels.get(normal);
  if (!result) {
    result = nationalBoundaries(model, normal).catch((error) => { levels.delete(normal); throw error; });
    levels.set(normal, result);
  }
  return result;
}
