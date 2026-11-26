import { beforeAll, describe, expect, it } from 'vitest';
import catalogJson from './catalog.json';
import { indexCatalog } from './catalog';
import { applyComparisons, comparisonCsvName, comparisonIssues, comparisonSheetNames, comparisonsToComposed, comparisonSummary, composedToComparisons, newComparison, type ComposedGroup } from './comparisons';
import { buildTablePreview, buildWorkbookPreview } from './preview';
import { generateScript, loadSeats } from './scriptGenerator';
import { aiPrompt, commandPreview, fullCommand } from './instructions';
import { DEFAULT_CALENDAR, DEFAULT_RECIPE_OUTPUT } from './recipe';
import { loadTerritoryModel, type TerritoryModel } from './territorySelection';
import type { CollectionRecipe, VariableCatalog } from './types';

const index = indexCatalog(catalogJson as unknown as VariableCatalog);
let model: TerritoryModel;
beforeAll(async () => { model = await loadTerritoryModel(); });

const recipe = (partial: Partial<CollectionRecipe> = {}): CollectionRecipe => ({
  versao_receita: 1, catalogo_versao: index.catalog.versao, criada_em: '2026-11-24T00:00:00Z', variaveis: ['sih_recorte_j86', 'sih_recorte_s20_s29'],
  territorio: { selecoes: [], municipios: [], referencia: 'residencia', ufs_busca: [], busca_completa: false },
  periodo: { inicio: '2019-01', fim: '2019-12', granularidade: 'mes', base_sih: 'competencia', margem_competencias: 0 },
  saida: { ...DEFAULT_RECIPE_OUTPUT }, calendario: DEFAULT_CALENDAR, ...partial,
});

describe('uma aba por comparação', () => {
  it('nomeia as abas com a mesma regra do script (Excel: 31 caracteres, sem []:*?/\\, sem repetir)', () => {
    expect(comparisonSheetNames([
      { nome: 'Empiema vs Trauma', coluna: 'grupo_x' }, { nome: 'empiema VS trauma', coluna: 'grupo_y' }, { nome: 'Jan/Fev: [capital]?', coluna: 'grupo_z' },
      { coluna: 'grupo_comparacao_1' }, { nome: 'Dados', coluna: 'grupo_d' }, { nome: 'Comparação com um nome muito comprido demais', coluna: 'grupo_l' },
    ])).toEqual(['Empiema vs Trauma', 'empiema VS trauma (2)', 'Jan Fev capital', 'comparacao 1', 'Dados (2)', 'Comparação com um nome muito co']);
    expect(comparisonCsvName('grupo_empiema_vs_trauma')).toBe('dados_empiema_vs_trauma.csv');
    // "mundo" é a aba das variáveis do mundo: uma comparação com esse nome ganha outro.
    expect(comparisonSheetNames([{ nome: 'Mundo', coluna: 'grupo_mundo' }])).toEqual(['Mundo (2)']);
  });

  it('a aba dados fica sem grupos e cada comparação ganha a própria prévia', () => {
    const c = { ...newComparison('doencas', { recortes: ['sih_recorte_j86', 'sih_recorte_s20_s29'], periodo: { inicio: '2019-01', fim: '2019-12' }, picks: [] }, model), nome: 'Empiema vs Trauma', coluna: 'grupo_empiema_vs_trauma' };
    const r = applyComparisons(recipe({ comparacoes: [c], territorio: { selecoes: [{ tipo: 'uf', codigo: 'SE', rotulo: 'Sergipe' }], municipios: ['280030'], referencia: 'residencia', ufs_busca: [], busca_completa: true } }), model, index);
    const [dados, aba] = buildWorkbookPreview(r, index, model);
    expect(dados!.aba).toBe('dados');
    expect(dados!.preview.headers.some((h) => h.startsWith('grupo_'))).toBe(false);
    expect(buildTablePreview(r, index, model).nota).toMatch(/comparação fica numa aba própria/);
    expect(aba).toMatchObject({ aba: 'Empiema vs Trauma', csv: 'dados_empiema_vs_trauma.csv', coluna: 'grupo_empiema_vs_trauma' });
    expect(aba!.preview.headers).toEqual(expect.arrayContaining(['grupo_empiema_vs_trauma', 'n_registros_grupo']));
    expect(aba!.preview.colunas.find((col) => col.original === 'grupo_empiema_vs_trauma')?.protegida).toBe(true);
  });
});

