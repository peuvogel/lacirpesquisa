/**
 * Saída e estratificação, dentro do "Formato da saída" do passo 1 (era o passo 4): taxas epidemiológicas, estratos,
 * colunas calculadas, taxa por, denominador, defasagens e média móvel. As faixas etárias têm um editor próprio
 * (AgeBandsEditor): no microdado ele fica no grupo de campos do registro (Internação, Óbito…); no agregado, junto do
 * estrato Faixa etária. Explicações só no hover.
 */
import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SelectMenu } from '@/components/ui/select-menu';
import { FILTER_CHIP_ACTIVE, FILTER_CHIP_BASE, FILTER_CHIP_IDLE } from '@/components/ui/topicTree/filters/filterChrome';
import { PERSON_YEARS_COLUMN, type EpidemiologicalRateOption } from '../epidemiologicalRates';
import type { HintText } from '../hints';
import { DERIVATION_IDS } from '../territoryVariables';
import type { CollectionRecipe, StratumId } from '../types';
import { Hint, HintLabel } from './Hint';

const inputClass = 'h-9 w-full rounded-xl border border-white/[0.08] bg-black/40 px-3 text-[12.5px] text-white/90 outline-none focus-visible:border-white/30';
const labelClass = 'mb-1 block text-[11px] font-medium text-white/40';
const chip = (on: boolean) => cn(FILTER_CHIP_BASE, 'px-2.5 py-1 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', on ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE);

export const STRATA: Array<[StratumId, string]> = [['sexo', 'Sexo'], ['faixa_etaria', 'Faixa etária'], ['raca_cor', 'Raça/cor'], ['carater_internacao', 'Caráter'], ['ano', 'Ano'], ['mes', 'Mês'],
  ['cid3', 'CID (3)'], ['cid4', 'CID (4)'], ['procedimento', 'Procedimento'], ['natureza_juridica', 'Natureza jurídica'], ['uti', 'UTI'], ['desfecho', 'Desfecho']];

const parseList = (text: string) => text.split(/[,;\s]+/).map((t) => Number(t)).filter((n) => Number.isFinite(n) && n >= 0);

export const DERIVATIONS: Array<{ id: string; label: string; exposures?: boolean; hint: HintText }> = [
  { id: DERIVATION_IDS.taxa, label: 'Taxas por população', hint: { texto: 'Para cada contagem, uma coluna de taxa: contagem ÷ população × fator. Numerador e denominador ficam em colunas próprias.', exemplo: '12 internações ÷ 600 mil habitantes × 100 mil = 2,0.' } },
  { id: DERIVATION_IDS.lags, label: 'Defasagens (lags)', exposures: true, hint: { texto: 'Repete a exposição (clima, PM2,5, focos) em dias ou meses anteriores, buscando dados antes do início do período.', exemplo: 'lag 1 = valor do dia anterior.' } },
  { id: DERIVATION_IDS.mediaMovel, label: 'Média móvel', exposures: true, hint: { texto: 'Média dos últimos k dias ou meses da exposição, incluindo o atual.', exemplo: 'k = 7 → média da semana.' } },
];

/** Há o que escolher na saída (taxas, estratos, colunas calculadas ou defasagens)? */
export function saidaTemConteudo({ taxas, hasRecords, hasExposures, legacyRate }: { taxas: number; hasRecords: boolean; hasExposures: boolean; legacyRate: boolean }) {
  return taxas > 0 || hasRecords || hasExposures || legacyRate;
}

/* ───────────── faixas etárias ───────────── */

export const FAIXAS_PADRAO = [0, 15, 30, 45, 60, 75];
const PRESETS: Array<{ id: string; label: string; cortes: number[]; hint: string }> = [
  { id: 'padrao', label: 'Padrão', cortes: FAIXAS_PADRAO, hint: 'Faixas de 15 anos: 0-14, 15-29, 30-44, 45-59, 60-74 e 75+.' },
  { id: 'tabnet', label: 'TabNet (DATASUS)', cortes: [0, 1, 5, 10, 15, 20, 30, 40, 50, 60, 70, 80], hint: 'As faixas do TabNet: menor de 1 ano, 1-4, 5-9, 10-14, 15-19, depois de 10 em 10 até 80+.' },
  { id: 'quinquenal', label: 'De 5 em 5', cortes: Array.from({ length: 17 }, (_, i) => i * 5), hint: 'Faixas quinquenais até 80+ (padrão de pirâmides etárias e padronização por idade).' },
  { id: 'decenal', label: 'De 10 em 10', cortes: Array.from({ length: 9 }, (_, i) => i * 10), hint: 'Faixas de 10 anos: 0-9, 10-19… 80+.' },
  { id: 'ciclos', label: 'Ciclos de vida', cortes: [0, 10, 20, 60], hint: 'Criança (0-9), adolescente (10-19), adulto (20-59) e idoso (60+).' },
];

