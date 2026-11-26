import { COUNTRY_BY_ISO3, WORLD } from './countries';
import type { VariableDefinition } from './types';

export interface MapVariableCoverage {
  total: number;
  municipios: number;
  ufs: number;
  brasil: number;
  capitais: number;
  paises: number;
  mundo: number;
}

/** Conta variáveis pela escala que a fonte permite consultar, antes de baixar os dados. */
export function mapVariableCoverage(variables: readonly VariableDefinition[], paises: readonly string[]): MapVariableCoverage {
  const coverage = { total: variables.length, municipios: 0, ufs: 0, brasil: 0, capitais: 0, paises: 0, mundo: 0 };
  const byCountry = paises.length === 0 || paises.some((iso) => COUNTRY_BY_ISO3.has(iso));
  const worldwide = paises.includes(WORLD);

  for (const variable of variables) {
    const levels = variable.niveis_geograficos;
    if (variable.fonte === 'internacional') {
      if (byCountry) coverage.paises += 1;
      if (worldwide && ['who_gho', 'worldbank'].includes(variable.coleta.conector)) coverage.mundo += 1;
    } else if (variable.fonte === 'vigitel') {
      coverage.capitais += 1;
    } else if (levels.some((level) => ['municipio', 'registro', 'estabelecimento'].includes(level))) {
      coverage.municipios += 1;
      coverage.ufs += 1;
    } else if (levels.includes('uf')) {
      coverage.ufs += 1;
    } else if (levels.includes('brasil')) {
      coverage.brasil += 1;
    }
  }

  return coverage;
}
