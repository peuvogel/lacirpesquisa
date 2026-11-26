import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import pythonTemplate from './collector/lacir_coleta.py?raw';
import { indexCatalog } from './catalog';
import { SHEET_COLUMNS } from './collectionSchema';
import { pasteBlock } from './instructions';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from './recipe';
import { formatConfigJson, generateScript, loadSeats, stripBlocks } from './scriptGenerator';
import { loadTerritoryModel, resolveTerritory, ufsDeBusca, type TerritoryModel } from './territorySelection';
import type { CollectionRecipe, TerritoryPick, VariableCatalog } from './types';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);
let model: TerritoryModel;
let seats: Record<string, [number, number]>;
beforeAll(async () => { [model, seats] = await Promise.all([loadTerritoryModel(), loadSeats()]); });

function recipe(variaveis: string[], picks: TerritoryPick[], partial: Partial<CollectionRecipe> = {}): CollectionRecipe {
  const resolved = resolveTerritory(picks, model);
  return {
    versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-24T12:00:00.000Z', variaveis,
    territorio: { selecoes: picks, municipios: resolved.municipios, referencia: 'residencia', ufs_busca: ufsDeBusca(resolved.ufs, model, false), busca_completa: false },
    periodo: { inicio: '2024-01', fim: '2024-03', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 6 },
    saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: DEFAULT_CALENDAR, ...partial,
  };
}

const SE: TerritoryPick = { tipo: 'uf', codigo: 'SE', rotulo: 'Sergipe' };
const now = new Date('2026-11-24T12:00:00.000Z');

function summary(variaveis: string[], picks: TerritoryPick[], partial: Partial<CollectionRecipe> = {}) {
  const out = generateScript({ recipe: recipe(variaveis, picks, partial), index, model, seats, now });
  const config = out.config as { variaveis: Array<{ id: string }>; geo: { municipios: object }; sedes?: object };
  return {
    header: out.script.split('\n').slice(0, 8).join('\n'),
    blocks: out.blocks, dependencies: out.dependencies,
    variaveis: config.variaveis.map(({ id }) => id),
    municipios: Object.keys(config.geo.municipios).length,
    sedes: config.sedes ? Object.keys(config.sedes).length : 0,
    temConectorSih: out.script.includes('def coletar_sih('), temPm25: out.script.includes('def coletar_pm25('),
  };
}