/** Mesmo rótulo do script (faixa_etaria em lacir_coleta.py): "0-14", "75+". */
export const bandLabels = (cortes: readonly number[]) => [...cortes].sort((a, b) => a - b)
  .map((c, i, all) => (i + 1 < all.length ? `${c}-${all[i + 1]! - 1}` : `${c}+`));

const normalizar = (cortes: readonly number[]) => [...new Set([0, ...cortes.map((n) => Math.round(n)).filter((n) => n > 0 && n < 120)])].sort((a, b) => a - b);

/**
 * Editor das faixas: modelos prontos, as faixas resultantes como etiquetas (× junta com a anterior) e "+" para cortar
 * numa idade. A primeira faixa sempre começa em 0.
 */
export function AgeBandsEditor({ cortes, onChange, titulo = 'Faixas etárias' }: { cortes: readonly number[]; onChange: (cortes: number[]) => void; titulo?: string }) {
  const id = useId();
  const atuais = normalizar(cortes.length ? cortes : FAIXAS_PADRAO);
  const preset = PRESETS.find((p) => p.cortes.join() === atuais.join())?.id;
  const [nova, setNova] = useState('');
  const faixas = bandLabels(atuais);
  const cortar = () => {
    const n = Number(nova);
    if (Number.isFinite(n) && n > 0 && n < 120) onChange(normalizar([...atuais, n]));
    setNova('');
  };
  return <div role="group" aria-labelledby={`${id}-t`} className="space-y-1.5" data-campo="faixas">
    <p id={`${id}-t`} className="text-[11px] font-medium text-white/40">{titulo}</p>
    <div role="radiogroup" aria-label="Modelos de faixas etárias" className="flex flex-wrap gap-1.5">
      {PRESETS.map((p) => <Hint key={p.id} text={{ texto: p.hint }}>
        <button type="button" role="radio" aria-checked={preset === p.id} onClick={() => onChange([...p.cortes])} className={chip(preset === p.id)}>{p.label}</button>
      </Hint>)}
    </div>
    <ul aria-label="Faixas etárias da coleta" className="flex flex-wrap items-center gap-1">
      {faixas.map((rotulo, i) => <li key={rotulo} className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.03] pl-2 pr-1 text-[11.5px] tabular-nums text-white/75">
        {rotulo}
        {i > 0 ? <button type="button" aria-label={`Juntar ${rotulo} com ${faixas[i - 1]}`} onClick={() => onChange(atuais.filter((c) => c !== atuais[i]))}
          className="grid size-4 place-items-center rounded text-white/35 outline-none hover:text-white focus-visible:ring-1 focus-visible:ring-white/40"><X aria-hidden className="size-3" /></button> : <span className="w-1" />}
      </li>)}
      <li className="inline-flex items-center">
        <Hint text={{ texto: 'Digite uma idade para começar uma faixa nela (ex.: 18 separa 15-17 de 18-29).' }}>
          <span className="inline-flex h-7 items-center rounded-lg border border-dashed border-white/[0.12] pl-2 pr-0.5">
            <input aria-label="Cortar numa idade" inputMode="numeric" value={nova} placeholder="idade" onChange={(e) => setNova(e.currentTarget.value.replace(/\D/g, '').slice(0, 3))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); cortar(); } }}
              className="w-10 bg-transparent text-[11.5px] tabular-nums text-white/85 outline-none placeholder:text-white/25" />
            <button type="button" aria-label="Acrescentar corte" disabled={!nova} onClick={cortar}
              className="grid size-5 place-items-center rounded text-white/45 outline-none hover:text-white disabled:opacity-30 focus-visible:ring-1 focus-visible:ring-white/40"><Plus aria-hidden className="size-3.5" /></button>
          </span>
        </Hint>
      </li>
    </ul>
  </div>;
}

/* ───────────── saída e estratificação ───────────── */

export interface OutputOptionsProps {
  modo: 'agregado' | 'microdado';
  saida: CollectionRecipe['saida'];
  onSaidaChange: (s: CollectionRecipe['saida']) => void;
  taxasDisponiveis: EpidemiologicalRateOption[];
  hasRecords: boolean;
  hasExposures: boolean;
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
}

