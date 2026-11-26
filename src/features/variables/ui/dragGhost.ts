/**
 * Fantasma do arrasto nativo (HTML5): uma pílula escura com o nome do item, no lugar do retrato borrado que o navegador
 * tira da linha. Usado no passo 1 (linhas de doenças) e no passo 5 (construtor de grupos).
 */
import type { DragEvent } from 'react';
import { FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';

/** Cria uma imagem fantasma minimalista para o arrasto nativo, sem o snapshot borrado padrão do navegador. */
export function attachSleekDragGhost(event: Pick<DragEvent, 'dataTransfer'>, label: string, dotColor?: string) {
  if (typeof document === 'undefined' || !event.dataTransfer?.setDragImage) return;
  const ghost = document.createElement('div');
  ghost.style.position = 'fixed';
  ghost.style.top = '-999px';
  ghost.style.left = '-999px';
  ghost.style.display = 'inline-flex';
  ghost.style.alignItems = 'center';
  ghost.style.gap = '7px';
  ghost.style.padding = '7px 12px';
  ghost.style.borderRadius = '12px';
  ghost.style.border = '1px solid rgba(255,255,255,0.22)';
  ghost.style.background = '#111116';
  ghost.style.color = '#f4f4f5';
  ghost.style.fontFamily = FILTER_PANEL_FONT;
  ghost.style.fontSize = '12px';
  ghost.style.fontWeight = '600';
  ghost.style.boxShadow = '0 16px 36px -10px rgba(0,0,0,0.85)';
  ghost.style.pointerEvents = 'none';
  if (dotColor) {
    const dot = document.createElement('span');
    dot.style.width = '7px';
    dot.style.height = '7px';
    dot.style.borderRadius = '999px';
    dot.style.background = dotColor;
    ghost.append(dot);
  }
  const text = document.createElement('span');
  text.textContent = label.length > 36 ? `${label.slice(0, 35)}…` : label;
  ghost.append(text);
  document.body.append(ghost);
  event.dataTransfer.setDragImage(ghost, 18, 16);
  requestAnimationFrame(() => ghost.remove());
}
