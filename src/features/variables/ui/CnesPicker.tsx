/**
 * Rede de saúde do CNES (passo 2), subseção própria: uma badge por tipo de dado (profissionais por ocupação da CBO,
 * leitos existentes e SUS, equipamentos, tipos de estabelecimento, serviços especializados e habilitações). Cada badge
 * abre o seu painel em acordeão; cada marca vira uma coluna por município do estabelecimento, na competência anual
 * (padrão: dezembro). As ocupações vêm separadas em áreas da saúde e outras ocupações (cboAreas.ts). Abaixo, o que foi
 * escolhido aparece por tipo, com no máximo 6 etiquetas visíveis por linha.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { BadgeCheck, BedDouble, BedSingle, HeartPulse, Hospital, ScanLine, Stethoscope, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { ChipOverflowList } from '@/components/ui/topicTree/filters/ChipOverflowList';
import { LimparTudo } from './LimparTudo';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import type { CatalogIndex } from '../catalog';
import { CBO_GRUPO, CBO_RAIZ_SAUDE, cboGroup, cboSoOrganiza, cboTree } from '../cboAreas';
import { habilitacaoTree, hbSoOrganiza } from '../habilitacaoAreas';
import { cnesNome, type CnesTipo, type DatasusTables, type TableNode } from '../datasus';
import { TableBrowserPanel } from './TableBrowser';
import { espera, rolarAte, TEMPOS, useDonoDeChegada } from './chegada';

type Aba = 'pf' | 'lt' | 'ltsus' | 'eq' | 'st' | 'sr' | 'hb';
const ICONES: Record<Aba, LucideIcon> = { pf: Stethoscope, lt: BedDouble, ltsus: BedSingle, eq: ScanLine, st: Hospital, sr: HeartPulse, hb: BadgeCheck };
const ABAS: Array<{ aba: Aba; rotulo: string; nota: string; busca: string }> = [
  { aba: 'pf', rotulo: 'Profissionais (CBO)', nota: 'Vínculos no CNES-PF por ocupação (um profissional pode ter vários vínculos). Marque uma área inteira para somar as ocupações dela numa coluna.', busca: 'Buscar ocupação ou CBO (ex.: cirurgião, 225240, enfermeiro)' },
  { aba: 'lt', rotulo: 'Leitos', nota: 'Leitos existentes por especialidade (CNES-LT, QT_EXIST).', busca: 'Buscar especialidade (ex.: UTI, pediatria, 74)' },
  { aba: 'ltsus', rotulo: 'Leitos SUS', nota: 'Leitos SUS por especialidade (CNES-LT, QT_SUS).', busca: 'Buscar especialidade (ex.: UTI, pediatria, 74)' },
  { aba: 'eq', rotulo: 'Equipamentos', nota: 'Equipamentos existentes (CNES-EQ, QT_EXIST). Marque um tipo inteiro ou abra o tipo para escolher um equipamento.', busca: 'Buscar equipamento (ex.: tomógrafo, 0111, ressonância)' },
  { aba: 'st', rotulo: 'Tipos de estabelecimento', nota: 'Estabelecimentos por tipo de unidade (CNES-ST, TP_UNID).', busca: 'Buscar tipo (ex.: hospital geral, UPA, 05)' },
  { aba: 'sr', rotulo: 'Serviços especializados', nota: 'Estabelecimentos com o serviço especializado (CNES-SR). Nomes do SIGTAP.', busca: 'Buscar serviço (ex.: oncologia, 108)' },
  { aba: 'hb', rotulo: 'Habilitações', nota: 'Estabelecimentos com a habilitação vigente na competência (CNES-HB). Nomes do SIGTAP.', busca: 'Buscar habilitação (ex.: UTI, alta complexidade, 0616)' },
];
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const node = (code: string, label: string, nivel: TableNode['nivel'], temFilhos = false): TableNode => ({ code, label, nivel, temFilhos, busca: semAcento(`${code} ${label}`) });
const ID_CNES = /^cnes_(pf|pfg|sr|hb|st|lt|ltsus|eq|eqt)_([0-9a-z_]+)$/;
const countPill = 'rounded-full border border-white/15 bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-white/90';

/** De que badge é a variável e o código dela no painel (grupos da CBO: `g:<chave>`; ocupações em maiúsculas). */
function lerId(id: string): { aba: Aba; tipo: CnesTipo; code: string } | null {
  const m = ID_CNES.exec(id);
  if (!m) return null;
  const tipo = m[1] as CnesTipo;
  const raw = m[2]!;
  if (tipo === 'pfg') return { aba: 'pf', tipo, code: `${CBO_GRUPO}${raw}` };
  if (tipo === 'pf') return { aba: 'pf', tipo, code: raw.toUpperCase() };
  return { aba: tipo === 'eqt' ? 'eq' : tipo as Aba, tipo, code: raw };
}

