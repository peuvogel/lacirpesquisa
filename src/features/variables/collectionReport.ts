/**
 * Reimportação de uma coleta LACIR: converte os metadados das abas (ou do lacir-coleta.json) em
 * contexto do estudo, linhas de proveniência para o relatório de IA, texto de métodos e origem por coluna.
 * Só depende de tipos: pode ser usado no worker e na interface.
 */
import type { CidSelection } from '@/features/tests/shared/studyContext';
import type { DetectedTableStudyContext, PeriodOption } from '@/features/tests/shared/studyContextCatalog';
import type { CollectionMetadata, ColumnMetadata } from './types';

const fmt = (value: number) => value.toLocaleString('pt-BR');
const year = (iso: string) => iso.slice(0, 4);

const GRAIN_PT: Record<string, string> = { dia: 'diária', mes: 'mensal', ano: 'anual' };

function cidCode(raw: string): string {
  const compact = raw.toUpperCase().replace(/\s+/g, '');
  const range = /^([A-Z]\d{2})(?:\.?(\d{1,2}))?-([A-Z]\d{2})(?:\.?(\d{1,2}))?$/.exec(compact);
  if (range) return `${range[1]}${range[2] ? `.${range[2]}` : ''}–${range[3]}${range[4] ? `.${range[4]}` : ''}`;
  const single = /^([A-Z]\d{2})\.?(\d{1,2})?$/.exec(compact);
  return single ? `${single[1]}${single[2] ? `.${single[2]}` : ''}` : raw;
}

export function collectionPeriodLabel(meta: CollectionMetadata): string {
  const a = year(meta.contexto.periodo_inicio);
  const b = year(meta.contexto.periodo_fim);
  return !a ? '' : a === b ? a : `${a}–${b}`;
}

/** Contexto detectado a partir da coleta: alimenta o StudyContextBar sem digitação. */
export function collectionStudyContext(meta: CollectionMetadata): DetectedTableStudyContext & { variablesLabel?: string } {
  const ctx = meta.contexto;
  const cids: CidSelection[] = ctx.cids.map(({ codigo, rotulo }) => ({ code: cidCode(codigo), label: rotulo || cidCode(codigo), origin: 'table', sourceColumn: 'coleta LACIR' }));
  const period = collectionPeriodLabel(meta);
  const comparisons = (ctx.comparacoes ?? []).filter((c) => c.grupos.length);
  const groupsLabel = comparisons.length ? comparisons.map((c) => c.grupos.map((g) => g.nome).join(' vs ')).join(' · ')
    : ctx.territorio_rotulo ? `${ctx.territorio_rotulo}${ctx.referencia ? ` (${ctx.referencia})` : ''}` : undefined;
  const periodOptions: PeriodOption[] = [];
  for (let y = Number(year(ctx.periodo_inicio)); y && y <= Number(year(ctx.periodo_fim)); y += 1) {
    periodOptions.push({ id: `coleta-${y}`, label: String(y), meta: 'Coleta LACIR', category: 'detected', normalized: String(y) });
  }
  const parts: string[] = [];
  if (ctx.procedimentos.length) parts.push(`Procedimentos SIGTAP: ${ctx.procedimentos.slice(0, 6).map(({ codigo }) => codigo).join(', ')}${ctx.procedimentos.length > 6 ? ` (+${ctx.procedimentos.length - 6})` : ''}`);
  if (ctx.fontes.length) parts.push(`Fontes: ${ctx.fontes.join('; ')}`);
  if (ctx.granularidade) parts.push(`Granularidade ${GRAIN_PT[ctx.granularidade] ?? ctx.granularidade}`);
  if (ctx.unidade_analise) parts.push(`Unidade: ${ctx.unidade_analise}`);
  return {
    signature: `coleta:${meta.gerado_em}:${ctx.municipios_n}:${cids.map(({ code }) => code).join('|')}`,
    cids,
    groupsLabel,
    locationOptions: groupsLabel ? [{ id: 'coleta-territorio', label: groupsLabel, meta: `${fmt(ctx.municipios_n)} municípios`, category: 'detected', normalized: groupsLabel.toLowerCase(), exactTokens: [] }] : [],
    studyNote: period || undefined,
    periodOptions,
    variablesLabel: parts.join(' · ') || undefined,
  };
}

function shortSha(sha: string): string {
  if (!sha) return 'not recorded';
  const [hash, ...rest] = sha.split(' ');
  return `${hash!.slice(0, 16)}…${rest.length ? ` ${rest.join(' ')}` : ''}`;
}

