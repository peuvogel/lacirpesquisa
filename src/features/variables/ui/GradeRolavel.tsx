/**
 * Grade de caixas em 3 linhas que cresce para o lado (campos de cada registro). Com mais colunas do que cabem, ela rola
 * dentro da caixa: a borda com mais conteúdo esmaece e ganha uma seta discreta que anda uma tela. Sem isso, os 35
 * campos do SIH (12 colunas) pareciam cortados.
 */
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

export function GradeRolavel({ label, itens, children }: { label: string; itens: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [bordas, setBordas] = useState({ esquerda: false, direita: false });
  const medir = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const resto = el.scrollWidth - el.clientWidth;
    const esquerda = el.scrollLeft > 2;
    const direita = resto > 2 && el.scrollLeft < resto - 2;
    setBordas((b) => (b.esquerda === esquerda && b.direita === direita ? b : { esquerda, direita }));
  }, []);
  useLayoutEffect(() => {
    medir();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [medir, itens]);
  const andar = (sentido: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: sentido * Math.max(160, el.clientWidth * 0.8), behavior: reduced ? 'auto' : 'smooth' });
  };
  const mascara = bordas.esquerda || bordas.direita
    ? `linear-gradient(to right, ${bordas.esquerda ? 'transparent 0, #000 40px' : '#000 0'}, ${bordas.direita ? '#000 calc(100% - 64px), transparent 100%' : '#000 100%'})`
    : undefined;
  const seta = (lado: 'esquerda' | 'direita') => {
    const visivel = bordas[lado];
    const Icone = lado === 'esquerda' ? ChevronLeft : ChevronRight;
    return <button type="button" aria-label={lado === 'esquerda' ? `${label}: campos anteriores` : `${label}: mais campos`}
      aria-hidden={!visivel || undefined} tabIndex={visivel ? 0 : -1} onClick={() => andar(lado === 'esquerda' ? -1 : 1)}
      className={cn('absolute top-[calc(50%-4px)] z-10 grid size-7 -translate-y-1/2 place-items-center rounded-full border border-white/[0.1] bg-[#07070a]/90 text-white/60 shadow-[0_6px_18px_rgba(0,0,0,0.55)] outline-none transition-opacity duration-200 hover:text-white focus-visible:ring-1 focus-visible:ring-white/40',
        lado === 'esquerda' ? 'left-0' : 'right-0', visivel ? 'opacity-100' : 'pointer-events-none opacity-0')}>
      <Icone aria-hidden className="size-4" />
    </button>;
  };
  return <div className="relative min-w-0">
    <div ref={ref} role="group" aria-label={label} onScroll={medir} style={mascara ? { maskImage: mascara, WebkitMaskImage: mascara } : undefined}
      className="custom-scrollbar grid auto-cols-[minmax(11rem,max-content)] grid-flow-col grid-rows-3 gap-x-5 overflow-x-auto overscroll-x-contain pb-1.5">
      {children}
    </div>
    {seta('esquerda')}
    {seta('direita')}
  </div>;
}
