/**
 * Campo de data do coletor: mês (AAAA-MM) ou, com `modo="dia"`, dia (AAAA-MM-DD). Aceita o jeito que a pessoa escrever
 * ("2024-1", "1/2024", "jan 2024"; "15/1/2024", "20240115") e corrige o formato; setas para cima e para baixo andam um
 * mês (ou um dia); fora do intervalo, encosta no limite. O hover diz o que a data significa. O botão de calendário abre
 * os 12 meses do ano (ou os dias do mês); com `cobertura`, cada mês ou dia fica verde (todas as variáveis da coleta têm
 * dados), amarelo (só parte) ou apagado (nenhuma), e o hover lista as variáveis, com as que faltam em amarelo.
 * `alerta` acende a borda especular do campo em amarelo (parte do período sem dados) ou vermelho (variável sem nenhum dado).
 */
import { useEffect, useId, useState, type KeyboardEvent, type ReactElement } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Tooltip } from 'radix-ui';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import { useSpecularPointer } from '@/components/ui/topicTree/filters/useSpecularPointer';
import '@/components/ui/topicTree/filters/filterChip.css';
import { cn } from '@/lib/utils';
import { Hint } from './Hint';
import { ultimoDia, type MonthCoverage } from '../periodCoverage';

export const MESES_EXTENSO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DIAS_SEMANA = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dois = (n: number) => String(n).padStart(2, '0');

/** "2024-1", "2024/01", "1/2024", "202401", "jan 2024", "janeiro de 2024" → "2024-01" (null se não der para entender). */
export function normalizeMonth(texto: string): string | null {
  const t = semAcento(texto).trim().replace(/\s+de\s+/g, ' ');
  let ano: number | undefined; let mes: number | undefined;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d{4})\s*[-/.\s]\s*(\d{1,2})$/))) { ano = Number(m[1]); mes = Number(m[2]); }
  else if ((m = t.match(/^(\d{1,2})\s*[-/.\s]\s*(\d{4})$/))) { mes = Number(m[1]); ano = Number(m[2]); }
  else if ((m = t.match(/^(\d{4})(\d{2})$/))) { ano = Number(m[1]); mes = Number(m[2]); }
  else if ((m = t.match(/^([a-z]{3,})\.?\s*[-/\s]?\s*(\d{4})$/))) {
    const i = MESES_CURTOS.findIndex((curto, k) => m![1]!.startsWith(curto) && semAcento(MESES_EXTENSO[k]!).startsWith(m![1]!));
    if (i >= 0) { mes = i + 1; ano = Number(m[2]); }
  }
  if (!ano || !mes || mes < 1 || mes > 12 || ano < 1900 || ano > 2100) return null;
  return `${ano}-${dois(mes)}`;
}

/** "2024-01-15", "15/01/2024", "15/1/2024", "20240115", "15 jan 2024" → "2024-01-15" (null se não for um dia válido). */
export function normalizeDay(texto: string): string | null {
  const t = semAcento(texto).trim().replace(/\s+de\s+/g, ' ');
  let ano: number | undefined; let mes: number | undefined; let dia: number | undefined;
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})$/))) { ano = Number(m[1]); mes = Number(m[2]); dia = Number(m[3]); }
  else if ((m = t.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})$/))) { dia = Number(m[1]); mes = Number(m[2]); ano = Number(m[3]); }
  else if ((m = t.match(/^(\d{4})(\d{2})(\d{2})$/))) { ano = Number(m[1]); mes = Number(m[2]); dia = Number(m[3]); }
  else if ((m = t.match(/^(\d{1,2})\s+([a-z]{3,})\.?\s+(\d{4})$/))) {
    const i = MESES_CURTOS.findIndex((curto, k) => m![2]!.startsWith(curto) && semAcento(MESES_EXTENSO[k]!).startsWith(m![2]!));
    if (i >= 0) { dia = Number(m[1]); mes = i + 1; ano = Number(m[3]); }
  }
  if (!ano || !mes || !dia || mes < 1 || mes > 12 || ano < 1900 || ano > 2100 || dia < 1 || dia > ultimoDia(ano, mes)) return null;
  return `${ano}-${dois(mes)}-${dois(dia)}`;
}

