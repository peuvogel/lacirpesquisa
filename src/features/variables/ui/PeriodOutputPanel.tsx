/**
 * Período (intervalo, granularidade, base do SIH, variáveis de calendário com os ajustes numa engrenagem discreta). A
 * saída (formato, estratos, taxas, colunas calculadas, lags, faixas etárias) fica no passo 1, no Formato da saída.
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, Info, Minus, OctagonAlert, Plus, Settings2 } from 'lucide-react';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { cn } from '@/lib/utils';
import { FILTER_CHIP_ACTIVE, FILTER_CHIP_BASE, FILTER_CHIP_IDLE, FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import type { RecipeAlert } from '../recipe';
import type { CollectionRecipe, OutputLevel, StratumId, VariableDefinition } from '../types';

import { SelectMenu } from '@/components/ui/select-menu';
import type { CatalogIndex } from '../catalog';
import { PERSON_YEARS_COLUMN, type EpidemiologicalRateOption } from '../epidemiologicalRates';
import type { HintKey, HintText } from '../hints';
import { espera, proximoQuadro, realcar, rolarAte, TEMPOS, useDepoisDasChegadas, useDonoDeChegada } from './chegada';
import { buildCalendarGroups, DERIVATION_IDS, isBinaryCalendarIndicator } from '../territoryVariables';
import { Hint, HintLabel } from './Hint';
import { HarmonicsChart, harmonicsHint } from './HarmonicsHint';
import { MonthInput, type DateAlert } from './MonthInput';
import { coverageVariables, dayCoverage, monthCoverage, outsidePeriod, periodDays, ultimoDia } from '../periodCoverage';
import { WHO_MORTALITY_FIRST_YEAR } from '../whoMortalityCatalog';
const inputClass = 'h-10 w-full rounded-xl border border-white/[0.08] bg-black/40 px-3 text-[13px] text-white/90 outline-none focus-visible:border-white/30';
const labelClass = 'mb-1 block text-[11px] font-medium text-white/45';

/** Opções em pílulas. `marca`: por um instante, uma opção em vermelho (a escolhida que impede algo) e outra em verde (a certa). */
function Segmented<T extends string>({ label, value, options, onChange, hint, marca }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void; hint?: (v: T) => HintKey; marca?: { erro: T; ok: T } | null }) {
  return <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
    {options.map(([v, text]) => {
      const tom = marca?.erro === v ? 'erro' : marca?.ok === v ? 'ok' : undefined;
      const button = <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} data-marca={tom}
        className={cn(FILTER_CHIP_BASE, value === v ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE, 'outline-none transition-[background-color,border-color,color] duration-300 focus-visible:ring-1 focus-visible:ring-white/40',
          tom === 'erro' && '!border-red-400/70 !bg-red-500/[0.16] !text-red-100', tom === 'ok' && '!border-emerald-400/70 !bg-emerald-400/[0.14] !text-emerald-50')}>{text}</button>;
      return hint ? <Hint key={v} id={hint(v)}>{button}</Hint> : button;
    })}
  </div>;
}

export function AlertList({ alerts }: { alerts: RecipeAlert[] }) {
  if (!alerts.length) return null;
  const icon = { erro: OctagonAlert, aviso: AlertTriangle, info: Info };
  const tone = { erro: 'border-red-400/30 bg-red-500/[0.07] text-red-100', aviso: 'border-amber-300/25 bg-amber-400/[0.06] text-amber-50', info: 'border-white/[0.08] bg-white/[0.025] text-white/70' };
  return <ul className="space-y-1.5" aria-label="Alertas da seleção">
    {alerts.map((alert, i) => { const Icon = icon[alert.nivel]; return <li key={i} role={alert.nivel === 'erro' ? 'alert' : undefined}
      className={cn('flex items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px] leading-snug', tone[alert.nivel])}>
      <Icon aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><span className="sr-only">{alert.nivel}: </span>{alert.texto}</span></li>; })}
  </ul>;
}

/** Mantido para quem importava daqui: agora mora em OutputOptions. */
export { saidaTemConteudo } from './OutputOptions';

