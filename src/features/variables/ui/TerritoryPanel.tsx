/**
 * Território: à esquerda, a escolha (árvore Brasil → macrorregião → UF → Macro de Saúde → Região de Saúde, busca de
 * municípios), logo abaixo as variáveis do território, depois referência, linhas da tabela e países; à direita, o globo,
 * que gira até haver seleção.
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Bandeira } from '@/components/icons/Bandeira';
import TopicTreeSelector from '@/components/ui/topicTree/TopicTreeSelector';
import type { TopicNode } from '@/components/ui/topicTree/types';
import { AnchoredFilterPopover } from '@/components/ui/topicTree/filters/AnchoredFilterPopover';
import { FilterTrigger } from '@/components/ui/topicTree/filters/FilterTrigger';
import { ChipOverflowList } from '@/components/ui/topicTree/filters/ChipOverflowList';
import { FILTER_CHIP_ACTIVE, FILTER_CHIP_BASE, FILTER_CHIP_IDLE, FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import { normalizeSearch } from '../catalog';
import { mapVariableCoverage } from '../mapVariableCoverage';
import { MACRORREGIOES, rotuloEscolha, toggleMunicipioPick, toggleUfPick, UF_NOMES, type ResolvedTerritory, type TerritoryModel } from '../territorySelection';
import type { CatalogIndex } from '../catalog';
import { TerritoryMap } from './TerritoryMap';
import { TerritoryVariables } from './TerritoryVariables';
import { Hint } from './Hint';
import { CountryPicker } from './CountryPicker';
import { CnesPicker } from './CnesPicker';
import { LimparTudo } from './LimparTudo';
import type { DatasusTables } from '../datasus';
import { toggleCountry } from '../countries';
import { countriesWithData, loadWhoCoverage, type WhoCoverage } from '../whoCoverage';
import type { EventReference, OutputLevel, TerritoryKind, TerritoryPick } from '../types';

const LINHAS: Array<[Exclude<OutputLevel, 'registro'>, string]> = [
  ['municipio', 'Município'], ['regiao-saude', 'Região de Saúde'], ['macro-saude', 'Macro de Saúde'], ['uf', 'Estado (UF)'], ['macrorregiao', 'Macrorregião'], ['brasil', 'Total do território'],
];

const KIND_BY_PREFIX: Record<string, TerritoryKind> = { mr: 'macrorregiao', uf: 'uf', ms: 'macro-saude', rs: 'regiao-saude' };

export function buildTerritoryTree(model: TerritoryModel): TopicNode[] {
  const regionsByMacro = new Map<string, TopicNode[]>();
  for (const [code, r] of model.regioes) {
    const list = regionsByMacro.get(r.macro) ?? [];
    // "Região de Saúde" no nome: muitas têm o nome do município-sede (Serrinha, Feira de Santana…).
    list.push({ id: `rs:${code}`, label: `Região de Saúde ${r.nome}`, level: 'subfocus', aliases: [code, r.nome] });
    regionsByMacro.set(r.macro, list);
  }
  const counts = new Map<string, number>();
  for (const m of model.municipios.values()) {
    counts.set(`uf:${m.uf}`, (counts.get(`uf:${m.uf}`) ?? 0) + 1);
    counts.set(`ms:${m.macro}`, (counts.get(`ms:${m.macro}`) ?? 0) + 1);
    counts.set(`rs:${m.regiao}`, (counts.get(`rs:${m.regiao}`) ?? 0) + 1);
  }
  return MACRORREGIOES.map((mr) => ({
    id: `mr:${mr.codigo}`, label: mr.rotulo, level: 'specialty' as const,
    count: mr.ufs.reduce((sum, uf) => sum + (counts.get(`uf:${uf}`) ?? 0), 0),
    children: mr.ufs.map((uf) => ({
      id: `uf:${uf}`, label: `${UF_NOMES[uf]} (${uf})`, level: 'theme' as const, aliases: [uf], count: counts.get(`uf:${uf}`),
      children: [...model.macros.entries()].filter(([, m]) => m.uf === uf).map(([code, m]) => ({
        id: `ms:${code}`, label: `Macro: ${m.nome}`, level: 'subfocus' as const, aliases: [code, m.nome], count: counts.get(`ms:${code}`),
        children: (regionsByMacro.get(code) ?? []).map((node) => ({ ...node, count: counts.get(node.id) })),
      })),
    })),
  }));
}

/**
 * Converte a seleção da árvore nos nós mais altos inteiramente marcados. "Inteiramente" olha os filhos, não o id do
 * nó: desmarcar uma Região de Saúde dentro da Bahia deixa o id da Bahia na lista, e contar esse id mantinha o estado
 * inteiro (o clique não fazia nada). As cinco macrorregiões inteiras viram "Brasil".
 */
