import { describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog } from './catalog';
import { availabilityWindow, coverageVariables, dayCoverage, monthCoverage, outsidePeriod, periodDays } from './periodCoverage';
import type { VariableCatalog } from './types';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);
const v = (id: string) => index.byId.get(id)!;

describe('cobertura do período', () => {
  it('lê ano, mês e dia do catálogo e ignora calendário, colunas calculadas e estáticas', () => {
    expect(availabilityWindow(v('sih_recorte_j86'))).toMatchObject({ inicio: '2008-01-01', fim: '2026-09-30' });
    expect(availabilityWindow(v('ibge_populacao'))).toMatchObject({ inicio: '2000-01-01', fim: '2026-12-31', lacunas: ['2007', '2023'] });
    expect(availabilityWindow(v('cal_dia_seguinte_feriado'))).toBeNull();
    expect(availabilityWindow(v('geo_municipio_nome'))).toBeNull();
    expect(availabilityWindow(v('deriv_taxa'))).toBeNull();
  });

  it('verde quando todas têm dados, amarelo com as que faltam, apagado quando nenhuma', () => {
    const itens = coverageVariables([v('sih_recorte_j86'), v('ibge_populacao'), v('cal_carnaval')]);
    expect(itens.map((i) => i.variavel.id)).toEqual(['sih_recorte_j86', 'ibge_populacao']);
    expect(monthCoverage(itens, '2024-05')?.status).toBe('todas');
    // 2023: sem estimativa oficial de população municipal (lacuna do IBGE).
    const lacuna = monthCoverage(itens, '2023-05')!;
    expect(lacuna.status).toBe('parcial');
    expect(lacuna.faltando.map((x) => x.id)).toEqual(['ibge_populacao']);
    // 2007: antes do SIH (2008) e lacuna da população.
    expect(monthCoverage(itens, '2007-03')?.status).toBe('nenhuma');
    expect(monthCoverage(coverageVariables([v('cal_carnaval')]), '2024-01')).toBeNull();
  });

  it('período escolhido: amarelo para quem cobre só parte, vermelho para quem não tem nada nele', () => {
    const itens = coverageVariables([v('sih_recorte_j86'), v('ibge_populacao'), v('sim_j86_cb')]);
    expect(outsidePeriod(itens, '2010-01', '2020-12').map((f) => f.variavel.id)).toEqual([]);
    const parcial = outsidePeriod(itens, '2005-01', '2024-12');
    expect(parcial.map((f) => [f.variavel.id, f.semDados, f.motivo])).toEqual([
      ['sih_recorte_j86', false, 'só de jan/2008 a set/2026'],
      ['ibge_populacao', false, 'sem 2007, 2023'],
    ]);
    const nada = outsidePeriod(itens, '2000-01', '2006-12');
    expect(nada.find((f) => f.variavel.id === 'sih_recorte_j86')?.semDados).toBe(true);
  });

  it('por dia: o período vai do dia_inicio ao dia_fim e o calendário diário tem cobertura', () => {
    expect(periodDays({ inicio: '2024-01', fim: '2024-02' })).toEqual(['2024-01-01', '2024-02-29']);
    expect(periodDays({ inicio: '2024-01', fim: '2024-02', dia_inicio: 15, dia_fim: 10 })).toEqual(['2024-01-15', '2024-02-10']);
    const itens = coverageVariables([v('sih_recorte_j86'), v('ibge_populacao')]);
    expect(dayCoverage(itens, '2024-03-15')?.status).toBe('todas');
    expect(dayCoverage(itens, '2023-03-15')?.status).toBe('parcial');
    expect(outsidePeriod(itens, '2024-01-15', '2024-02-10')).toEqual([]);
  });
});
