/**
 * Explicações curtas (para o ligante) do que cada opção do coletor significa, mostradas ao passar o mouse.
 * Cada texto segue o que o script faz de fato (campos do DATASUS conferidos em lacir_coleta.py e no catálogo).
 */
export interface HintText {
  texto: string;
  exemplo?: string;
  tabela?: { colunas: readonly string[]; linhas: readonly (readonly string[])[] };
}

export const HINTS = {
  'referencia.residencia': { texto: 'Conta cada caso no município onde a pessoa mora.', exemplo: 'morador de Lagarto internado em Aracaju conta para Lagarto.' },
  'referencia.ocorrencia': { texto: 'Conta cada caso no município onde ele aconteceu: o do hospital (internação) ou o do óbito.', exemplo: 'o mesmo morador de Lagarto internado em Aracaju conta para Aracaju.' },
  brasil: { texto: 'Escolhe os 5.570 municípios do país de uma vez.', exemplo: 'séries nacionais; a coleta fica maior.' },
  'mundo.pais': {
    texto: 'Uma linha por país do passo 2 (sem país marcado, todos) e ano. Quem não reportou à OMS no ano entra com os dados da OMS vazios e "sem dado".',
    tabela: { colunas: ['País', 'Ano', 'Situação', 'Óbitos'], linhas: [['Brasil', '2022', 'reportou', '1.204'], ['Argentina', '2022', 'reportou', '389'], ['Nigéria', '2022', 'sem dado', 'vazio']] },
  },
  'mundo.continente': {
    texto: 'Uma linha por continente e ano: a soma dos países que reportaram à OMS no ano, com quantos reportaram (os outros ficam fora da soma).',
    tabela: { colunas: ['Continente', 'Ano', 'Reportaram', 'Óbitos'], linhas: [['América do Sul', '2022', '10 de 13', '2.115'], ['África', '2022', '3 de 54', '87']] },
  },
  'mundo.mundo': {
    texto: 'Uma linha por ano com a soma de todos os países que reportaram à OMS. Não é o total real do mundo: a coluna de cobertura diz quantos ficaram de fora.',
    tabela: { colunas: ['Linha', 'Ano', 'Reportaram', 'Óbitos'], linhas: [['Mundo', '2021', '102 de 195', '48.730'], ['Mundo', '2022', '97 de 195', '46.912']] },
  },
  'mundo.sexo': {
    texto: 'Colunas de masculino e feminino ao lado de cada medida da OMS (óbitos, taxas e população).',
    tabela: { colunas: ['País', 'Óbitos', 'Masc.', 'Fem.'], linhas: [['Brasil', '1.204', '702', '502'], ['Argentina', '389', '221', '168']] },
  },
  'mundo.faixa': {
    texto: 'Uma coluna por faixa etária da OMS (0 a 4, 5 a 9 … 80 a 84, 85 ou mais): 18 colunas a mais por medida. Nas taxas, a taxa de cada faixa.',
    tabela: { colunas: ['País', 'Óbitos', '0 a 4', '…', '85 ou mais'], linhas: [['Brasil', '1.204', '3', '…', '151'], ['Argentina', '389', '0', '…', '62']] },
  },
  'mundo.populacao': {
    texto: 'População de cada país e ano na base da OMS (o denominador das taxas), como coluna da aba mundo.',
    tabela: { colunas: ['País', 'Ano', 'População'], linhas: [['Brasil', '2022', '215.313.498'], ['Argentina', '2022', '46.234.830']] },
  },
  'mundo.taxa': {
    texto: 'Óbitos por 100 mil habitantes, padronizados por idade com a população-padrão mundial da OMS: dá para comparar países com idades diferentes.',
    tabela: { colunas: ['País', 'Ano', 'Óbitos', 'Taxa /100 mil'], linhas: [['Brasil', '2022', '1.204', '0,49'], ['Argentina', '2022', '389', '0,71']] },
  },
  'formato.agregado': {
    texto: 'Cada linha resume os registros de uma unidade geográfica em um período. Por exemplo, duas internações em março aparecem como uma contagem de 2.',
    tabela: { colunas: ['Município', 'Mês', 'Internações'], linhas: [['Aracaju', '2024-03', '2'], ['Aracaju', '2024-04', '1']] },
  },
  'formato.microdado': {
    texto: 'Cada linha é uma internação, um óbito ou uma notificação da fonte selecionada. As duas internações de março aparecem em linhas próprias.',
    tabela: { colunas: ['Data da internação', 'Idade', 'CID-10'], linhas: [['2024-03-05', '53', 'J86.9'], ['2024-03-16', '67', 'J86.9'], ['2024-04-07', '62', 'J86.9']] },
  },
  'grao.dia': {
    texto: 'No agregado, cada linha cobre um dia para cada território. Permite marcar fim de semana e feriado com 0 ou 1.',
    tabela: { colunas: ['Município', 'Data', 'Internações'], linhas: [['Aracaju', '2024-01-01', '2'], ['Aracaju', '2024-01-02', '3']] },
  },
  'grao.mes': {
    texto: 'No agregado, cada linha reúne os dados de um mês para cada território. Serve para acompanhar variações mensais e sazonalidade.',
    tabela: { colunas: ['Município', 'Mês', 'Internações'], linhas: [['Aracaju', '2024-01', '62'], ['Aracaju', '2024-02', '57']] },
  },
  'grao.ano': {
    texto: 'No agregado, cada linha reúne os dados de um ano para cada território. Serve para comparar totais anuais e tendências de longo prazo.',
    tabela: { colunas: ['Município', 'Ano', 'Internações'], linhas: [['Aracaju', '2024', '765'], ['Aracaju', '2025', '783']] },
  },
  'linhas.municipio': {
    texto: 'Uma linha para cada município escolhido em cada período. É o nível mais detalhado do agregado.',
    tabela: { colunas: ['Município', 'Mês', 'Internações'], linhas: [['Aracaju', '2024-03', '62'], ['Lagarto', '2024-03', '9'], ['Itabaiana', '2024-03', '7']] },
  },
  'linhas.regiao-saude': {
    texto: 'Soma os municípios de cada Região de Saúde, o grupo de municípios vizinhos que o SUS usa para organizar a assistência.',
    tabela: { colunas: ['Região de Saúde', 'Mês', 'Internações'], linhas: [['Aracaju', '2024-03', '71'], ['Lagarto', '2024-03', '14']] },
  },
  'linhas.macro-saude': {
    texto: 'Soma as Regiões de Saúde de cada Macrorregião de Saúde, que concentra a média e a alta complexidade do estado.',
    tabela: { colunas: ['Macro de Saúde', 'Mês', 'Internações'], linhas: [['Leste (BA)', '2024-03', '310'], ['Sul (BA)', '2024-03', '96']] },
  },
  'linhas.uf': {
    texto: 'Soma os municípios escolhidos de cada estado. Serve para comparar estados entre si.',
    tabela: { colunas: ['UF', 'Mês', 'Internações'], linhas: [['SE', '2024-03', '88'], ['AL', '2024-03', '101']] },
  },
  'linhas.macrorregiao': {
    texto: 'Soma os estados de cada macrorregião do IBGE: Norte, Nordeste, Sudeste, Sul e Centro-Oeste.',
    tabela: { colunas: ['Macrorregião', 'Mês', 'Internações'], linhas: [['Nordeste', '2024-03', '1.240'], ['Sudeste', '2024-03', '2.315']] },
  },
  'linhas.brasil': {
    texto: 'Uma linha por período com a soma de todo o território escolhido. Gera uma série única, como a do estado ou a do país.',
    tabela: { colunas: ['Território', 'Mês', 'Internações'], linhas: [['Sergipe (SE)', '2024-03', '88'], ['Sergipe (SE)', '2024-04', '93']] },
  },
  'sih.competencia': { texto: 'Usa o mês em que o hospital apresentou a AIH para pagamento (o mês do arquivo do DATASUS).', exemplo: 'internação de 28/02 apresentada em março entra em março.' },
  'sih.data-internacao': { texto: 'Usa o mês em que a pessoa foi internada. O script lê alguns meses a mais, porque a AIH pode ser apresentada depois.', exemplo: 'a mesma internação de 28/02 entra em fevereiro.' },
  'estrato.sexo': { texto: 'Separa as contagens pelo sexo registrado.', exemplo: 'uma linha para M e outra para F em cada lugar e período.' },
  'estrato.faixa_etaria': { texto: 'Separa por grupos de idade; os cortes você define logo abaixo.', exemplo: '0–14, 15–29, 30–44 anos…' },
  'estrato.raca_cor': { texto: 'Separa pela raça/cor registrada no sistema.', exemplo: 'branca, preta, parda, amarela, indígena ou sem informação.' },
  'estrato.carater_internacao': { texto: 'Diz se a internação foi programada ou de urgência (campo CAR_INT do SIH).', exemplo: '01 = eletiva, 02 = urgência, 03 a 06 = acidentes e lesões.' },
  'estrato.ano': { texto: 'Separa pelo ano da data do evento.', exemplo: 'microdado ou período longo agrupado por ano.' },
  'estrato.mes': { texto: 'Separa pelo mês do evento (1 a 12), juntando anos diferentes.', exemplo: 'todos os marços juntos, para ver sazonalidade.' },
  'estrato.cid3': { texto: 'Separa pelo diagnóstico com 3 caracteres da CID-10.', exemplo: 'J86 (piotórax/empiema).' },
  'estrato.cid4': { texto: 'Separa pelo diagnóstico com 4 caracteres (subcategoria da CID-10).', exemplo: 'J86.0 com fístula × J86.9 sem fístula.' },
  'estrato.procedimento': { texto: 'Separa pelo procedimento principal da AIH, na tabela SIGTAP.', exemplo: 'cada código SIGTAP de 10 dígitos vira um grupo (ex.: drenagem pleural).' },
  'estrato.natureza_juridica': { texto: 'Quem mantém o hospital: público, privado ou filantrópico (sem fins lucrativos).', exemplo: 'hospital estadual = público; Santa Casa = filantrópico.' },
  'estrato.uti': { texto: 'Se a internação usou UTI: 1 = sim, 0 = não.', exemplo: 'conta diárias de UTI ou a marcação de UTI na AIH.' },
  'estrato.desfecho': { texto: 'Como a internação terminou: alta ou óbito no hospital.', exemplo: 'óbito quando o campo MORTE da AIH é 1.' },
  faixas: { texto: 'Idade inicial de cada faixa, separada por vírgula.', exemplo: '0, 15, 30, 45, 60, 75 → 0–14, 15–29 … 75 ou mais.' },
  taxa_por: { texto: 'Multiplicador das taxas.', exemplo: '100.000 → casos por 100 mil habitantes.' },
  denominador: { texto: 'Base das taxas. Pessoas-ano ajusta períodos menores que um ano; população usa o total do ano; nascidos vivos é para eventos de recém-nascidos.', exemplo: 'em um mês, pessoas-ano ≈ população ÷ 12.' },
  lags: { texto: 'Repete a exposição (clima, poluição) em dias ou meses anteriores, em colunas extras.', exemplo: 'lag 1 = valor do dia anterior.' },
  media_movel: { texto: 'Média dos últimos k valores da exposição.', exemplo: 'k = 7 → média da última semana.' },
  'calendario.ajustes': { texto: 'Define a distância da janela de feriado, o início e o fim dos períodos de COVID-19 e Zika e o número de harmônicos. Cada ajuste vale quando sua variável é selecionada.' },
  'calendario.janela': { texto: 'Número de dias antes e depois de um feriado ou data festiva para marcar na coluna Janela de feriado.', exemplo: '1 inclui a véspera, a data festiva e o dia seguinte.' },
  'calendario.covid_inicio': { texto: 'Primeiro mês que a coluna Período COVID-19 classifica como pandemia. Meses anteriores entram como pré-pandemia.' },
  'calendario.covid_fim': { texto: 'Primeiro mês que a coluna Período COVID-19 classifica como pós-pandemia.' },
  'calendario.zika_inicio': { texto: 'Primeiro ano que a coluna Período Zika classifica como epidemia. Anos anteriores entram como pré-Zika.' },
  'calendario.zika_fim': { texto: 'Primeiro ano que a coluna Período Zika classifica como pós-epidemia.' },
  'calendario.harmonicos': { texto: 'Número de pares de seno e cosseno para representar padrões que se repetem ao longo do ano.', exemplo: 'K = 2 gera quatro colunas: sen1, cos1, sen2 e cos2.' },
} satisfies Record<string, HintText>;

export type HintKey = keyof typeof HINTS;