export interface PeriodOutputPanelProps {
  periodo: CollectionRecipe['periodo'];
  onPeriodoChange: (p: CollectionRecipe['periodo']) => void;
  saida: CollectionRecipe['saida'];
  onSaidaChange: (s: CollectionRecipe['saida']) => void;
  calendario: CollectionRecipe['calendario'];
  onCalendarioChange: (c: CollectionRecipe['calendario']) => void;
  hasSih: boolean;
  hasWhoMortality?: boolean;
  hasRecords: boolean;
  hasExposures: boolean;
  hasCalendar: boolean;
  alerts: RecipeAlert[];
  /** Todas as variáveis da coleta (com dependências): pintam o calendário do período pela cobertura de cada mês. */
  variaveisColeta?: readonly VariableDefinition[];
  taxasDisponiveis: EpidemiologicalRateOption[];
  /** Calendário (passo 3) e colunas calculadas (Formato da saída, passo 1) entram na mesma seleção de variáveis. */
  index: CatalogIndex;
  selected: string[];
  onSelectedChange: (ids: string[]) => void;
}

/** Explicações mais simples onde a descrição do catálogo é técnica. */
const CALENDAR_HINTS: Record<string, HintText> = {
  cal_fim_de_semana: { texto: 'Marca com 1 os sábados e domingos e com 0 os outros dias. Use uma linha por dia ou a data do microdado.' },
  cal_feriado_nacional: { texto: 'Marca com 1 os feriados nacionais do calendário brasileiro e com 0 os outros dias. Use uma linha por dia ou a data do microdado.' },
  cal_janela_feriado: { texto: 'Inclui uma coluna separada para os dias próximos a feriados e datas festivas, de acordo com o ajuste abaixo.', exemplo: '1 dia inclui a véspera, a data festiva e o dia seguinte.' },
  cal_periodo_covid: { texto: 'Marca cada data como antes, durante ou depois da pandemia de COVID-19 (datas editáveis na engrenagem do canto).', exemplo: 'pandemia = mar/2020 a dez/2021.' },
  cal_periodo_zika: { texto: 'Marca cada data como antes, durante ou depois da epidemia de Zika (anos editáveis na engrenagem do canto).', exemplo: 'epidemia = 2015 a 2016.' },
};

