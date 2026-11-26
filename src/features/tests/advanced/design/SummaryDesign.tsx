import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { validateSpatialAdjacency, type SpatialAdjacency } from '@/features/advanced-analysis/spatial';
import { AnalysisInfo } from '@/shared/info/AnalysisInfo';
import type { DatasetColumn } from '@/features/advanced-analysis/dataset';
import { type SummaryPlan } from '@/features/advanced-analysis/summary';
import { TickSlider } from '@/components/ui/TickSlider';
import type { WheelOption } from '@/components/ui/wheelPicker/WheelPicker';
import { ColumnChoicePoll } from '../components/ColumnChoicePoll';
import { AnalysisField, ColumnSelect, FileDropInput, inputStyle } from '../components/formControls';
import { WheelField } from '../components/WheelField';
import {
  loadOfficialAdjacency,
  municipioCodeLength,
  OFFICIAL_ADJACENCY_LABELS,
  type OfficialAdjacencyKind,
} from '@/geo/territory/territory';

import { SelectMenu } from '@/components/ui/select-menu';
const PERMUTATION_PRESETS = [0, 199, 499, 999, 1999, 4999];
const MULTIPLIER_PRESETS = [1, 100, 1000, 10000, 100000];
const REPLICATE_PRESETS = [199, 399, 599, 999, 1499, 1999];

