import { useRef, type PointerEvent } from 'react';

/**
 * Arco de luz seguindo o ponteiro na borda (o mesmo do CTA "Gerar Sessão").
 * Só escreve `--spec-angle` no próprio elemento — pintura, sem camada da GPU.
 *
 * O ângulo é acumulado ("desembrulhado"): sem isso, passar de 179° para -179°
 * faria o arco dar a volta inteira na transição de --spec-angle.
 */
export function useSpecularPointer<T extends HTMLElement>() {
    const lastAngle = useRef<number | null>(null);

    return (event: PointerEvent<T>) => aimSpecular(event.currentTarget, event.clientX, event.clientY, lastAngle);
}

/**
 * O mesmo arco, mirando num elemento que não é o que recebe o ponteiro — ex.:
 * a barra pequena de um gráfico, acesa pelo cursor em qualquer ponto da coluna.
 */
export function aimSpecular(el: HTMLElement, clientX: number, clientY: number, lastAngle: { current: number | null }) {
    const rect = el.getBoundingClientRect();
    // Normalizado pela metade de cada lado: numa pílula larga o arco anda
    // pela borda na proporção do movimento, não só nas pontas.
    const nx = (clientX - rect.left - rect.width / 2) / Math.max(rect.width / 2, 1);
    const ny = (clientY - rect.top - rect.height / 2) / Math.max(rect.height / 2, 1);
    // 0° = topo, sentido horário (referência do conic-gradient).
    let deg = (Math.atan2(nx, -ny) * 180) / Math.PI;
    if (lastAngle.current !== null) {
        deg = lastAngle.current + ((((deg - lastAngle.current) % 360) + 540) % 360) - 180;
    }
    lastAngle.current = deg;
    el.style.setProperty('--spec-angle', `${deg.toFixed(1)}deg`);
}
