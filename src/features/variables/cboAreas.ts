/**
 * Ocupações (CBO) do CNES-PF organizadas para quem procura profissionais de saúde: primeiro as áreas da saúde (pelas
 * famílias da CBO, os 4 primeiros caracteres do código), depois as outras ocupações pela própria estrutura da CBO 2002
 * (grande grupo → subgrupo principal). Cada área da saúde e cada subgrupo principal podem virar uma coluna só, com a
 * soma dos vínculos de todas as ocupações dele (variável `cnes_pfg_<chave>`).
 */
import type { TableNode } from './datasus';

/** Áreas da saúde: famílias da CBO (4 primeiros caracteres), conferidas na tabela de ocupações do SIGTAP. */
export const CBO_AREAS_SAUDE: ReadonlyArray<{ key: string; rotulo: string; familias: readonly string[] }> = [
  { key: 'medicina', rotulo: 'Medicina', familias: ['2231', '2251', '2252', '2253'] },
  { key: 'enfermagem', rotulo: 'Enfermagem', familias: ['2235', '3222'] },
  { key: 'odontologia', rotulo: 'Odontologia', familias: ['2232', '3224'] },
  { key: 'farmacia', rotulo: 'Farmácia', familias: ['2234', '3251'] },
  { key: 'fisioterapia', rotulo: 'Fisioterapia e terapia ocupacional', familias: ['2236', '2239'] },
  { key: 'nutricao', rotulo: 'Nutrição', familias: ['2237', '3252'] },
  { key: 'fonoaudiologia', rotulo: 'Fonoaudiologia', familias: ['2238'] },
  { key: 'psicologia', rotulo: 'Psicologia e serviço social', familias: ['2515', '2516'] },
  { key: 'diagnostico', rotulo: 'Laboratório e diagnóstico por imagem', familias: ['2211', '2212', '3201', '3241', '3242', '3253', '5152'] },
  { key: 'agentes', rotulo: 'Agentes comunitários e de endemias', familias: ['5151'] },
  { key: 'integrativas', rotulo: 'Práticas integrativas e outras terapias', familias: ['2261', '2263', '3221', '3223', '3225', '3226'] },
  { key: 'educacao_fisica', rotulo: 'Educação física', familias: ['2241'] },
  { key: 'gestao', rotulo: 'Gestão em saúde', familias: ['1312'] },
  { key: 'veterinaria', rotulo: 'Veterinária', familias: ['2233'] },
  { key: 'cuidadores', rotulo: 'Cuidadores', familias: ['5162'] },
];

/**
 * Medicina por especialidade (a CBO junta os médicos em só 4 famílias): cada subgrupo também vira uma coluna só
 * (`cnes_pfg_med_<chave>`). Ocupação médica nova que não esteja aqui cai em "Outras especialidades médicas".
 */
export const CBO_MEDICINA: ReadonlyArray<{ key: string; rotulo: string; codigos: readonly string[] }> = [
  { key: 'med_cirurgioes', rotulo: 'Cirurgiões', codigos: ['225203', '225210', '225215', '225220', '225225', '225230', '225235', '225240', '225255', '225260', '225265', '225270', '225275', '225280', '225285', '225290', '225295'] },
  { key: 'med_clinica_geral', rotulo: 'Clínica geral e saúde da família', codigos: ['225125', '225130', '225142', '225170'] },
  { key: 'med_clinicas', rotulo: 'Especialidades clínicas', codigos: ['2231A1', '2231G1', '225103', '225109', '225110', '225112', '225115', '225118', '225120', '225127', '225133', '225135', '225136', '225155', '225160', '225165', '225175', '225180', '225185'] },
  { key: 'med_oncologia', rotulo: 'Oncologia e radioterapia', codigos: ['225121', '225122', '225330'] },
  { key: 'med_mulher_crianca', rotulo: 'Saúde da mulher e da criança', codigos: ['225124', '225250'] },
  { key: 'med_intensiva', rotulo: 'Terapia intensiva e anestesia', codigos: ['225150', '225151', '225345'] },
  { key: 'med_diagnostico', rotulo: 'Diagnóstico: imagem, laboratório e patologia', codigos: ['223119', '225148', '225305', '225310', '225315', '225320', '225325', '225335', '225340', '225350', '225355'] },
  { key: 'med_saude_publica', rotulo: 'Saúde pública, trabalho e perícia', codigos: ['2231F8', '223150', '225106', '225139', '225140', '225145'] },
  { key: 'med_integrativas', rotulo: 'Práticas integrativas', codigos: ['225105', '225154', '225195'] },
  { key: 'med_residencia', rotulo: 'Residência médica', codigos: ['2231F9'] },
];
const MED_OUTRAS = { key: 'med_outras', rotulo: 'Outras especialidades médicas' };

