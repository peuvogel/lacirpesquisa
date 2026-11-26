import type { PeriodAvailability, SourceId, VariableCatalog, VariableDefinition } from './types';

export interface CatalogIssue { id: string; message: string }

const SOURCE_IDS: ReadonlySet<SourceId> = new Set([
  'sih', 'sim', 'sinasc', 'sinan', 'cnes', 'painel-oncologia', 'sisab', 'ibge', 'vigitel', 'inpe', 'pm25', 'meteorologia',
  'altitude', 'mineracao', 'internacional', 'calendario',
]);
const TYPES = new Set(['contagem', 'taxa', 'numerica', 'categorica', 'data', 'binaria']);
const ACCESS = new Set(['ftp', 'http-api', 'csv-aberto', 'arquivo-estatico', 'calculada-localmente']);
const AGGREGATES = new Set(['contagem', 'soma', 'media', 'mediana', 'media-ponderada-pop', 'maximo', 'minimo', 'nao-agrega']);
/** Nomes de pacote nunca citados como fonte primária (creditar a instituição). */
const PACKAGE_NAMES = /\b(healthbR|microdatasus|PySUS|sidrar|geobr|brpop|writexl|openxlsx|datasus-dbc|pyreaddbc)\b/i;

const PERIOD = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** Converte AAAA, AAAA-MM ou AAAA-MM-DD num número ordenável (AAAAMMDD), alinhando ao início ou fim. */
export function periodKey(value: string, edge: 'inicio' | 'fim'): number {
  const [y, m, d] = value.split('-');
  const month = m ?? (edge === 'inicio' ? '01' : '12');
  const day = d ?? (edge === 'inicio' ? '01' : '31');
  return Number(`${y}${month}${day}`);
}

function checkPeriod(id: string, period: PeriodAvailability | undefined, issues: CatalogIssue[]) {
  if (!period) { issues.push({ id, message: 'período disponível ausente' }); return; }
  if (!PERIOD.test(period.inicio) || !PERIOD.test(period.fim)) {
    issues.push({ id, message: `período em formato inválido (${period.inicio}–${period.fim})` });
    return;
  }
  if (periodKey(period.inicio, 'inicio') > periodKey(period.fim, 'fim')) issues.push({ id, message: 'início do período depois do fim' });
  for (const gap of period.lacunas ?? []) if (!PERIOD.test(gap)) issues.push({ id, message: `lacuna em formato inválido: ${gap}` });
}

function checkVariable(variable: VariableDefinition, ids: ReadonlySet<string>, sources: ReadonlySet<string>, issues: CatalogIssue[]) {
  const { id } = variable;
  if (!/^[a-z0-9_]+$/.test(id)) issues.push({ id, message: 'id deve ter só letras minúsculas, números e _' });
  if (!/^[a-z0-9_]+$/.test(variable.coluna)) issues.push({ id, message: `coluna inválida: ${variable.coluna}` });
  for (const field of ['rotulo_pt', 'descricao_pt', 'fonte_primaria', 'ferramenta_extracao', 'endpoint'] as const) {
    if (!variable[field]?.trim()) issues.push({ id, message: `${field} vazio` });
  }
  if (PACKAGE_NAMES.test(variable.fonte_primaria)) issues.push({ id, message: 'fonte_primaria cita pacote em vez da instituição' });
  // Toda variável baixada aponta para a página oficial que a define; só o cálculo local (calendário, derivações) dispensa.
  if (variable.fonte !== 'calendario' && !/^https:\/\/\S+$/.test(variable.documentacao ?? '')) issues.push({ id, message: 'documentação oficial ausente ou fora de https' });
  if (!sources.has(variable.fonte)) issues.push({ id, message: `fonte desconhecida: ${variable.fonte}` });
  if (!TYPES.has(variable.tipo)) issues.push({ id, message: `tipo inválido: ${variable.tipo}` });
  if (!ACCESS.has(variable.acesso)) issues.push({ id, message: `acesso inválido: ${variable.acesso}` });
  if (!AGGREGATES.has(variable.agregacao)) issues.push({ id, message: `agregação inválida: ${variable.agregacao}` });
  if (!variable.tema.length) issues.push({ id, message: 'sem tema' });
  if (!variable.niveis_geograficos.length) issues.push({ id, message: 'sem nível geográfico' });
  if (!variable.granularidade_temporal.length) issues.push({ id, message: 'sem granularidade temporal' });
  if (!variable.coleta?.conector) issues.push({ id, message: 'coleta sem conector' });
  checkPeriod(id, variable.periodo_disponivel, issues);
  for (const dep of variable.exige ?? []) {
    if (!ids.has(dep)) issues.push({ id, message: `dependência inexistente: ${dep}` });
    if (dep === id) issues.push({ id, message: 'dependência de si mesma' });
  }
  if (variable.recorte && variable.tipo !== 'contagem') issues.push({ id, message: 'recorte deve ser do tipo contagem' });
  if (variable.tipo === 'taxa' && variable.fonte === 'calendario' && !variable.exige?.length) {
    issues.push({ id, message: 'taxa derivada sem denominador em exige' });
  }
  for (const cid of variable.codigos?.cid ?? []) {
    if (!/^[A-Z]\d{2}(\.\d{1,2})?(-[A-Z]\d{2}(\.\d{1,2})?)?$/.test(cid)) issues.push({ id, message: `CID inválido: ${cid}` });
  }
  for (const proc of variable.codigos?.sigtap ?? []) if (!/^\d{10}$/.test(proc)) issues.push({ id, message: `SIGTAP inválido: ${proc}` });
  // CBO-SUS usa letras nos dois últimos caracteres de algumas ocupações (ex.: 2231F9).
  for (const cbo of variable.codigos?.cbo ?? []) if (!/^\d{4}[0-9A-Z]{2}$/.test(cbo)) issues.push({ id, message: `CBO inválido: ${cbo}` });
  for (const cnes of variable.codigos?.cnes ?? []) if (!/^\d{7}$/.test(cnes)) issues.push({ id, message: `CNES inválido: ${cnes}` });
  if ('estudos' in variable) issues.push({ id, message: 'o catálogo público não pode citar estudos' });
}

