/**
 * Tipos compartilhados do Coletor de variáveis.
 *
 * O catálogo (`catalog.json`) descreve cada variável que o script Python gerado sabe coletar. A receita
 * (`CollectionRecipe`) é a seleção do usuário; ela vai inteira para o bloco CONFIG do script e volta, sem
 * alterações, na aba `parametros` da planilha; por isso os dois lados (TypeScript e Python) leem o mesmo JSON.
 */

export type SourceId =
  | 'sih' | 'sim' | 'sinasc' | 'sinan' | 'cnes' | 'painel-oncologia' | 'sisab' | 'ibge'
  | 'vigitel' | 'inpe' | 'pm25' | 'meteorologia' | 'altitude' | 'mineracao' | 'internacional' | 'calendario';

export type ThemeId =
  | 'trauma-toracico' | 'infeccoes-pleurais' | 'oncologia-toracica' | 'ocupacional-mineracao' | 'ambiental'
  | 'aps' | 'oferta-hospitalar' | 'socioeconomico' | 'calendario-sazonalidade' | 'internacional'
  | 'demografia' | 'desfechos-hospitalares' | 'malformacoes'
  /** Gerados das tabelas oficiais do DATASUS (datasus.ts): CID-10 completa, SIGTAP, agravos do SINAN e rede do CNES. */
  | 'cid10' | 'procedimentos-sus' | 'notificacao' | 'rede-cnes';

export type VariableType = 'contagem' | 'taxa' | 'numerica' | 'categorica' | 'data' | 'binaria';
export type AccessKind = 'ftp' | 'http-api' | 'csv-aberto' | 'arquivo-estatico' | 'calculada-localmente';
export type GeoLevel = 'registro' | 'estabelecimento' | 'municipio' | 'regiao-saude' | 'macro-saude' | 'uf' | 'macrorregiao' | 'brasil' | 'pais';
export type TimeGrain = 'dia' | 'mes' | 'ano' | 'estatico';
/** Como a variável vira coluna quando a saída é agregada (unidade territorial × período). */
export type AggregateRule = 'contagem' | 'soma' | 'media' | 'mediana' | 'media-ponderada-pop' | 'maximo' | 'minimo' | 'nao-agrega';

export interface PeriodAvailability {
  /** AAAA ou AAAA-MM ou AAAA-MM-DD */
  inicio: string;
  fim: string;
  /** Anos ou competências sem publicação (ex.: "2007", "2023"). */
  lacunas?: string[];
  observacao?: string;
}

export interface SourceDefinition {
  id: SourceId;
  rotulo: string;
  /** Instituição detentora, para citação (nunca o nome de pacote). */
  fonte_primaria: string;
  /** Ferramenta ou serviço usado pelo script; a versão real instalada é registrada pelo script na coleta. */
  ferramenta_extracao: string;
  acesso: AccessKind;
  endpoint: string;
  /** Página oficial que descreve a fonte (documentação, dicionário de dados). */
  documentacao?: string;
  periodo_disponivel: PeriodAvailability;
  /** Fonte de registros individuais (uma linha por AIH, óbito, nascimento, notificação ou caso). */
  registros?: boolean;
  /** Campo de município de residência e de ocorrência, quando a fonte é de registros. */
  referencia?: { residencia: string; ocorrencia: string; rotulo_ocorrencia: string };
  /** MB típicos por arquivo e unidade de arquivo, para a estimativa de download. */
  peso: { mb: number; por: 'uf-mes' | 'uf-ano' | 'nacional-ano' | 'nacional' | 'municipio' | 'requisicao' | 'nenhum' };
  limitacoes_pt: string[];
}

export interface VariableCodes {
  cid?: string[];
  sigtap?: string[];
  cbo?: string[];
  cnae?: string[];
  cnes?: string[];
  outros?: Record<string, string[]>;
}

/** Instrução lida pelo script Python (seção do conector + parâmetros). */
export interface CollectionSpec {
  conector: string;
  [parametro: string]: unknown;
}

