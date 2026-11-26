import { Matrix } from 'ml-matrix';
import { fitMean, validateGlmInput, type GlmInput } from './models';

export function prepareBinaryClusters(input: GlmInput) {
  validateGlmInput(input);
  const { matrix, y, terms, clusters } = input;
  if (input.offset || input.trials || !clusters) throw new Error('Modelos logísticos agrupados exigem um desfecho binário e um identificador do grupo.');
  const byCluster = new Map<string, number[]>();
  for (const [index, name] of clusters.entries()) {
    const indices = byCluster.get(name);
    if (indices) indices.push(index);
    else byCluster.set(name, [index]);
  }
  const groups = [...byCluster.values()];
  if (groups.length < 2) throw new Error('São necessários pelo menos dois agrupamentos distintos.');
  const scales = terms.map((_, j) => Math.sqrt(matrix.reduce((sum, row) => sum + (row[j] / Math.sqrt(y.length)) ** 2, 0)) || 1);
  const design = matrix.map((row) => row.map((value, j) => value / scales[j]));
  const initial = fitMean({ ...input, matrix: design });
  const maxSize = groups.reduce((max, group) => Math.max(max, group.length), 0);
  const singletonGroups = groups.filter((group) => group.length === 1).length;
  return { groups, scales, design, initial, maxSize, singletonGroups };
}

export function unscaleCovariance(covariance: Matrix, scales: number[]) {
  return new Matrix(scales.map((scale, i) => scales.map((other, j) => covariance.get(i, j) / scale / other)));
}