describe('grupos de comparação', () => {
  it('cria dois grupos já preenchidos para cada tipo', () => {
    const d = newComparison('doencas', { recortes: ['sih_recorte_j86', 'sih_recorte_s20_s29'], periodo: { inicio: '2015-01', fim: '2024-12' }, picks: [] }, model);
    expect(d.coluna).toBe('grupo_doencas');
    expect(d.grupos.map((g) => g.recortes)).toEqual([['sih_recorte_j86'], ['sih_recorte_s20_s29']]);
    const p = newComparison('periodo', { recortes: [], periodo: { inicio: '2015-01', fim: '2024-12' }, picks: [] }, model);
    expect(p.grupos.map(({ inicio, fim }) => [inicio, fim])).toEqual([['2015-01', '2019-12'], ['2020-01', '2024-12']]);
    const t = newComparison('territorio', { recortes: [], periodo: { inicio: '2015-01', fim: '2024-12' }, picks: [{ tipo: 'uf', codigo: 'BA', rotulo: 'Bahia' }, { tipo: 'uf', codigo: 'SE', rotulo: 'Sergipe' }] }, model);
    expect(t.grupos.map((g) => [g.nome, g.municipios?.length])).toEqual([['Bahia', 417], ['Sergipe', 75]]);
  });

  it('amplia território e período da coleta para cobrir os grupos e descreve cada grupo', () => {
    const t = newComparison('territorio', { recortes: [], periodo: { inicio: '2019-01', fim: '2019-12' }, picks: [{ tipo: 'uf', codigo: 'BA', rotulo: 'Bahia' }, { tipo: 'uf', codigo: 'SE', rotulo: 'Sergipe' }] }, model);
    const p = { ...newComparison('periodo', { recortes: [], periodo: { inicio: '2015-01', fim: '2024-12' }, picks: [] }), coluna: 'grupo_periodo' };
    const applied = applyComparisons(recipe({ comparacoes: [t, p] }), model, index);
    expect(applied.territorio.municipios).toHaveLength(417 + 75);
    expect(applied.periodo).toMatchObject({ inicio: '2015-01', fim: '2024-12' });
    expect(applied.comparacoes![0]!.grupos[0]!.descricao).toBe('Bahia (417 municípios)');
    expect(applied.comparacoes![1]!.grupos[1]!.descricao).toBe('01/2020 a 12/2024');
    expect(comparisonSummary(applied.comparacoes!)).toBe('Bahia vs Sergipe · Período 1 vs Período 2');
    const issues = comparisonIssues(applied, index, { inicio: '2019-01', fim: '2019-12', municipios: 0 }).map(({ texto }) => texto).join('\n');
    expect(issues).toMatch(/período da coleta foi ampliado para 2015-01 a 2024-12/);
  });

  it('acusa grupos vazios, nomes repetidos e doenças sem recortes', () => {
    const d = newComparison('doencas', { recortes: ['sih_recorte_j86'], periodo: { inicio: '2019-01', fim: '2019-12' }, picks: [] });
    d.grupos[1]!.nome = 'Grupo A';
    const issues = comparisonIssues(applyComparisons(recipe({ comparacoes: [d] }), model, index), index);
    expect(issues.some((i) => i.nivel === 'erro' && /nomes diferentes/.test(i.texto))).toBe(true);
    expect(issues.some((i) => i.nivel === 'erro' && /vazio/.test(i.texto))).toBe(true);
    const sem = comparisonIssues(recipe({ variaveis: ['ibge_populacao'], comparacoes: [d] }), index);
    expect(sem.some((i) => /escolha no passo 1 recortes/.test(i.texto))).toBe(true);
  });
});