export function PeriodOutputPanel({ periodo, onPeriodoChange, saida, onSaidaChange, calendario, onCalendarioChange, hasSih, hasWhoMortality, hasRecords, hasExposures, hasCalendar, alerts, taxasDisponiveis, index, selected, onSelectedChange, variaveisColeta }: PeriodOutputPanelProps) {
  const id = useId();
  const itensCobertura = useMemo(() => coverageVariables(variaveisColeta ?? []), [variaveisColeta]);
  // Granularidade Dia: o período e o calendário vão até o dia (dia_inicio e dia_fim na receita).
  const porDia = periodo.granularidade === 'dia';
  const [diaInicio, diaFim] = periodDays(periodo);
  const valorInicio = porDia ? diaInicio : periodo.inicio;
  const valorFim = porDia ? diaFim : periodo.fim;
  const cobertura = itensCobertura.length ? (chave: string) => (porDia ? dayCoverage(itensCobertura, chave) : monthCoverage(itensCobertura, chave)) : undefined;
  // Variáveis que não cobrem o período inteiro: borda especular amarela (só parte) ou vermelha (nenhum dado).
  const foraDoPeriodo = useMemo(() => outsidePeriod(itensCobertura, valorInicio, valorFim), [itensCobertura, valorInicio, valorFim]);
  const alertaPeriodo: DateAlert | null = foraDoPeriodo.some((f) => f.semDados) ? 'nenhuma' : foraDoPeriodo.length ? 'parcial' : null;
  const faixa = { inicio: valorInicio, fim: valorFim };
  const setInicio = (v: string) => (porDia ? setP({ inicio: v.slice(0, 7), dia_inicio: Number(v.slice(8)) === 1 ? undefined : Number(v.slice(8)) }) : setP({ inicio: v }));
  const setFim = (v: string) => {
    if (!porDia) { setP({ fim: v }); return; }
    const dia = Number(v.slice(8));
    setP({ fim: v.slice(0, 7), dia_fim: dia === ultimoDia(Number(v.slice(0, 4)), Number(v.slice(5, 7))) ? undefined : dia });
  };
  // Variável nova que não cobre o período: depois que a busca termina de mostrá-la, a página rola até o período e pisca.
  const periodoRef = useRef<HTMLDivElement>(null);
  const depoisDasChegadas = useDepoisDasChegadas();
  const varsAntes = useRef<Set<string> | null>(null);
  useEffect(() => {
    const agora = new Set(itensCobertura.map((i) => i.variavel.id));
    const antes = varsAntes.current;
    varsAntes.current = agora;
    if (!antes) return;
    const novaFora = foraDoPeriodo.find((f) => !antes.has(f.variavel.id));
    if (!novaFora) return;
    const classe = novaFora.semDados ? 'lacir-campo-erro' : 'lacir-campo-alerta';
    depoisDasChegadas(async () => {
      await rolarAte(periodoRef.current);
      realcar(periodoRef.current, classe, 2600);
    });
  }, [itensCobertura, foraDoPeriodo, depoisDasChegadas]);
  const calendarGroups = useMemo(() => buildCalendarGroups(index), [index]);
  const marcadas = new Set(selected);
  const toggleVar = (vid: string) => onSelectedChange(marcadas.has(vid) ? selected.filter((x) => x !== vid) : [...selected, vid]);
  const varChip = (on: boolean) => cn(FILTER_CHIP_BASE, 'px-3 py-1.5 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', on ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE);
  const setP = (patch: Partial<CollectionRecipe['periodo']>) => onPeriodoChange({ ...periodo, ...patch });
  const setS = (patch: Partial<CollectionRecipe['saida']>) => onSaidaChange({ ...saida, ...patch });
  const minMonth = hasWhoMortality ? `${WHO_MORTALITY_FIRST_YEAR}-01` : '1996-01';
  const reduce = useReducedMotion();
  // Fim de semana e feriado (0/1) pedem uma linha por dia no agregado: com Mês ou Ano, o clique não marca e as
  // pílulas de granularidade mostram o que falta (a escolhida em vermelho, Dia em verde) por um instante.
  const precisaDia = (vid: string) => isBinaryCalendarIndicator(vid) && calendario.indicadores_binarios !== false && saida.modo === 'agregado' && periodo.granularidade !== 'dia';
  const [bloqueio, setBloqueio] = useState<{ vid: string; n: number } | null>(null);
  const bloqueioTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(bloqueioTimer.current), []);
  useEffect(() => { if (periodo.granularidade === 'dia') setBloqueio(null); }, [periodo.granularidade]);
  const tentarMarcar = (vid: string) => {
    if (!marcadas.has(vid) && precisaDia(vid)) {
      window.clearTimeout(bloqueioTimer.current);
      setBloqueio({ vid, n: Date.now() });
      bloqueioTimer.current = window.setTimeout(() => setBloqueio(null), 2800);
      return;
    }
    toggleVar(vid);
  };
  // Chegada pela busca do topo: rola até o chip da variável (calendário ou coluna calculada), marca e realça.
  const painelRef = useRef<HTMLDivElement>(null);
  useDonoDeChegada(1, {
    cuida: (vid) => calendarGroups.some((g) => g.variables.some((v) => v.id === vid)),
    mostrar: async (vid, marcar) => {
      const chip = () => painelRef.current?.querySelector(`[data-vid="${CSS.escape(vid)}"]`);
      await rolarAte(chip());
      await espera(TEMPOS.abrir);
      // Fim de semana ou feriado (0/1) sem linha por dia: entra, e as pílulas de granularidade mostram o que falta.
      const faltaDia = precisaDia(vid);
      marcar();
      await proximoQuadro();
      realcar(chip());
      if (faltaDia) {
        window.clearTimeout(bloqueioTimer.current);
        setBloqueio({ vid, n: Date.now() });
        bloqueioTimer.current = window.setTimeout(() => setBloqueio(null), 2800);
      }
    },
  });
  return <div ref={painelRef} className="grid gap-4" style={{ fontFamily: FILTER_PANEL_FONT }}>
    <section aria-labelledby={`${id}-p`} className="space-y-4 rounded-[28px] border border-white/[0.06] bg-[#07070a] p-4 sm:p-5">
      <h2 id={`${id}-p`} className="text-[15px] font-semibold text-white">3. Período</h2>
      <div ref={periodoRef} data-campo="periodo" data-alerta={alertaPeriodo ?? undefined} className="space-y-2 rounded-2xl">
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor={`${id}-ini`} className={labelClass}>Início ({porDia ? 'dia' : 'mês'})</label>
            <MonthInput id={`${id}-ini`} modo={porDia ? 'dia' : 'mes'} min={porDia ? `${minMonth}-01` : minMonth} max={porDia ? '2026-12-31' : '2026-12'} value={valorInicio} onChange={setInicio}
              descreve={(m) => `Dados a partir de ${m}`} cobertura={cobertura} alerta={alertaPeriodo} faixa={faixa} especular /></div>
          <div><label htmlFor={`${id}-fim`} className={labelClass}>Fim ({porDia ? 'dia' : 'mês'})</label>
            <MonthInput id={`${id}-fim`} modo={porDia ? 'dia' : 'mes'} min={porDia ? `${minMonth}-01` : minMonth} max={porDia ? '2026-12-31' : '2026-12'} value={valorFim} onChange={setFim}
              descreve={(m) => `Dados até ${m}`} cobertura={cobertura} alerta={alertaPeriodo} faixa={faixa} especular /></div>
        </div>
        {foraDoPeriodo.length > 0 && <ul aria-label="Variáveis sem dados em parte do período" className="space-y-0.5 text-[11.5px] leading-snug">
          {foraDoPeriodo.map(({ variavel, motivo, semDados }) => <li key={variavel.id} className={cn('flex items-start gap-1.5', semDados ? 'text-red-200/90' : 'text-amber-200/90')}>
            <span aria-hidden className={cn('mt-[5px] size-1.5 shrink-0 rounded-full', semDados ? 'bg-red-400' : 'bg-amber-400')} />
            <span className="min-w-0">{variavel.rotulo_pt} <span className="opacity-70">· {semDados ? `sem dados neste período (${motivo})` : motivo}</span></span>
          </li>)}
        </ul>}
      </div>
      <div data-campo="granularidade" className="rounded-2xl"><span className={labelClass}>Granularidade de saída</span>
        <Segmented label="Granularidade de saída" value={periodo.granularidade}
          onChange={(granularidade) => setP({ granularidade, ...(granularidade !== 'dia' ? { dia_inicio: undefined, dia_fim: undefined } : {}) })} options={[['dia', 'Dia'], ['mes', 'Mês'], ['ano', 'Ano']]} hint={(v) => `grao.${v}`}
          marca={bloqueio ? { erro: periodo.granularidade, ok: 'dia' } : null} />
        <p role="status" aria-live="polite" className={cn('min-h-0 text-[11.5px] text-red-200/90 transition-opacity duration-300', bloqueio ? 'mt-1.5 opacity-100' : 'h-0 overflow-hidden opacity-0')}>
          {bloqueio ? `${index.byId.get(bloqueio.vid)?.rotulo_pt ?? 'Esta variável'} precisa de uma linha por dia: escolha Dia (ou use Microdado).` : ''}
        </p></div>
      {hasSih && <div className="space-y-2"><span className={labelClass}>SIH: período pela</span>
        <Segmented label="Base de período do SIH" value={periodo.base_sih} onChange={(base_sih) => setP({ base_sih })} options={[['competencia', 'Competência (mês do arquivo)'], ['data-internacao', 'Data da internação']]} hint={(v) => `sih.${v}`} />
        {periodo.base_sih === 'data-internacao' && <div className="max-w-[16rem]"><label htmlFor={`${id}-mg`} className={labelClass}>Competências extras lidas após o fim</label>
          <input id={`${id}-mg`} type="number" min={0} max={12} value={periodo.margem_competencias} onChange={(e) => setP({ margem_competencias: Math.max(0, Math.min(12, Number(e.currentTarget.value) || 0)) })} className={inputClass} /></div>}
      </div>}
      <div className="border-t border-white/[0.05] pt-3" role="group" aria-labelledby={`${id}-cal`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2.5">
            <p id={`${id}-cal`} className="text-[12.5px] font-medium text-white/80">Variáveis de calendário <span className="font-normal text-white/35">(opcional)</span></p>
            {calendarGroups.map((g) => <div key={g.id} className="space-y-1.5">
              <p className="text-[11px] font-medium text-white/40">{g.label}</p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={g.label}>
                {g.variables.map((v) => {
                  const ativa = marcadas.has(v.id);
                  const travada = !ativa && precisaDia(v.id);
                  const contagemLegada = ativa && isBinaryCalendarIndicator(v.id) && !calendario.indicadores_binarios &&
                    periodo.granularidade !== 'dia' && saida.modo === 'agregado';
                  const hint = contagemLegada
                    ? { texto: 'Esta receita anterior exporta o total de dias no mês ou ano. A granularidade Dia gera valores de 0 ou 1.' }
                    : v.id === 'cal_fim_de_semana' && calendario.sexta_fim_de_semana
                      ? { texto: 'Marca com 1 as sextas, os sábados e os domingos e com 0 os outros dias (ajuste na engrenagem do canto).' }
                      : travada ? { texto: `Precisa de uma linha por dia: escolha Dia na granularidade (ou use Microdado). ${CALENDAR_HINTS[v.id]?.texto ?? ''}`.trim() }
                        : CALENDAR_HINTS[v.id] ?? { texto: v.descricao_pt || v.rotulo_pt };
                  const button = <button key={travada && bloqueio?.vid === v.id ? bloqueio.n : 'b'} type="button" data-vid={v.id} aria-pressed={ativa} aria-disabled={travada || undefined} onClick={() => tentarMarcar(v.id)}
                    className={cn(varChip(ativa), travada && 'opacity-55', travada && bloqueio?.vid === v.id && 'lacir-tremer')}>
                    {contagemLegada ? v.rotulo_pt.replace(' (0/1)', ' (contagem de dias)') : v.rotulo_pt}
                  </button>;
                  if (v.id !== 'cal_harmonicos') return <Hint key={v.id} text={hint}>{button}</Hint>;
                  // Só o badge e, marcado, o − K + ao lado. A explicação é a dica (texto) ao passar o mouse.
                  const dica = travada ? hint : harmonicsHint(saida.harmonicos);
                  return <span key={v.id} className="inline-flex flex-wrap items-center gap-2">
                    <Hint text={dica}>{button}</Hint>
                    {ativa && <Hint text={dica}><span className="inline-flex">
                      <Stepper label="Harmônicos sazonais (K)" prefixo="K = " value={saida.harmonicos} min={1} max={6} onChange={(harmonicos) => setS({ harmonicos })} />
                    </span></Hint>}
                  </span>;
                })}
              </div>
              {/* Harmônicos marcados: só o gráfico, logo abaixo do badge (o K vem do − K + ao lado dele). */}
              {g.variables.some((v) => v.id === 'cal_harmonicos') && <AnimatePresence initial={false}>
                {marcadas.has('cal_harmonicos') && <motion.div key="harmonicos" role="group" aria-label="Gráfico dos harmônicos sazonais"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }} transition={{ duration: reduce ? 0.14 : 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="w-full max-w-[260px]">
                  <Hint text={harmonicsHint(saida.harmonicos)}><div tabIndex={0} className="rounded-lg pt-1 outline-none focus-visible:ring-1 focus-visible:ring-white/30">
                    <HarmonicsChart k={saida.harmonicos} />
                  </div></Hint>
                </motion.div>}
              </AnimatePresence>}
            </div>)}
          </div>
        </div>
      </div>
      <AlertList alerts={alerts} />
      <div className="flex justify-end">
        <CalendarSettings calendario={calendario} onCalendarioChange={onCalendarioChange} harmonicos={saida.harmonicos} onHarmonicosChange={(harmonicos) => setS({ harmonicos })}
          janelaAtiva={marcadas.has('cal_janela_feriado')} onToggleJanela={index.byId.has('cal_janela_feriado') ? () => toggleVar('cal_janela_feriado') : undefined} destacar={hasCalendar} />
      </div>
    </section>
  </div>;
}

