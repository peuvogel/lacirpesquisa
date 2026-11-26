import { Matrix } from 'ml-matrix';
import { formatTermDisplay } from './collinearity';
import { summarizeGlm, validateGlmInput, weightedQr, type GlmInput } from './models';

interface Factor {
  name: string;
  values: string[];
}

function eligibleRows(y: number[], factors: Factor[]) {
  let indexes = y.map((_, index) => index);
  for (;;) {
    const eligible = factors.map(({ values }) => {
      const groups = new Map<string, { n: number; events: number }>();
      for (const index of indexes) {
        const group = values[index];
        const summary = groups.get(group);
        if (summary) {
          summary.n += 1;
          summary.events += y[index];
        } else groups.set(group, { n: 1, events: y[index] });
      }
      return new Set([...groups].filter(([, { n, events }]) => n > 1 && events > 0).map(([group]) => group));
    });
    const retained = indexes.filter((index) => factors.every(({ values }, j) => eligible[j].has(values[index])));
    if (retained.length === indexes.length) return indexes;
    indexes = retained;
  }
}

function compileFactors(factors: Factor[], indexes: number[]) {
  const encoded = factors.map(({ values }) => {
    const groups = new Map<string, number>();
    const codes = indexes.map((index) => {
      const group = values[index];
      if (!groups.has(group)) groups.set(group, groups.size);
      return groups.get(group)!;
    });
    return { codes, n: groups.size };
  });
  if (encoded.length === 1) return { encoded, components: 1, rank: encoded[0].n };
  const [a, b] = encoded;
  const parents = Array.from({ length: a.n + b.n }, (_, i) => i);
  function root(x: number) {
    let node = x;
    while (parents[node] !== node) {
      parents[node] = parents[parents[node]];
      node = parents[node];
    }
    return node;
  }
  for (const [i, code] of a.codes.entries()) parents[root(a.n + b.codes[i])] = root(code);
  const components = new Set(parents.map((_, i) => root(i))).size;
  return { encoded, components, rank: parents.length - components };
}

function residualize(values: number[][], weights: number[], factors: ReturnType<typeof compileFactors>['encoded']) {
  const residuals = values.map((row) => row.slice());
  const width = values[0].length;
  const totals = factors.map(({ codes, n }) => {
    const total = new Float64Array(n);
    for (const [i, code] of codes.entries()) total[code] += weights[i];
    return total;
  });
  const scale = new Float64Array(width).fill(1);
  for (const row of values) row.forEach((cell, j) => { scale[j] = Math.max(scale[j], Math.abs(cell)); });
  for (let pass = 0; pass < 1_000; pass += 1) {
    let correction = 0;
    for (const [d, { codes, n }] of factors.entries()) {
      const means = new Float64Array(n * width);
      for (const [i, code] of codes.entries()) {
        for (let j = 0; j < width; j += 1) means[code * width + j] += weights[i] / totals[d][code] * residuals[i][j];
      }
      for (const [i, code] of codes.entries()) {
        for (let j = 0; j < width; j += 1) residuals[i][j] -= means[code * width + j];
      }
      for (const [i, mean] of means.entries()) correction = Math.max(correction, Math.abs(mean) / scale[i % width]);
    }
    if (factors.length === 1 || correction < 1e-11) return residuals;
  }
  throw new Error('A remoção dos efeitos fixos não convergiu. Revise o suporte das unidades e dos períodos.');
}