describe('gerador do script', () => {
  it('cenário ponta a ponta: Sergipe, J86, população do Censo, meteorologia e calendário', () => {
    expect(summary(['sih_recorte_j86', 'ibge_populacao_2022', 'met_temperatura_media_c', 'cal_carnaval', 'cal_feriado_nacional'], [SE])).toMatchSnapshot();
  });

  it('cenário ambiental diário com PM2,5 exige Python 3.11+ e pyarrow pinado', () => {
    const s = summary(['pm25_media_ugm3', 'sih_recorte_j930_j931', 'deriv_lags'], [{ tipo: 'municipio', codigo: '280030', rotulo: 'Aracaju (SE)' }],
      { periodo: { inicio: '2023-01', fim: '2024-12', granularidade: 'dia', base_sih: 'data-internacao', margem_competencias: 3 } });
    expect(s).toMatchSnapshot();
    expect(s.dependencies).toContain('pyarrow==26.0.1');
  });

  it('cenário internacional não inclui leitor .dbc', () => {
    const s = summary(['who_gho_tabagismo_padronizado', 'wb_gasto_saude_pc_usd', 'undp_idh'], [], { periodo: { inicio: '2015-01', fim: '2022-12', granularidade: 'ano', base_sih: 'competencia', margem_competencias: 0 } });
    expect(s).toMatchSnapshot();
    expect(s.dependencies).toEqual(['openpyxl==3.1.5']);
  });

  it('embute nomes dos países para a OMS e o IBAS sem depender de outra fonte', () => {
    const { config } = generateScript({ recipe: recipe(['who_obitos_c45'], [], { paises: ['BRA', 'MDA'] }), index, model, now });
    expect(config.paises).toEqual(['BRA', 'MDA']);
    expect(config.nomes_paises).toMatchObject({
      BRA: expect.arrayContaining(['Brasil', 'Brazil']),
      MDA: expect.arrayContaining(['Moldávia', 'Republic of Moldova']),
    });
  });

  it('distância residência → internação embute sedes das UFs de busca', () => {
    const s = summary(['sih_recorte_j86', 'sih_distancia_res_int_km'], [SE], { saida: { ...DEFAULT_RECIPE_OUTPUT, modo: 'microdado', nivel: 'registro' } });
    expect(s.sedes).toBeGreaterThan(75 + 400);
  });

  it('o Python gerado compila e tem CONFIG legível (sem eval nem download de código)', () => {
    const out = generateScript({ recipe: recipe(['sih_recorte_j86', 'sih_obito_hospitalar', 'ibge_populacao', 'deriv_taxa'], [SE]), index, model, seats, now });
    expect(out.script).toMatch(/^# LACIR[^\n]*\n# \/\/\/ script\n# requires-python = ">=3\.10,<3\.13"\n# dependencies = \[\n#   "datasus-dbc==0\.1\.3; platform_machine/);
    expect(out.script).not.toMatch(/\beval\(|\bexec\(|pip install/);
    expect(out.script).not.toContain('@@');
    let python: string | undefined;
    for (const candidate of ['python3', 'python']) {
      try { execFileSync(candidate, ['--version']); python = candidate; break; } catch { /* sem Python no ambiente */ }
    }
    if (!python) return;
    execFileSync(python, ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: out.script });
    if (process.env.LACIR_E2E_OUT) {
      const e2e = generateScript({
        recipe: recipe(['sih_recorte_j86', 'ibge_populacao_2022', 'met_temperatura_media_c', 'cal_carnaval', 'cal_feriado_nacional'], [SE], {
          calendario: { ...DEFAULT_CALENDAR, indicadores_binarios: undefined },
        }),
        index, model, seats, now,
      });
      writeFileSync(process.env.LACIR_E2E_OUT, e2e.script);
    }
  });

  it('remove blocos não usados sem deixar marcadores', () => {
    const stripped = stripBlocks('a\n# >>> conector:x\nb\n# <<< conector:x\nc\n# >>> conector:y\nd\n# <<< conector:y\n', new Set(['conector:y']));
    expect(stripped).toBe('a\nc\nd\n');
  });

  it('grava o script com as proteções e os delimitadores de cada terminal', () => {
    const out = generateScript({ recipe: recipe(['ibge_populacao'], [SE]), index, model, seats, now });
    expect(pasteBlock('mac', out.script)).toMatch(/^_p=\$\{PS2-\}; PS2=""\nmkdir -p ~\/LACIR-coletor && cd ~\/LACIR-coletor && cat > lacir_coleta\.py <<'LACIR_FIM_DO_SCRIPT' && \{ PS2="\$_p"; \[ -t 1 \] && printf '\\033\[2J\\033\[3J\\033\[H'; echo "Script salvo\. Começando a coleta\."; uv run lacir_coleta\.py; \} \|\| \{ _s=\$\?; PS2="\$_p"; \(exit \$_s\); \}\n# LACIR[^\n]*\n# \/\/\/ script[\s\S]*\nLACIR_FIM_DO_SCRIPT\n$/);
    expect(pasteBlock('windows', out.script)).toMatch(/\$lacir = @'\n# LACIR[^\n]*\n# \/\/\/ script[\s\S]*\n'@\nSet-Content -LiteralPath '\.\\lacir_coleta\.py' -Value \$lacir -Encoding UTF8 -ErrorAction Stop\nif \(\$Host\.Name -eq 'ConsoleHost'\) \{ try \{ Clear-Host \} catch \{ \} \}; Write-Host 'Script salvo\. Começando a coleta\.'\nuv run lacir_coleta\.py\n\}\n$/);
    expect(out.script.split('\n')[0]).toMatch(/^# LACIR/);  // BOM do PowerShell 5.1 não esconde o bloco PEP 723 (linha 2)
  });

  it('compacta tabelas densas do CONFIG preservando JSON exato e linhas curtas para colagem no terminal', () => {
    const brasil = generateScript({ recipe: recipe(['ibge_populacao'], [{ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil' }]), index, model, seats, now });
    const formatted = formatConfigJson(brasil.config);
    expect(JSON.parse(formatted)).toEqual(brasil.config);
    const prettyLines = JSON.stringify(brasil.config, null, 1).split('\n').length;
    const compactLines = formatted.split('\n').length;
    expect(compactLines).toBeLessThan(prettyLines / 8);
    expect(Math.max(...formatted.split('\n').map((l) => l.length))).toBeLessThan(512);
  });

  it.skipIf(process.platform === 'win32')('falha ao criar a pasta sem sobrescrever nem rodar um script em outra pasta', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lacir-terminal-'));
    const filename = join(dir, 'lacir_coleta.py');
    try {
      writeFileSync(join(dir, 'coletor'), 'já existe como arquivo');
      writeFileSync(filename, 'script anterior');
      const command = pasteBlock('linux', 'script novo').replaceAll('~/LACIR-coletor', './coletor');
      const result = spawnSync('/bin/sh', [], {
        cwd: dir,
        input: `uv() { printf 'executado'; }\n${command}\n`,
        encoding: 'utf-8',
      });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toBe('');
      expect(readFileSync(filename, 'utf-8')).toBe('script anterior');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('grava o script e roda; sem terminal de verdade, não manda códigos de limpar a tela', () => {
    for (const shell of ['/bin/sh', '/bin/zsh', '/bin/bash'].filter((s) => existsSync(s))) {
      const dir = mkdtempSync(join(tmpdir(), 'lacir-terminal-'));
      try {
        const command = pasteBlock('linux', '# LACIR\nprint("oi")').replaceAll('~/LACIR-coletor', './coletor');
        const result = spawnSync(shell, [], { cwd: dir, input: `uv() { printf 'executado %s' "$2"; }\n${command}\n`, encoding: 'utf-8' });
        expect(result.status, shell).toBe(0);
        expect(result.stdout, shell).toBe('Script salvo. Começando a coleta.\nexecutado lacir_coleta.py');
        expect(readFileSync(join(dir, 'coletor', 'lacir_coleta.py'), 'utf-8')).toBe('# LACIR\nprint("oi")\n');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

describe('esquema compartilhado TS ↔ Python', () => {
  it('ABAS_METADADOS do script é idêntico a SHEET_COLUMNS', () => {
    const match = /ABAS_METADADOS = (\{[\s\S]*?\n\})/.exec(pythonTemplate);
    expect(match).not.toBeNull();
    const asJson = match![1]!.replace(/\n\s*/g, ' ').replace(/,\s*\}/g, '}').replace(/,\s*\]/g, ']');
    expect(JSON.parse(asJson)).toEqual(SHEET_COLUMNS);
  });

});
