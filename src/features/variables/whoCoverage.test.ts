import { describe, expect, it } from 'vitest';
import { countriesWithData, countriesWithoutData, loadWhoCoverage } from './whoCoverage';
import { COUNTRIES } from './countries';

describe('cobertura do WHO Mortality Database', () => {
  it('liga os países da OMS aos ISO3 do site e diz quem fica sem dado no período', async () => {
    const coverage = await loadWhoCoverage();
    // Sem país no site: territórios ultramarinos, partes do Reino Unido, unidades extintas e ilhas fora do mapa do site.
    expect([...coverage.semIso3].sort()).toEqual(['French Guiana', 'Guadeloupe', 'Maldives', 'Martinique', 'Mauritius', 'Mayotte', 'Netherlands Antilles',
      'Reunion', 'Rodrigues', 'Serbia and Montenegro, Former', 'Seychelles', 'United Kingdom, England and Wales', 'United Kingdom, Northern Ireland', 'United Kingdom, Scotland']);
    expect(coverage.anos.has('GBR')).toBe(true);
    expect(coverage.anos.get('BRA')).toEqual(expect.arrayContaining([2000, 2010, 2020]));
    expect(coverage.anos.size).toBeGreaterThan(120);
    const sem = countriesWithoutData(coverage, ['BRA', 'ARG', 'NGA'], 2015, 2020);
    expect(sem).not.toContain('BRA');
    expect(sem).not.toContain('ARG');
  });

  it('o globo acende só quem reportou à OMS no período (não o mundo inteiro)', async () => {
    const coverage = await loadWhoCoverage();
    const com = countriesWithData(coverage, 2022, 2022);
    expect(com.has('BRA')).toBe(true);
    expect(com.size).toBeGreaterThan(30);
    expect(com.size).toBeLessThan(COUNTRIES.length);
    for (const iso of countriesWithoutData(coverage, [], 2022, 2022)) expect(com.has(iso)).toBe(false);
  });
});
