// t412u: timings e curvas do mapa de faculdades num lugar só.
// A curva da casa é cubic-bezier(0.22, 1, 0.36, 1) — framer-motion (EASE), CSS (EASE_CSS,
// também em --mn-map-ease no faculdades-map.css) e câmeras do MapLibre (easeOut/inertiaEase).

/** framer-motion `ease`. */
export const EASE = [0.22, 1, 0.36, 1] as const;
/** CSS / Web Animations. */
export const EASE_CSS = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** cubic-bezier exata (Newton) — mesma matemática do CSS. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
    const bx = (t: number) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
    const by = (t: number) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
    const dx = (t: number) => 3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
    return (x: number) => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let t = x;
        for (let i = 0; i < 6; i++) { const d = dx(t); if (Math.abs(d) < 1e-6) break; t -= (bx(t) - x) / d; }
        return by(Math.min(1, Math.max(0, t)));
    };
}

/** Câmeras e fades de paint: aproximação barata (ease-out quártica) da curva da casa. */
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);
/** Inércia (arrasto/gesto): curva exata. */
export const inertiaEase = cubicBezier(0.22, 1, 0.36, 1);

/** Durações (ms) das câmeras e animações de paint do mapa. */
export const MAP_MS = {
    intro: 1200,
    introReduced: 500,
    enterBrazil: 1800,
    toBrazil: 1500,
    toState: 1500,
    toFaculdade: 2600,
    panelAfterFly: 1600,
    clusterZoom: 1100,
    rotate: 600,
    padding: 700,
    worldOut: 2200,
    worldOutButton: 1400,
    worldBack: 2000,
    worldBackPending: 1500,
    country: 1900,
    /** Clique fora do país focado: só desseleciona, com um afastamento curto (não volta ao globo). */
    countryOut: 900,
    /** t413u: crossfade das camadas Brasil ⇄ Mundo. */
    worldFade: 700,
    /** t413u: voo de volta interrompido → ease curto até o enquadramento do Brasil. */
    worldSettle: 600,
    /** t413u: subdivisões (admin-1) do país focado entram. */
    countryFx: 600,
    gestureInertia: 650,
    paintFade: 460,
    hoverFade: 260,
    /** Hover de estado/país: o terreno sobe (e desce) nesse tempo. */
    rise: 340,
    buildingFadeIn: 700,
    crestLeave: 320,
    hoverToRanking: 120,
} as const;

/** Durações (s) do framer-motion nos controles do mapa. */
export const UI_S = { fast: 0.28, base: 0.3, panel: 0.45, reveal: 0.9, loaderOut: 0.6, reduced: 0.2 } as const;