/** Linhas da seção "Data provenance" do relatório para IA (em inglês, por variável). */
export function collectionProvenanceLines(meta: CollectionMetadata): string[] {
  const ctx = meta.contexto;
  const lines = [
    `- Collected locally with the LACIR variable collector (script ${meta.script_versao || '?'}, generated ${meta.gerado_em}); ${fmt(meta.linhas)} rows; unit of analysis: ${ctx.unidade_analise}.`,
    `- Territory: ${ctx.territorio_rotulo} (${fmt(ctx.municipios_n)} municipalities; UFs ${ctx.ufs.join(', ') || 'none'}; health regions ${ctx.regioes_saude.length}); event reference: ${ctx.referencia}; period ${ctx.periodo_inicio} to ${ctx.periodo_fim} (${ctx.granularidade}).`,
  ];
  if (ctx.cids.length) lines.push(`- ICD-10 selections: ${ctx.cids.map(({ codigo, rotulo }) => `${codigo} (${rotulo})`).join('; ')}.`);
  if (ctx.procedimentos.length) lines.push(`- SIGTAP procedures: ${ctx.procedimentos.map(({ codigo }) => codigo).join(', ')}.`);
  if (ctx.estratos.length) lines.push(`- Strata: ${ctx.estratos.join(', ')}.`);
  for (const c of ctx.comparacoes ?? []) {
    const where = c.aba ? `sheet "${c.aba}"${c.csv ? ` (also ${c.csv})` : ''}, column ${c.coluna}${c.linhas !== undefined ? `, ${fmt(c.linhas)} rows` : ''}` : `column ${c.coluna}`;
    const layout = c.aba
      ? 'The sheet repeats the "dados" table split by group, keeping only what falls in some group (aggregated: one row per unit × period × group; microdata: one row per record with its group label).'
      : 'In aggregated output each row belongs to one group; in microdata each record carries its group label(s).';
    lines.push(`- Comparison groups (${where}, by ${c.tipo}): ${c.grupos.map((g) => `"${g.nome}" = ${g.descricao || 'n/a'}`).join('; ')}. ${layout}`);
  }
  for (const w of ctx.mundo ?? []) {
    lines.push(`- International variables in sheet "${w.aba}" (also ${w.csv}): one row per country × year, ${fmt(w.linhas)} rows; the "dados" sheet keeps the Brazilian data.`);
  }
  lines.push('- Per-variable provenance (primary institution; system; codes/filters; period; extraction tool and real installed version; access date; version/competence; SHA-256; transformation; data URL; official documentation):');
  for (const m of meta.metadados) {
    if (m.sistema === 'estrutura') continue;
    const unidade = String((m as { unidade?: unknown }).unidade ?? '').trim();
    lines.push(`  - ${m.variavel}${unidade && !/^unidades?$/i.test(unidade) ? ` (unit: ${unidade})` : ''}: ${m.fonte_primaria}${m.sistema ? `; ${m.sistema}` : ''}${m.tabela_codigo_filtro ? `; ${m.tabela_codigo_filtro}` : ''}; period ${m.periodo}; extracted with ${m.ferramenta_extracao}${m.data_acesso ? ` on ${m.data_acesso}` : ''}${m.versao_competencia ? `; files/competences ${m.versao_competencia}` : ''}; SHA-256 ${shortSha(m.sha256)}${m.transformacao ? `; transformation: ${m.transformacao}` : ''}${m.url_caminho ? `; data URL: ${m.url_caminho}` : ''}${m.documentacao ? `; official documentation: ${m.documentacao}` : ''}.`);
  }
  if (meta.proveniencia.length) {
    const bytes = meta.proveniencia.reduce((sum, p) => sum + (Number(p.bytes) || 0), 0);
    lines.push(`- Downloads/queries logged: ${fmt(meta.proveniencia.length)} (${(bytes / 1_048_576).toFixed(1)} MB). First entries:`);
    for (const p of meta.proveniencia.slice(0, 15)) lines.push(`  - ${p.timestamp} ${p.status}: ${p.url} (${fmt(Number(p.bytes) || 0)} bytes, ${fmt(Number(p.linhas_lidas) || 0)} records read, SHA-256 ${shortSha(p.sha256)})`);
  }
  if (meta.fluxo.length) {
    lines.push('- Extraction flow (before the analysis attrition):');
    for (const f of meta.fluxo) {
      const counts = [f.n_antes !== null ? `before ${fmt(f.n_antes)}` : '', f.excluidos !== null ? `excluded ${fmt(f.excluidos)}` : '', f.n_depois !== null ? `after ${fmt(f.n_depois)}` : ''].filter(Boolean).join(', ');
      lines.push(`  - [${f.fonte}] ${f.etapa}${f.motivo ? `: ${f.motivo}` : ''}${counts ? ` (${counts})` : ''}`);
    }
  }
  return lines;
}

