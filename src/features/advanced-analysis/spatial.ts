import jStat from 'jstat';

export interface ConcentrationResult {
  unitCount: number;
  total: number;
  gini: number;
  hhi: number;
  lorenz: Array<{ unitShare: number; valueShare: number }>;
}

/** Computes concentration over equally weighted units, including units with zero supply. */
export function fitConcentration(values: readonly number[]): ConcentrationResult {
  if (!values.length || values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error('A concentração requer valores finitos e não negativos para as unidades analisadas.');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const unitCount = sorted.length;
  const max = sorted[unitCount - 1];
  if (!max) throw new Error('A concentração requer um total positivo para calcular as participações.');
  const scaled = sorted.map((value) => value / max);
  const scaledTotal = scaled.reduce((sum, value) => sum + value, 0);
  const total = max * scaledTotal;
  if (!Number.isFinite(total)) throw new Error('O total excede a precisão numérica disponível. Reescale os valores.');

  let gini = 0;
  let hhi = 0;
  let cumulative = 0;
  let previous = 0;
  const lorenz = [{ unitShare: 0, valueShare: 0 }];
  for (const [index, value] of scaled.entries()) {
    const share = value / scaledTotal;
    gini += (value - previous) / scaledTotal * index * (unitCount - index) / unitCount;
    hhi += share * share;
    cumulative += value;
    lorenz.push({ unitShare: (index + 1) / unitCount, valueShare: cumulative / scaledTotal });
    previous = value;
  }
  return { unitCount, total, gini, hhi, lorenz };
}

export interface SpatialAdjacency {
  version: string;
  grain: string;
  /** Undirected binary neighbors. An empty row records a unit with geometry and no neighbors. */
  neighbors: Readonly<Record<string, readonly string[]>>;
}

export interface SpatialObservation {
  id: string;
  value: number | null;
}

export interface MoranConfig {
  /** Use zero for point estimates only. */
  permutations?: number;
  seed?: number;
}

export interface MoranStatistic {
  statistic: number | null;
  expected: number | null;
  pValue: number | null;
}

export interface LocalMoranStatistic extends MoranStatistic {
  id: string;
  value: number;
  standardizedValue: number | null;
  spatialLag: number | null;
  quadrant: 'HH' | 'LL' | 'HL' | 'LH' | null;
  neighborCount: number;
  pAdjustedBh: number | null;
}

export interface MoranResult {
  version: string;
  grain: string;
  permutations: number;
  seed: number;
  global: MoranStatistic;
  local: LocalMoranStatistic[];
  weights: Array<{ id: string; neighbors: Array<{ id: string; weight: number }> }>;
  isolates: string[];
  missingGeometry: string[];
  missingValues: string[];
  geometryWithoutObservations: string[];
  warnings: string[];
}

export function validateSpatialAdjacency(adjacency: SpatialAdjacency): void {
  if (!adjacency || typeof adjacency.version !== 'string' || !adjacency.version.trim()
    || typeof adjacency.grain !== 'string' || !adjacency.grain.trim()) {
    throw new Error('Informe a versão e o grão geográfico da vizinhança espacial.');
  }
  const graph = adjacency.neighbors;
  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
    throw new Error('Informe a lista de vizinhos por código geográfico.');
  }
  const links = new Map<string, Set<string>>();
  for (const [id, adjacent] of Object.entries(graph)) {
    if (!id.trim() || !Array.isArray(adjacent)
      || adjacent.some((neighbor) => typeof neighbor !== 'string' || !neighbor.trim())) {
      throw new Error('A vizinhança deve identificar as unidades e seus vizinhos por códigos de texto.');
    }
    const unique = new Set(adjacent);
    if (unique.size !== adjacent.length || unique.has(id)) {
      throw new Error(`A unidade “${id}” possui vizinhos duplicados ou é vizinha de si mesma.`);
    }
    links.set(id, unique);
  }
  for (const [id, adjacent] of links) {
    for (const neighbor of adjacent) {
      if (!links.get(neighbor)?.has(id)) {
        throw new Error(`A vizinhança entre “${id}” e “${neighbor}” deve existir nos dois sentidos.`);
      }
    }
  }
}