export function fitFixedEffectsPoisson(raw: GlmInput, factors: Factor[], onTrace?: (text: string, kind?: 'step' | 'iter' | 'ok') => void) {
  if (raw.model !== 'poisson' || raw.variance === 'hac' || factors.length < 1 || factors.length > 2
    || factors.some(({ values }) => values.length !== raw.y.length || values.some((value) => !value))) {
    throw new Error('O Poisson com efeitos fixos requer uma ou duas colunas de agrupamento completas e aceita variância do modelo, HC0 ou por agrupamento.');
  }
  validateGlmInput(raw);
  const indexes = eligibleRows(raw.y, factors);
  if (!indexes.length) throw new Error('Nenhuma observação permaneceu após excluir níveis isolados ou sem eventos dos efeitos fixos.');
  const { encoded, rank, components } = compileFactors(factors, indexes);
  if (indexes.length - rank <= raw.terms.length) throw new Error('Há graus de liberdade insuficientes após absorver os efeitos fixos.');
  onTrace?.(`ppml.fe(n=${indexes.length}, absorbed=${rank}, components=${components})`, 'step');
  const input: GlmInput = {
    ...raw,
    y: indexes.map((i) => raw.y[i]), matrix: indexes.map((i) => raw.matrix[i]),
    offset: raw.offset && indexes.map((i) => raw.offset![i]),
    clusters: raw.clusters && indexes.map((i) => raw.clusters![i]),
  };
  const clusters = validateGlmInput(input);
  const offset = input.offset ?? input.y.map(() => 0);
  const total = input.y.reduce((sum, count) => sum + count, 0);
  const initialRate = Math.log(total / offset.reduce((sum, logExposure) => sum + Math.exp(logExposure), 0));
  let beta = input.terms.map(() => 0);
  const evaluate = (eta: number[]) => {
    const mean = eta.map((value) => Math.max(1e-15, Math.exp(value)));
    const deviance = 2 * mean.reduce((sum, fitted, i) => {
      const y = input.y[i];
      return sum + (y ? y * Math.log(y / fitted) : 0) - y + fitted;
    }, 0);
    return { eta, mean, deviance };
  };
  let fit = evaluate(offset.map((value) => value + initialRate));
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const working = fit.eta.map((value, i) => value - offset[i] + (input.y[i] - fit.mean[i]) / fit.mean[i]);
    const within = residualize(input.matrix.map((row, i) => [...row, working[i]]), fit.mean, encoded);
    const x = within.map((row) => row.slice(0, -1));
    const constantIdx = x[0]
      .map((_, j) => (x.every((row, i) => Math.abs(row[j]) < 1e-9 * (1 + Math.abs(input.matrix[i][j]))) ? j : -1))
      .filter((j) => j >= 0);
    if (constantIdx.length > 0) {
      const names = [...new Set(constantIdx.map((j) => formatTermDisplay(input.terms[j] ?? `termo ${j + 1}`).label))]
        .map((label) => `“${label}”`)
        .join(', ');
      const feNames = factors.map(({ name }) => name).join(' e ');
      throw new Error(
        `Sem variação dentro dos efeitos fixos (${feNames}): ${names}. Remova ${constantIdx.length > 1 ? 'essas variáveis' : 'essa variável'} dos preditores (termos constantes por unidade ou período já são absorvidos pelo efeito fixo).`,
      );
    }
    const { qr } = weightedQr(x, fit.mean, input.terms);
    const target = Matrix.columnVector(within.map((row, i) => row.at(-1)! * Math.sqrt(fit.mean[i])));
    let nextBeta = qr.solve(target).to1DArray();
    let next = evaluate(working.map((value, i) => offset[i] + value - within[i].at(-1)!
      + x[i].reduce((sum, cell, j) => sum + cell * nextBeta[j], 0)));
    for (let step = 0; step < 24 && (!Number.isFinite(next.deviance) || next.deviance > fit.deviance + 1e-8); step += 1) {
      nextBeta = nextBeta.map((value, i) => (value + beta[i]) / 2);
      next = evaluate(next.eta.map((value, i) => (value + fit.eta[i]) / 2));
    }
    if (!Number.isFinite(next.deviance) || next.deviance > fit.deviance + 1e-8) break;
    const stable = nextBeta.every((value, i) => Math.abs(value - beta[i]) <= 1e-9 * (1 + Math.abs(value)))
      && next.eta.every((value, i) => Math.abs(value - fit.eta[i]) <= 1e-8 * (1 + Math.abs(value)));
    fit = next;
    beta = nextBeta;
    if (onTrace && (iteration < 5 || iteration % 3 === 0 || stable)) {
      onTrace(`ppml.step(iter=${iteration + 1}) -> deviance=${fit.deviance.toFixed(2)}`, 'iter');
    }
    if (stable) {
      onTrace?.(`ppml.converged(iters=${iteration + 1}, residualize(${input.terms.length} cols))`, 'step');
      const matrix = residualize(input.matrix, fit.mean, encoded);
      const result = summarizeGlm({ ...input, matrix }, { ...fit, beta, weights: fit.mean }, undefined, clusters, rank);
      result.usedRows = indexes;
      result.fixedEffects = {
        columns: factors.map(({ name }) => name), levels: encoded.map(({ n }) => n), components,
        excluded: raw.y.length - indexes.length, excludedEvents: raw.y.reduce((sum, count) => sum + count, 0) - total,
      };
      if (components > 1) result.warnings.push(`Os efeitos fixos formam ${components} componentes sem ligação. Os coeficientes usam a variação dentro desses componentes.`);
      if (result.fixedEffects.excluded) result.warnings.push('Níveis com uma única observação ou sem eventos foram removidos iterativamente dos efeitos fixos.');
      return result;
    }
  }
  throw new Error('O Poisson com efeitos fixos não convergiu. Revise colinearidade, níveis esparsos e possível separação.');
}
