/**
 * Globo do "Mapa · Brasil" na Estatística: o mesmo globo do coletor de variáveis, só para ver (sem incluir nem
 * excluir). Estados e municípios presentes na base ficam em verde; o tooltip diz quantos registros e quais
 * variáveis existem naquele lugar. Uma UF identificada só pela coluna de UF aparece inteira.
 */
import { useEffect, useMemo, useState } from 'react';
import { TerritoryMap } from '@/features/variables/ui/TerritoryMap';
import { loadTerritoryModel, type ResolvedTerritory, type TerritoryModel } from '@/features/variables/territorySelection';
import type { MapVariableCoverage } from '@/features/variables/mapVariableCoverage';
import type { TerritoryVariableSummary } from './geoCoverage';

const SEM_CONTORNO: MapVariableCoverage = { total: 0, municipios: 0, ufs: 0, brasil: 0, capitais: 0, paises: 0, mundo: 0 };

export interface IdentifiedGeographyGlobeProps {
  /** UFs reconhecidas na base (siglas). */
  ufs: readonly string[];
  /** Municípios reconhecidos na base (código IBGE de 7 dígitos). */
  municipios7: readonly string[];
  byUf: ReadonlyMap<string, TerritoryVariableSummary>;
  byMuni: ReadonlyMap<string, TerritoryVariableSummary>;
}

function Resumo({ summary }: { summary?: TerritoryVariableSummary }) {
  if (!summary) return <span className="block text-[11px] text-white/50">Fora da base</span>;
  const nomes = summary.variables.slice(0, 4).map((v) => v.name);
  const resto = summary.variables.length - nomes.length;
  return <span className="block max-w-[260px] whitespace-normal text-[11px] text-white/65">
    {summary.rowCount.toLocaleString('pt-BR')} {summary.rowCount === 1 ? 'registro' : 'registros'}{summary.overallPeriod ? ` · ${summary.overallPeriod}` : ''}
    {nomes.length > 0 && <span className="block text-white/50">{nomes.join(', ')}{resto > 0 ? ` e mais ${resto}` : ''}</span>}
  </span>;
}

export function IdentifiedGeographyGlobe({ ufs, municipios7, byUf, byMuni }: IdentifiedGeographyGlobeProps) {
  const [model, setModel] = useState<TerritoryModel | null>(null);
  useEffect(() => {
    let vivo = true;
    void loadTerritoryModel().then((m) => { if (vivo) setModel(m); });
    return () => { vivo = false; };
  }, []);

  const resolved = useMemo<ResolvedTerritory | null>(() => {
    if (!model) return null;
    const munis = new Set(municipios7.map((c) => c.slice(0, 6)).filter((c) => model.municipios.has(c)));
    const comMunicipio = new Set([...munis].map((c) => model.municipios.get(c)!.uf));
    for (const [code, m] of model.municipios) if (ufs.includes(m.uf) && !comMunicipio.has(m.uf)) munis.add(code);
    const lista = [...munis];
    const pick = (key: 'uf' | 'regiao' | 'macro') => [...new Set(lista.map((c) => model.municipios.get(c)![key]))];
    return { municipios: lista, ufs: pick('uf'), regioes: pick('regiao'), macros: pick('macro'), macrorregioes: [], rotulo: '' };
  }, [model, ufs, municipios7]);

  if (!model || !resolved) {
    return <div className="grid h-[360px] place-items-center rounded-2xl border border-white/[0.06] bg-[#07070a] text-xs text-muted-foreground sm:h-[460px]">Carregando o globo…</div>;
  }
  return <TerritoryMap model={model} resolved={resolved} nivel="municipio" coverage={SEM_CONTORNO} readOnly selectedLabel="na base"
    label="Globo do Brasil com os estados e municípios da base"
    describe={(tipo, codigo) => tipo === 'uf' ? <Resumo summary={byUf.get(codigo)} />
      : tipo === 'mun' ? <Resumo summary={byMuni.get(model.municipios.get(codigo)?.cod7 ?? codigo)} /> : null} />;
}