function normalizeUnitCol(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const EXACT_TERRITORY_RE = /^(uf|estado|sigla_uf|cod_uf|uf_sigla|pais|country|municipio|codmun|codmun6|codmun7|ibge|regiao|macrorregiao|territorio|local)$/;
const PARTIAL_TERRITORY_RE = /uf|estado|pais|country|munic|codmun|ibge|regiao|territor/;
const EXACT_FACILITY_RE = /^(cnes|co_cnes|hospital|hosp|estabelecimento|estab|unidade|id_unidade)$/;
const PARTIAL_FACILITY_RE = /cnes|hosp|estab|unidade/;

export function detectRecommendedUnitColumn(
  columns: readonly DatasetColumn[],
  method: SummaryPlan['method'],
): string | undefined {
  if (columns.length === 0) return undefined;
  if (method === 'propensity') {
    const exactFacility = columns.find((col) => EXACT_FACILITY_RE.test(normalizeUnitCol(col.name)));
    if (exactFacility) return exactFacility.name;
    const partialFacility = columns.find((col) => PARTIAL_FACILITY_RE.test(normalizeUnitCol(col.name)));
    if (partialFacility) return partialFacility.name;
  }
  const geoTagged = columns.find((col) => Boolean(col.geography && col.geography.states.length > 0));
  if (geoTagged) return geoTagged.name;
  const exactTerritory = columns.find((col) => EXACT_TERRITORY_RE.test(normalizeUnitCol(col.name)));
  if (exactTerritory) return exactTerritory.name;
  const partialTerritory = columns.find((col) => PARTIAL_TERRITORY_RE.test(normalizeUnitCol(col.name)));
  if (partialTerritory) return partialTerritory.name;
  const facilityFallback = columns.find((col) => PARTIAL_FACILITY_RE.test(normalizeUnitCol(col.name)));
  if (facilityFallback) return facilityFallback.name;
  return columns.find((col) => col.kind === 'categorical' || col.kind === 'identifier')?.name;
}

function isLikelyBinary(rows: readonly string[][] | undefined, columns: readonly DatasetColumn[], name: string): boolean {
  const index = columns.findIndex((column) => column.name === name);
  if (index < 0 || !rows?.length) return false;
  const values = new Set(rows.slice(0, 500).map((row) => (row[index] ?? '').trim()).filter(Boolean));
  return values.size > 0 && [...values].every((value) => value === '0' || value === '1');
}

function mergeWheelNumbers(presets: readonly number[], current: number | undefined): number[] {
  if (current === undefined || !Number.isFinite(current) || presets.some((v) => Math.abs(v - current) < 1e-6)) {
    return [...presets];
  }
  return [...presets, current].sort((a, b) => a - b);
}

export function SummaryDesign({ columns, rows, plan, errors = {}, onChange, onRawErrorChange }: {
  columns: DatasetColumn[];
  rows?: readonly string[][];
  plan: SummaryPlan;
  errors?: Readonly<Record<string, string>>;
  onChange: (plan: SummaryPlan) => void;
  onRawErrorChange?: (field: string, message: string | null) => void;
}) {
  const [adjacencyError, setAdjacencyError] = useState('');
  const [adjacencyFileName, setAdjacencyFileName] = useState('');
  const [loadingAdjacency, setLoadingAdjacency] = useState<OfficialAdjacencyKind | null>(null);
  const groupSample = useMemo(() => {
    const index = columns.findIndex(({ name }) => name === plan.group);
    return index < 0 || !rows ? [] : rows.slice(0, 200).map((row) => row[index] ?? '').filter(Boolean);
  }, [columns, plan.group, rows]);
  async function applyOfficialAdjacency(kind: OfficialAdjacencyKind) {
    setLoadingAdjacency(kind);
    try {
      const graph = await loadOfficialAdjacency(kind, kind === 'municipios' ? municipioCodeLength(groupSample) : 7);
      validateSpatialAdjacency(graph);
      setAdjacencyError('');
      setAdjacencyFileName(`Vizinhança oficial · ${OFFICIAL_ADJACENCY_LABELS[kind]}`);
      onRawErrorChange?.('summary.adjacency', null);
      change({ adjacency: graph });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Vizinhança oficial indisponível.';
      setAdjacencyError(message);
      onRawErrorChange?.('summary.adjacency', message);
    } finally {
      setLoadingAdjacency(null);
    }
  }
  const dose = ['describe', 'prais', 'spearman'].includes(plan.method);
  const explanatory = ['prais', 'spearman', 'loess', 'propensity'].includes(plan.method);
  const change = (patch: Partial<SummaryPlan>) => onChange({ ...plan, ...patch });
  const isUnitIdentifierField = ['loess', 'moran', 'concentration'].includes(plan.method);
  const recommendedUnitColumn = useMemo(
    () => detectRecommendedUnitColumn(columns, plan.method),
    [columns, plan.method],
  );
  const autoSelectedKeyRef = useRef<string>('');
  const columnsSignature = columns.map((col) => col.name).join('|');

  useEffect(() => {
    if (!isUnitIdentifierField && plan.method !== 'propensity') return;
    if (!recommendedUnitColumn) return;
    const key = `${plan.method}:${columnsSignature}:${recommendedUnitColumn}`;
    if (autoSelectedKeyRef.current === key) return;
    autoSelectedKeyRef.current = key;
    if (!plan.group) {
      onChange({ ...plan, group: recommendedUnitColumn });
    }
  }, [columnsSignature, isUnitIdentifierField, onChange, plan, recommendedUnitColumn]);

  useEffect(() => () => {
    onRawErrorChange?.('summary.adjacency', null);
  }, []);
  const shownAdjacencyError = adjacencyError || errors['summary.adjacency'];

  const permutationOptions: WheelOption[] = mergeWheelNumbers(PERMUTATION_PRESETS, plan.permutations).map((value) => ({
    value: String(value),
    label: String(value),
    className: value === 999 ? 'text-teal-400 font-extrabold' : 'text-white font-bold',
  }));
  const multiplierOptions: WheelOption[] = mergeWheelNumbers(MULTIPLIER_PRESETS, plan.multiplier).map((value) => ({
    value: String(value),
    label: value.toLocaleString('pt-BR'),
    className: value === 100000 ? 'text-teal-400 font-extrabold' : 'text-white font-bold',
  }));
  const replicateOptions: WheelOption[] = mergeWheelNumbers(REPLICATE_PRESETS, plan.replicates).map((value) => ({
    value: String(value),
    label: String(value),
    className: value === 999 ? 'text-teal-400 font-extrabold' : 'text-white font-bold',
  }));
  const activeSpan = plan.span ?? 0.75;
  const activeMultiplier = plan.multiplier ?? 1;
  const activePermutations = plan.permutations ?? 999;
  const activeReplicates = plan.replicates ?? 999;

  return <div className="grid gap-3 sm:grid-cols-2">
    <ColumnSelect
      poll
      className={isUnitIdentifierField ? 'sm:col-span-2' : undefined}
      label={plan.method === 'propensity' ? 'Código do hospital' : plan.method === 'table1' ? 'Comparar grupos por (opcional)' : isUnitIdentifierField
        ? 'Identificador da unidade' : 'Grupo ou série'}
      columns={columns}
      value={plan.group}
      recommendedColumn={recommendedUnitColumn}
      error={errors['summary.group']}
      help={plan.method === 'table1'
        ? 'Coluna que separa as colunas da tabela, em geral a exposição do estudo (ex.: fístula sim/não). Sem grupo, a tabela mostra só o total.'
        : 'Uma coluna identifica a unidade de análise ou separa as observações em grupos. Em séries de UF, cada código identifica uma série distinta.'}
      onChange={(group) => change({ group: group || undefined })}
    />
    {explanatory && <ColumnSelect className="lacir-field-enter" label={plan.method === 'prais' ? 'Ano' : plan.method === 'propensity' ? 'Exposição hospitalar (0/1)' : 'Variável explicativa'}
      columns={columns} value={plan.x} error={errors['summary.x']} onChange={(x) => change({ x: x || undefined })} />}
    {plan.method === 'moran' && <div className="lacir-field-enter space-y-2 sm:col-span-2">
      <div className="flex items-center gap-1"><h3 className="text-sm font-medium">Vizinhança oficial embutida</h3>
        <AnalysisInfo title="Vizinhança oficial embutida" detail="Contiguidade queen (fronteira ou vértice em comum) calculada sobre a malha municipal do IBGE e as Regiões de Saúde 2024 do Ministério da Saúde. Use a mesma escala da coluna de identificador: códigos IBGE de 6 ou 7 dígitos, códigos de Região de Saúde com 5 dígitos ou siglas de UF." />
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(OFFICIAL_ADJACENCY_LABELS) as OfficialAdjacencyKind[]).map((kind) => <Button key={kind} type="button" size="sm" variant="outline"
          disabled={loadingAdjacency !== null} onClick={() => { void applyOfficialAdjacency(kind); }}>
          {loadingAdjacency === kind ? 'Carregando…' : OFFICIAL_ADJACENCY_LABELS[kind]}
        </Button>)}
      </div>
    </div>}
    {plan.method === 'moran' && <div className="lacir-field-enter grid gap-3 sm:col-span-2 sm:grid-cols-2 sm:items-start">
      <FileDropInput
        label="Arquivo de vizinhança JSON"
        accept=".json"
        fileName={plan.adjacency ? (adjacencyFileName || 'vizinhanca.json') : undefined}
        summary={plan.adjacency ? `${plan.adjacency.grain} · ${plan.adjacency.version}` : 'O JSON declara version, grain e neighbors em dois sentidos'}
        emptyPrompt="Arraste o JSON de vizinhança ou clique para selecionar"
        error={shownAdjacencyError}
        onFileSelect={async (file) => {
          try {
            if (file.size > 4_000_000) throw new Error('A vizinhança excede o limite de 4 MB.');
            const graph = JSON.parse(await file.text()) as SpatialAdjacency;
            validateSpatialAdjacency(graph);
            setAdjacencyError('');
            setAdjacencyFileName(file.name);
            onRawErrorChange?.('summary.adjacency', null);
            change({ adjacency: graph });
          } catch (error) {
            const message = error instanceof Error ? error.message : 'Arquivo de vizinhança inválido.';
            setAdjacencyError(message);
            onRawErrorChange?.('summary.adjacency', message);
          }
        }}
      />
      <WheelField
        lockable
        label="Permutações"
        options={permutationOptions}
        value={String(activePermutations)}
        readout={`${activePermutations} permutações`}
        error={errors['summary.permutations']}
        onChange={(next) => change({ permutations: Number(next) })}
      />
    </div>}
    {plan.method === 'table1' && <div className="lacir-field-enter space-y-3 sm:col-span-2">
      <div className="flex items-center gap-1"><h3 className="font-medium">Variáveis da Tabela 1</h3>
        <AnalysisInfo title="Variáveis da Tabela 1" detail="Escolha as características descritas por grupo. Numéricas mostram média (DP) e mediana [P25–P75], com Mann–Whitney (2 grupos) ou Kruskal–Wallis. Categóricas e 0/1 mostram n (%), com qui-quadrado ou Fisher quando há contagens esperadas pequenas em tabela 2 × 2. Com dois grupos, a tabela traz a diferença média padronizada (DMP)." />
      </div>
      <ColumnChoicePoll
        multiple
        compact
        columns={columns.filter(({ name }) => name !== plan.group)}
        value={(plan.variables ?? []).map((term) => term.name)}
        ariaLabel="Selecionar variáveis da Tabela 1"
        onChange={(nextVal) => {
          const nextNames = Array.isArray(nextVal) ? nextVal : [nextVal];
          const prevMap = new Map((plan.variables ?? []).map((term) => [term.name, term]));
          const variables = nextNames.map((name) => prevMap.get(name) ?? {
            name,
            kind: (columns.find((c) => c.name === name)?.kind === 'numeric' && !isLikelyBinary(rows, columns, name) ? 'numeric' : 'categorical') as 'numeric' | 'categorical',
          });
          change({ variables });
        }}
      />
      {errors['summary.variables'] && <p role="alert" className="text-sm text-destructive">{errors['summary.variables']}</p>}
      {plan.variables?.map((term) => <div className="lacir-field-enter flex items-center gap-2" key={term.name}>
        <span className="min-w-0 flex-1 truncate text-sm">{term.name}</span>
        <SelectMenu aria-label={`Tipo de ${term.name}`} className={inputStyle} value={term.kind} onChange={(event) => {
          const kind = event.currentTarget.value as typeof term.kind;
          change({ variables: plan.variables!.map((item) => item.name === term.name ? { ...item, kind } : item) });
        }}><option value="numeric">Numérica · média e mediana</option><option value="categorical">Categórica · n (%)</option></SelectMenu>
        <Button type="button" variant="ghost" onClick={() => change({ variables: plan.variables!.filter(({ name }) => name !== term.name) })}>Remover</Button>
      </div>)}
    </div>}
    {plan.method === 'propensity' && <div className="lacir-field-enter space-y-3 sm:col-span-2">
      <div className="flex items-center gap-1"><h3 className="font-medium">Covariáveis pré-exposição</h3>
        <AnalysisInfo title="Covariáveis pré-exposição" detail="Use uma linha por hospital. Inclua características medidas antes da exposição que possam afetar a comparação, como porte ou perfil de atendimento basal." />
      </div>
      <ColumnChoicePoll
        multiple
        compact
        columns={columns.filter(({ name }) => name !== plan.group && name !== plan.x)}
        value={(plan.baseline ?? []).map((term) => term.name)}
        ariaLabel="Selecionar covariáveis pré-exposição"
        onChange={(nextVal) => {
          const nextNames = Array.isArray(nextVal) ? nextVal : [nextVal];
          const prevMap = new Map((plan.baseline ?? []).map((term) => [term.name, term]));
          const baseline = nextNames.map((name) => prevMap.get(name) ?? {
            name,
            kind: (columns.find((c) => c.name === name)?.kind === 'numeric' ? 'numeric' : 'binary') as 'numeric' | 'binary',
            timing: 'pre-exposure' as const,
          });
          change({ baseline });
        }}
      />
      {plan.baseline?.map((term) => <div className="lacir-field-enter flex items-center gap-2" key={term.name}>
        <span className="text-sm">{term.name}</span>
        <SelectMenu aria-label={`Tipo de ${term.name}`} className={inputStyle} value={term.kind} onChange={(event) => {
          const kind = event.currentTarget.value as typeof term.kind;
          change({ baseline: plan.baseline!.map((item) => item.name === term.name ? { ...item, kind } : item) });
        }}><option value="numeric">Numérica</option><option value="binary">Binária 0/1</option></SelectMenu>
        <Button type="button" variant="ghost" onClick={() => change({ baseline: plan.baseline!.filter(({ name }) => name !== term.name) })}>Remover</Button>
      </div>)}
      <ColumnSelect label="Adicionar coluna pré-exposição" value="" error={errors['summary.baseline']} columns={columns.filter(({ name }) => name !== plan.group && name !== plan.x
        && !plan.baseline?.some((term) => term.name === name))}
        onChange={(name) => { if (name) change({ baseline: [...plan.baseline ?? [], { name, kind: 'numeric', timing: 'pre-exposure' }] }); }} />
    </div>}
    {dose && <ColumnSelect className="lacir-field-enter" label="Denominador da taxa (opcional)" columns={columns} value={plan.denominator} error={errors['summary.denominator']}
      onChange={(denominator) => change({ denominator: denominator || undefined, multiplier: denominator ? plan.multiplier : undefined })} />}
    {dose && plan.denominator && <WheelField
      className="lacir-field-enter"
      label="Multiplicador da taxa"
      options={multiplierOptions}
      value={String(activeMultiplier)}
      readout={`por ${activeMultiplier.toLocaleString('pt-BR')}`}
      error={errors['summary.multiplier']}
      onChange={(next) => change({ multiplier: Number(next) })}
    />}
    {plan.method === 'mann-whitney' && <div className="lacir-field-enter space-y-3 sm:col-span-2">
      <AnalysisField segmented label="Método de Mann–Whitney">
        <SelectMenu className={inputStyle} value={plan.mannWhitney?.method ?? 'auto'} onChange={(event) => change({
          mannWhitney: { ...plan.mannWhitney, method: event.currentTarget.value as 'auto' | 'exact' | 'asymptotic' },
        })}>
          <option value="auto">Automático</option><option value="exact">Exato quando disponível</option><option value="asymptotic">Aproximação normal</option>
        </SelectMenu>
      </AnalysisField>
      <div className="flex items-center gap-1"><label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={plan.mannWhitney?.continuityCorrection ?? true} onChange={(event) => change({
          mannWhitney: { ...plan.mannWhitney, continuityCorrection: event.currentTarget.checked },
        })} />
        Correção de continuidade na aproximação normal
      </label><AnalysisInfo title="Correção de continuidade na aproximação normal" /></div>
    </div>}
    {plan.method === 'prais' && <AnalysisField className="lacir-field-enter" segmented label="Escala do desfecho"><SelectMenu className={inputStyle} value={plan.scale ?? 'log'} onChange={(event) => change({ scale: event.currentTarget.value === 'original' ? 'original' : undefined })}>
      <option value="log">Log (variação percentual)</option><option value="original">Original (mudança absoluta)</option>
    </SelectMenu>
    </AnalysisField>}
    {(plan.method === 'loess' || plan.method === 'moran') && <AnalysisField className="lacir-field-enter" lockable label="Semente de reamostragem" error={errors['summary.seed']}>
      <input className={inputStyle} type="number" min="0" max="4294967295" value={plan.seed ?? ''}
        onChange={(event) => change({ seed: event.currentTarget.value ? Number(event.currentTarget.value) : undefined })} />
    </AnalysisField>}
    {plan.method === 'loess' && <div className="lacir-field-enter grid gap-3 sm:col-span-2 sm:grid-cols-2 sm:items-start">
      <ColumnSelect label="Ano da observação" columns={columns} value={plan.time} error={errors['summary.time']} onChange={(time) => change({ time })} />
      <AnalysisField label="Ano de referência" error={errors['summary.anchorYear']}><input type="number" className={inputStyle} value={plan.anchorYear ?? ''} onChange={(event) => change({
        anchorYear: event.currentTarget.value ? Number(event.currentTarget.value) : undefined,
      })} />
      </AnalysisField>
      <AnalysisField className="sm:col-span-2" label="Código da unidade de referência" error={errors['summary.target']}><input className={inputStyle} value={plan.target ?? ''} onChange={(event) => change({ target: event.currentTarget.value })} />
      </AnalysisField>
      <TickSlider
        label="Fração de vizinhos do LOESS"
        min={0.3}
        max={1}
        step={0.05}
        majorEvery={0.15}
        value={activeSpan}
        error={errors['summary.span']}
        onChange={(span) => change({ span })}
      />
      <WheelField
        lockable
        label="Reamostragens do bootstrap"
        options={replicateOptions}
        value={String(activeReplicates)}
        readout={`${activeReplicates} amostras`}
        error={errors['summary.replicates']}
        onChange={(next) => change({ replicates: Number(next) })}
      />
    </div>}
  </div>;
}
