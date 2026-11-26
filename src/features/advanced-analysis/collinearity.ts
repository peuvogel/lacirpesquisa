/**
 * Pinpoints the exact variables, categories, or interactions causing rank
 * deficiency, zero variance, collinearity, or binary separation so the UI can
 * always tell the user specifically what to modify or remove.
 */

function isInterceptTerm(term: string): boolean {
  return term === '(Intercept)' || term === '(Intercepto)';
}

function stripTermDecorators(raw: string): string {
  const trimmed = raw.trim();
  const bracketIdx = trimmed.indexOf(' [');
  if (bracketIdx > 0) return trimmed.slice(0, bracketIdx).trim();
  const logMatch = trimmed.match(/^log\((.+)\)$/);
  if (logMatch) return logMatch[1]!.trim();
  const splineMatch = trimmed.match(/^rcs\(([^,]+),/);
  if (splineMatch) return splineMatch[1]!.trim();
  const scaleMatch = trimmed.match(/^(.+?)\s*\/\s*[\d.,]+$/);
  if (scaleMatch) return scaleMatch[1]!.trim();
  return trimmed;
}

export function formatTermDisplay(term: string): { label: string; baseVar: string; isInteraction: boolean } {
  const trimmed = term.trim();
  if (trimmed.includes(':') && !trimmed.startsWith('série:')) {
    const parts = trimmed.split(':').map(stripTermDecorators);
    const label = parts.join(' × ');
    return { label: `interação ${label}`, baseVar: label, isInteraction: true };
  }
  const baseVar = stripTermDecorators(trimmed);
  return { label: baseVar, baseVar, isInteraction: false };
}

function joinQuoted(items: readonly string[]): string {
  const unique = [...new Set(items.filter(Boolean))].slice(0, 4).map((item) => `“${item}”`);
  if (unique.length === 0) return '';
  if (unique.length === 1) return unique[0]!;
  if (unique.length === 2) return `${unique[0]} e ${unique[1]}`;
  return `${unique.slice(0, -1).join(', ')} e ${unique[unique.length - 1]}`;
}

export interface CollinearityDiagnosisOptions {
  matrix: readonly (readonly number[])[];
  terms?: readonly string[];
  weights?: readonly number[];
  y?: readonly number[];
  binaryOutcome?: boolean;
  contextPrefix?: string;
}

/**
 * Analyzes a weighted design matrix to identify zero-variance columns, exact
 * collinearity (pairwise or multi-term via Modified Gram–Schmidt back-substitution),
 * insufficient sample size, or binary separation.
 */
export function diagnoseCollinearity({
  matrix,
  terms,
  weights,
  y,
  binaryOutcome = false,
  contextPrefix = 'Colinearidade ou falta de variação',
}: CollinearityDiagnosisOptions): string {
  const n = matrix.length;
  const p = matrix[0]?.length ?? 0;
  if (!n || !p) {
    return `${contextPrefix}. Verifique se há observações e variáveis válidas no modelo.`;
  }

  const termNames = Array.from({ length: p }, (_, j) => terms?.[j] ?? `termo ${j + 1}`);
  const sqrtW = Array.from({ length: n }, (_, i) => {
    const w = weights ? weights[i] ?? 0 : 1;
    return w > 0 && Number.isFinite(w) ? Math.sqrt(w) : 0;
  });
  const activeRows = sqrtW.filter((s) => s > 0).length;

  if (activeRows < p) {
    return `${contextPrefix}: há ${p} termos estimados para apenas ${activeRows} observações válidas. Remova variáveis, reduza categorias ou exclua interações.`;
  }

  // 1. Check zero-variance / empty terms (excluding intercept)
  const constantTerms: string[] = [];
  const constantRawTerms: string[] = [];
  for (let j = 0; j < p; j += 1) {
    if (isInterceptTerm(termNames[j]!)) continue;
    let min = Infinity;
    let max = -Infinity;
    let normSq = 0;
    for (let i = 0; i < n; i += 1) {
      if (sqrtW[i] === 0) continue;
      const val = matrix[i]![j]!;
      if (val < min) min = val;
      if (val > max) max = val;
      const scaled = val * sqrtW[i]!;
      normSq += scaled * scaled;
    }
    if (normSq === 0 || max - min <= 1e-12) {
      constantRawTerms.push(termNames[j]!);
      constantTerms.push(formatTermDisplay(termNames[j]!).label);
    }
  }

  if (constantTerms.length > 0) {
    const uniqueLabels = [...new Set(constantTerms)];
    const plural = uniqueLabels.length > 1;
    const rawDetail = constantRawTerms.length === 1 && constantRawTerms[0]!.includes(' [')
      ? ` (nível ${constantRawTerms[0]})`
      : '';
    return `${contextPrefix}: ${joinQuoted(uniqueLabels)}${rawDetail} não ${plural ? 'têm' : 'tem'} variação na amostra analisada. Remova ${plural ? 'essas variáveis/interações' : 'essa variável/interação'} do modelo ou amplie os filtros.`;
  }

  // 2. Modified Gram–Schmidt to find the first linearly dependent column and its exact linear contributors
  const basisCols: Float64Array[] = [];
  const basisIdx: number[] = [];
  const basisNorms: number[] = [];
  const R: number[][] = []; // R[m][colInBasis]

  for (let j = 0; j < p; j += 1) {
    const rawVec = new Float64Array(n);
    let normSq = 0;
    for (let i = 0; i < n; i += 1) {
      const cell = matrix[i]![j]! * sqrtW[i]!;
      rawVec[i] = cell;
      normSq += cell * cell;
    }
    const norm = Math.sqrt(normSq);
    if (norm === 0) {
      const info = formatTermDisplay(termNames[j]!);
      return `${contextPrefix}: “${info.label}” ficou zerada na estimação. Remova “${info.label}” do modelo.`;
    }

    const residual = Float64Array.from(rawVec);
    const rCol: number[] = [];
    for (let m = 0; m < basisCols.length; m += 1) {
      const q = basisCols[m]!;
      let dot = 0;
      for (let i = 0; i < n; i += 1) dot += q[i]! * residual[i]!;
      rCol.push(dot);
      for (let i = 0; i < n; i += 1) residual[i] -= dot * q[i]!;
    }

    let resNormSq = 0;
    for (let i = 0; i < n; i += 1) resNormSq += residual[i]! * residual[i]!;
    const resNorm = Math.sqrt(resNormSq);

    if (resNorm / norm < 1e-7) {
      // Back-substitute R_basis * coeffs = rCol to express column j in terms of original basis columns
      const k = basisCols.length;
      const coeffs = new Array<number>(k).fill(0);
      for (let m = k - 1; m >= 0; m -= 1) {
        let rhs = rCol[m]!;
        for (let c = m + 1; c < k; c += 1) {
          rhs -= R[m]![c]! * coeffs[c]!;
        }
        const diag = R[m]![m]!;
        coeffs[m] = Math.abs(diag) > 1e-12 ? rhs / diag : 0;
      }

      const depTerm = termNames[j]!;
      const depInfo = formatTermDisplay(depTerm);
      const contributors: string[] = [];
      for (let m = 0; m < k; m += 1) {
        const origIdx = basisIdx[m]!;
        const name = termNames[origIdx]!;
        if (isInterceptTerm(name)) continue;
        const contribution = Math.abs(coeffs[m]! * basisNorms[m]!) / norm;
        if (contribution > 1e-4) {
          contributors.push(formatTermDisplay(name).label);
        }
      }

      const uniqueContributors = [...new Set(contributors)].filter((label) => label !== depInfo.label);
      if (uniqueContributors.length === 0) {
        if (contributors.includes(depInfo.label)) {
          return `${contextPrefix}: termos redundantes dentro de “${depInfo.label}” (ex.: níveis sem contraste, faixa vazia ou nós da spline muito próximos). Revise a categoria de referência, os nós/faixas ou remova “${depInfo.label}”.`;
        }
        return `${contextPrefix}: “${depInfo.label}” é constante na amostra ponderada. Remova “${depInfo.label}” do modelo.`;
      }

      if (uniqueContributors.length === 1) {
        const other = uniqueContributors[0]!;
        return `${contextPrefix}: “${depInfo.label}” e “${other}” são colineares (uma determina exatamente a outra). Remova “${depInfo.label}” ou “${other}” do modelo.`;
      }

      return `${contextPrefix}: “${depInfo.label}” é combinação linear de ${joinQuoted(uniqueContributors)}. Remova “${depInfo.label}” (ou uma dessas variáveis/interações) do modelo.`;
    }

    // Accept column j into orthonormal basis
    const q = new Float64Array(n);
    for (let i = 0; i < n; i += 1) q[i] = residual[i]! / resNorm;
    basisCols.push(q);
    basisIdx.push(j);
    basisNorms.push(norm);
    for (let m = 0; m < R.length; m += 1) R[m]!.push(rCol[m]!);
    const newRow = new Array<number>(basisCols.length).fill(0);
    newRow[basisCols.length - 1] = resNorm;
    R.push(newRow);
  }

  // 3. Binary separation check (when design matrix is full rank but IRLS/Cholesky became singular)
  if (binaryOutcome && y && y.length === n) {
    const separated: string[] = [];
    for (let j = 0; j < p; j += 1) {
      if (isInterceptTerm(termNames[j]!)) continue;
      let countNonZero = 0;
      let eventsNonZero = 0;
      let isIndicator = true;
      for (let i = 0; i < n; i += 1) {
        const v = matrix[i]![j]!;
        if (v !== 0 && v !== 1) {
          isIndicator = false;
          break;
        }
        if (v === 1) {
          countNonZero += 1;
          if (y[i]! > 0) eventsNonZero += 1;
        }
      }
      if (isIndicator && countNonZero > 0 && (eventsNonZero === 0 || eventsNonZero === countNonZero)) {
        separated.push(termNames[j]!);
      }
    }
    if (separated.length > 0) {
      const bases = [...new Set(separated.map((t) => formatTermDisplay(t).label))];
      return `${contextPrefix}: separação perfeita detectada em ${joinQuoted(separated)} (todos os casos desse grupo têm o mesmo desfecho). Remova ${joinQuoted(bases)}, altere a categoria de referência ou agrupe níveis raros.`;
    }
  }

  return `${contextPrefix}. Remova termos redundantes, interações com células vazias ou categorias muito raras (termos atuais: ${joinQuoted(termNames.filter((t) => !isInterceptTerm(t)).map((t) => formatTermDisplay(t).label))}).`;
}