export interface VariableDefinition {
  id: string;
  /** Nome da coluna na aba `dados`. */
  coluna: string;
  rotulo_pt: string;
  descricao_pt: string;
  tema: ThemeId[];
  fonte: SourceId;
  tipo: VariableType;
  unidade: string;
  fonte_primaria: string;
  ferramenta_extracao: string;
  acesso: AccessKind;
  endpoint: string;
  /** Página oficial que define o indicador ou o método (ex.: tabela do SIDRA, indicador da OMS, metodologia do Atlas). */
  documentacao?: string;
  codigos?: VariableCodes;
  filtros_padrao?: string[];
  niveis_geograficos: GeoLevel[];
  granularidade_temporal: TimeGrain[];
  periodo_disponivel: PeriodAvailability;
  transformacao: string;
  limitacoes_pt: string[];
  chaves_de_ligacao: string[];
  peso_estimado: 'leve' | 'medio' | 'pesado';
  agregacao: AggregateRule;
  exige?: string[];
  derivada?: boolean;
  /** Variável que define quem entra na coorte (recorte CID/SIGTAP/CBO). */
  recorte?: boolean;
  coleta: CollectionSpec;
  /** Colunas de grupos de doenças (geradas no site): o grupo e o desfecho de origem. */
  grupo_doencas?: string;
  medida_grupo?: MeasureId;
}

export interface ThematicPackage {
  id: string;
  rotulo: string;
  descricao: string;
  variaveis: string[];
  sugestao?: Partial<Pick<CollectionRecipe, 'saida' | 'periodo'>>;
}

/** Patologia (por CID), grupo de procedimentos ou grupo de contexto dentro de uma área. */
export interface AreaItem {
  id: string;
  rotulo: string;
  /** CIDs que definem a patologia (áreas de doenças). */
  cids?: string[];
  /** Sinônimos e palavras-chave usados na busca. */
  sinonimos: string[];
  /** Variáveis ligadas (recortes cujos CIDs se sobrepõem, ou lista explícita). */
  variaveis: string[];
}

export interface ClinicalArea {
  id: string;
  rotulo: string;
  /** agravos = doenças e eventos de notificação do SINAN (por agravo, sem CID próprio). */
  tipo: 'doencas' | 'procedimentos' | 'contexto' | 'agravos';
  itens: AreaItem[];
}

export interface VariableCatalog {
  versao: string;
  atualizado_em: string;
  fontes: SourceDefinition[];
  temas: Array<{ id: ThemeId; rotulo: string }>;
  variaveis: VariableDefinition[];
  pacotes: ThematicPackage[];
  /** Áreas clínicas → patologias por CID (e grupos de procedimentos/contexto), com sinônimos. */
  areas: ClinicalArea[];
  /** Cada grupo relaciona assuntos da busca sem alterar os recortes nem as facetas. */
  assuntos_relacionados?: Array<{ id: string; itens: string[] }>;
}

/* ───────────── receita (seleção do usuário) ───────────── */

export type TerritoryKind = 'brasil' | 'macrorregiao' | 'uf' | 'macro-saude' | 'regiao-saude' | 'municipio';
/** `excluir` = retira o município da união (ex.: "Sergipe inteiro, menos Aracaju"). */
export interface TerritoryPick { tipo: TerritoryKind; codigo: string; rotulo: string; excluir?: boolean }
export type EventReference = 'residencia' | 'ocorrencia';
export type OutputLevel = 'registro' | 'municipio' | 'regiao-saude' | 'macro-saude' | 'uf' | 'macrorregiao' | 'brasil';
export type StratumId = 'sexo' | 'faixa_etaria' | 'raca_cor' | 'carater_internacao' | 'ano' | 'mes' | 'cid3' | 'cid4'
  | 'procedimento' | 'natureza_juridica' | 'uti' | 'desfecho';
export type EpidemiologicalRateId = 'internacoes' | 'mortalidade' | 'notificacoes' | 'mortalidade_hospitalar' | 'mortalidade_proporcional' | 'prevalencia_ao_nascer';

/* ───────────── doenças do passo 1 ───────────── */

/**
 * O que contar de uma doença: internações, óbitos (causa básica ou qualquer menção), casos, notificações, nascidos e
 * óbitos no mundo (OMS, país × ano; vão para a aba "mundo" da planilha).
 */