/** Passo de número (− n +), mais claro que um campo numérico solto. */
function Stepper({ label, value, min, max, onChange, suffix, prefixo }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; suffix?: string; prefixo?: string }) {
  const btn = 'flex size-7 items-center justify-center rounded-lg bg-white/[0.06] text-white/70 outline-none hover:bg-white/[0.12] hover:text-white focus-visible:ring-1 focus-visible:ring-white/40 disabled:opacity-30';
  return <div className="flex items-center gap-1.5" role="group" aria-label={label}>
    <button type="button" aria-label={`Diminuir ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} className={btn}><Minus aria-hidden className="size-3.5" /></button>
    <span className="min-w-[3.5rem] text-center text-[13px] tabular-nums text-white" aria-live="polite">{prefixo && <span className="text-white/45">{prefixo}</span>}{value}{suffix}</span>
    <button type="button" aria-label={`Aumentar ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} className={btn}><Plus aria-hidden className="size-3.5" /></button>
  </div>;
}

/** Ajustes do calendário: engrenagem discreta no canto do passo 3 que abre um painel curto. */
function CalendarSettings({ calendario, onCalendarioChange, harmonicos, onHarmonicosChange, janelaAtiva, onToggleJanela, destacar }: {
  calendario: CollectionRecipe['calendario']; onCalendarioChange: (c: CollectionRecipe['calendario']) => void;
  harmonicos: number; onHarmonicosChange: (k: number) => void; janelaAtiva: boolean; onToggleJanela?: () => void; destacar: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const set = (patch: Partial<CollectionRecipe['calendario']>) => onCalendarioChange({ ...calendario, ...patch });
  const secao = 'space-y-2 border-t border-white/[0.06] pt-3 first:border-t-0 first:pt-0';
  const titulo = 'text-[12px] font-medium text-white/80';
  const nota = 'text-[11px] leading-snug text-white/40';
  return <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel="Ajustes do calendário" contentClassName="w-[min(380px,calc(100vw-1.5rem))]"
    trigger={<button type="button" aria-label="Ajustes do calendário" title="Ajustes do calendário" aria-expanded={open}
      className={cn('flex size-8 items-center justify-center rounded-xl outline-none transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:ring-1 focus-visible:ring-white/40',
        destacar ? 'text-white/55' : 'text-white/30')}>
      <Settings2 aria-hidden className="size-4" />
    </button>}>
    <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0a0a0e]/95 p-4 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl" style={{ fontFamily: FILTER_PANEL_FONT }}>
      <p className="text-[13px] font-semibold text-white">Ajustes do calendário</p>
      <div className={secao}>
        <p className={titulo}>Fim de semana</p>
        <div role="radiogroup" aria-label="Dias de fim de semana" className="flex flex-wrap gap-1.5">
          {([[false, 'Sábado e domingo'], [true, 'Sexta, sábado e domingo']] as const).map(([v, label]) =>
            <button key={label} type="button" role="radio" aria-checked={Boolean(calendario.sexta_fim_de_semana) === v} onClick={() => set({ sexta_fim_de_semana: v })}
              className={cn(FILTER_CHIP_BASE, 'px-2.5 py-1 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', Boolean(calendario.sexta_fim_de_semana) === v ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE)}>{label}</button>)}
        </div>
        <p className={nota}>Vale para a coluna Fim de semana e para o fim de semana da internação (SIH).</p>
      </div>
      <div className={secao}>
        <p className={titulo}>Janela de feriado</p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Stepper label="Dias antes e depois do feriado" value={calendario.janela_feriados} min={0} max={7} suffix=" dia(s)" onChange={(janela_feriados) => set({ janela_feriados })} />
          {onToggleJanela && <button type="button" aria-pressed={janelaAtiva} onClick={onToggleJanela}
            className={cn(FILTER_CHIP_BASE, 'px-2.5 py-1 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', janelaAtiva ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE)}>Incluir coluna</button>}
        </div>
        <p className={nota}>1 dia marca a véspera, o feriado e o dia seguinte.</p>
      </div>
      <div className={secao}>
        <p className={titulo}>COVID-19</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="block"><span className={labelClass}>Pandemia desde</span>
            <MonthInput ariaLabel="Pandemia desde" value={calendario.covid.pandemia_inicio} onChange={(v) => set({ covid: { ...calendario.covid, pandemia_inicio: v } })} descreve={(m) => `Pandemia a partir de ${m}`} /></label>
          <label className="block"><span className={labelClass}>Pós-pandemia desde</span>
            <MonthInput ariaLabel="Pós-pandemia desde" value={calendario.covid.pos_inicio} onChange={(v) => set({ covid: { ...calendario.covid, pos_inicio: v } })} descreve={(m) => `Pós-pandemia a partir de ${m}`} /></label>
        </div>
      </div>
      <div className={secao}>
        <p className={titulo}>Zika</p>
        <div className="grid grid-cols-2 gap-2">
          <div><span className={labelClass}>Epidemia desde</span><Stepper label="Ano inicial da epidemia de Zika" value={calendario.zika.epidemia_inicio} min={2010} max={2026} onChange={(v) => set({ zika: { ...calendario.zika, epidemia_inicio: v } })} /></div>
          <div><span className={labelClass}>Pós-Zika desde</span><Stepper label="Ano inicial do pós-Zika" value={calendario.zika.pos_inicio} min={2010} max={2026} onChange={(v) => set({ zika: { ...calendario.zika, pos_inicio: v } })} /></div>
        </div>
      </div>
      <div className={secao}>
        <Hint text={harmonicsHint(harmonicos)}><p id={`${id}-k`} tabIndex={0} className={cn(titulo, 'w-fit cursor-help underline decoration-white/20 decoration-dotted underline-offset-[3px] outline-none')}>Harmônicos sazonais (K)</p></Hint>
        <Stepper label="Número de harmônicos K" value={harmonicos} min={1} max={6} onChange={onHarmonicosChange} />
      </div>
    </div>
  </AnchoredFilterPopover>;
}