function standardize(values: readonly number[]): number[] | null {
  let scale = 0;
  const origin = values[0];
  const deviations = values.map((value) => {
    const delta = value - origin;
    scale = Math.max(scale, Math.abs(delta));
    return delta;
  });
  if (!scale) return null;
  if (!Number.isFinite(scale)) {
    const max = values.reduce((current, value) => Math.max(current, Math.abs(value)), 0);
    return standardize(values.map((value) => value / max));
  }
  const scaled = deviations.map((value) => value / scale);
  const mean = scaled.reduce((sum, value) => sum + value, 0) / values.length;
  const centered = scaled.map((value) => value - mean);
  const sd = Math.sqrt(centered.reduce((sum, value) => sum + value * value, 0) / values.length);
  return centered.map((value) => value / sd);
}

// Park–Miller with the 48271 multiplier. Rejection makes each bounded draw uniform
// over the accepted integer range; the multiplication is exact in a JS number.
function spatialRandom(seed: number) {
  const modulus = 2_147_483_647;
  const range = modulus - 1;
  let state = seed % range + 1;
  return (limit: number) => {
    const accepted = range - range % limit;
    let draw: number;
    do {
      state = (state * 48_271) % modulus;
      draw = state - 1;
    } while (draw >= accepted);
    return draw % limit;
  };
}

function spatialLag(values: ArrayLike<number>, neighbors: readonly number[]) {
  let sum = 0;
  for (const neighbor of neighbors) sum += values[neighbor];
  return sum / neighbors.length;
}

function globalMoran(values: ArrayLike<number>, neighbors: readonly number[][]) {
  let sum = 0;
  for (const [i, adjacent] of neighbors.entries()) sum += values[i] * spatialLag(values, adjacent);
  return sum / values.length;
}

function asExtreme(simulated: number, observed: number, expected: number) {
  const tolerance = 32 * Number.EPSILON * (Math.abs(simulated) + Math.abs(observed) + Math.abs(expected));
  return Math.abs(simulated - expected) + tolerance >= Math.abs(observed - expected);
}

function permuteGlobal(
  z: number[], neighbors: number[][], observed: number, expected: number,
  permutations: number, random: ReturnType<typeof spatialRandom>,
) {
  const samples = new Float64Array(z.length);
  let extreme = 0;
  for (let draw = 0; draw < permutations; draw += 1) {
    samples.set(z);
    for (let i = samples.length - 1; i > 0; i -= 1) {
      const j = random(i + 1);
      const value = samples[i];
      samples[i] = samples[j];
      samples[j] = value;
    }
    if (asExtreme(globalMoran(samples, neighbors), observed, expected)) extreme += 1;
  }
  return (extreme + 1) / (permutations + 1);
}

function permuteLocal(
  z: number[], rows: LocalMoranStatistic[], permutations: number, random: ReturnType<typeof spatialRandom>,
) {
  const pool = Int32Array.from({ length: z.length - 1 }, (_, index) => index);
  const swaps = new Int32Array(pool.length);
  for (const [focal, row] of rows.entries()) {
    let extreme = 0;
    for (let draw = 0; draw < permutations; draw += 1) {
      let sum = 0;
      for (let i = 0; i < row.neighborCount; i += 1) {
        const j = i + random(pool.length - i);
        const picked = pool[j];
        swaps[i] = j;
        pool[j] = pool[i];
        pool[i] = picked;
        sum += z[picked + Number(picked >= focal)];
      }
      for (let i = row.neighborCount - 1; i >= 0; i -= 1) {
        const j = swaps[i];
        const picked = pool[i];
        pool[i] = pool[j];
        pool[j] = picked;
      }
      const simulated = z[focal] * (sum / row.neighborCount);
      if (asExtreme(simulated, row.statistic!, row.expected!)) extreme += 1;
    }
    row.pValue = (extreme + 1) / (permutations + 1);
  }
  const ranked = [...rows].sort((a, b) => a.pValue! - b.pValue!);
  let adjusted = 1;
  for (let i = ranked.length - 1; i >= 0; i -= 1) {
    adjusted = Math.min(adjusted, ranked[i].pValue! * ranked.length / (i + 1));
    ranked[i].pAdjustedBh = adjusted;
  }
}

