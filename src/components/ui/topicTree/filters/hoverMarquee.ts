import type { PointerEvent } from 'react';
import './hover-marquee.css';

const MARQUEE_EXTRA_PADDING_PX = 8;
const MARQUEE_PIXELS_PER_SECOND = 46;

/**
 * Mede se o texto truncado ultrapassa a largura visível e grava as variáveis CSS
 * que fazem o `.mn-hover-marquee` deslizar exatamente o trecho escondido.
 */
export function syncHoverMarqueeElement(label: HTMLElement | null): boolean {
    if (!label) return false;
    const overflow = Math.ceil(label.scrollWidth - label.clientWidth);
    if (overflow <= 1) {
        delete label.dataset.marqueeOverflow;
        label.style.removeProperty('--mn-marquee-shift');
        label.style.removeProperty('--mn-marquee-duration');
        return false;
    }
    const shift = overflow + MARQUEE_EXTRA_PADDING_PX;
    const travelSeconds = Math.min(4.2, Math.max(1.1, shift / MARQUEE_PIXELS_PER_SECOND));
    const cycleSeconds = Number((travelSeconds * 2 + 0.9).toFixed(2));
    label.dataset.marqueeOverflow = 'true';
    label.style.setProperty('--mn-marquee-shift', `-${shift}px`);
    label.style.setProperty('--mn-marquee-duration', `${cycleSeconds}s`);
    return true;
}

/**
 * Handler reutilizável de `onPointerEnter` / `onFocus` na linha inteira:
 * mede de imediato (sincrono) e revalida após o layout do frame atual para
 * capturar reduções causadas por `:hover` (ex.: metadados surgindo no DeckTable).
 */
export function handleRowHoverMarquee(event: { currentTarget: HTMLElement }): void {
    const host = event.currentTarget;
    const target = host.classList.contains('mn-hover-marquee')
        ? host
        : host.querySelector<HTMLElement>('.mn-hover-marquee');
    if (!target) return;
    syncHoverMarqueeElement(target);
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => syncHoverMarqueeElement(target));
    }
}

export function clearHoverMarquee(event: PointerEvent<HTMLElement>): void {
    const host = event.currentTarget;
    const target = host.classList.contains('mn-hover-marquee')
        ? host
        : host.querySelector<HTMLElement>('.mn-hover-marquee');
    if (!target) return;
    delete target.dataset.marqueeOverflow;
    target.style.removeProperty('--mn-marquee-shift');
    target.style.removeProperty('--mn-marquee-duration');
}