export function picksFromTree(nodes: TopicNode[], selected: readonly string[], model: TerritoryModel): TerritoryPick[] {
  const set = new Set(selected);
  const memo = new Map<string, boolean>();
  const full = (node: TopicNode): boolean => {
    let value = memo.get(node.id);
    if (value === undefined) {
      value = node.children?.length ? node.children.every(full) : set.has(node.id);
      memo.set(node.id, value);
    }
    return value;
  };
  if (nodes.length && nodes.every(full)) return [{ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil' }];
  const out: TerritoryPick[] = [];
  const visit = (node: TopicNode) => {
    if (full(node)) {
      const [prefix, codigo] = node.id.split(':') as [string, string];
      const tipo = KIND_BY_PREFIX[prefix]!;
      out.push({ tipo, codigo, rotulo: rotuloEscolha(tipo, codigo, model) });
      return;
    }
    node.children?.forEach(visit);
  };
  nodes.forEach(visit);
  return out;
}

export function treeIdsFromPicks(nodes: TopicNode[], picks: readonly TerritoryPick[]): string[] {
  const prefix: Partial<Record<TerritoryKind, string>> = { macrorregiao: 'mr', uf: 'uf', 'macro-saude': 'ms', 'regiao-saude': 'rs' };
  const brasil = picks.some((p) => p.tipo === 'brasil' && !p.excluir);
  const roots = new Set(picks.filter((p) => !p.excluir).map((p) => prefix[p.tipo] ? `${prefix[p.tipo]}:${p.codigo}` : '').filter(Boolean));
  if (brasil) nodes.forEach((n) => roots.add(n.id));
  const out: string[] = [];
  const visit = (node: TopicNode, inherited: boolean) => {
    const on = inherited || roots.has(node.id);
    if (on) out.push(node.id);
    node.children?.forEach((child) => visit(child, on));
  };
  nodes.forEach((n) => visit(n, false));
  return out;
}

/**
 * Municípios da busca: nome igual primeiro, depois nome que começa com o texto, depois o resto (e o código IBGE).
 * Antes vinham na ordem do código, e "Serrinha" mostrava as do RN antes da Serrinha da Bahia.
 */
export function searchMunicipios(query: string, model: TerritoryModel, limit = 12): Array<{ code: string; label: string }> {
  const q = normalizeSearch(query);
  if (q.length < 2) return [];
  const found: Array<{ code: string; label: string; rank: number; nome: string }> = [];
  for (const [code, m] of model.municipios) {
    const nome = normalizeSearch(m.nome);
    const rank = nome === q ? 0 : nome.startsWith(q) ? 1 : code.startsWith(q) || m.cod7.startsWith(q) ? 2 : nome.includes(q) ? 3 : -1;
    if (rank >= 0) found.push({ code, label: `${m.nome} (${m.uf})`, rank, nome: m.nome });
  }
  return found.sort((a, b) => a.rank - b.rank || a.nome.localeCompare(b.nome, 'pt-BR') || a.label.localeCompare(b.label, 'pt-BR'))
    .slice(0, limit).map(({ code, label }) => ({ code, label }));
}

/**
 * UF que o texto da busca nomeia ("SE", "ba", "Bahia", "rio grande do sul"). Só aí aparece "Todos os municípios de…":
 * antes a opção vinha da UF do primeiro município achado, e digitar "Serrinha" punha "Todos os municípios de Rio
 * Grande do Norte" no topo da lista.
 */
export function ufOfQuery(query: string): string {
  const q = normalizeSearch(query);
  if (/^[a-z]{2}$/.test(q) && UF_NOMES[q.toUpperCase()]) return q.toUpperCase();
  return q.length >= 3 ? Object.keys(UF_NOMES).find((uf) => normalizeSearch(UF_NOMES[uf]!) === q) ?? '' : '';
}

/** Capitais (nome) por UF, para os "principais lugares" de um estado na busca do topo. */
const CAPITAIS: Record<string, string> = {
  AC: 'Rio Branco', AL: 'Maceió', AP: 'Macapá', AM: 'Manaus', BA: 'Salvador', CE: 'Fortaleza', DF: 'Brasília', ES: 'Vitória', GO: 'Goiânia',
  MA: 'São Luís', MT: 'Cuiabá', MS: 'Campo Grande', MG: 'Belo Horizonte', PA: 'Belém', PB: 'João Pessoa', PR: 'Curitiba', PE: 'Recife',
  PI: 'Teresina', RJ: 'Rio de Janeiro', RN: 'Natal', RS: 'Porto Alegre', RO: 'Porto Velho', RR: 'Boa Vista', SC: 'Florianópolis',
  SP: 'São Paulo', SE: 'Aracaju', TO: 'Palmas',
};

export interface LocationResult { pick: TerritoryPick; detalhe: string }

/**
 * Lugares para a busca do topo: o estado (com a capital e as Macros de Saúde dele), os municípios (com a Região de
 * Saúde do primeiro), as Regiões e Macros de Saúde pelo nome e as macrorregiões. Nome igual vem antes de começo igual.
 */
export function searchLocations(query: string, model: TerritoryModel, limite = 8): LocationResult[] {
  const q = normalizeSearch(query);
  if (q.length < 2) return [];
  const out: LocationResult[] = [];
  const vistos = new Set<string>();
  const add = (tipo: TerritoryKind, codigo: string, detalhe: string) => {
    const chave = `${tipo}:${codigo}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    out.push({ pick: { tipo, codigo, rotulo: rotuloEscolha(tipo, codigo, model) }, detalhe });
  };
  const nomeIgual = (nome: string) => normalizeSearch(nome) === q;
  const comeca = (nome: string) => normalizeSearch(nome).startsWith(q);
  // Estado: ele inteiro, a capital e as Macros de Saúde.
  const uf = ufOfQuery(query) || Object.keys(UF_NOMES).find((sigla) => q.length >= 3 && comeca(UF_NOMES[sigla]!)) || '';
  if (uf) {
    add('uf', uf, `estado inteiro · ${model.municipios.size ? [...model.municipios.values()].filter((m) => m.uf === uf).length.toLocaleString('pt-BR') : ''} municípios`);
    const capital = [...model.municipios].find(([, m]) => m.uf === uf && m.nome === CAPITAIS[uf]);
    if (capital) add('municipio', capital[0], `capital · ${uf}`);
    for (const [code, m] of model.macros) if (m.uf === uf) add('macro-saude', code, `Macro de Saúde · ${uf}`);
  }
  for (const mr of MACRORREGIOES) if (nomeIgual(mr.rotulo) || (q.length >= 3 && comeca(mr.rotulo))) add('macrorregiao', mr.codigo, `macrorregião · ${mr.ufs.length} estados`);
  const municipios = searchMunicipios(query, model, 5);
  municipios.forEach(({ code }, i) => {
    const m = model.municipios.get(code)!;
    add('municipio', code, `município · ${m.uf}`);
    // O 1º município achado traz a Região de Saúde dele (o "entorno" mais usado nas análises).
    if (i === 0 && (nomeIgual(m.nome) || municipios.length === 1)) add('regiao-saude', m.regiao, `Região de Saúde de ${m.nome} · ${m.uf}`);
  });
  const regioes = [...model.regioes].filter(([, r]) => normalizeSearch(r.nome).includes(q)).sort(([, a], [, b]) => Number(!nomeIgual(a.nome)) - Number(!nomeIgual(b.nome)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  for (const [code, r] of regioes.slice(0, 3)) add('regiao-saude', code, `Região de Saúde · ${r.uf}`);
  const macros = [...model.macros].filter(([, m]) => normalizeSearch(m.nome).includes(q));
  for (const [code, m] of macros.slice(0, 2)) add('macro-saude', code, `Macro de Saúde · ${m.uf}`);
  return out.slice(0, limite);
}

export interface TerritoryPanelProps {
  model: TerritoryModel;
  picks: TerritoryPick[];
  onPicksChange: (picks: TerritoryPick[]) => void;
  resolved: ResolvedTerritory;
  referencia: EventReference;
  onReferenciaChange: (value: EventReference) => void;
  /** Granularidade das linhas da tabela (nível geográfico de saída). */
  nivel: OutputLevel;
  modo: 'agregado' | 'microdado';
  onNivelChange: (nivel: OutputLevel) => void;
  /** Variáveis do território (mesma seleção do passo 1). */
  index: CatalogIndex;
  selected: string[];
  /** Tudo o que entra na coleta (inclusive os desfechos das linhas do passo 1): acende a cobertura no globo. */
  todas?: string[];
  /** Tabelas do DATASUS para a rede de saúde (CNES por ocupação, serviço e habilitação). */
  tables?: DatasusTables | null;
  onSelectedChange: (ids: string[]) => void;
  /** Países (ISO3) para variáveis internacionais; vazio = todos. */
  paises: string[];
  /** Anos do período (início e fim): o globo acende só os países que reportaram à OMS nesses anos. */
  anos?: readonly [number, number];
  onPaisesChange: (paises: string[]) => void;
}

export function TerritoryPanel({ model, picks, onPicksChange, resolved, referencia, onReferenciaChange, index, selected, todas, tables = null, onSelectedChange, paises, onPaisesChange, nivel, modo, onNivelChange, anos }: TerritoryPanelProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchId = useId();
  const coverage = useMemo(() => mapVariableCoverage([...new Set(todas ?? selected)].flatMap((id) => {
    const variable = index.byId.get(id);
    return variable ? [variable] : [];
  }), paises), [index, selected, todas, paises]);
  // Variáveis do mundo só da OMS (Mortality Database): o globo acende só quem reportou no período, pela tabela de
  // cobertura. Com outra fonte do mundo junto (Banco Mundial, GHO…), sem tabela por país, todos contam.
  const soOms = useMemo(() => {
    const mundo = [...new Set(todas ?? selected)].map((vid) => index.byId.get(vid)).filter((v) => v?.fonte === 'internacional');
    return mundo.length > 0 && mundo.every((v) => v!.coleta.conector === 'who_mortality');
  }, [index, selected, todas]);
  const [coberturaOms, setCoberturaOms] = useState<WhoCoverage | null>(null);
  useEffect(() => {
    if (!soOms || coberturaOms) return;
    let vivo = true;
    loadWhoCoverage().then((c) => { if (vivo) setCoberturaOms(c); }).catch(() => { /* sem a tabela, o globo acende todos */ });
    return () => { vivo = false; };
  }, [soOms, coberturaOms]);
  const paisesComDado = useMemo(() => {
    if (!soOms || !coberturaOms || !anos) return null;
    return countriesWithData(coberturaOms, anos[0], anos[1]);
  }, [soOms, coberturaOms, anos]);
  // Receitas antigas: "registro" no microdado vale como município (no mapa e na escolha).
  const nivelMapa: OutputLevel = nivel === 'registro' ? 'municipio' : nivel;
  const tree = useMemo(() => buildTerritoryTree(model), [model]);
  const treeSelected = useMemo(() => treeIdsFromPicks(tree, picks), [tree, picks]);
  const kept = picks.filter((p) => p.tipo === 'municipio' || p.excluir);
  const brasil = picks.some(({ tipo, excluir }) => tipo === 'brasil' && !excluir);
  const matches = useMemo(() => searchMunicipios(query, model), [query, model]);
  const ufDaBusca = ufOfQuery(query);
  const addPick = (pick: TerritoryPick) => onPicksChange([...picks.filter((p) => !(p.tipo === pick.tipo && p.codigo === pick.codigo) && p.tipo !== 'brasil'), pick]);
  const removePick = (pick: TerritoryPick) => onPicksChange(picks.filter((p) => p !== pick));
  /** Bandeira de cada escolha: a do Brasil, a da UF ou a da UF da região, Macro ou município. */
  const ufDaEscolha = (pick: TerritoryPick): string | undefined => pick.tipo === 'brasil' ? 'BR' : pick.tipo === 'uf' ? pick.codigo
    : pick.tipo === 'regiao-saude' ? model.regioes.get(pick.codigo)?.uf : pick.tipo === 'macro-saude' ? model.macros.get(pick.codigo)?.uf
      : pick.tipo === 'municipio' ? model.municipios.get(pick.codigo)?.uf : undefined;

  return <section aria-labelledby={`${searchId}-t`} style={{ fontFamily: FILTER_PANEL_FONT }}
    className="space-y-4 rounded-[28px] border border-white/[0.06] bg-[#07070a] p-4 sm:p-5">
    <h2 id={`${searchId}-t`} className="text-[15px] font-semibold text-white">2. Território</h2>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <div data-campo="territorio" className="grid gap-2 rounded-2xl sm:grid-cols-[auto_minmax(0,1fr)]">
          <Hint id="brasil"><button type="button" aria-pressed={brasil} onClick={() => onPicksChange(brasil ? [] : [{ tipo: 'brasil', codigo: 'BR', rotulo: 'Brasil' }])}
            className={cn(FILTER_CHIP_BASE, brasil ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE, 'h-11 justify-center outline-none focus-visible:ring-1 focus-visible:ring-white/40')}><Bandeira sigla="BR" className="h-[13px]" />Brasil inteiro</button></Hint>
          <AnchoredFilterPopover open={open} onOpenChange={setOpen} ariaLabel="Regiões, UFs e Regiões de Saúde" contentClassName="w-[min(560px,calc(100vw-1.5rem))]"
            trigger={<FilterTrigger label="Região, UF ou Região de Saúde" placeholder="Região, UF ou Região de Saúde" selectedLabels={picks.filter(({ tipo, excluir }) => !excluir && tipo !== 'brasil' && tipo !== 'municipio').map(({ rotulo }) => rotulo)} open={open} icon={MapPin} compact />}>
            {/* "items": a caixa "Todos" marca o Brasil inteiro e só aparece marcada quando ele está escolhido (no modo
                filtro ela aparecia marcada com a árvore vazia, como se o país inteiro estivesse na coleta). */}
            <TopicTreeSelector nodes={tree} selected={treeSelected} selectionMode="items" searchPlaceholder="Buscar região, UF, Macro ou Região de Saúde…" emptyLabel="Nada encontrado"
              selectionSummary={`${resolved.municipios.length.toLocaleString('pt-BR')} ${resolved.municipios.length === 1 ? 'município' : 'municípios'} no território`}
              onToggle={(ids) => {
                const next = [...kept, ...picksFromTree(tree, ids, model)];
                // Sem nada incluído, as exclusões que sobraram ("sem Aracaju") não têm o que excluir.
                onPicksChange(next.some((p) => !p.excluir) ? next : []);
              }} />
          </AnchoredFilterPopover>
          <div className="relative sm:col-span-2">
            <label htmlFor={searchId} className="sr-only">Buscar município por nome ou código IBGE</label>
            <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <input id={searchId} type="search" value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder="Município (nome ou código) ou sigla da UF"
              className="h-11 w-full rounded-2xl border border-white/[0.08] bg-black/40 pl-11 pr-3 text-[13px] text-white/90 placeholder:text-white/30 outline-none focus-visible:border-white/30" />
            {(matches.length > 0 || ufDaBusca) && query.trim() && <ul className="absolute left-0 right-0 top-12 z-30 max-h-72 overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#0a0a0c]/95 p-1.5 shadow-2xl backdrop-blur-xl" aria-label="Municípios encontrados">
              {ufDaBusca && UF_NOMES[ufDaBusca] && <li><button type="button" onClick={() => { addPick({ tipo: 'uf', codigo: ufDaBusca, rotulo: UF_NOMES[ufDaBusca]! }); setQuery(''); }}
                className="w-full rounded-xl px-3 py-2 text-left text-[13px] text-white/80 hover:bg-white/[0.05] focus-visible:bg-white/[0.06] focus-visible:outline-none">Todos os municípios de {UF_NOMES[ufDaBusca]}</button></li>}
              {matches.map(({ code, label }) => <li key={code}><button type="button" onClick={() => { addPick({ tipo: 'municipio', codigo: code, rotulo: label }); setQuery(''); }}
                className="w-full rounded-xl px-3 py-2 text-left text-[13px] text-white/75 hover:bg-white/[0.05] focus-visible:bg-white/[0.06] focus-visible:outline-none">{label} <span className="font-mono text-[11px] text-white/35">{code}</span></button></li>)}
            </ul>}
          </div>
        </div>
        {picks.length > 0 && <ChipOverflowList aria-label="Territórios escolhidos" title="Outros territórios escolhidos"
          trailing={<LimparTudo ariaLabel="Limpar o território" onClick={() => onPicksChange([])} />}
          items={picks.map((pick) => ({ id: `${pick.excluir ? 'x' : ''}${pick.tipo}:${pick.codigo}`, label: pick.excluir ? `sem ${pick.rotulo}` : pick.rotulo,
            color: pick.excluir ? 'rgba(248,113,113,0.6)' : undefined, icon: ufDaEscolha(pick) ? <Bandeira sigla={ufDaEscolha(pick)!} /> : undefined, onRemove: () => removePick(pick) }))} />}
        <div className="border-t border-white/[0.05] pt-4">
          <TerritoryVariables index={index} selected={selected} onSelectedChange={onSelectedChange} />
        </div>
        <div className="border-t border-white/[0.05] pt-4">
          <CnesPicker tables={tables} index={index} selected={selected} onSelectedChange={onSelectedChange} />
        </div>
        <fieldset className="grid gap-3 border-t border-white/[0.05] pt-3">
          <legend className="sr-only">Referência do evento</legend>
          <div role="radiogroup" aria-label="Referência do evento" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-white/40">Referência</span>
            {([['residencia', 'Residência (padrão)'], ['ocorrencia', 'Ocorrência / internação']] as const).map(([value, label]) =>
              <Hint key={value} id={`referencia.${value}`}><button type="button" role="radio" aria-checked={referencia === value} onClick={() => onReferenciaChange(value)}
                className={cn(FILTER_CHIP_BASE, referencia === value ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE, 'outline-none focus-visible:ring-1 focus-visible:ring-white/40')}>{label}</button></Hint>)}
          </div>
          <div className="space-y-1.5">
            <div role="radiogroup" aria-label="Linhas da tabela por" data-campo="linhas" className="flex flex-wrap items-center gap-1.5 rounded-2xl">
              <span className="mr-1 text-[11px] font-medium text-white/40">Linhas da tabela por</span>
              {LINHAS.map(([value, label]) => <Hint key={value} id={`linhas.${value}` as const}><button type="button" role="radio" aria-checked={nivelMapa === value} onClick={() => onNivelChange(value)}
                className={cn(FILTER_CHIP_BASE, nivelMapa === value ? FILTER_CHIP_ACTIVE : FILTER_CHIP_IDLE, 'outline-none focus-visible:ring-1 focus-visible:ring-white/40')}>{label}</button></Hint>)}
            </div>
            {modo === 'microdado' && <p className="text-[11.5px] leading-relaxed text-white/45">
              No microdado, cada linha é um registro (internação, óbito ou notificação). Esta escolha divide o mapa e, de Região de Saúde para cima, acrescenta a cada registro as colunas da região dele.
            </p>}
          </div>
        </fieldset>
        <div className="border-t border-white/[0.05] pt-4">
          <CountryPicker paises={paises} onChange={onPaisesChange} index={index} selected={selected} onSelectedChange={onSelectedChange} />
        </div>
      </div>
      <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
        <TerritoryMap model={model} resolved={resolved} nivel={nivelMapa} coverage={coverage} paises={paises} paisesComDado={paisesComDado} onTogglePais={(iso3) => onPaisesChange(toggleCountry(paises, iso3))}
          onToggleUf={(uf) => onPicksChange(toggleUfPick(picks, uf, model))}
          onToggleMunicipio={(code, isSelected) => onPicksChange(toggleMunicipioPick(picks, code, isSelected, model))} />
        {/* Contagem fora do globo, no canto inferior direito. */}
        <p className="mt-2 text-right text-[12.5px] text-white/60" role="status" aria-live="polite"><strong className="text-white">{resolved.municipios.length.toLocaleString('pt-BR')}</strong> {resolved.municipios.length === 1 ? 'município' : 'municípios'}
          {resolved.ufs.length ? ` · ${resolved.ufs.length} UF${resolved.ufs.length > 1 ? 's' : ''} · ${resolved.regioes.length} ${resolved.regioes.length === 1 ? 'Região' : 'Regiões'} de Saúde` : ''}</p>
      </div>
    </div>
  </section>;
}