/** "2024-01" → "janeiro de 2024". */
export const monthLabel = (value: string) => {
  const [a, m] = value.split('-').map(Number);
  return a && m ? `${MESES_EXTENSO[m - 1]} de ${a}` : value;
};

/** "2024-01-15" → "15 de janeiro de 2024". */
export const dayLabel = (value: string) => {
  const [a, m, d] = value.split('-').map(Number);
  return a && m && d ? `${d} de ${MESES_EXTENSO[m - 1]} de ${a}` : value;
};

const addMonths = (value: string, n: number) => {
  const [a, m] = value.split('-').map(Number) as [number, number];
  const k = a * 12 + (m - 1) + n;
  return `${Math.floor(k / 12)}-${dois((k % 12) + 1)}`;
};
const addDays = (value: string, n: number) => {
  const [a, m, d] = value.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
};
const clamp = (value: string, min?: string, max?: string) => (min && value < min ? min : max && value > max ? max : value);

export type DateAlert = 'parcial' | 'nenhuma';
const COR_ALERTA: Record<DateAlert, string> = { parcial: 'rgba(251, 191, 36, 0.95)', nenhuma: 'rgba(248, 113, 113, 0.95)' };

export interface MonthInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  /** Texto do hover a partir da data por extenso ("Dados a partir de janeiro de 2024"). */
  descreve: (dataPorExtenso: string) => string;
  /** Nome acessível (quando não há label visível). */
  ariaLabel?: string;
  className?: string;
  /** Mais baixo, para caber nos cartões dos grupos de comparação. */
  compacto?: boolean;
  /** "dia": o valor é AAAA-MM-DD e o calendário mostra os dias do mês. */
  modo?: 'mes' | 'dia';
  /** Dados de cada mês (ou dia) para as variáveis da coleta (só no período da coleta); sem ela, o calendário fica neutro. */
  cobertura?: (chave: string) => MonthCoverage | null;
  /** Borda especular amarela (parte do período sem dados) ou vermelha (variável sem nenhum dado no período). */
  alerta?: DateAlert | null;
  /** Período escolhido (mesmo formato do valor): fica em destaque no calendário, e o ano dele acende no topo. */
  faixa?: { inicio: string; fim: string };
  /** Borda especular sempre acesa: branca quando está tudo certo, na cor do `alerta` quando há problema. */
  especular?: boolean;
}

const COR_CELULA: Record<MonthCoverage['status'], string> = {
  todas: 'bg-emerald-400/[0.16] text-emerald-100 hover:bg-emerald-400/[0.28]',
  parcial: 'bg-amber-400/[0.16] text-amber-100 hover:bg-amber-400/[0.28]',
  nenhuma: 'text-white/30 hover:bg-white/[0.05] hover:text-white/60',
};
const ANEL_CELULA: Record<MonthCoverage['status'], string> = { todas: 'ring-2 ring-emerald-400/80', parcial: 'ring-2 ring-amber-400/80', nenhuma: '' };

