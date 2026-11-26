/**
 * Dica discreta ao passar o mouse (ou focar pelo teclado), com atraso para não piscar enquanto o mouse só passa.
 * Mesma superfície e animação das caixas de filtro (filter-surface.css).
 */
import type { ReactElement, ReactNode } from 'react';
import { Tooltip } from 'radix-ui';
import { FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import '@/components/ui/topicTree/filters/filter-surface.css';
import { HINTS, type HintKey, type HintText } from '../hints';

export const HINT_DELAY_MS = 1100;

/** `id` usa o dicionário de dicas; `text` recebe a explicação direto (ex.: descrição da variável no catálogo). */
export function Hint({ id, text, children, side = 'top' }: { id?: HintKey; text?: HintText; children: ReactElement; side?: 'top' | 'bottom' }) {
  const hint: HintText | undefined = text ?? (id ? HINTS[id] : undefined);
  if (!hint) return children;
  return <Tooltip.Provider delayDuration={HINT_DELAY_MS} skipDelayDuration={0} disableHoverableContent>
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content data-anchored-popover="" side={side} sideOffset={6} collisionPadding={12} style={{ fontFamily: FILTER_PANEL_FONT }}
          className="pointer-events-none z-[300] max-w-[248px] rounded-lg border border-white/[0.06] bg-[#0a0a0e]/88 px-2.5 py-1.5 text-[11px] leading-relaxed text-white/65 shadow-[0_10px_28px_-14px_rgba(0,0,0,0.85)] backdrop-blur-md">
          {hint.texto}
          {hint.exemplo && <span className="mt-1 block text-[10.5px] text-white/40">Ex.: {hint.exemplo}</span>}
          {hint.tabela && <table className="mt-1.5 w-full text-left text-[10px] tabular-nums text-white/55 [&_th:last-child]:text-right [&_td:last-child]:text-right">
            <caption className="pb-0.5 text-left text-[10px] text-white/40">Exemplo ilustrativo</caption>
            <thead className="text-white/50"><tr>{hint.tabela.colunas.map((coluna) =>
              <th key={coluna} scope="col" className="px-1 py-0.5 font-medium">{coluna}</th>)}</tr></thead>
            <tbody>{hint.tabela.linhas.map((linha, i) => <tr key={i} className="border-t border-white/[0.06]">
              {linha.map((valor, j) => <td key={j} className="whitespace-nowrap px-1 py-0.5">{valor}</td>)}
            </tr>)}</tbody>
          </table>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  </Tooltip.Provider>;
}

/** Rótulo de campo com dica (sublinhado pontilhado discreto). */
export function HintLabel({ id, children }: { id: HintKey; children: ReactNode }) {
  return <Hint id={id}><span tabIndex={0} className="cursor-help underline decoration-white/15 decoration-dotted underline-offset-[3px] outline-none focus-visible:text-white/75">{children}</span></Hint>;
}
