/**
 * Cobertura do período: em cada mês (ou dia), quais das variáveis da coleta têm dados publicados, pelo
 * `periodo_disponivel` do catálogo (início, fim e lacunas, em ano, mês ou dia). O calendário do período pinta de verde
 * (todas têm), amarelo (só parte) ou deixa apagado (nenhuma), e a dica mostra quais faltam. `outsidePeriod` diz quais
 * variáveis não cobrem o período escolhido inteiro (o passo 3 fica amarelo e a página rola até ele).
 *
 * Ficam de fora as que existem para qualquer data: calendário (calculado), colunas calculadas e as estáticas
 * (nome do município, Região de Saúde…), que repetem o mesmo valor em todo período.
 */
import type { VariableDefinition } from './types';

export type CoverageStatus = 'todas' | 'parcial' | 'nenhuma';

export interface MonthCoverage {
  status: CoverageStatus;
  disponiveis: VariableDefinition[];
  faltando: VariableDefinition[];
}

/** Janela publicada, em dias ("AAAA-MM-DD"); lacunas em "AAAA" ou "AAAA-MM". */
export interface Janela { inicio: string; fim: string; lacunas: readonly string[] }

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const ultimoDia = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

/** Primeiro ou último dia de "AAAA", "AAAA-MM" ou "AAAA-MM-DD". */
export function comoDia(valor: string, lado: 'inicio' | 'fim'): string {
  if (/^\d{4}$/.test(valor)) return `${valor}-${lado === 'inicio' ? '01-01' : '12-31'}`;
  if (/^\d{4}-\d{2}$/.test(valor)) {
    return lado === 'inicio' ? `${valor}-01` : `${valor}-${String(ultimoDia(Number(valor.slice(0, 4)), Number(valor.slice(5, 7)))).padStart(2, '0')}`;
  }
  return valor.slice(0, 10);
}

/** Período publicado de uma variável; null = vale para qualquer data (não entra na cobertura). */
export function availabilityWindow(v: VariableDefinition): Janela | null {
  if (v.fonte === 'calendario' || v.coleta.conector === 'calendario' || v.coleta.conector === 'derivacao') return null;
  if ((v.granularidade_temporal ?? []).includes('estatico')) return null;
  const p = v.periodo_disponivel;
  if (!p?.inicio || !p.fim) return null;
  return { inicio: comoDia(String(p.inicio), 'inicio'), fim: comoDia(String(p.fim), 'fim'), lacunas: (p.lacunas ?? []).map(String) };
}

/** A janela cobre [a, b] inteiro (dias)? */
function cobre(j: Janela, a: string, b: string): boolean {
  if (j.inicio > a || j.fim < b) return false;
  return !j.lacunas.some((l) => comoDia(l, 'inicio') <= b && comoDia(l, 'fim') >= a);
}

/** A janela tem algum dado em [a, b] (dias)? */
function toca(j: Janela, a: string, b: string): boolean {
  if (j.inicio > b || j.fim < a) return false;
  // Só falta se o intervalo inteiro cair numa lacuna.
  return !j.lacunas.some((l) => comoDia(l, 'inicio') <= a && comoDia(l, 'fim') >= b);
}

export type CoverageItem = { variavel: VariableDefinition; janela: Janela };

/** Variáveis da coleta que entram na cobertura (as que dependem de data). */
export function coverageVariables(vars: readonly VariableDefinition[]): CoverageItem[] {
  const vistas = new Set<string>();
  return vars.flatMap((variavel) => {
    if (vistas.has(variavel.id)) return [];
    vistas.add(variavel.id);
    const janela = availabilityWindow(variavel);
    return janela ? [{ variavel, janela }] : [];
  });
}

function coverage(itens: readonly CoverageItem[], a: string, b: string): MonthCoverage | null {
  if (!itens.length) return null;
  const disponiveis: VariableDefinition[] = [];
  const faltando: VariableDefinition[] = [];
  for (const { variavel, janela } of itens) (toca(janela, a, b) ? disponiveis : faltando).push(variavel);
  return { status: !faltando.length ? 'todas' : disponiveis.length ? 'parcial' : 'nenhuma', disponiveis, faltando };
}

/** Cobertura de um mês ("AAAA-MM"). Sem variáveis que dependam de data, devolve null (o calendário fica neutro). */
export const monthCoverage = (itens: readonly CoverageItem[], mes: string) => coverage(itens, comoDia(mes, 'inicio'), comoDia(mes, 'fim'));

/** Início e fim do período da receita em dias ("AAAA-MM-DD"), respeitando dia_inicio/dia_fim. */
export function periodDays(p: { inicio: string; fim: string; dia_inicio?: number; dia_fim?: number }): [string, string] {
  const dois = (n: number) => String(n).padStart(2, '0');
  const ultimo = ultimoDia(Number(p.fim.slice(0, 4)), Number(p.fim.slice(5, 7)));
  return [`${p.inicio}-${dois(Math.min(p.dia_inicio ?? 1, 31))}`, `${p.fim}-${dois(Math.min(p.dia_fim ?? ultimo, ultimo))}`];
}

/** Cobertura de um dia ("AAAA-MM-DD"), para o calendário diário. */
export const dayCoverage = (itens: readonly CoverageItem[], dia: string) => coverage(itens, dia, dia);

const legivel = (dia: string, lado: 'inicio' | 'fim') => {
  const [a, m, d] = dia.split('-');
  const mesInteiro = d === (lado === 'inicio' ? '01' : String(ultimoDia(Number(a), Number(m))).padStart(2, '0'));
  return mesInteiro ? `${MESES[Number(m) - 1]}/${a}` : `${d}/${m}/${a}`;
};

export interface OutsidePeriod {
  variavel: VariableDefinition;
  motivo: string;
  /** Nenhum dado no período inteiro (borda vermelha); senão, só parte (amarela). */
  semDados: boolean;
}

/**
 * Variáveis que não cobrem o período escolhido inteiro (início e fim em mês ou dia), com o que elas têm: "só de
 * jan/2008 a set/2026", "sem 2023".
 */
export function outsidePeriod(itens: readonly CoverageItem[], inicio: string, fim: string): OutsidePeriod[] {
  const a = comoDia(inicio, 'inicio');
  const b = comoDia(fim, 'fim');
  return itens.filter(({ janela }) => !cobre(janela, a, b)).map(({ variavel, janela }) => {
    const partes: string[] = [];
    if (janela.inicio > a || janela.fim < b) partes.push(`só de ${legivel(janela.inicio, 'inicio')} a ${legivel(janela.fim, 'fim')}`);
    const lacunas = janela.lacunas.filter((l) => comoDia(l, 'inicio') <= b && comoDia(l, 'fim') >= a);
    if (lacunas.length) partes.push(`sem ${lacunas.join(', ')}`);
    return { variavel, motivo: partes.join('; '), semDados: !toca(janela, a, b) };
  });
}