/** Dica do mês (ou dia) no calendário: todas as variáveis da coleta, as que faltam em amarelo. */
function DicaDaData({ rotulo, cobertura, children }: { rotulo: string; cobertura: MonthCoverage; children: ReactElement }) {
  const total = cobertura.disponiveis.length + cobertura.faltando.length;
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Content data-anchored-popover="" side="right" sideOffset={8} collisionPadding={12} style={{ fontFamily: FILTER_PANEL_FONT }}
        className="pointer-events-none z-[320] w-[260px] rounded-lg border border-white/[0.08] bg-[#0a0a0e]/95 px-3 py-2 text-[11px] leading-relaxed text-white/65 shadow-[0_14px_36px_-16px_rgba(0,0,0,0.9)] backdrop-blur-md">
        <p className="font-medium text-white/90">{rotulo}</p>
        <p className="text-white/45">{cobertura.disponiveis.length} de {total} {total === 1 ? 'variável' : 'variáveis'} com dados</p>
        <ul className="mt-1.5 max-h-56 space-y-0.5 overflow-hidden" aria-label={`Variáveis em ${rotulo}`}>
          {/* Sem dados: o texto em vermelho; só a bolinha fica amarela (a mesma cor do mês "só parte"). */}
          {cobertura.faltando.map((v) => <li key={v.id} data-sem-dados="" className="flex items-start gap-1.5 text-red-300">
            <span aria-hidden className="mt-[5px] size-1.5 shrink-0 rounded-full bg-amber-400" />
            <span className="min-w-0">{v.rotulo_pt} <span className="text-red-300/70">· sem dados</span></span>
          </li>)}
          {cobertura.disponiveis.map((v) => <li key={v.id} className="flex items-start gap-1.5 text-white/60">
            <span aria-hidden className="mt-[5px] size-1.5 shrink-0 rounded-full bg-emerald-400" />
            <span className="min-w-0">{v.rotulo_pt}</span>
          </li>)}
        </ul>
      </Tooltip.Content>
    </Tooltip.Portal>
  </Tooltip.Root>;
}

const rotuloCobertura = (rotulo: string, c: MonthCoverage | null) => (c
  ? `${rotulo}: ${c.status === 'todas' ? 'todas as variáveis com dados' : c.status === 'parcial' ? `faltam ${c.faltando.map((v) => v.rotulo_pt).join(', ')}` : 'nenhuma variável com dados'}`
  : rotulo);