/** Grandes grupos da CBO 2002 (1º dígito). */
export const CBO_GRANDES_GRUPOS: Readonly<Record<string, string>> = {
  0: 'Forças armadas, policiais e bombeiros militares',
  1: 'Membros superiores do poder público, dirigentes e gerentes',
  2: 'Profissionais das ciências e das artes',
  3: 'Técnicos de nível médio',
  4: 'Trabalhadores de serviços administrativos',
  5: 'Trabalhadores dos serviços, vendedores do comércio em lojas e mercados',
  6: 'Trabalhadores agropecuários, florestais e da pesca',
  7: 'Trabalhadores da produção de bens e serviços industriais (produção discreta)',
  8: 'Trabalhadores da produção de bens e serviços industriais (processos contínuos)',
  9: 'Trabalhadores em serviços de reparação e manutenção',
};

/** Subgrupos principais da CBO 2002 (2 primeiros dígitos). */
export const CBO_SUBGRUPOS: Readonly<Record<string, string>> = {
  '01': 'Membros das forças armadas',
  '02': 'Policiais militares',
  '03': 'Bombeiros militares',
  11: 'Membros superiores e dirigentes do poder público',
  12: 'Dirigentes de empresas e organizações (exceto de interesse público)',
  13: 'Diretores e gerentes de serviços de saúde, educação, cultura e serviços sociais',
  14: 'Gerentes',
  20: 'Pesquisadores e profissionais policientíficos',
  21: 'Profissionais das ciências exatas, físicas e da engenharia',
  22: 'Profissionais das ciências biológicas, da saúde e afins',
  23: 'Profissionais do ensino',
  24: 'Profissionais das ciências jurídicas',
  25: 'Profissionais das ciências sociais e humanas',
  26: 'Comunicadores, artistas e religiosos',
  27: 'Profissionais em gastronomia',
  30: 'Técnicos polivalentes',
  31: 'Técnicos de nível médio das ciências físicas, químicas, engenharia e afins',
  32: 'Técnicos de nível médio das ciências biológicas, bioquímicas, da saúde e afins',
  33: 'Professores leigos e de nível médio',
  34: 'Técnicos de nível médio em serviços de transportes',
  35: 'Técnicos de nível médio nas ciências administrativas',
  37: 'Técnicos de nível médio dos serviços culturais, das comunicações e dos desportos',
  39: 'Outros técnicos de nível médio',
  41: 'Escriturários',
  42: 'Trabalhadores de atendimento ao público',
  51: 'Trabalhadores dos serviços',
  52: 'Vendedores e prestadores de serviços do comércio',
  61: 'Produtores na exploração agropecuária',
  62: 'Trabalhadores na exploração agropecuária',
  63: 'Pescadores e extrativistas florestais',
  64: 'Trabalhadores da mecanização agropecuária e florestal',
  71: 'Trabalhadores da indústria extrativa e da construção civil',
  72: 'Trabalhadores da transformação de metais e de compósitos',
  73: 'Trabalhadores da fabricação e instalação eletroeletrônica',
  74: 'Montadores de aparelhos e instrumentos de precisão e musicais',
  75: 'Joalheiros, vidreiros, ceramistas e afins',
  76: 'Trabalhadores das indústrias têxtil, do curtimento, do vestuário e das artes gráficas',
  77: 'Trabalhadores das indústrias de madeira e do mobiliário',
  78: 'Trabalhadores de funções transversais',
  79: 'Trabalhadores do artesanato',
  81: 'Trabalhadores em indústrias de processos contínuos e outras indústrias',
  82: 'Trabalhadores de instalações siderúrgicas e de materiais de construção',
  83: 'Trabalhadores de instalações e máquinas de fabricação de celulose e papel',
  84: 'Trabalhadores da fabricação de alimentos, bebidas e fumo',
  86: 'Operadores de produção, captação, tratamento e distribuição (energia, água e utilidades)',
  91: 'Trabalhadores em serviços de reparação e manutenção mecânica',
  95: 'Polimantenedores',
  99: 'Outros trabalhadores da conservação, manutenção e reparação',
};

