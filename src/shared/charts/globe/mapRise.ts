// Hover e seleção de estados/países: o "terreno" da feição sobe devagar (altura da extrusão, tom do
// topo, contorno com brilho), em vez de pintar de roxo. A animação mexe só no feature-state numérico
// da feição (`rise` ou `sel`, de 0 a 1), quadro a quadro: o MapLibre atualiza só os vértices dela.
// O jeito antigo (setPaintProperty com expressão de feature-state a cada quadro) recarregava a fonte
// inteira no worker a cada chamada — dezenas de recargas por hover.
import type { Map as MlMap } from 'maplibre-gl';
import { MAP_MS } from './mapMotion';

type Id = string | number;

/** Curva simétrica: sobe e desce com a mesma suavidade, e inverter no meio não dá salto. */
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export type FeatureLift = {
    /** Feição que sobe (null = todas descem). */
    set: (id: Id | null) => void;
    /** Ids com valor acima de 0 (subindo, no alto ou descendo). */
    active: () => Id[];
    /** Zera tudo na hora (troca de fonte/dados). */
    reset: () => void;
    dispose: () => void;
};

/**
 * `key` = nome do feature-state (`rise`/`sel`). `onActiveChange` avisa quando o conjunto de feições
 * em movimento muda (a camada do Mundo copia só essas para a fonte dela).
 */
export function createFeatureLift(
    map: MlMap,
    source: string,
    opts: { key?: string; ms?: number; reduce?: () => boolean; onActiveChange?: (ids: Id[]) => void } = {},
): FeatureLift {
    const key = opts.key ?? 'rise';
    const ms = opts.ms ?? MAP_MS.hoverFade;
    /** Progresso linear (0–1) de cada feição; o valor aplicado passa pela curva. */
    const prog = new Map<Id, number>();
    let target: Id | null = null;
    let raf = 0;
    let last = 0;
    let disposed = false;
    const write = (id: Id, v: number) => {
        try {
            if (map.getSource(source)) map.setFeatureState({ source, id }, { [key]: v });
        } catch { /* fonte trocada/removida */ }
    };
    const notify = () => opts.onActiveChange?.([...prog.keys()]);
    const step = (now: number) => {
        raf = 0;
        if (disposed) return;
        const dt = last ? Math.min(64, now - last) : 16;
        last = now;
        let moving = false;
        let removed = false;
        for (const [id, p] of prog) {
            const goal = id === target ? 1 : 0;
            const np = goal > p ? Math.min(1, p + dt / ms) : Math.max(0, p - dt / ms);
            if (np !== p) {
                prog.set(id, np);
                write(id, easeInOut(np));
            }
            if (np === 0 && goal === 0) { prog.delete(id); removed = true; }
            else if (np !== goal) moving = true;
        }
        if (removed) notify();
        if (moving) raf = requestAnimationFrame(step);
        else last = 0;
    };
    const kick = () => { if (!raf && !disposed) raf = requestAnimationFrame(step); };
    return {
        set(id) {
            if (id === target) return;
            target = id;
            if (opts.reduce?.()) {
                for (const k of [...prog.keys()]) { write(k, 0); prog.delete(k); }
                if (id != null) { prog.set(id, 1); write(id, 1); }
                notify();
                return;
            }
            if (id != null && !prog.has(id)) {
                prog.set(id, 0);
                notify();
            }
            kick();
        },
        active: () => [...prog.keys()],
        reset() {
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
            last = 0;
            for (const id of prog.keys()) write(id, 0);
            prog.clear();
            target = null;
            notify();
        },
        dispose() {
            disposed = true;
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
        },
    };
}

/** Expressão do valor animado (0 fora do hover/seleção). */
export const liftState = (key = 'rise') => ['number', ['feature-state', key], 0] as const;
