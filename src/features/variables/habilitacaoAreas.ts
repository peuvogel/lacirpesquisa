/**
 * Organização das habilitações do CNES-HB (SIGTAP) em categorias clínicas para navegação em árvore.
 * Preserva integralmente todos os códigos e nomes oficiais do SIGTAP; os nós de categoria apenas organizam.
 */
import type { TableNode } from './datasus';

type HbRow = readonly [string, string];

interface HbSubSpec {
  key: string;
  rotulo: string;
  match: (code: string) => boolean;
}

interface HbCatSpec {
  key: string;
  rotulo: string;
  prefixos: readonly string[];
  subcategorias?: readonly HbSubSpec[];
}

const prefixIn = (list: readonly string[]) => (code: string) => list.includes(code.slice(0, 2));
const codeIn = (list: readonly string[]) => {
  const set = new Set(list);
  return (code: string) => set.has(code);
};
const codeBetween = (ini: number, fim: number) => (code: string) => {
  const n = Number(code);
  return n >= ini && n <= fim;
};

const HB_CATEGORIAS: readonly HbCatSpec[] = [
  {
    key: 'uti_urgencia_trauma',
    rotulo: 'Terapia intensiva, urgência e trauma',
    prefixos: ['26', '28', '20', '27', '34', '21'],
    subcategorias: [
      { key: 'uti', rotulo: 'Terapia Intensiva (UTI)', match: prefixIn(['26']) },
      { key: 'uci', rotulo: 'Cuidados intermediários e suporte ventilatório', match: prefixIn(['28', '20']) },
      { key: 'urgencia_trauma', rotulo: 'Urgência, emergência, trauma e queimados', match: prefixIn(['27', '34', '21']) },
    ],
  },
  {
    key: 'oncologia',
    rotulo: 'Oncologia e rastreamento de câncer',
    prefixos: ['17', '32'],
    subcategorias: [
      { key: 'onco_atencao', rotulo: 'UNACON, CACON, quimioterapia, radioterapia e cirurgia', match: prefixIn(['17']) },
      { key: 'onco_rastreamento', rotulo: 'Mamografia móvel e citopatologia', match: prefixIn(['32']) },
    ],
  },
  {
    key: 'cardiovascular',
    rotulo: 'Cardiovascular e cirurgia vascular',
    prefixos: ['08'],
  },
  {
    key: 'neurologia',
    rotulo: 'Neurologia, neurocirurgia e AVC',
    prefixos: ['16'],
  },
  {
    key: 'traumato_ortopedia',
    rotulo: 'Traumato-ortopedia',
    prefixos: ['25'],
  },
  {
    key: 'nefrologia',
    rotulo: 'Nefrologia e doença renal crônica',
    prefixos: ['15'],
  },
  {
    key: 'transplantes',
    rotulo: 'Transplantes, bancos de tecidos e histocompatibilidade',
    prefixos: ['24'],
    subcategorias: [
      {
        key: 'tx_orgaos',
        rotulo: 'Transplantes de órgãos e tecidos (adulto)',
        match: codeIn(['2404', '2405', '2407', '2408', '2409', '2410', '2411', '2422', '2423', '2424', '2430', '2466', '2467']),
      },
      {
        key: 'tx_tmo',
        rotulo: 'Células hematopoéticas (TMO)',
        match: (c) => codeIn(['2401', '2402', '2403', '2425', '2471'])(c) || codeBetween(2472, 2479)(c),
      },
      {
        key: 'tx_pediatrico',
        rotulo: 'Transplantes pediátricos',
        match: (c) => codeIn(['2469', '2470'])(c) || codeBetween(2480, 2491)(c),
      },
      {
        key: 'tx_bancos',
        rotulo: 'Bancos de tecidos, captação e histocompatibilidade',
        match: (c) => codeBetween(2412, 2421)(c) || c === '2468',
      },
      {
        key: 'tx_snt_qualidot',
        rotulo: 'QUALIDOT, níveis e incremento financeiro (SNT)',
        match: (c) => codeBetween(2426, 2429)(c) || codeBetween(2431, 2465)(c),
      },
    ],
  },
  {
    key: 'saude_mental',
    rotulo: 'Saúde mental e atenção psicossocial',
    prefixos: ['06'],
    subcategorias: [
      {
        key: 'caps_convivencia',
        rotulo: 'CAPS, álcool e drogas e centros de convivência',
        match: (c) => codeBetween(616, 621)(c) || codeBetween(635, 640)(c),
      },
      {
        key: 'psiquiatria_hospitalar',
        rotulo: 'Psiquiatria hospitalar, níveis e PNASS',
        match: (c) => codeBetween(601, 615)(c) || codeBetween(622, 634)(c),
      },
    ],
  },
  {
    key: 'materno_mulher',
    rotulo: 'Gestação, parto, saúde da mulher e planejamento familiar',
    prefixos: ['14', '19', '37'],
    subcategorias: [
      {
        key: 'gestacao_parto',
        rotulo: 'Gestação de alto risco, parto normal e puerpério',
        match: (c) => codeBetween(1401, 1404)(c) || codeBetween(1410, 1422)(c),
      },
      {
        key: 'triagem_neonatal',
        rotulo: 'Triagem neonatal e doenças congênitas',
        match: codeBetween(1405, 1409),
      },
      {
        key: 'planejamento_violencia',
        rotulo: 'Planejamento familiar e violência sexual',
        match: prefixIn(['19', '37']),
      },
    ],
  },
  {
    key: 'reabilitacao_sensorial',
    rotulo: 'Reabilitação, oftalmologia e saúde auditiva',
    prefixos: ['22', '05', '03'],
    subcategorias: [
      { key: 'reabilitacao', rotulo: 'Reabilitação (CER, física, intelectual, visual, auditiva e oficinas)', match: prefixIn(['22']) },
      { key: 'oftalmologia', rotulo: 'Oftalmologia e glaucoma', match: prefixIn(['05']) },
      { key: 'auditiva', rotulo: 'Saúde auditiva e implante coclear', match: prefixIn(['03']) },
    ],
  },
  {
    key: 'doencas_raras',
    rotulo: 'Doenças raras e genética',
    prefixos: ['35', '18'],
  },
  {
    key: 'cuidados_prolongados_hd',
    rotulo: 'Cuidados prolongados, hospital-dia e atenção domiciliar',
    prefixos: ['09', '12', '13', '31'],
    subcategorias: [
      { key: 'prolongados', rotulo: 'Cuidados prolongados (UCP / HCP)', match: prefixIn(['09']) },
      { key: 'hospital_dia', rotulo: 'Hospital-Dia', match: prefixIn(['12']) },
      { key: 'domiciliar_hpp', rotulo: 'Internação domiciliar e Hospital de Pequeno Porte', match: prefixIn(['13', '31']) },
    ],
  },
  {
    key: 'acesso_cirurgias',
    rotulo: 'Programas de acesso a especialistas e cirurgias especializadas',
    prefixos: ['38', '29', '39'],
    subcategorias: [
      { key: 'pmae_ate', rotulo: 'Mais Acesso / Agora Tem Especialistas', match: prefixIn(['38']) },
      { key: 'cirurgias_esp', rotulo: 'Videocirurgia, cirurgia robótica e componente cirurgias', match: prefixIn(['29', '39']) },
    ],
  },
  {
    key: 'nutricao_obesidade',
    rotulo: 'Terapia nutricional e obesidade',
    prefixos: ['23', '02'],
  },
  {
    key: 'saude_bucal',
    rotulo: 'Saúde bucal e fissura labiopalatal',
    prefixos: ['04'],
  },
  {
    key: 'hiv_hemoterapia',
    rotulo: 'HIV/AIDS e hemoterapia (SIT-NAT)',
    prefixos: ['11', '36'],
  },
  {
    key: 'outras_especializadas',
    rotulo: 'Outras atenções especializadas',
    prefixos: ['01', '10', '30'],
  },
];

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const categoriaPorPrefixo = new Map<string, string>(
  HB_CATEGORIAS.flatMap((cat) => cat.prefixos.map((p) => [p, cat.key] as const)),
);

