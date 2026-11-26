import { describe, expect, it } from 'vitest';
import { findWorldLocationColumn, isWorldLocationColumn, resolveWorldLocation, WORLD_COUNTRIES } from './worldLocations';

describe('reconhecimento internacional', () => {
  it.each(['Brasil', 'Brazil', 'BR', 'BRA', '076', '76', 'BRA - Brasil'])('associa %s ao Brasil', (value) => {
    expect(resolveWorldLocation(value)).toMatchObject({ kind: 'country', country: { iso3: 'BRA', continent: 'South America' } });
  });
  it('resolve nomes internacionais e continentes sem interpretar UFs ou IDs como países', () => {
    expect(resolveWorldLocation('États-Unis')).toMatchObject({ kind: 'country', country: { iso3: 'USA' } });
    expect(resolveWorldLocation('França')).toMatchObject({ kind: 'country', country: { iso3: 'FRA' } });
    expect(resolveWorldLocation('578')).toMatchObject({ kind: 'country', country: { iso3: 'NOR' } });
    expect(resolveWorldLocation('América do Sul')).toEqual({ kind: 'continent', continent: 'South America' });
    expect(resolveWorldLocation('WLD')).toEqual({ kind: 'world' });
    expect(isWorldLocationColumn('UF', ['BA', 'SE'])).toBe(false);
    expect(isWorldLocationColumn('Grupo', ['BA', 'SP'])).toBe(false);
    expect(isWorldLocationColumn('id', ['076', '840'])).toBe(false);
    expect(findWorldLocationColumn([{ name: 'ano' }, { name: 'country_code' }], [['2020', 'BRA'], ['2021', 'USA']])).toBe(1);
    expect(new Set(WORLD_COUNTRIES.map(({ iso3 }) => iso3)).size).toBe(WORLD_COUNTRIES.length);
    expect(WORLD_COUNTRIES.find(({ iso3 }) => iso3 === 'AUS')?.name).toBe('Austrália');
  });
});
