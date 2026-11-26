/**
 * Pacotes por estudo: vêm de um arquivo JSON privado, fora do Git do site, carregado pelo usuário no modo
 * local/privado. Nada daqui é embutido no bundle; o catálogo público só conhece as variáveis.
 */
import type { CatalogIndex } from '../catalog';

export const PRIVATE_PACKAGES_FORMAT = 'lacir-pacotes-privados';

export interface PrivatePackage {
  id: string;
  rotulo: string;
  variaveis: string[];
  periodo?: { inicio: string; fim: string; granularidade?: 'dia' | 'mes' | 'ano' };
  saida?: { modo?: 'microdado' | 'agregado'; nivel?: string };
  /** Variáveis do pacote que não existem no catálogo carregado (ignoradas). */
  ignoradas?: string[];
}

/** Lê e valida o arquivo; variáveis fora do catálogo são descartadas e listadas. */
export function parsePrivatePackages(text: string, index: CatalogIndex): PrivatePackage[] {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error('O arquivo de pacotes não é um JSON válido.'); }
  const doc = raw as { formato?: string; pacotes?: unknown };
  if (doc?.formato !== PRIVATE_PACKAGES_FORMAT || !Array.isArray(doc.pacotes)) throw new Error('Arquivo de pacotes privados inválido (formato esperado: lacir-pacotes-privados).');
  return doc.pacotes.flatMap((item): PrivatePackage[] => {
    const p = item as Partial<PrivatePackage>;
    if (typeof p.id !== 'string' || typeof p.rotulo !== 'string' || !Array.isArray(p.variaveis)) return [];
    const variaveis = p.variaveis.filter((id): id is string => typeof id === 'string');
    return [{
      id: p.id, rotulo: p.rotulo,
      variaveis: variaveis.filter((id) => index.byId.has(id)),
      ignoradas: variaveis.filter((id) => !index.byId.has(id)),
      ...(p.periodo && typeof p.periodo.inicio === 'string' ? { periodo: p.periodo } : {}),
      ...(p.saida ? { saida: p.saida } : {}),
    }];
  });
}

/** Modo privado: só com a flag de desenvolvimento local (nunca no site público). */
export const PRIVATE_MODE = import.meta.env.VITE_LACIR_MODO_PRIVADO === '1';
