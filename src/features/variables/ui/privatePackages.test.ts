import { describe, expect, it } from 'vitest';
import catalogJson from '../catalog.json';
import { indexCatalog } from '../catalog';
import type { VariableCatalog } from '../types';
import { parsePrivatePackages, PRIVATE_MODE } from './privatePackages';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);

describe('pacotes privados por estudo', () => {
  it('lê o formato lacir-pacotes-privados e descarta variáveis fora do catálogo', () => {
    const text = JSON.stringify({ formato: 'lacir-pacotes-privados', versao: 1, pacotes: [
      { id: 'estudo-x', rotulo: 'Estudo X', variaveis: ['sih_recorte_j86', 'variavel_inexistente'], periodo: { inicio: '2019-01', fim: '2025-12', granularidade: 'mes' }, colunas: [] },
      { id: 'invalido' },
    ] });
    const packs = parsePrivatePackages(text, index);
    expect(packs).toEqual([{ id: 'estudo-x', rotulo: 'Estudo X', variaveis: ['sih_recorte_j86'], ignoradas: ['variavel_inexistente'], periodo: { inicio: '2019-01', fim: '2025-12', granularidade: 'mes' } }]);
  });

  it('recusa arquivos de outro formato', () => {
    expect(() => parsePrivatePackages('{"pacotes": []}', index)).toThrow(/lacir-pacotes-privados/);
    expect(() => parsePrivatePackages('não é json', index)).toThrow(/JSON válido/);
  });

  it('fica desligado sem a flag de modo privado (site público)', () => {
    expect(PRIVATE_MODE).toBe(false);
  });
});