/** Prefixos dos códigos dos nós que só organizam a árvore (o resto são ocupações, com o código da CBO). */
export const CBO_RAIZ_SAUDE = 'r:saude';
export const CBO_RAIZ_OUTRAS = 'r:outras';
/** Nó de grupo marcável (área da saúde ou subgrupo principal): código `g:<chave>`. */
export const CBO_GRUPO = 'g:';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const familiaSaude = new Map(CBO_AREAS_SAUDE.flatMap((a) => a.familias.map((f) => [f, a.key] as const)));
const subgrupoKey = (prefixo: string) => `sp${prefixo}`;

/** Área da saúde de uma ocupação (pela família), se houver. */
export const cboAreaSaude = (codigo: string) => familiaSaude.get(codigo.slice(0, 4));

/** Grupo marcável pela chave (`medicina`, `sp71`…): nome e códigos das ocupações dele. */
/** Subgrupo médico de cada ocupação da medicina (o fixo, senão "Outras especialidades médicas"). */
function medicinaPorEspecialidade(ocupacoes: ReadonlyArray<readonly [string, string]>): Array<{ key: string; rotulo: string; codigos: string[] }> {
  const medicos = ocupacoes.filter(([c]) => familiaSaude.get(c.slice(0, 4)) === 'medicina').map(([c]) => c);
  const fixos = new Set(CBO_MEDICINA.flatMap((g) => g.codigos));
  return [
    ...CBO_MEDICINA.map((g) => ({ key: g.key, rotulo: g.rotulo, codigos: medicos.filter((c) => g.codigos.includes(c)) })),
    { ...MED_OUTRAS, codigos: medicos.filter((c) => !fixos.has(c)) },
  ].filter((g) => g.codigos.length > 0);
}

export function cboGroup(ocupacoes: ReadonlyArray<readonly [string, string]>, key: string): { rotulo: string; codigos: string[] } | null {
  if (key.startsWith('med_')) {
    const g = medicinaPorEspecialidade(ocupacoes).find((x) => x.key === key);
    return g ? { rotulo: `Medicina: ${g.rotulo}`, codigos: g.codigos } : null;
  }
  const area = CBO_AREAS_SAUDE.find((a) => a.key === key);
  if (area) {
    const codigos = ocupacoes.filter(([c]) => familiaSaude.get(c.slice(0, 4)) === key).map(([c]) => c);
    return codigos.length ? { rotulo: area.rotulo, codigos } : null;
  }
  const sp = /^sp(\d{2})$/.exec(key)?.[1];
  if (!sp || !CBO_SUBGRUPOS[sp]) return null;
  const codigos = ocupacoes.filter(([c]) => c.startsWith(sp) && !familiaSaude.has(c.slice(0, 4))).map(([c]) => c);
  return codigos.length ? { rotulo: CBO_SUBGRUPOS[sp]!, codigos } : null;
}