/** Valida o catálogo inteiro. Lista vazia = catálogo consistente. */
export function validateCatalog(catalog: VariableCatalog): CatalogIssue[] {
  const issues: CatalogIssue[] = [];
  if (!/^\d{4}\.\d{2}\.\d{2}-\d+$/.test(catalog.versao)) issues.push({ id: 'catalogo', message: `versão inválida: ${catalog.versao}` });
  const sourceIds = new Set<string>();
  for (const source of catalog.fontes) {
    if (!SOURCE_IDS.has(source.id)) issues.push({ id: source.id, message: 'fonte fora da lista conhecida' });
    if (sourceIds.has(source.id)) issues.push({ id: source.id, message: 'fonte duplicada' });
    sourceIds.add(source.id);
    if (!source.fonte_primaria.trim() || !source.ferramenta_extracao.trim()) issues.push({ id: source.id, message: 'fonte sem origem completa' });
    if (PACKAGE_NAMES.test(source.fonte_primaria)) issues.push({ id: source.id, message: 'fonte_primaria cita pacote' });
    checkPeriod(source.id, source.periodo_disponivel, issues);
  }
  const ids = new Set<string>();
  for (const variable of catalog.variaveis) {
    if (ids.has(variable.id)) issues.push({ id: variable.id, message: 'id duplicado' });
    ids.add(variable.id);
  }
  const columnsBySource = new Map<string, Set<string>>();
  for (const variable of catalog.variaveis) {
    checkVariable(variable, ids, sourceIds, issues);
    const columns = columnsBySource.get(variable.fonte) ?? new Set<string>();
    if (columns.has(variable.coluna)) issues.push({ id: variable.id, message: `coluna repetida na fonte ${variable.fonte}: ${variable.coluna}` });
    columns.add(variable.coluna);
    columnsBySource.set(variable.fonte, columns);
  }
  const themeIds = new Set(catalog.temas.map(({ id }) => id));
  for (const variable of catalog.variaveis) for (const theme of variable.tema) if (!themeIds.has(theme)) issues.push({ id: variable.id, message: `tema desconhecido: ${theme}` });
  const itemIds = new Set<string>();
  const covered = new Set<string>();
  for (const area of catalog.areas ?? []) {
    if (!area.itens.length) issues.push({ id: area.id, message: 'área sem itens' });
    for (const item of area.itens) {
      if (itemIds.has(item.id)) issues.push({ id: item.id, message: 'item de área duplicado' });
      itemIds.add(item.id);
      if (!item.variaveis.length) issues.push({ id: item.id, message: 'patologia/grupo sem variáveis' });
      if (area.tipo === 'doencas' && !item.cids?.length) issues.push({ id: item.id, message: 'patologia sem CID' });
      for (const cid of item.cids ?? []) {
        if (!/^[A-Z]\d{2}(\.\d{1,2})?(-[A-Z]\d{2}(\.\d{1,2})?)?$/.test(cid)) issues.push({ id: item.id, message: `CID inválido: ${cid}` });
      }
      for (const variable of item.variaveis) {
        if (!ids.has(variable)) issues.push({ id: item.id, message: `variável inexistente: ${variable}` });
        covered.add(variable);
      }
    }
  }
  if (!catalog.areas?.length) issues.push({ id: 'catalogo', message: 'catálogo sem áreas clínicas' });
  const topicIds = new Set<string>();
  for (const topic of catalog.assuntos_relacionados ?? []) {
    if (topicIds.has(topic.id)) issues.push({ id: topic.id, message: 'grupo de assuntos duplicado' });
    topicIds.add(topic.id);
    if (new Set(topic.itens).size < 2) issues.push({ id: topic.id, message: 'grupo de assuntos exige ao menos dois itens distintos' });
    for (const id of topic.itens) if (!itemIds.has(id)) issues.push({ id: topic.id, message: `assunto inexistente: ${id}` });
  }
  for (const variable of catalog.variaveis) if (!covered.has(variable.id)) issues.push({ id: variable.id, message: 'variável fora de todas as áreas' });
  const packIds = new Set<string>();
  for (const pack of catalog.pacotes) {
    if (packIds.has(pack.id)) issues.push({ id: pack.id, message: 'pacote duplicado' });
    packIds.add(pack.id);
    for (const variable of pack.variaveis) if (!ids.has(variable)) issues.push({ id: pack.id, message: `pacote cita variável inexistente: ${variable}` });
  }
  return issues;
}
