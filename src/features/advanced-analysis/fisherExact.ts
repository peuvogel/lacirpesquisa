/** Teste exato de Fisher bilateral para tabela 2 × 2 (probabilidades hipergeométricas em escala log). */
export function fisherExact2x2(a: number, b: number, c: number, d: number) {
  const first = a + b;
  const second = c + d;
  const events = a + c;
  if (![a, b, c, d].every((value) => Number.isSafeInteger(value) && value >= 0)
    || !first || !second || !events || events === first + second) throw new Error('Fisher exige grupos e desfechos com margens não nulas.');
  const min = Math.max(0, events - second);
  const max = Math.min(first, events);
  const mode = Math.max(min, Math.min(max, Math.floor((events + 1) * (first + 1) / (first + second + 2))));
  function logRatio(k: number) {
    return Math.log(first - k) + Math.log(events - k) - Math.log(k + 1) - Math.log(second - events + k + 1);
  }
  const weights = new Float64Array(max - min + 1);
  for (let k = mode + 1; k <= max; k += 1) weights[k - min] = weights[k - min - 1] + logRatio(k - 1);
  for (let k = mode - 1; k >= min; k -= 1) weights[k - min] = weights[k - min + 1] - logRatio(k);
  const threshold = weights[a - min] + Math.log1p(1e-7);
  let total = 0;
  let extreme = 0;
  for (const logWeight of weights) {
    const weight = Math.exp(logWeight);
    total += weight;
    if (logWeight <= threshold) extreme += weight;
  }
  return extreme / total;
}
