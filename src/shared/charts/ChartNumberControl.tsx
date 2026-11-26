import { useEffect, useId, useState } from 'react';

/** Compact range with a readable label and an exact value field. */
export function ChartNumberControl({ label, value, min, max, step = 1, unit = '', onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(Number(value.toFixed(4)))), [value]);
  const commit = () => {
    const parsed = Number(draft.replace(',', '.'));
    if (!draft.trim() || !Number.isFinite(parsed)) { setDraft(String(value)); return; }
    const next = Math.max(min, Math.min(max, Math.round((parsed - min) / step) * step + min));
    onChange(Number(next.toFixed(4))); setDraft(String(Number(next.toFixed(4))));
  };
  return <div className="mn-chart-number">
    <div className="mn-chart-number__heading">
      <label htmlFor={id}>{label}</label>
      <div className="mn-chart-number__value"><input aria-label={`Valor de ${label.toLowerCase()}`} type="text" inputMode="decimal" value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} />{unit && <span>{unit}</span>}</div>
    </div>
    <input id={id} aria-label={label} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} style={{ background: `linear-gradient(to right, #e4e4e7 ${(value - min) / (max - min) * 100}%, #303036 0%)` }} />
  </div>;
}