describe('construtor de grupos (arrastar e soltar) → receita', () => {
  const nordeste = { tipo: 'macrorregiao' as const, codigo: 'NE', rotulo: 'Nordeste' };
  const groups: ComposedGroup[] = [
    { id: 'a', nome: 'Empiema Brasil', variaveis: ['sih_recorte_j86'], territorios: [] },
    { id: 'b', nome: 'Empiema Nordeste 2020+', variaveis: ['sih_recorte_j86', 'sih_idade_anos'], territorios: [nordeste], periodo: { inicio: '2020-01', fim: '2024-12' } },
    { id: 'c', nome: 'Trauma', variaveis: ['sih_recorte_s20_s29'], territorios: [] },
    { id: 'd', nome: 'Sozinho', variaveis: [], territorios: [] },
  ];
  const items = [
    { id: 'x', nome: 'Empiema × trauma', groupIds: ['a', 'c'] },
    { id: 'y', nome: 'Brasil vs Nordeste', groupIds: ['a', 'b'] },
    { id: 'z', nome: 'Incompleta', groupIds: ['d'] },
    { id: 'w', nome: 'Empiema × trauma', groupIds: ['c', 'a'] },
  ];

  it('vira comparações do script: tipo inferido, coluna pelo nome (sem repetir) e só as prontas', () => {
    const out = composedToComparisons(groups, items, index);
    expect(out.map((c) => [c.nome, c.tipo, c.coluna])).toEqual([
      ['Empiema × trauma', 'doencas', 'grupo_empiema_trauma'],
      ['Brasil vs Nordeste', 'composto', 'grupo_brasil_vs_nordeste'],
      ['Empiema × trauma', 'doencas', 'grupo_empiema_trauma_2'],
    ]);
    const b = out[1]!.grupos[1]!;
    expect(b).toMatchObject({ recortes: ['sih_recorte_j86'], outras: ['sih_idade_anos'], selecoes: [nordeste], inicio: '2020-01', fim: '2024-12' });
    expect(out[1]!.grupos[0]).not.toHaveProperty('selecoes');
  });

  it('volta para o construtor ao reimportar a receita (grupos compartilhados uma vez só)', () => {
    const back = comparisonsToComposed(composedToComparisons(groups, items, index));
    expect(back.groups.map((g) => g.id)).toEqual(['a', 'c', 'b']);
    expect(back.groups.find((g) => g.id === 'b')).toEqual({ ...groups[1], variaveis: ['sih_recorte_j86', 'sih_idade_anos'] });
    expect(back.items.map((i) => i.groupIds)).toEqual([['a', 'c'], ['a', 'b'], ['c', 'a']]);
  });

  it('amplia território e período para cobrir os grupos, descreve cada um e avisa grupos sem efeito', () => {
    const comparacoes = composedToComparisons(groups, items.slice(1, 2), index);
    const applied = applyComparisons(recipe({ periodo: { ...recipe().periodo, inicio: '2022-01', fim: '2022-12' }, comparacoes }), model, index);
    expect(applied.territorio.municipios).toHaveLength(1794);
    expect(applied.periodo).toMatchObject({ inicio: '2020-01', fim: '2024-12' });
    const [a, b] = applied.comparacoes![0]!.grupos;
    expect(a!.descricao).toBe('Empiema pleural (J86)');
    expect(a!.municipios).toBeUndefined();
    expect(b!.descricao).toBe('Empiema pleural (J86) · 01/2020 a 12/2024 · Nordeste (1794 municípios)');
    const twins = composedToComparisons([groups[0]!, { ...groups[0]!, id: 'a2', nome: 'Cópia' }, groups[3]!], [{ id: 'q', nome: 'Q', groupIds: ['a', 'a2', 'd'] }], index);
    const issues = comparisonIssues(applyComparisons(recipe({ comparacoes: twins }), model, index), index);
    expect(issues.some((i) => i.nivel === 'aviso' && /mesmas condições/.test(i.texto))).toBe(true);
    expect(issues.some((i) => i.nivel === 'info' && /Sozinho não tem doença, período nem território/.test(i.texto))).toBe(true);
  });

  it('o script gerado leva os grupos compostos com os municípios resolvidos', async () => {
    const seats = await loadSeats();
    const comparacoes = composedToComparisons(groups, items.slice(1, 2), index);
    const applied = applyComparisons(recipe({ variaveis: ['sih_recorte_j86'], comparacoes }), model, index);
    const out = generateScript({ recipe: applied, index, model, seats, now: new Date('2026-11-24T12:00:00Z') });
    const receita = (out.config as { receita: { comparacoes: Array<{ coluna: string; tipo: string; grupos: Array<{ nome: string; municipios?: string[] }> }> } }).receita;
    expect(receita.comparacoes[0]).toMatchObject({ coluna: 'grupo_brasil_vs_nordeste', tipo: 'composto' });
    expect(receita.comparacoes[0]!.grupos[1]!.municipios).toHaveLength(1794);
    expect(out.script).toContain('grupo_brasil_vs_nordeste');
  });
});

