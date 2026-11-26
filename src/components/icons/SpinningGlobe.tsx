// Globo azul girando (SVG animado, nítido e transparente; não é GIF), trazido do projeto Mneuma.
// Oceano azul em disco + faixa equiretangular dos continentes (Natural Earth, domínio público)
// rolando na horizontal em loop contínuo (faixa duplicada = emenda invisível), com sombreado
// esférico e brilho suave por cima. Com prefers-reduced-motion, fica parado.

import React, { useId, useInsertionEffect } from 'react';
import { GLOBE_LAND_PATH } from './globeLand.generated';

const CSS = `
@keyframes mn-globe-spin { from { transform: translateX(0); } to { transform: translateX(-200px); } }
.mn-globe-strip { animation: mn-globe-spin var(--mn-globe-dur, 10s) linear infinite; will-change: transform; }
@media (prefers-reduced-motion: reduce) { .mn-globe-strip { animation: none; } }
/* Hover: o globo cresce discreto (só transform, sem mexer no layout), no próprio globo e no item que o contém. */
.mn-globe { transform-origin: center; transition: transform 250ms cubic-bezier(0.22, 1, 0.36, 1); }
@media (hover: hover) and (pointer: fine) {
  .mn-globe:hover, .group\\/pos:hover .mn-globe, .group\\/self:hover .mn-globe, [data-pos-item]:hover .mn-globe { transform: scale(1.12); }
}
@media (prefers-reduced-motion: reduce) { .mn-globe { transition: none; } .mn-globe:hover, .group\\/pos:hover .mn-globe, .group\\/self:hover .mn-globe, [data-pos-item]:hover .mn-globe { transform: none; } }
`;

// Uma folha só para todos os globos, no <head>: um <style> dentro de cada SVG era uma folha nova
// a cada globo montado/desmontado, e o navegador recalculava o estilo da página inteira
// (~60 ms no Safari, bem no meio dos voos do mapa Brasil ⇄ Mundo).
let globeCss: HTMLStyleElement | null = null;
function ensureGlobeCss() {
    if (typeof document === 'undefined' || globeCss?.isConnected) return;
    globeCss = document.createElement('style');
    globeCss.setAttribute('data-mn-globe', '');
    globeCss.textContent = CSS;
    document.head.appendChild(globeCss);
}

export function SpinningGlobe({
    size = 16,
    duration = 10,
    className,
    title,
    ...rest
}: { size?: number; duration?: number; className?: string; title?: string } & Omit<React.SVGProps<SVGSVGElement>, 'children'>) {
    const id = useId().replace(/:/g, '');
    useInsertionEffect(ensureGlobeCss, []);
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 100 100"
            className={className ? `mn-globe ${className}` : 'mn-globe'}
            role={title ? 'img' : undefined}
            aria-hidden={title ? undefined : true}
            focusable="false"
            {...rest}
        >
            {title && <title>{title}</title>}
            <defs>
                <clipPath id={`${id}-c`}><circle cx="50" cy="50" r="48" /></clipPath>
                <radialGradient id={`${id}-o`} cx="38%" cy="34%" r="75%">
                    <stop offset="0" stopColor="#5fb4ff" />
                    <stop offset="0.55" stopColor="#2a7de1" />
                    <stop offset="1" stopColor="#1a4fa8" />
                </radialGradient>
                <linearGradient id={`${id}-l`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#7ee0a6" />
                    <stop offset="1" stopColor="#2fb57f" />
                </linearGradient>
                {/* Sombreado esférico: bordas escurecem (lê como 3D) + brilho no alto à esquerda. */}
                <radialGradient id={`${id}-s`} cx="50%" cy="50%" r="50%">
                    <stop offset="0.62" stopColor="#0b1e46" stopOpacity="0" />
                    <stop offset="1" stopColor="#0b1e46" stopOpacity="0.55" />
                </radialGradient>
                <radialGradient id={`${id}-h`} cx="34%" cy="28%" r="38%">
                    <stop offset="0" stopColor="#ffffff" stopOpacity="0.5" />
                    <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
                </radialGradient>
            </defs>
            <g clipPath={`url(#${id}-c)`}>
                <circle cx="50" cy="50" r="48" fill={`url(#${id}-o)`} />
                {/* Faixa 200 de largura (mundo inteiro); duas cópias → loop sem emenda. */}
                <g className="mn-globe-strip" style={{ ['--mn-globe-dur' as string]: `${duration}s` }}>
                    <path d={GLOBE_LAND_PATH} fill={`url(#${id}-l)`} />
                    <path d={GLOBE_LAND_PATH} fill={`url(#${id}-l)`} transform="translate(200 0)" />
                </g>
                <circle cx="50" cy="50" r="48" fill={`url(#${id}-s)`} />
                <circle cx="50" cy="50" r="48" fill={`url(#${id}-h)`} />
            </g>
            <circle cx="50" cy="50" r="47.5" fill="none" stroke="#ffffff" strokeOpacity="0.18" strokeWidth="1" />
        </svg>
    );
}

export default SpinningGlobe;