export type MeasureId = 'internacoes' | 'procedimentos' | 'obitos_cb' | 'obitos_qm' | 'painel' | 'notificacoes' | 'nascidos' | 'obitos_oms' | 'taxa_oms';

/** Linhas da aba do mundo: cada país, a soma por continente e a soma mundial (dos países que reportaram à OMS). */
export type WorldRowLevel = 'pais' | 'continente' | 'mundo';
/** Opções da aba do mundo (valem para todas as doenças com desfecho no mundo). */
export interface WorldOptions {
  linhas: WorldRowLevel[];
  /** Colunas de masculino e feminino para os óbitos, taxas e população da OMS. */
  sexo?: boolean;
  /** Uma coluna por faixa etária (0–4 … 80–84, 85+) para os óbitos, taxas e população da OMS. */
  faixa_etaria?: boolean;
}

/** Doenças somadas numa coluna por desfecho (união dos códigos; cada registro conta uma vez). */
export interface DiseaseGroup {
  id: string;
  nome: string;
  /** Ids das patologias (itens de área) do grupo. */
  itens: string[];
  medidas: MeasureId[];
}

/** Linha do passo 1: uma doença com os recortes marcados, ou um grupo de doenças somadas. */
export type DiseaseBlock =
  | { tipo: 'doenca'; id: string; item: string; variaveis: string[] }
  | ({ tipo: 'grupo' } & DiseaseGroup);

/* ───────────── grupos de comparação ───────────── */

/** composto = grupos montados no construtor (arrastar e soltar), que podem juntar doença, meses e território. */
export type ComparisonKind = 'doencas' | 'periodo' | 'territorio' | 'composto';

export interface ComparisonGroup {
  id: string;
  nome: string;
  /** Doença: recortes (ids de variáveis) que definem o grupo. Ausente em grupo composto = todas as doenças. */
  recortes?: string[];
  /** Meses AAAA-MM. Ausentes em grupo composto = período inteiro da coleta. */
  inicio?: string;
  fim?: string;
  /** Território: escolhas e a união resolvida (municípios de 6 dígitos). Ausente em grupo composto = território inteiro. */
  selecoes?: TerritoryPick[];
  municipios?: string[];
  /** Variáveis do grupo que não são recortes (guardadas para reabrir o construtor; não separam registros). */
  outras?: string[];
  /** Descrição legível (CIDs, meses ou território) gravada nos metadados. */
  descricao?: string;
}

export interface Comparison {
  id: string;
  /** Nome dado à comparação no construtor. */
  nome?: string;
  tipo: ComparisonKind;
  /** Nome da coluna no CSV (grupo_<nome da comparação>, ou grupo_doencas/grupo_periodo/grupo_territorio). */
  coluna: string;
  grupos: ComparisonGroup[];
}

