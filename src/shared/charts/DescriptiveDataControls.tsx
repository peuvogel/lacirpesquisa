import { ArrowLeftRight } from 'lucide-react';
import { changeDescriptiveKind, DESCRIPTIVE_MEASURES, DESCRIPTIVE_TYPES, figureColumnKinds, needsMeasureVariable, type DescriptiveChartSpec, type FigureDataset } from './descriptiveChart';

import { SelectMenu } from '@/components/ui/select-menu';
export function DescriptiveDataControls({ dataset, value, onChange, onRestore, error, busy }: {
  dataset: FigureDataset; value: DescriptiveChartSpec; onChange: (next: DescriptiveChartSpec) => void; onRestore?: () => void; error?: string; busy?: boolean;
}) {
  const kinds = figureColumnKinds(dataset);
  const numeric = dataset.headers.filter((_, i) => kinds[i] === 'numeric');
  const measures = ['bar', 'line', 'heatmap'].includes(value.kind);
  const needY = needsMeasureVariable(value);
  const field = (label: string, key: 'x' | 'y' | 'group' | 'denominator', options: string[], optional = false) => <label>
    {label}
    <SelectMenu aria-label={label} value={value[key] ?? ''} onChange={(event) => onChange({ ...value, [key]: event.target.value || undefined })}>
      <option value="">{optional ? 'Sem agrupamento' : 'Selecione uma coluna'}</option>
      {options.map((name) => <option key={name} value={name}>{name}</option>)}
    </SelectMenu>
  </label>;
  return <fieldset className="lacir-guide-editor space-y-3">
    <legend>Dados e eixos</legend>
    <p>Escolha as colunas reais da tabela. Os valores e a amostra do gráfico são recalculados.</p>
    <label>Tipo de gráfico
      <SelectMenu aria-label="Tipo de gráfico descritivo" value={value.kind} onChange={(event) => onChange(changeDescriptiveKind(dataset, value, event.target.value as DescriptiveChartSpec['kind']))}>
        {DESCRIPTIVE_TYPES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </SelectMenu>
    </label>
    {field(value.kind === 'boxPlot' ? 'Eixo X · grupos (opcional)' : 'Eixo X · variável', 'x', ['scatter', 'histogram', 'ecdf'].includes(value.kind) ? numeric : dataset.headers, value.kind === 'boxPlot')}
    {measures && <label>Medida exibida
      <SelectMenu aria-label="Medida exibida" value={value.measure} onChange={(event) => onChange({ ...value, measure: event.target.value as DescriptiveChartSpec['measure'], y: value.y ?? numeric[0] })}>
        {DESCRIPTIVE_MEASURES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </SelectMenu>
    </label>}
    {needY && field(value.kind === 'heatmap' ? 'Valor da cor · variável' : 'Eixo Y · variável', 'y', numeric)}
    {!['boxPlot'].includes(value.kind) && field(value.kind === 'heatmap' ? 'Eixo Y · categorias' : 'Separar por · grupos (opcional)', 'group', dataset.headers, value.kind !== 'heatmap')}
    {value.kind === 'histogram' && <label>Número de faixas
      <input aria-label="Número de faixas" type="range" min={5} max={80} step={1} value={value.bins ?? 20} onChange={(event) => onChange({ ...value, bins: Number(event.target.value) })} />
      <span>{value.bins ?? 20} faixas</span>
    </label>}
    {measures && value.measure === 'rate' && <>
      {field('Denominador da taxa', 'denominator', numeric)}
      <label>Multiplicador da taxa<SelectMenu aria-label="Multiplicador da taxa" value={value.multiplier ?? 100000} onChange={(event) => onChange({ ...value, multiplier: Number(event.target.value) })}>
        {[1, 100, 1000, 10000, 100000].map((n) => <option key={n} value={n}>{n.toLocaleString('pt-BR')}</option>)}
      </SelectMenu></label>
    </>}
    {(value.kind === 'scatter' || value.kind === 'heatmap') && <button type="button" className="lacir-figure-button" onClick={() => onChange(value.kind === 'scatter' ? { ...value, x: value.y, y: value.x } : { ...value, x: value.group, group: value.x })}><ArrowLeftRight size={14} aria-hidden />Trocar variáveis X e Y</button>}
    {busy && <p role="status">Atualizando o gráfico…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <p>{dataset.rows.length.toLocaleString('pt-BR')} linhas disponíveis. {dataset.scope}</p>
    {onRestore && <button type="button" className="lacir-figure-button" onClick={onRestore}>Restaurar dados originais</button>}
  </fieldset>;
}