function quadrant(value: number, lag: number): LocalMoranStatistic['quadrant'] {
  if (value === 0 || lag === 0) return null;
  if (value > 0) return lag > 0 ? 'HH' : 'HL';
  return lag > 0 ? 'LH' : 'LL';
}

/**
 * Uses complete observation rows and row-standardized binary weights. Units
 * without geometry or an effective neighbor are excluded from the mean,
 * variance, permutation pools and tests. Input order has no effect.
 *
 * Global permutations shuffle all values across the fixed graph. Local
 * permutations hold the focal value fixed and draw distinct neighbors from
 * the other units. Two-sided p-values count distances from the corresponding
 * analytic null expectation, include ties and use the plus-one correction.
 */
export function fitMoran(
  observations: readonly SpatialObservation[], adjacency: SpatialAdjacency, config: MoranConfig = {},
): MoranResult {
  const { permutations = 999, seed = 1 } = config;
  if (!Number.isSafeInteger(permutations) || permutations < 0) {
    throw new Error('O número de permutações deve ser um inteiro não negativo.');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xFFFFFFFF) {
    throw new Error('A semente das permutações deve ser um inteiro de 32 bits sem sinal.');
  }
  validateSpatialAdjacency(adjacency);
  const values = new Map<string, number | null>();
  for (const { id, value } of observations) {
    if (typeof id !== 'string' || !id.trim()) throw new Error('Cada unidade espacial requer um código geográfico.');
    if (values.has(id)) throw new Error(`O código geográfico “${id}” tem mais de uma observação.`);
    values.set(id, typeof value === 'number' && Number.isFinite(value) ? value : null);
  }
  const known = new Set(Object.keys(adjacency.neighbors));
  const observed = [...values.keys()].sort();
  const missingGeometry = observed.filter((id) => !known.has(id));
  const missingValues = observed.filter((id) => values.get(id) === null);
  const geometryWithoutObservations = [...known].filter((id) => !values.has(id)).sort();
  const eligible = new Set(observed.filter((id) => known.has(id) && values.get(id) !== null));
  const links = new Map([...eligible].map((id) => [id, adjacency.neighbors[id].filter((neighbor) => eligible.has(neighbor)).sort()]));
  const isolates = [...eligible].filter((id) => !links.get(id)!.length);
  const effective = [...eligible].filter((id) => links.get(id)!.length > 0);
  const indexes = new Map(effective.map((id, i) => [id, i]));
  const neighbors = effective.map((id) => links.get(id)!.map((neighbor) => indexes.get(neighbor)!));
  const weights = effective.map((id) => ({
    id,
    neighbors: links.get(id)!.map((neighbor) => ({ id: neighbor, weight: 1 / links.get(id)!.length })),
  }));
  const warnings: string[] = [];
  if (missingGeometry.length) warnings.push(`${missingGeometry.length} unidades observadas sem código correspondente na geografia.`);
  if (missingValues.length) warnings.push(`${missingValues.length} unidades observadas sem valor finito.`);
  if (isolates.length) warnings.push(`${isolates.length} unidades com geometria e valor ficaram sem vizinhos efetivos e foram excluídas do Moran.`);
  const data = effective.map((id) => values.get(id)!);
  const z = effective.length >= 2 ? standardize(data) : null;
  if (!z) {
    warnings.push(effective.length < 2
      ? 'O Moran requer pelo menos duas unidades observadas ligadas pela vizinhança.'
      : 'O Moran requer variação entre as unidades observadas ligadas pela vizinhança.');
  }
  const n = effective.length;
  const global = {
    statistic: z ? globalMoran(z, neighbors) : null,
    expected: z ? -1 / (n - 1) : null,
    pValue: null as number | null,
  };
  const local: LocalMoranStatistic[] = effective.map((id, index) => {
    const value = z?.[index] ?? null;
    const lag = z ? spatialLag(z, neighbors[index]) : null;
    return {
      id, value: data[index], standardizedValue: value, spatialLag: lag,
      statistic: value !== null && lag !== null ? value * lag : null,
      expected: value !== null ? -(value * value) / (n - 1) : null,
      quadrant: value !== null && lag !== null ? quadrant(value, lag) : null,
      neighborCount: neighbors[index].length, pValue: null, pAdjustedBh: null,
    };
  });
  if (z && permutations) {
    const random = spatialRandom(seed);
    global.pValue = permuteGlobal(z, neighbors, global.statistic!, global.expected!, permutations, random);
    permuteLocal(z, local, permutations, random);
  }
  return {
    version: adjacency.version, grain: adjacency.grain, permutations, seed, global, local, weights,
    isolates, missingGeometry, missingValues, geometryWithoutObservations, warnings,
  };
}