export interface CollectionRecipe {
  versao_receita: 1;
  catalogo_versao: string;
  criada_em: string;
  variaveis: string[];
  territorio: {
    selecoes: TerritoryPick[];
    /** Municípios (6 dígitos) resultantes da união deduplicada das seleções. */
    municipios: string[];
    referencia: EventReference;
    /** UFs cujos arquivos de registros são lidos (as do território + vizinhas, ou todas). */
    ufs_busca: string[];
    busca_completa: boolean;
  };
  periodo: {
    inicio: string; // AAAA-MM
    fim: string; // AAAA-MM
    granularidade: 'dia' | 'mes' | 'ano';
    /** Com granularidade Dia: dia do mês em que começa (padrão 1) e em que termina (padrão o último do mês). */
    dia_inicio?: number;
    dia_fim?: number;
    /** SIH: competência (mês do arquivo) ou data da internação. */
    base_sih: 'competencia' | 'data-internacao';
    /** Meses extras de competência lidos quando a base é a data da internação. */
    margem_competencias: number;
  };
  saida: {
    modo: 'microdado' | 'agregado';
    nivel: OutputLevel;
    estratos: StratumId[];
    faixas_etarias: number[];
    cid_digitos: 3 | 4;
    taxa_por: number;
    /** Taxas calculadas a partir das contagens e denominadores da mesma célula. */
    taxas_epidemiologicas?: EpidemiologicalRateId[];
    lags: number[];
    media_movel: number;
    harmonicos: number;
    /** Denominador das taxas: pessoas-ano (padrão), população média ou nascidos vivos. */
    denominador: 'pessoas_ano' | 'populacao' | 'nascidos_vivos';
    /** Mês da competência anual do CNES (padrão: dezembro). */
    cnes_mes: number;
    /** Colunas tiradas na prévia da tabela (nomes originais): calculadas, mas não gravadas. */
    colunas_excluidas?: string[];
    /** Colunas renomeadas na prévia: nome original → nome novo. */
    colunas_renomeadas?: Record<string, string>;
  };
  calendario: {
    /** Receitas anteriores sem este campo podem manter a contagem de dias por mês/ano. */
    indicadores_binarios?: boolean;
    janela_feriados: number;
    /** Sexta-feira conta como fim de semana (colunas de fim de semana do calendário e da internação). */
    sexta_fim_de_semana?: boolean;
    covid: { pandemia_inicio: string; pos_inicio: string };
    zika: { epidemia_inicio: number; pos_inicio: number };
  };
  /** Países (ISO3) para variáveis internacionais; vazio = todos. */
  paises?: string[];
  /** Aba do mundo: linhas por país, continente ou mundo e estratos dos dados da OMS (padrão: só países). */
  mundo?: WorldOptions;
  /** Grupos de comparação (A vs B…): cada uma vira uma aba da planilha (e um CSV) com a coluna do grupo. */
  comparacoes?: Comparison[];
  /** Linhas do passo 1 (doenças e grupos, na ordem da tela), para reabrir a coleta. */
  blocos_doencas?: DiseaseBlock[];
  /** Receitas anteriores: doenças escolhidas no passo 1 (ids das patologias). */
  doencas?: string[];
  /** Doenças agrupadas: cada desfecho marcado vira uma coluna (variáveis `dg_*` em `variaveis`). */
  grupos_doencas?: DiseaseGroup[];
}

/* ───────────── metadados que voltam na reimportação ───────────── */

export interface ColumnMetadata {
  variavel: string;
  rotulo: string;
  fonte_primaria: string;
  ferramenta_extracao: string;
  sistema: string;
  tabela_codigo_filtro: string;
  periodo: string;
  unidade: string;
  transformacao: string;
  url_caminho: string;
  data_acesso: string;
  versao_competencia: string;
  sha256: string;
  /** Página oficial que define a variável (vazia em coletas antigas). */
  documentacao: string;
}

export interface DownloadProvenance {
  url: string;
  arquivo: string;
  fonte: string;
  timestamp: string;
  bytes: number;
  sha256: string;
  linhas_lidas: number;
  status: string;
}

export interface ExtractionFlowStep {
  etapa: string;
  n_antes: number | null;
  excluidos: number | null;
  motivo: string;
  n_depois: number | null;
  fonte: string;
}

export interface CollectionContext {
  periodo_inicio: string;
  periodo_fim: string;
  granularidade: string;
  cids: Array<{ codigo: string; rotulo: string }>;
  procedimentos: Array<{ codigo: string; rotulo: string }>;
  territorio_rotulo: string;
  macrorregioes: string[];
  ufs: string[];
  regioes_saude: string[];
  municipios_n: number;
  referencia: string;
  estratos: string[];
  denominadores: string[];
  fontes: string[];
  unidade_analise: string;
  /** Grupos de comparação definidos na coleta; `aba`, `csv` e `linhas` vêm das coletas que gravam uma aba por comparação. */
  comparacoes?: Array<{ coluna: string; tipo: ComparisonKind; aba?: string; csv?: string; linhas?: number; grupos: Array<{ nome: string; descricao: string }> }>;
  /** Variáveis do mundo (país × ano) numa aba própria quando a coleta também tem dados do Brasil. */
  mundo?: Array<{ aba: string; csv: string; linhas: number; unidade: string }>;
}

export interface CollectionMetadata {
  formato: 'lacir-coleta';
  versao: number;
  gerado_em: string;
  script_versao: string;
  metadados: ColumnMetadata[];
  proveniencia: DownloadProvenance[];
  fluxo: ExtractionFlowStep[];
  contexto: CollectionContext;
  parametros: CollectionRecipe | Record<string, unknown>;
  linhas: number;
}