/**
 * Árvore das ocupações: "Saúde" (áreas → ocupações) e "Outras ocupações" (grande grupo → subgrupo principal →
 * ocupações). Toda ocupação cai em exatamente um ramo.
 */
export function cboTree(ocupacoes: ReadonlyArray<readonly [string, string]>) {
  const no = (code: string, label: string, nivel: TableNode['nivel'], temFilhos: boolean, rotuloCodigo?: string): TableNode =>
    ({ code, label, nivel, temFilhos, busca: semAcento(`${rotuloCodigo ?? code} ${label}`), ...(rotuloCodigo !== undefined ? { rotuloCodigo } : {}) });
  const children = new Map<string, TableNode[]>();
  const ocupacao = ([c, l]: readonly [string, string]) => no(c, l, 'ocupacao', false);

  const nomeDe = new Map(ocupacoes.map(([c, l]) => [c, l]));
  const areas: TableNode[] = [];
  for (const area of CBO_AREAS_SAUDE) {
    const membros = ocupacoes.filter(([c]) => familiaSaude.get(c.slice(0, 4)) === area.key).map(ocupacao);
    if (!membros.length) continue;
    const code = `${CBO_GRUPO}${area.key}`;
    areas.push(no(code, area.rotulo, 'cbo-area', true, ''));
    if (area.key !== 'medicina') { children.set(code, membros); continue; }
    // Medicina: por especialidade (Cirurgiões, clínicas, diagnóstico…), em vez de dezenas de ocupações soltas.
    const especialidades = medicinaPorEspecialidade(ocupacoes).map((g) => {
      const gcode = `${CBO_GRUPO}${g.key}`;
      children.set(gcode, g.codigos.map((c) => ocupacao([c, nomeDe.get(c)!])));
      return no(gcode, g.rotulo, 'cbo-especialidade', true, '');
    });
    children.set(code, especialidades);
  }

  const grandes: TableNode[] = [];
  for (const gg of Object.keys(CBO_GRANDES_GRUPOS).sort()) {
    const subgrupos: TableNode[] = [];
    const prefixos = [...new Set(ocupacoes.filter(([c]) => c[0] === gg).map(([c]) => c.slice(0, 2)))].sort();
    for (const sp of prefixos) {
      const membros = ocupacoes.filter(([c]) => c.startsWith(sp) && !familiaSaude.has(c.slice(0, 4))).map(ocupacao);
      if (!membros.length) continue;
      const code = `${CBO_GRUPO}${subgrupoKey(sp)}`;
      subgrupos.push(no(code, CBO_SUBGRUPOS[sp] ?? `Subgrupo ${sp}`, 'cbo-subgrupo', true, sp));
      children.set(code, membros);
    }
    if (!subgrupos.length) continue;
    const code = `gg:${gg}`;
    grandes.push(no(code, CBO_GRANDES_GRUPOS[gg]!, 'cbo-grande-grupo', true, gg));
    children.set(code, subgrupos);
  }

  const roots = [no(CBO_RAIZ_SAUDE, 'Saúde', 'cbo-raiz', true, ''), no(CBO_RAIZ_OUTRAS, 'Outras ocupações', 'cbo-raiz', true, '')];
  children.set(CBO_RAIZ_SAUDE, areas);
  children.set(CBO_RAIZ_OUTRAS, grandes);
  const especialidades = children.get(`${CBO_GRUPO}medicina`) ?? [];
  const all = [...areas, ...especialidades, ...grandes, ...[...children.entries()].filter(([k]) => k.startsWith('gg:')).flatMap(([, v]) => v),
    ...ocupacoes.map(ocupacao)];
  return { roots, children, all };
}

/** Nó que só organiza (sem caixa): as raízes e os grandes grupos. */
export const cboSoOrganiza = (node: TableNode) => node.nivel === 'cbo-raiz' || node.nivel === 'cbo-grande-grupo';