describe('comando completo e prompt para IA', () => {
  const script = '# /// script\n# requires-python = ">=3.10,<3.13"\n' + Array.from({ length: 30 }, (_, i) => `linha_${i} = ${i}`).join('\n') + '\n';
  it('instala o uv se faltar e roda o script, nos três sistemas', () => {
    expect(fullCommand('mac', script)).toMatch(/^command -v uv >\/dev\/null 2>&1 \|\| curl -LsSf https:\/\/astral\.sh\/uv\/install\.sh \| sh\nexport PATH="\$HOME\/\.local\/bin:\$PATH"\n_p=\$\{PS2-\}; PS2=""\nmkdir -p ~\/LACIR-coletor[\s\S]*uv run lacir_coleta\.py[\s\S]*\nLACIR_FIM_DO_SCRIPT\n$/);
    expect(fullCommand('windows', script)).toMatch(/^if \(-not \(Get-Command uv[\s\S]*irm https:\/\/astral\.sh\/uv\/install\.ps1 \| iex[\s\S]*\$lacir = @'[\s\S]*'@\n[\s\S]*uv run lacir_coleta\.py\n\}\n$/);
  });
  it('a prévia resume o corpo do script sem perder o começo e o fim', () => {
    const preview = commandPreview(fullCommand('mac', script));
    expect(preview.some((l) => /linhas do script \(vão inteiras quando você copia\)/.test(l))).toBe(true);
    expect(preview.some((l) => l.includes('uv run lacir_coleta.py'))).toBe(true);
    expect(preview.at(-1)).toBe('LACIR_FIM_DO_SCRIPT');
  });
  it('o prompt explica a planilha, as regras e leva o comando completo', () => {
    const command = fullCommand('windows', script);
    const text = aiPrompt({ os: 'windows', command, variables: [{ coluna: 'aih_j86_empiema', rotulo_pt: 'Internações: Empiema pleural (J86)', fonte_primaria: 'Ministério da Saúde, SIH/SUS (DATASUS)' }],
      territory: 'Sergipe', municipios: 75, period: '01/2024 a 03/2024', output: 'agregado por municipio', groups: 'Empiema vs Trauma' });
    expect(text).toMatch(/Território: Sergipe \(75 municípios\)/);
    expect(text).toMatch(/Grupos de comparação: Empiema vs Trauma/);
    // Unidade de medida no prompt; contagem genérica ("unidades") não aparece.
    const comUnidade = aiPrompt({ os: 'mac', command, territory: 'Sergipe', municipios: 75, period: '2024', output: 'agregado', variables: [
      { coluna: 'temperatura_media_c', rotulo_pt: 'Temperatura média do ar a 2 m (NASA POWER)', fonte_primaria: 'NASA POWER', unidade: '°C' },
      { coluna: 'leitos_uti_adulto_sus', rotulo_pt: 'Leitos de UTI adulto SUS', fonte_primaria: 'CNES', unidade: 'unidades' },
    ] });
    expect(comUnidade).toContain('temperatura_media_c: Temperatura média do ar a 2 m (NASA POWER) (unidade: °C; fonte: NASA POWER)');
    expect(comUnidade).toContain('leitos_uti_adulto_sus: Leitos de UTI adulto SUS (fonte: CNES)');
    expect(text).toMatch(/não invente nem complete dados/);
    expect(text).toMatch(/PowerShell \(Windows\)/);
    expect(text).toContain(command);
  });
});