export function OutputOptions({ modo, saida, onSaidaChange, taxasDisponiveis, hasRecords, hasExposures, selected, onSelectedChange }: OutputOptionsProps) {
  const id = useId();
  const marcadas = new Set(selected);
  const toggleVar = (vid: string) => onSelectedChange(marcadas.has(vid) ? selected.filter((x) => x !== vid) : [...selected, vid]);
  const setS = (patch: Partial<CollectionRecipe['saida']>) => onSaidaChange({ ...saida, ...patch });
  const toggleStratum = (s: StratumId) => setS({ estratos: saida.estratos.includes(s) ? saida.estratos.filter((x) => x !== s) : [...saida.estratos, s] });
  const legacyRate = marcadas.has(DERIVATION_IDS.taxa);
  const rates = saida.taxas_epidemiologicas ?? [];
  const usesPersonYears = taxasDisponiveis.some(({ columns }) => columns.some(({ denominador }) => denominador === PERSON_YEARS_COLUMN));
  const derivacoes = DERIVATIONS.filter((d) => (d.exposures ? hasExposures : legacyRate));
  const agregado = modo === 'agregado';
  if (!saidaTemConteudo({ taxas: taxasDisponiveis.length, hasRecords, hasExposures, legacyRate })) return null;
  return <div role="group" aria-label="Saída e estratificação" className="space-y-3 border-t border-white/[0.05] pt-3">
    {taxasDisponiveis.length > 0 && <div className="space-y-1.5" role="group" aria-labelledby={`${id}-taxas`}>
      <p id={`${id}-taxas`} className="text-[11px] font-medium text-white/40">Taxas epidemiológicas</p>
      <div className="flex flex-wrap gap-1.5">
        {taxasDisponiveis.map(({ id: key, label, description }) => <Hint key={key} text={{ texto: description }}>
          <button type="button" aria-pressed={rates.includes(key)} onClick={() => setS({ taxas_epidemiologicas: rates.includes(key) ? rates.filter((rate) => rate !== key) : [...rates, key] })}
            className={chip(rates.includes(key))}>{label}</button>
        </Hint>)}
      </div>
    </div>}
    {/* Estratos multiplicam as linhas do agregado; no microdado cada linha já é um registro (a faixa etária fica no grupo de campos). */}
    {hasRecords && agregado && <div className="space-y-1.5"><span className="text-[11px] font-medium text-white/40">Estratos</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estratos">
        {STRATA.map(([s, t]) => <Hint key={s} id={`estrato.${s}`}><button type="button" aria-pressed={saida.estratos.includes(s)} onClick={() => toggleStratum(s)} className={chip(saida.estratos.includes(s))}>{t}</button></Hint>)}
      </div>
      {saida.estratos.includes('faixa_etaria') && <AgeBandsEditor cortes={saida.faixas_etarias} onChange={(faixas_etarias) => setS({ faixas_etarias })} />}
    </div>}
    {derivacoes.length > 0 && <div className="space-y-1.5"><span className="text-[11px] font-medium text-white/40">Colunas calculadas</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Colunas calculadas">
        {derivacoes.map((d) => <Hint key={d.id} text={d.hint}>
          <button type="button" data-vid={d.id} aria-pressed={marcadas.has(d.id)} onClick={() => toggleVar(d.id)} className={chip(marcadas.has(d.id))}>{d.label}</button>
        </Hint>)}
      </div></div>}
    {(usesPersonYears || legacyRate) && <div className="grid gap-3 sm:grid-cols-3">
      <div><label htmlFor={`${id}-tx`} className={labelClass}><HintLabel id="taxa_por">Taxa por</HintLabel></label>
        <SelectMenu id={`${id}-tx`} value={saida.taxa_por} onChange={(e) => setS({ taxa_por: Number(e.currentTarget.value) })} className={inputClass}>
          {[1000, 10000, 100000].map((v) => <option key={v} value={v}>{v.toLocaleString('pt-BR')}</option>)}</SelectMenu></div>
      {legacyRate && <div className="sm:col-span-2"><label htmlFor={`${id}-dn`} className={labelClass}><HintLabel id="denominador">Denominador das taxas gerais</HintLabel></label>
        <SelectMenu id={`${id}-dn`} value={saida.denominador} onChange={(e) => setS({ denominador: e.currentTarget.value as CollectionRecipe['saida']['denominador'] })} className={inputClass}>
          <option value="pessoas_ano">Pessoas-ano (população × fração do ano)</option><option value="populacao">População do ano</option><option value="nascidos_vivos">Nascidos vivos</option>
        </SelectMenu></div>}
    </div>}
    {hasExposures && <div className="grid gap-3 sm:grid-cols-3">
      <div className="sm:col-span-2"><label htmlFor={`${id}-lg`} className={labelClass}><HintLabel id="lags">Defasagens (lags) das exposições</HintLabel></label>
        <input id={`${id}-lg`} defaultValue={saida.lags.join(', ')} placeholder="Ex.: 1, 2, 7" onBlur={(e) => setS({ lags: parseList(e.currentTarget.value).filter((n) => n > 0 && n <= 60) })} className={inputClass} /></div>
      <div><label htmlFor={`${id}-mm`} className={labelClass}><HintLabel id="media_movel">Média móvel (k)</HintLabel></label>
        <input id={`${id}-mm`} type="number" min={0} max={60} value={saida.media_movel} onChange={(e) => setS({ media_movel: Math.max(0, Number(e.currentTarget.value) || 0) })} className={inputClass} /></div>
    </div>}
  </div>;
}