/** Texto-modelo em português para a seção de métodos. */
export function collectionMethodsText(meta: CollectionMetadata): string {
  const ctx = meta.contexto;
  const vars = meta.metadados.filter((m) => !['estrutura', 'estrato'].includes(m.sistema));
  const bySource = new Map<string, ColumnMetadata[]>();
  for (const m of vars) bySource.set(m.fonte_primaria, [...(bySource.get(m.fonte_primaria) ?? []), m]);
  const sources = [...bySource.entries()].map(([institution, list]) => {
    const tools = [...new Set(list.map((m) => m.ferramenta_extracao))].join('; ');
    const dates = [...new Set(list.map((m) => m.data_acesso).filter(Boolean))].join(', ');
    return `${institution} (variáveis ${list.map((m) => m.variavel).join(', ')}), por meio de ${tools}${dates ? `, com acesso em ${dates}` : ''}`;
  });
  const cids = ctx.cids.length ? ` Foram selecionados os códigos da CID-10 ${ctx.cids.map(({ codigo }) => codigo).join(', ')}.` : '';
  const procs = ctx.procedimentos.length ? ` Foram incluídos os procedimentos SIGTAP ${ctx.procedimentos.map(({ codigo }) => codigo).join(', ')}.` : '';
  const groups = (ctx.comparacoes ?? []).map((c) => `${c.grupos.map((g) => `${g.nome} (${g.descricao})`).join(' versus ')}, identificados na coluna ${c.coluna}${c.aba ? ` da aba ${c.aba}` : ''}`);
  const flow = meta.fluxo.filter((f) => f.excluidos !== null && f.excluidos > 0).map((f) => `${f.etapa.toLowerCase()} (${fmt(f.excluidos!)} excluídos: ${f.motivo})`);
  const period = `${ctx.periodo_inicio.split('-').reverse().join('/')} a ${ctx.periodo_fim.split('-').reverse().join('/')}`;
  return [
    `Os dados foram obtidos de ${sources.join('; ')}.`,
    `O recorte abrangeu ${ctx.territorio_rotulo || 'o território selecionado'} (${fmt(ctx.municipios_n)} municípios, segundo o município de ${ctx.referencia}), no período de ${period}, com granularidade ${GRAIN_PT[ctx.granularidade] ?? ctx.granularidade}.${cids}${procs}`,
    groups.length ? `Para a comparação, os registros foram separados em grupos: ${groups.join('; ')}.` : '',
    ...(ctx.mundo ?? []).map((w) => `As variáveis internacionais foram organizadas por país e ano na aba ${w.aba} (${fmt(w.linhas)} linhas).`),
    flow.length ? `Na extração, aplicaram-se as seguintes exclusões: ${flow.join('; ')}.` : '',
    `A unidade de análise foi ${ctx.unidade_analise}, totalizando ${fmt(meta.linhas)} linhas. A integridade dos arquivos baixados foi registrada por SHA-256, e a extração foi feita com o coletor de variáveis do Bioestatística LACIR (versão ${meta.script_versao || 'não informada'}).`,
  ].filter(Boolean).join(' ');
}

/** Texto curto de origem para o tooltip de uma coluna. */
export function columnOrigin(meta: CollectionMetadata | null | undefined, column: string): string | undefined {
  const m = meta?.metadados.find((row) => row.variavel === column);
  if (!m) return undefined;
  return [m.rotulo && m.rotulo !== column ? m.rotulo : '', m.fonte_primaria, m.tabela_codigo_filtro, m.periodo ? `Período: ${m.periodo}` : '', m.ferramenta_extracao ? `Extração: ${m.ferramenta_extracao}` : '', m.transformacao ? `Transformação: ${m.transformacao}` : '',
    m.url_caminho ? `Dados: ${m.url_caminho}` : '', m.documentacao ? `Documentação: ${m.documentacao}` : '']
    .filter(Boolean).join('\n');
}
