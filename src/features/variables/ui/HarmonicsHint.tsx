/**
 * Harmônicos sazonais: só o gráfico (K pares de ondas seno e cosseno somados desenhando um padrão anual, com um ponto
 * percorrendo o ano). Sem título nem texto: a explicação fica na dica ao passar o mouse (harmonicsHint), só em texto.
 */
import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { HintText } from '../hints';

const W = 240;
const H_COMPACT = 60;
const PAD = 8;
const N = 96;
const MESES = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const CORES = ['#34d399', '#38bdf8', '#a78bfa', '#fbbf24', '#f472b6', '#fb923c'];

/** Exemplo de padrão anual: pico no inverno (julho) e um pico menor no verão (janeiro). */
function alvo(t: number): number {
  const gauss = (c: number, w: number) => [-1, 0, 1].reduce((s, k) => s + Math.exp(-(((t - c + k) * 12) ** 2) / (2 * w * w)), 0);
  return gauss(6.5 / 12, 1.1) + 0.5 * gauss(0.6 / 12, 0.8);
}

/** Coeficientes de Fourier do exemplo (média e pares a_k, b_k). */
function coeficientes() {
  const ts = Array.from({ length: 360 }, (_, i) => i / 360);
  const ys = ts.map(alvo);
  const media = ys.reduce((a, b) => a + b, 0) / ys.length;
  const pares = Array.from({ length: 6 }, (_, i) => {
    const k = i + 1;
    const a = (2 / ts.length) * ts.reduce((s, t, j) => s + ys[j]! * Math.cos(2 * Math.PI * k * t), 0);
    const b = (2 / ts.length) * ts.reduce((s, t, j) => s + ys[j]! * Math.sin(2 * Math.PI * k * t), 0);
    return { a, b };
  });
  return { media, pares };
}

/** Explicação dos harmônicos (só texto, na dica do badge, do K e do gráfico). */
export function harmonicsHint(k: number): HintText {
  const colunas = Array.from({ length: k }, (_, i) => `sen${i + 1}, cos${i + 1}`).join(', ');
  return {
    texto: 'Ondas seno e cosseno que representam a sazonalidade (o padrão que se repete todo ano) em modelos de regressão. Cada K acrescenta um par de ondas que se repete K vezes por ano.',
    exemplo: `K = ${k} gera ${2 * k} colunas (${colunas}).`,
  };
}

/** O gráfico dos harmônicos com o K da coleta: linha branca = soma das ondas; tracejado = padrão do exemplo. */
export function HarmonicsChart({ k: kBruto }: { k: number }) {
  const reduce = useReducedMotion();
  const k = Math.max(1, Math.min(6, kBruto));
  const { media, pares } = useMemo(coeficientes, []);
  const ts = useMemo(() => Array.from({ length: N + 1 }, (_, i) => i / N), []);
  const alvoYs = useMemo(() => ts.map(alvo), [ts]);
  const soma = (t: number, ate: number) => media + pares.slice(0, ate).reduce((s, { a, b }, i) => s + a * Math.cos(2 * Math.PI * (i + 1) * t) + b * Math.sin(2 * Math.PI * (i + 1) * t), 0);
  const [min, max] = [Math.min(...alvoYs) - 0.15, Math.max(...alvoYs) + 0.15];
  const h = H_COMPACT;
  const x = (t: number) => PAD + t * (W - 2 * PAD);
  const y = (v: number) => h - 13 - ((v - min) / (max - min)) * (h - 20);
  const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(ts[i]!).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const aprox = ts.map((t) => soma(t, k));
  // Cada harmônico desenhado em volta da linha média, para ver a onda que ele acrescenta.
  const ondas = pares.slice(0, k).map(({ a, b }, i) => ts.map((t) => media + a * Math.cos(2 * Math.PI * (i + 1) * t) + b * Math.sin(2 * Math.PI * (i + 1) * t)));
  const passos = ts.filter((_, i) => i % 4 === 0);
  return <svg viewBox={`0 0 ${W} ${h}`} className="w-full overflow-visible" role="img" aria-label={`Com K = ${k}, a soma de ${k} pares de ondas aproxima o padrão sazonal do exemplo`}>
    {MESES.map((m, i) => <text key={i} x={x((i + 0.5) / 12)} y={h - 2} textAnchor="middle" className="fill-white/30 text-[6.5px]">{m}</text>)}
    <line x1={PAD} x2={W - PAD} y1={y(media)} y2={y(media)} className="stroke-white/10" strokeDasharray="2 3" />
    <path d={path(alvoYs)} fill="none" className="stroke-white/25" strokeWidth={1} strokeDasharray="3 3" />
    {ondas.map((vals, i) => <motion.path key={i} d={path(vals)} fill="none" stroke={CORES[i]} strokeWidth={0.85} strokeOpacity={0.55}
      initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, delay: i * 0.08 }} />)}
    <motion.path d={path(aprox)} fill="none" stroke="white" strokeWidth={1.5} strokeLinecap="round"
      initial={false} animate={{ d: path(aprox) }} transition={reduce ? { duration: 0 } : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }} />
    {!reduce && <motion.circle r={2.3} fill="white"
      animate={{ cx: passos.map((t) => x(t)), cy: passos.map((t) => y(soma(t, k))) }}
      transition={{ duration: 6, ease: 'linear', repeat: Infinity }} />}
  </svg>;
}
