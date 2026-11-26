import { beforeAll, describe, expect, it } from 'vitest';
import {
  loadTerritoryModel, MACRORREGIOES, municipiosDaEscolha, repairMojibake, resolveTerritory, ufsDeBusca, type TerritoryModel,
} from './territorySelection';
import type { TerritoryPick } from './types';

let model: TerritoryModel;
beforeAll(async () => { model = await loadTerritoryModel(); });

const pick = (tipo: TerritoryPick['tipo'], codigo: string, rotulo = codigo): TerritoryPick => ({ tipo, codigo, rotulo });

describe('território do coletor', () => {
  it('carrega o crosswalk completo: 5.570 municípios, 450 Regiões de Saúde e 27 UFs', () => {
    expect(model.municipios.size).toBe(5570);
    expect(model.regioes.size).toBe(450);
    expect(model.ufs).toHaveLength(27);
    expect(new Set(MACRORREGIOES.flatMap(({ ufs }) => ufs)).size).toBe(27);
  });

  it('Brasil = todos os municípios; macrorregiões somam o Brasil sem sobreposição', () => {
    expect(resolveTerritory([pick('brasil', 'BR')], model).municipios).toHaveLength(5570);
    const parts = MACRORREGIOES.map(({ codigo }) => municipiosDaEscolha({ tipo: 'macrorregiao', codigo }, model).length);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(5570);
  });

  it('UF = soma das suas Regiões de Saúde = soma das suas Macros de Saúde', () => {
    for (const uf of ['SE', 'BA', 'SP', 'DF']) {
      const byUf = new Set(municipiosDaEscolha({ tipo: 'uf', codigo: uf }, model));
      const regions = [...model.regioes.entries()].filter(([, r]) => r.uf === uf).map(([code]) => code);
      const byRegions = new Set(regions.flatMap((codigo) => municipiosDaEscolha({ tipo: 'regiao-saude', codigo }, model)));
      const macros = [...model.macros.entries()].filter(([, m]) => m.uf === uf).map(([code]) => code);
      const byMacros = new Set(macros.flatMap((codigo) => municipiosDaEscolha({ tipo: 'macro-saude', codigo }, model)));
      expect(byRegions).toEqual(byUf);
      expect(byMacros).toEqual(byUf);
    }
    expect(municipiosDaEscolha({ tipo: 'uf', codigo: 'SE' }, model)).toHaveLength(75);
  });

  it('a união deduplica escolhas sobrepostas (UF + Região de Saúde + município da mesma UF)', () => {
    const se = municipiosDaEscolha({ tipo: 'uf', codigo: 'SE' }, model);
    const regiaoSe = [...model.regioes.entries()].find(([, r]) => r.uf === 'SE')![0];
    const resolved = resolveTerritory([pick('uf', 'SE', 'Sergipe'), pick('regiao-saude', regiaoSe), pick('municipio', '280030', 'Aracaju')], model);
    expect(resolved.municipios).toHaveLength(se.length);
    expect(resolved.ufs).toEqual(['SE']);
    expect(resolved.macrorregioes).toEqual(['Nordeste']);
    const mixed = resolveTerritory([pick('uf', 'SE'), pick('municipio', '292740', 'Salvador')], model);
    expect(mixed.municipios).toHaveLength(se.length + 1);
    expect(mixed.ufs).toEqual(['SE', 'BA']); // ordem do código IBGE (28, 29)
  });

  it('UFs de busca = território + vizinhas (ou todas as 27)', () => {
    expect(ufsDeBusca(['SE'], model, false)).toEqual(['AL', 'SE', 'BA']);
    expect(ufsDeBusca(['SE'], model, true)).toHaveLength(27);
    expect(model.municipios.get('280030')?.cod7).toBe('2800308');
  });

  it('repara nomes com UTF-8 lido como Latin-1 no crosswalk', () => {
    expect(repairMojibake('Cafã©')).toBe('Café');
    expect(repairMojibake('Mã©Dio Amazonas')).toBe('Médio Amazonas');
    expect(repairMojibake('Triã¢Ngulo')).toBe('Triângulo');
    expect(repairMojibake('Rio Negro E Solimãµes')).toBe('Rio Negro E Solimões');
    expect([...model.regioes.values()].some(({ nome }) => /ã[\u0080-¿]/.test(nome))).toBe(false);
  });
});

describe('cliques do mapa (inclusão e exclusão)', () => {
  it('exclui um município de uma UF inteira e o inclui de volta', async () => {
    const { toggleMunicipioPick, toggleUfPick } = await import('./territorySelection');
    let picks = toggleUfPick([], 'SE', model);
    expect(resolveTerritory(picks, model).municipios).toHaveLength(75);
    picks = toggleMunicipioPick(picks, '280030', true, model);
    const sem = resolveTerritory(picks, model);
    expect(sem.municipios).toHaveLength(74);
    expect(sem.municipios).not.toContain('280030');
    expect(sem.rotulo).toBe('Sergipe, exceto Aracaju (SE)');
    picks = toggleMunicipioPick(picks, '280030', false, model);
    expect(resolveTerritory(picks, model).municipios).toHaveLength(75);
    picks = toggleUfPick(picks, 'SE', model);
    expect(resolveTerritory(picks, model).municipios).toHaveLength(0);
  });

  it('remove uma UF que veio do Brasil inteiro com uma única exclusão', async () => {
    const { toggleUfPick } = await import('./territorySelection');
    const picks = toggleUfPick([{ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil' }], 'SP', model);
    expect(picks.filter(({ excluir }) => excluir)).toEqual([{ tipo: 'uf', codigo: 'SP', rotulo: 'São Paulo', excluir: true }]);
    expect(resolveTerritory(picks, model).municipios).toHaveLength(5570 - 645);
  });
});
