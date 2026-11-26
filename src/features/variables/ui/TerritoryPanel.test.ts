import { beforeAll, describe, expect, it } from 'vitest';
import catalogJson from '../catalog.json';
import { indexCatalog } from '../catalog';
import { buildWorkbookPreview } from '../preview';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from '../recipe';
import { generateScript } from '../scriptGenerator';
import { loadTerritoryModel, resolveTerritory, rotuloEscolha, ufsDeBusca, type TerritoryModel } from '../territorySelection';
import type { CollectionRecipe, TerritoryPick, VariableCatalog } from '../types';
import { buildTerritoryTree, picksFromTree, searchLocations, searchMunicipios, treeIdsFromPicks, ufOfQuery } from './TerritoryPanel';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);
let model: TerritoryModel;
beforeAll(async () => { model = await loadTerritoryModel(); });

const SERRINHA_BA = '293050';
const REGIAO_SERRINHA = '29025';

function recipeFor(picks: TerritoryPick[], variaveis: string[]): CollectionRecipe {
  const resolved = resolveTerritory(picks, model);
  return {
    versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-25T12:00:00.000Z', variaveis,
    territorio: { selecoes: picks, municipios: resolved.municipios, referencia: 'residencia', ufs_busca: ufsDeBusca(resolved.ufs, model, true), busca_completa: true },
    periodo: { inicio: '2023-01', fim: '2023-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 6 },
    saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: DEFAULT_CALENDAR, comparacoes: [], paises: [],
  };
}

describe('território: um município só (Serrinha, BA)', () => {
  it('o município entra sozinho na prévia e no script', () => {
    const pick: TerritoryPick = { tipo: 'municipio', codigo: SERRINHA_BA, rotulo: rotuloEscolha('municipio', SERRINHA_BA, model) };
    const recipe = recipeFor([pick], ['ibge_populacao', 'cnes_tomografos']);
    expect(recipe.territorio.municipios).toEqual([SERRINHA_BA]);
    const [dados] = buildWorkbookPreview(recipe, index, model);
    expect(dados!.preview.totalRows).toBe(1);
    expect(new Set(dados!.preview.rows.map((row) => row[0]))).toEqual(new Set([SERRINHA_BA]));
    const { config } = generateScript({ recipe, index, model });
    const embutido = config as { receita: CollectionRecipe; geo: { municipios: Record<string, unknown> } };
    expect(embutido.receita.territorio.municipios).toEqual([SERRINHA_BA]);
    expect(Object.keys(embutido.geo.municipios)).toEqual([SERRINHA_BA]);
  });

  it('a Região de Saúde Serrinha (19 municípios) não tem o mesmo nome do município', () => {
    expect(rotuloEscolha('municipio', SERRINHA_BA, model)).toBe('Serrinha (BA)');
    expect(rotuloEscolha('regiao-saude', REGIAO_SERRINHA, model)).toBe('Região de Saúde Serrinha (BA)');
    expect(resolveTerritory([{ tipo: 'regiao-saude', codigo: REGIAO_SERRINHA, rotulo: '' }], model).municipios).toHaveLength(19);
    const node = buildTerritoryTree(model).flatMap((mr) => mr.children!).flatMap((uf) => uf.children!).flatMap((ms) => ms.children!).find((rs) => rs.id === `rs:${REGIAO_SERRINHA}`);
    expect(node?.label).toBe('Região de Saúde Serrinha');
    expect(node?.aliases).toContain('Serrinha');
  });

  it('a busca de municípios põe o nome exato primeiro e não oferece uma UF inteira por causa do 1º resultado', () => {
    expect(searchMunicipios('Serrinha', model).map(({ label }) => label)).toEqual(['Serrinha (BA)', 'Serrinha (RN)', 'Serrinha dos Pintos (RN)']);
    expect(ufOfQuery('Serrinha')).toBe('');
    expect(ufOfQuery('SE')).toBe('SE');
    expect(ufOfQuery('bahia')).toBe('BA');
    expect(ufOfQuery('Rio Grande do Norte')).toBe('RN');
    expect(searchMunicipios('2930501', model)[0]?.code).toBe(SERRINHA_BA);
  });
});

describe('árvore de regiões', () => {
  it('desmarcar uma Região de Saúde dentro de um estado inteiro tira só ela', () => {
    const tree = buildTerritoryTree(model);
    const ids = treeIdsFromPicks(tree, [{ tipo: 'uf', codigo: 'BA', rotulo: 'Bahia' }]);
    // O que a árvore entrega ao desmarcar a região: os ancestrais (BA, a Macro) continuam na lista.
    const picks = picksFromTree(tree, ids.filter((id) => id !== `rs:${REGIAO_SERRINHA}`), model);
    expect(picks.some((p) => p.tipo === 'uf')).toBe(false);
    const municipios = resolveTerritory(picks, model).municipios;
    expect(municipios).toHaveLength(resolveTerritory([{ tipo: 'uf', codigo: 'BA', rotulo: '' }], model).municipios.length - 19);
    expect(municipios).not.toContain(SERRINHA_BA);
  });

  it('Brasil marca a árvore toda, e a árvore toda marcada volta a ser Brasil', () => {
    const tree = buildTerritoryTree(model);
    const all = treeIdsFromPicks(tree, [{ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil' }]);
    expect(all).toContain(`rs:${REGIAO_SERRINHA}`);
    expect(picksFromTree(tree, all, model)).toEqual([{ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil' }]);
    expect(picksFromTree(tree, [`rs:${REGIAO_SERRINHA}`], model)).toEqual([{ tipo: 'regiao-saude', codigo: REGIAO_SERRINHA, rotulo: 'Região de Saúde Serrinha (BA)' }]);
  });
});

describe('lugares na busca do topo', () => {
  it('município: ele primeiro e a Região de Saúde dele; estado: ele, a capital e as Macros', () => {
    const serrinha = searchLocations('Serrinha', model).map((l) => l.pick.rotulo);
    expect(serrinha.slice(0, 3)).toEqual(['Serrinha (BA)', 'Região de Saúde Serrinha (BA)', 'Serrinha (RN)']);
    const bahia = searchLocations('Bahia', model);
    expect(bahia[0]).toMatchObject({ pick: { tipo: 'uf', codigo: 'BA' } });
    expect(bahia[0]!.detalhe).toMatch(/417 municípios/);
    expect(bahia[1]).toMatchObject({ pick: { tipo: 'municipio', rotulo: 'Salvador (BA)' }, detalhe: 'capital · BA' });
    expect(bahia.slice(2).every((l) => l.pick.tipo === 'macro-saude')).toBe(true);
    expect(searchLocations('SE', model)[0]).toMatchObject({ pick: { tipo: 'uf', codigo: 'SE' } });
    expect(searchLocations('Nordeste', model)[0]).toMatchObject({ pick: { tipo: 'macrorregiao', codigo: 'NE' } });
    expect(searchLocations('x', model)).toEqual([]);
  });
});
