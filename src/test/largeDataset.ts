/** Synthetic, deterministic data; no patient or production data. */
export function largeDataset(n = 20_000) {
  let state = 20261120;
  const uniform = () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return (state + 0.5) / 4294967296; };
  return Array.from({ length: n }, (_, i) => {
    const x = uniform() * 4 - 2;
    const z = i % 2;
    const noise = Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
    const value = 1 + 0.15 * x + 0.04 * z + noise;
    const binary = Number(uniform() < 1 / (1 + Math.exp(0.4 - 0.3 * x + 0.1 * z)));
    const mu = Math.exp(0.3 + 0.1 * x + 0.05 * z);
    let count = 0; let product = uniform();
    while (product > Math.exp(-mu)) { count += 1; product *= uniform(); }
    const failure = mu / (2 + mu);
    const negative = Math.floor(Math.log(uniform()) / Math.log(failure)) + Math.floor(Math.log(uniform()) / Math.log(failure));
    return { x, z, value, binary, count, negative, group: `G${i % 4}`, cluster: `H${Math.floor(i / 10)}` };
  });
}
