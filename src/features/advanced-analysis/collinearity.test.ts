import { describe, expect, it } from 'vitest';
import { diagnoseCollinearity } from './collinearity';
import { fitGlm, fitLinear } from './models';
import { fitFixedEffectsPoisson } from './panel';

describe('diagnoseCollinearity — aponta exatamente o que modificar', () => {
  it('identifica variável constante (sem variação)', () => {
    const matrix = [
      [1, 10, 2023],
      [1, 20, 2023],
      [1, 30, 2023],
      [1, 40, 2023],
    ];
    const msg = diagnoseCollinearity({
      matrix,
      terms: ['(Intercept)', 'cobertura_aps', 'ano'],
    });
    expect(msg).toContain('“ano”');
    expect(msg).toMatch(/Remova/i);
  });

  it('identifica par exatamente colinear na regressão linear', () => {
    expect(() =>
      fitLinear({
        model: 'linear',
        variance: 'model',
        terms: ['(Intercept)', 'taxa_a', 'taxa_b'],
        matrix: [
          [1, 1, 2],
          [1, 2, 4],
          [1, 3, 6],
          [1, 4, 8],
          [1, 5, 10],
        ],
        y: [10, 12, 14, 17, 19],
      }),
    ).toThrow(/“taxa_b”.*“taxa_a”|“taxa_a”.*“taxa_b”/);
  });

  it('identifica combinação linear de 3+ termos (ex.: total = homens + mulheres)', () => {
    const matrix = [
      [1, 10, 5, 15],
      [1, 12, 8, 20],
      [1, 15, 3, 18],
      [1, 9, 11, 20],
      [1, 14, 6, 20],
    ];
    const msg = diagnoseCollinearity({
      matrix,
      terms: ['(Intercept)', 'homens', 'mulheres', 'total'],
    });
    expect(msg).toContain('“total”');
    expect(msg).toContain('“homens”');
    expect(msg).toContain('“mulheres”');
    expect(msg).toMatch(/Remova “total”/i);
  });

  it('identifica interação redundante ou sem variação', () => {
    const matrix = [
      [1, 1, 0, 0],
      [1, 0, 1, 0],
      [1, 1, 0, 0],
      [1, 0, 1, 0],
      [1, 0, 0, 0],
    ];
    const msg = diagnoseCollinearity({
      matrix,
      terms: ['(Intercept)', 'sexo [M]', 'turno [Noite]', 'sexo [M]:turno [Noite]'],
    });
    expect(msg).toContain('interação sexo × turno');
    expect(msg).toMatch(/Remova/i);
  });

  it('identifica separação perfeita em desfecho binário', () => {
    expect(() =>
      fitGlm({
        model: 'logistic',
        variance: 'model',
        terms: ['(Intercept)', 'hospital [H2]', 'idade'],
        matrix: [
          [1, 0, 20],
          [1, 0, 30],
          [1, 0, 40],
          [1, 0, 50],
          [1, 1, 25],
          [1, 1, 35],
          [1, 1, 45],
          [1, 1, 55],
        ],
        y: [0, 0, 1, 1, 1, 1, 1, 1],
      }),
    ).toThrow(/hospital/i);
  });

  it('identifica preditor invariante dentro dos efeitos fixos do painel PPML', () => {
    expect(() =>
      fitFixedEffectsPoisson(
        {
          model: 'poisson',
          variance: 'model',
          terms: ['cobertura_aps', 'regiao [Nordeste]'],
          matrix: [
            [50, 1],
            [60, 1],
            [65, 1],
            [70, 0],
            [80, 0],
            [85, 0],
          ],
          y: [10, 14, 18, 20, 25, 29],
        },
        [{ name: 'uf', values: ['BA', 'BA', 'BA', 'SP', 'SP', 'SP'] }],
      ),
    ).toThrow(/“regiao”.*uf|uf.*“regiao”/i);
  });
});