/** Id da variável de uma marca no painel (nos equipamentos, o código de 2 dígitos é o tipo inteiro). */
function idDe(aba: Aba, code: string): string {
  if (aba === 'pf') return code.startsWith(CBO_GRUPO) ? `cnes_pfg_${code.slice(CBO_GRUPO.length)}` : `cnes_pf_${code.toLowerCase()}`;
  if (aba === 'eq' && code.length === 2) return `cnes_eqt_${code}`;
  return `cnes_${aba}_${code}`;
}

export function CnesPicker({ tables, index, selected, onSelectedChange }: {
  tables: DatasusTables | null; index: CatalogIndex; selected: string[]; onSelectedChange: (ids: string[]) => void;
}) {
  const id = useId();
  const [aberta, setAberta] = useState<Aba | null>(null);
  const listas = useMemo(() => {
    if (!tables) return null;
    const mk = (rows: Array<[string, string]>, nivel: TableNode['nivel']) => rows.map(([c, l]) => node(c, l, nivel));
    const tipos = tables.cnes.tiposEquipamento.map(([c, l]) => node(c, l, 'tipo-equipamento', true));
    const equipamentos = mk(tables.cnes.equipamentos, 'equipamento');
    const leitos = mk(tables.cnes.leitos, 'leito');
    return {
      pf: cboTree(tables.sigtap.ocupacoes),
      lt: { roots: leitos }, ltsus: { roots: leitos },
      eq: { roots: tipos, all: [...tipos, ...equipamentos], children: new Map(tipos.map((t) => [t.code, equipamentos.filter((e) => e.code.startsWith(t.code))])) },
      st: { roots: mk(tables.cnes.estabelecimentos, 'estabelecimento') },
      sr: { roots: mk(tables.sigtap.servicos, 'servico') },
      hb: habilitacaoTree(tables.sigtap.habilitacoes),
    } satisfies Record<Aba, { roots: TableNode[]; all?: TableNode[]; children?: Map<string, TableNode[]> }>;
  }, [tables]);

  const escolhidas = selected.flatMap((vid) => { const lido = lerId(vid); return lido ? [{ vid, ...lido }] : []; });
  const porAba = (a: Aba) => escolhidas.filter((e) => e.aba === a);
  const toggle = (a: Aba, code: string) => {
    const vid = idDe(a, code);
    onSelectedChange(selected.includes(vid) ? selected.filter((x) => x !== vid) : [...selected, vid]);
  };
  /** Nome curto na etiqueta (o tipo já está no rótulo da linha). */
  const etiqueta = ({ vid, tipo, code }: { vid: string; tipo: CnesTipo; code: string }) => {
    if (!tables) return index.byId.get(vid)?.rotulo_pt ?? vid;
    if (tipo === 'pfg') return `${cboGroup(tables.sigtap.ocupacoes, code.slice(CBO_GRUPO.length))?.rotulo ?? code} (área inteira)`;
    const nome = cnesNome(tables, tipo, code);
    return nome ? `${code} · ${nome}` : index.byId.get(vid)?.rotulo_pt ?? vid;
  };

  // Chegada pela busca do topo: rola até o campo do tipo, abre o painel dele no item, marca à vista e fecha.
  const camposRef = useRef<HTMLDivElement>(null);
  const [revelar, setRevelar] = useState<{ aba: Aba; code: string; n: number } | null>(null);
  const [justMarked, setJustMarked] = useState<{ aba: Aba; label: string; id: number } | null>(null);
  useDonoDeChegada(1, {
    cuida: (vid) => Boolean(lerId(vid)) && Boolean(listas),
    mostrar: async (vid, marcar) => {
      const lido = lerId(vid)!;
      await rolarAte(camposRef.current?.querySelector(`[data-aba="${lido.aba}"]`));
      setAberta(lido.aba);
      await espera(TEMPOS.abrir);
      setRevelar({ aba: lido.aba, code: lido.code, n: Date.now() });
      await espera(TEMPOS.revelar);
      marcar();
      await espera(TEMPOS.marcar);
      setAberta(null);
      setRevelar(null);
      setJustMarked({ aba: lido.aba, label: etiqueta({ vid, ...lido }), id: Date.now() });
    },
  });

  return <div className="space-y-3" role="group" aria-labelledby={`${id}-t`} data-campo="rede-saude">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 id={`${id}-t`} className="text-[13.5px] font-semibold text-white">Rede de saúde (CNES) <span className="font-normal text-white/40">(opcional)</span></h3>
      {escolhidas.length > 0 && <span className="flex items-center gap-1">
        <span className={countPill}>{escolhidas.length} {escolhidas.length === 1 ? 'selecionada' : 'selecionadas'}</span>
        <LimparTudo ariaLabel="Limpar a rede de saúde" onClick={() => { const fora = new Set(escolhidas.map((e) => e.vid)); onSelectedChange(selected.filter((v) => !fora.has(v))); }} />
      </span>}
    </div>
    <p className="text-[12px] leading-relaxed text-white/45">
      Profissionais, leitos, equipamentos e estabelecimentos por município do estabelecimento, na competência de dezembro de cada ano.{!listas && ' Carregando as tabelas do CNES…'}
    </p>
    {/* O mesmo campo de "Escolher variáveis do território", no tamanho de uma badge: o que foi marcado aparece no
        próprio campo (o primeiro e o "+N", com a lista ao repousar o cursor). */}
    <div ref={camposRef} className="flex flex-wrap gap-1.5" aria-label="Tipos de dado da rede de saúde">
      {ABAS.map((x) => {
        const daAba = porAba(x.aba);
        const lista = listas?.[x.aba];
        return <AnchoredFilterPopover key={x.aba} open={aberta === x.aba && Boolean(lista)} onOpenChange={(o) => setAberta(o && lista ? x.aba : null)}
          ariaLabel={x.rotulo} contentClassName="w-[min(600px,calc(100vw-1.5rem))]"
          trigger={<FilterTrigger label={x.rotulo} placeholder={lista ? x.rotulo : `${x.rotulo} (carregando…)`} fixedLabel={x.rotulo}
            selectedLabels={daAba.map(etiqueta)} open={aberta === x.aba} icon={ICONES[x.aba]} compact disabled={!lista} data-aba={x.aba}
            justMarked={justMarked?.aba === x.aba ? justMarked : null}
            className={cn('h-8 w-auto max-w-full gap-1 rounded-xl px-3 text-[12px] sm:max-w-[24rem]', !lista && 'cursor-wait opacity-50')} />}>
          {lista && <TableBrowserPanel titulo={x.rotulo} roots={lista.roots} all={'all' in lista ? lista.all : lista.roots}
            children={'children' in lista ? lista.children : undefined} rotuloRaiz={x.aba === 'eq' ? 'Tipos de equipamento' : x.rotulo}
            selected={new Set(daAba.map((e) => e.code))} onToggle={(code) => toggle(x.aba, code)} nota={x.nota} placeholder={x.busca} revelar={revelar?.aba === x.aba ? revelar : null}
            onLimpar={daAba.length ? () => { const fora = new Set(daAba.map((e) => e.vid)); onSelectedChange(selected.filter((v) => !fora.has(v))); } : undefined}
            {...(x.aba === 'pf'
              ? { selectable: (no: TableNode) => !cboSoOrganiza(no), abertos: (no: TableNode) => no.code === CBO_RAIZ_SAUDE }
              : x.aba === 'hb'
                ? { selectable: (no: TableNode) => !hbSoOrganiza(no) }
                : {})} />}
        </AnchoredFilterPopover>;
      })}
    </div>
    {escolhidas.length > 0 && <div className="space-y-1.5" aria-label="Rede de saúde escolhida">
      {ABAS.map((x) => {
        const daAba = porAba(x.aba);
        if (!daAba.length) return null;
        return <ChipOverflowList key={x.aba} title={`Outros de ${x.rotulo}`} leading={<span className="mr-1 text-[11px] font-medium text-white/40">{x.rotulo}</span>}
          items={daAba.map((e) => ({ id: e.vid, label: etiqueta(e), onRemove: () => onSelectedChange(selected.filter((v) => v !== e.vid)) }))} />;
      })}
    </div>}
  </div>;
}