/** Constrói a árvore de habilitações (categoria → [subcategoria →] habilitação), sem alterar nenhum código ou nome. */
export function habilitacaoTree(habilitacoes: ReadonlyArray<HbRow>) {
  const no = (
    code: string,
    label: string,
    nivel: TableNode['nivel'],
    temFilhos: boolean,
    extraBusca = '',
    rotuloCodigo?: string,
  ): TableNode => ({
    code,
    label,
    nivel,
    temFilhos,
    busca: semAcento(`${rotuloCodigo ?? code} ${label} ${extraBusca}`),
    ...(rotuloCodigo !== undefined ? { rotuloCodigo } : {}),
  });

  const porCategoria = new Map<string, HbRow[]>();
  for (const row of habilitacoes) {
    const key = categoriaPorPrefixo.get(row[0].slice(0, 2)) ?? 'outras_especializadas';
    const list = porCategoria.get(key) ?? [];
    list.push(row);
    porCategoria.set(key, list);
  }

  const roots: TableNode[] = [];
  const children = new Map<string, TableNode[]>();
  const all: TableNode[] = [];

  for (const cat of HB_CATEGORIAS) {
    const rows = porCategoria.get(cat.key);
    if (!rows?.length) continue;
    const catCode = `hbc:${cat.key}`;
    roots.push(no(catCode, cat.rotulo, 'hb-categoria', true, '', ''));

    if (!cat.subcategorias?.length) {
      const folhas = rows.map(([c, l]) => no(c, l, 'habilitacao', false, cat.rotulo));
      children.set(catCode, folhas);
      all.push(...folhas);
      continue;
    }

    const subNodes: TableNode[] = [];
    const alocadas = new Set<string>();
    for (const sub of cat.subcategorias) {
      const subRows = rows.filter(([c]) => !alocadas.has(c) && sub.match(c));
      if (!subRows.length) continue;
      subRows.forEach(([c]) => alocadas.add(c));
      const subCode = `hbs:${cat.key}:${sub.key}`;
      const folhas = subRows.map(([c, l]) => no(c, l, 'habilitacao', false, `${cat.rotulo} ${sub.rotulo}`));
      subNodes.push(no(subCode, sub.rotulo, 'hb-subcategoria', true, cat.rotulo, ''));
      children.set(subCode, folhas);
      all.push(...folhas);
    }

    const restantes = rows.filter(([c]) => !alocadas.has(c));
    if (restantes.length) {
      const subCode = `hbs:${cat.key}:outras`;
      const folhas = restantes.map(([c, l]) => no(c, l, 'habilitacao', false, cat.rotulo));
      subNodes.push(no(subCode, 'Outras', 'hb-subcategoria', true, cat.rotulo, ''));
      children.set(subCode, folhas);
      all.push(...folhas);
    }

    children.set(catCode, subNodes);
  }

  return { roots, children, all };
}

/** Nós de categoria/subcategoria de habilitações apenas organizam a árvore (não viram coluna própria). */
export const hbSoOrganiza = (node: TableNode) =>
  node.nivel === 'hb-categoria' || node.nivel === 'hb-subcategoria';

