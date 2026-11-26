/**
 * Chegada de uma variável adicionada pela busca do topo: o usuário sempre vê onde ela entra. A página anuncia a
 * variável e o painel que cuida dela (doenças, formato da saída, território, rede de saúde, países, calendário,
 * colunas calculadas, ou o rodapé de "Variáveis selecionadas" como último recurso) mostra a chegada: rola a tela até
 * o campo, abre o painel dele, revela o item, marca à vista e fecha. Uma chegada por vez, na ordem dos cliques.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';

export interface DonoDeChegada {
  /** Este painel mostra a chegada desta variável? */
  cuida: (vid: string) => boolean;
  /** Mostra a chegada: rola, abre, revela e chama `marcar` (que adiciona de fato) no momento em que ela aparece. */
  mostrar: (vid: string, marcar: () => void) => Promise<void>;
}

interface Registro { dono: { current: DonoDeChegada }; prioridade: number }
interface ContextoChegada {
  registrar: (r: Registro) => () => void;
  /** Roda depois das chegadas na fila (ex.: o alerta do período rola só quando a busca terminou de mostrar a variável). */
  depois: (fn: () => void | Promise<void>) => void;
}
const Contexto = createContext<ContextoChegada | null>(null);

/** Nos testes as esperas são zero (a sequência continua a mesma). */
const RAPIDO = import.meta.env.MODE === 'test';

/** Tempos da sequência (ms): depois de rolar, de abrir o painel, de revelar o item e de marcar (antes de fechar). */
export const TEMPOS = RAPIDO
  ? { rolar: 0, abrir: 0, revelar: 0, marcar: 0 }
  : { rolar: 700, abrir: 240, revelar: 620, marcar: 900 };

export const espera = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

/** Dois quadros: o React já pintou o que mudou (linha nova, painel aberto). */
export const proximoQuadro = () => new Promise<void>((resolve) => {
  if (RAPIDO || typeof requestAnimationFrame !== 'function') { window.setTimeout(resolve, 0); return; }
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
});

const reduzido = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Rola até o elemento (centralizado) se ele não estiver bem à vista e espera a rolagem terminar ("scrollend" ou o
 * tempo de rolar, o que vier antes).
 */
export async function rolarAte(el: Element | null | undefined): Promise<void> {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight;
  const aVista = r.height > 0 && r.top >= 72 && r.bottom <= vh - 24;
  if (aVista) return;
  el.scrollIntoView?.({ block: 'center', behavior: reduzido() ? 'auto' : 'smooth' });
  if (RAPIDO) return;
  await new Promise<void>((resolve) => {
    let feito = false;
    const fim = () => { if (feito) return; feito = true; window.removeEventListener('scrollend', fim, true); resolve(); };
    window.addEventListener('scrollend', fim, true);
    window.setTimeout(fim, reduzido() ? 80 : TEMPOS.rolar);
  });
}

/** Realce curto de chegada (quique com contorno) num chip, linha ou caixa já na tela. */
export function realcar(el: Element | null | undefined, classe = 'lacir-chegou', ms = 1600) {
  if (!el) return;
  el.classList.remove(classe);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(classe);
  window.setTimeout(() => el.classList.remove(classe), ms);
}

/**
 * Orquestrador (na página): devolve o contexto para os painéis e `anunciar`, que põe a chegada na fila. Sem painel
 * que cuide da variável, ela é marcada direto.
 */
export function useOrquestradorDeChegadas() {
  const registros = useRef<Registro[]>([]);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const contexto = useMemo<ContextoChegada>(() => ({
    registrar: (r) => {
      registros.current = [...registros.current, r];
      return () => { registros.current = registros.current.filter((x) => x !== r); };
    },
    depois: (fn) => { fila.current = fila.current.then(async () => { await proximoQuadro(); await fn(); }).catch(() => {}); },
  }), []);
  const anunciar = useCallback((vid: string, marcar: () => void) => {
    let marcou = false;
    const umaVez = () => { if (!marcou) { marcou = true; marcar(); } };
    fila.current = fila.current.then(async () => {
      const dono = [...registros.current].sort((a, b) => a.prioridade - b.prioridade).find((r) => r.dono.current.cuida(vid));
      try {
        if (dono) await dono.dono.current.mostrar(vid, umaVez);
      } finally {
        umaVez();
      }
    }).catch(() => {});
    return fila.current;
  }, []);
  return { contexto, anunciar };
}

export function ProvedorDeChegadas({ valor, children }: { valor: ContextoChegada; children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

/** Agenda algo para depois das chegadas em andamento (sem provedor, roda no próximo quadro). */
export function useDepoisDasChegadas() {
  const ctx = useContext(Contexto);
  return useCallback((fn: () => void | Promise<void>) => {
    if (ctx) ctx.depois(fn);
    else void proximoQuadro().then(fn);
  }, [ctx]);
}

/** Registra um painel como dono de chegadas (menor prioridade = consultado antes). */
export function useDonoDeChegada(prioridade: number, dono: DonoDeChegada) {
  const ctx = useContext(Contexto);
  const ref = useRef(dono);
  ref.current = dono;
  useEffect(() => ctx?.registrar({ dono: ref, prioridade }), [ctx, prioridade]);
}