export function MonthInput({ id, value, onChange, min, max, descreve, ariaLabel, className, compacto = false, modo = 'mes', cobertura, alerta = null, faixa, especular = false }: MonthInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const porDia = modo === 'dia';
  const normalizar = porDia ? normalizeDay : normalizeMonth;
  const porExtenso = porDia ? dayLabel : monthLabel;
  const [texto, setTexto] = useState(value);
  const [invalido, setInvalido] = useState(false);
  const [aberto, setAberto] = useState(false);
  /** Mês mostrado no calendário (AAAA-MM): no modo mês só o ano importa. */
  const [grade, setGrade] = useState(() => value.slice(0, 7));
  const seguirPonteiro = useSpecularPointer<HTMLDivElement>();
  useEffect(() => { setTexto(value); setInvalido(false); }, [value]);
  useEffect(() => { if (aberto) setGrade(value.slice(0, 7)); }, [aberto, value]);

  /** Enquanto digita, só confere; ao sair do campo (ou Enter), corrige o formato, encosta no limite e grava. */
  const aplicar = (bruto: string, final: boolean) => {
    const data = normalizar(bruto);
    if (!final) { setInvalido(!data && bruto.trim().length >= 6); return; }
    setInvalido(false);
    if (!data) { setTexto(value); return; }
    const certo = clamp(data, min, max);
    setTexto(certo);
    if (certo !== value) onChange(certo);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const base = normalizar(texto) ?? value;
      const passo = e.key === 'ArrowUp' ? 1 : -1;
      onChange(clamp(porDia ? addDays(base, passo) : addMonths(base, passo), min, max));
    } else if (e.key === 'Enter') aplicar(texto, true);
  };
  const dica = descreve(porExtenso(normalizar(texto) ?? value));
  const anoGrade = Number(grade.slice(0, 4)) || new Date().getFullYear();
  const mesGrade = Number(grade.slice(5, 7)) || 1;
  const anoNaFaixa = Boolean(faixa && (porDia
    ? grade >= faixa.inicio.slice(0, 7) && grade <= faixa.fim.slice(0, 7)
    : String(anoGrade) >= faixa.inicio.slice(0, 4) && String(anoGrade) <= faixa.fim.slice(0, 4)));
  const minMes = min?.slice(0, 7);
  const maxMes = max?.slice(0, 7);
  const navBtn = 'grid size-7 place-items-center rounded-lg text-white/60 outline-none hover:text-white disabled:opacity-30 focus-visible:ring-1 focus-visible:ring-white/40';

  const naFaixa = (chave: string) => Boolean(faixa && chave >= faixa.inicio && chave <= faixa.fim);
  const ponta = (chave: string) => Boolean(faixa && (chave === faixa.inicio || chave === faixa.fim));
  const celula = (chave: string, rotulo: string, curto: string, fora: boolean) => {
    const c = fora ? null : cobertura?.(chave) ?? null;
    const dentro = naFaixa(chave);
    const botao = <button key={chave} type="button" disabled={fora} aria-pressed={chave === value} aria-label={rotuloCobertura(rotulo, c)}
      data-cobertura={c?.status} data-periodo={faixa ? (dentro ? 'dentro' : 'fora') : undefined} onClick={() => { onChange(chave); setAberto(false); }}
      className={cn('rounded-lg text-[12px] tabular-nums outline-none transition-[background-color,color,opacity,box-shadow] focus-visible:ring-1 focus-visible:ring-white/40 disabled:opacity-25',
        porDia ? 'h-7' : 'py-1.5 capitalize',
        chave === value ? cn('bg-white text-black', c && ANEL_CELULA[c.status]) : c ? COR_CELULA[c.status] : 'text-white/70 hover:bg-white/[0.07] hover:text-white',
        // Período escolhido em destaque: dentro, um contorno claro (a outra ponta, mais forte); fora, apagado.
        faixa && chave !== value && (dentro ? (ponta(chave) ? 'font-semibold ring-1 ring-inset ring-white/70' : 'ring-1 ring-inset ring-white/20') : 'opacity-40 hover:opacity-80'))}>{curto}</button>;
    return c ? <DicaDaData key={chave} rotulo={rotulo} cobertura={c}>{botao}</DicaDaData> : botao;
  };

  const meses = () => <div className="grid grid-cols-4 gap-1" role="group" aria-label={`Meses de ${anoGrade}`}>
    {MESES_CURTOS.map((curto, i) => {
      const mes = `${anoGrade}-${dois(i + 1)}`;
      return celula(mes, monthLabel(mes), curto, Boolean((min && mes < min) || (max && mes > max)));
    })}
  </div>;

  const dias = () => {
    const primeiro = new Date(Date.UTC(anoGrade, mesGrade - 1, 1)).getUTCDay();
    const n = ultimoDia(anoGrade, mesGrade);
    return <div role="group" aria-label={`Dias de ${monthLabel(grade)}`}>
      <div aria-hidden className="mb-1 grid grid-cols-7 gap-0.5 text-center text-[10px] text-white/30">{DIAS_SEMANA.map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="grid grid-cols-7 gap-0.5">
        {Array.from({ length: primeiro }, (_, i) => <span key={`v${i}`} aria-hidden />)}
        {Array.from({ length: n }, (_, i) => {
          const dia = `${grade}-${dois(i + 1)}`;
          return celula(dia, dayLabel(dia), String(i + 1), Boolean((min && dia < min) || (max && dia > max)));
        })}
      </div>
    </div>;
  };

  return <div className={cn('relative', className)}>
    {/* Borda especular: o anel de luz segue o ponteiro; com alerta, acende na cor do problema. */}
    <div data-alerta={alerta ?? undefined} data-selected={alerta || especular ? 'true' : undefined} onPointerMove={alerta || especular ? seguirPonteiro : undefined}
      style={alerta || especular ? ({ '--chip-accent': alerta ? COR_ALERTA[alerta] : 'rgba(255, 255, 255, 0.42)' } as React.CSSProperties) : undefined}
      className={cn('rounded-xl', (alerta || especular) && 'mn-specular-select mn-spec-arc border')}>
      <Hint text={{ texto: invalido ? (porDia ? 'Use dia, mês e ano, como 15/01/2024 ou 2024-01-15.' : 'Use ano e mês, como 2024-01 ou 01/2024.') : dica }}>
        <input id={inputId} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} placeholder={porDia ? 'AAAA-MM-DD' : 'AAAA-MM'} value={texto} aria-label={ariaLabel}
          aria-invalid={invalido || undefined} aria-description={dica}
          onChange={(e) => { setTexto(e.currentTarget.value); aplicar(e.currentTarget.value, false); }} onBlur={() => aplicar(texto, true)} onKeyDown={onKey}
          className={cn('w-full rounded-xl border bg-black/40 pl-3 pr-9 tabular-nums text-white/90 outline-none transition-colors focus-visible:border-white/30',
            compacto ? 'h-8 text-[12px]' : 'h-10 text-[13px]',
            invalido ? 'border-red-400/50' : alerta || especular ? 'border-transparent' : 'border-white/[0.08]')} />
      </Hint>
    </div>
    <AnchoredFilterPopover open={aberto} onOpenChange={setAberto} ariaLabel={`Escolher ${porDia ? 'dia' : 'mês'}: ${dica}`} contentClassName={porDia ? 'w-[264px]' : 'w-[244px]'}
      trigger={<button type="button" aria-label={porDia ? 'Abrir calendário de dias' : 'Abrir calendário de meses'} className="absolute right-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-white/40 outline-none hover:text-white/85 focus-visible:ring-1 focus-visible:ring-white/40">
        <CalendarDays aria-hidden className="size-3.5" />
      </button>}>
      <div className="rounded-2xl border border-white/[0.08] bg-[#0a0a0e]/95 p-2.5 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl" style={{ fontFamily: FILTER_PANEL_FONT }}>
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center">
            <button type="button" aria-label="Ano anterior" disabled={Boolean(minMes && `${anoGrade - 1}-12` < minMes)} onClick={() => setGrade(`${anoGrade - 1}-${dois(mesGrade)}`)} className={navBtn}>
              {porDia ? <ChevronsLeft aria-hidden className="size-4" /> : <ChevronLeft aria-hidden className="size-4" />}
            </button>
            {porDia && <button type="button" aria-label="Mês anterior" disabled={Boolean(minMes && addMonths(grade, -1) < minMes)} onClick={() => setGrade(addMonths(grade, -1))} className={navBtn}><ChevronLeft aria-hidden className="size-4" /></button>}
          </span>
          {/* O ano (ou mês) acende quando faz parte do período escolhido. */}
          <span data-periodo={faixa ? (anoNaFaixa ? 'dentro' : 'fora') : undefined} aria-live="polite"
            className={cn('rounded-md px-2 py-0.5 text-[13px] font-medium tabular-nums transition-colors',
              !faixa ? 'text-white' : anoNaFaixa ? 'bg-white/[0.1] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)]' : 'text-white/45')}>{porDia ? monthLabel(grade) : anoGrade}</span>
          <span className="flex items-center">
            {porDia && <button type="button" aria-label="Mês seguinte" disabled={Boolean(maxMes && addMonths(grade, 1) > maxMes)} onClick={() => setGrade(addMonths(grade, 1))} className={navBtn}><ChevronRight aria-hidden className="size-4" /></button>}
            <button type="button" aria-label="Ano seguinte" disabled={Boolean(maxMes && `${anoGrade + 1}-01` > maxMes)} onClick={() => setGrade(`${anoGrade + 1}-${dois(mesGrade)}`)} className={navBtn}>
              {porDia ? <ChevronsRight aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />}
            </button>
          </span>
        </div>
        <Tooltip.Provider delayDuration={250} skipDelayDuration={150} disableHoverableContent>
          {porDia ? dias() : meses()}
        </Tooltip.Provider>
        {cobertura && <div aria-hidden className="mt-2 flex items-center gap-3 px-0.5 text-[10.5px] text-white/40">
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-emerald-400/80" />todas as variáveis</span>
          <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-amber-400/80" />só parte</span>
        </div>}
      </div>
    </AnchoredFilterPopover>
  </div>;
}