export interface MoranGlobalInference {
  variance: number;
  sd: number;
  zScore: number;
  regime: 'dispersed' | 'random' | 'clustered';
  pNormalTwoSided: number;
}

const CRITICAL_Z_10 = 1.6448536269514722;

/**
 * Computes the analytical randomization variance and Z-score of Global Moran's I
 * following Cliff & Ord (1981), falling back cleanly to normal-assumption variance
 * when n < 4 or moments degenerate. Returns null when undefined (variance <= 0).
 */
export function computeMoranGlobalZScore(
  fit: Pick<MoranResult, 'global' | 'local' | 'weights'>,
): MoranGlobalInference | null {
  const n = fit.local.length;
  const statistic = fit.global.statistic;
  const expected = fit.global.expected;
  if (n < 2 || statistic === null || expected === null || !Number.isFinite(statistic)) {
    return null;
  }

  const indexById = new Map(fit.local.map((row, idx) => [row.id, idx]));
  const weightMatrix: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (const row of fit.weights) {
    const i = indexById.get(row.id);
    if (i === undefined) continue;
    for (const edge of row.neighbors) {
      const j = indexById.get(edge.id);
      if (j !== undefined) weightMatrix[i]![j] = edge.weight;
    }
  }

  let s0 = 0;
  let s1 = 0;
  const rowSum = Array<number>(n).fill(0);
  const colSum = Array<number>(n).fill(0);

  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const wij = weightMatrix[i]![j]!;
      const wji = weightMatrix[j]![i]!;
      s0 += wij;
      rowSum[i] += wij;
      colSum[j] += wij;
      s1 += (wij + wji) * (wij + wji);
    }
  }
  s1 *= 0.5;
  if (s0 <= 0) return null;

  let s2 = 0;
  for (let i = 0; i < n; i += 1) {
    const combined = rowSum[i]! + colSum[i]!;
    s2 += combined * combined;
  }

  let sumZ2 = 0;
  let sumZ4 = 0;
  for (const row of fit.local) {
    const z = row.standardizedValue;
    if (z === null || !Number.isFinite(z)) return null;
    sumZ2 += z * z;
    sumZ4 += z * z * z * z;
  }
  if (sumZ2 <= 0) return null;

  const s0Sq = s0 * s0;
  const b2 = (n * sumZ4) / (sumZ2 * sumZ2);
  let variance = Number.NaN;

  if (n >= 4) {
    const term1 = n * ((n * n - 3 * n + 3) * s1 - n * s2 + 3 * s0Sq);
    const term2 = b2 * ((n * n - n) * s1 - 2 * n * s2 + 6 * s0Sq);
    const denom = (n - 1) * (n - 2) * (n - 3) * s0Sq;
    const expectedSq = denom > 0 ? (term1 - term2) / denom : Number.NaN;
    variance = expectedSq - expected * expected;
  }

  if (!Number.isFinite(variance) || variance <= 1e-16) {
    const normDenom = (n * n - 1) * s0Sq;
    if (normDenom > 0) {
      variance = (n * n * s1 - n * s2 + 3 * s0Sq) / normDenom - expected * expected;
    }
  }

  if (!Number.isFinite(variance) || variance <= 1e-16) return null;
  const sd = Math.sqrt(variance);
  const zScore = (statistic - expected) / sd;
  if (!Number.isFinite(zScore)) return null;

  const regime: MoranGlobalInference['regime'] =
    zScore > CRITICAL_Z_10 ? 'clustered' : zScore < -CRITICAL_Z_10 ? 'dispersed' : 'random';
  const pNormalTwoSided = Math.min(1, Math.max(0, 2 * (1 - jStat.normal.cdf(Math.abs(zScore), 0, 1))));

  return { variance, sd, zScore, regime, pNormalTwoSided };
}
