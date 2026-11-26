/** 6. Reimportar: abre o dados.xlsx (ou lacir-coleta.json) gerado e mostra contexto, fluxo, proveniência e métodos. */
import { useId, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActiveChip, FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import { collectionPeriodLabel } from '../collectionReport';
import { parseCollectionJson, parseCollectionWorkbook } from '../collectionSchema';
import type { CollectionMetadata, CollectionRecipe } from '../types';
import { CollectionMethodsSection, CollectionOriginsSummary } from './CollectionPanels';

export async function readCollectionFile(file: File): Promise<CollectionMetadata> {
  if (/\.json$/i.test(file.name)) {
    const meta = parseCollectionJson(await file.text());
    if (!meta) throw new Error('Este JSON não é um lacir-coleta.json.');
    return meta;
  }
  const { readAdvancedXlsxTables } = await import('@/shared/data-input/xlsxReader');
  const meta = parseCollectionWorkbook(await readAdvancedXlsxTables(file));
  if (!meta) throw new Error('A planilha não tem as abas do Coletor LACIR (metadados e contexto).');
  return meta;
}

export function ImportCollectionPanel({ onRecipe, numero = 7 }: { onRecipe: (recipe: CollectionRecipe) => void; numero?: number }) {
  const id = useId();
  const [meta, setMeta] = useState<CollectionMetadata | null>(null);
  const [error, setError] = useState('');
  const recipe = meta?.parametros as CollectionRecipe | undefined;
  return <section aria-labelledby={`${id}-i`} className="space-y-4 rounded-[28px] border border-white/[0.06] bg-[#07070a] p-4 sm:p-5" style={{ fontFamily: FILTER_PANEL_FONT }}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id={`${id}-i`} className="text-[15px] font-semibold text-white">{numero}. Reimportar uma coleta</h2>
        <p className="text-[12.5px] text-white/50">Abra o dados.xlsx ou o lacir-coleta.json gerado pelo script. Para analisar, abra o dados.xlsx no módulo Estatística: contexto, fluxograma e "Copiar para IA" são preenchidos sozinhos.</p>
      </div>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.1] px-3 py-2 text-[13px] text-white/80 focus-within:ring-1 focus-within:ring-white/40 hover:border-white/25">
        <FileUp aria-hidden className="size-4" /> Escolher arquivo
        <input type="file" accept=".xlsx,.json" className="sr-only" onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          if (!file) return;
          setError('');
          try { setMeta(await readCollectionFile(file)); } catch (e) { setMeta(null); setError(e instanceof Error ? e.message : 'Arquivo inválido.'); }
        }} />
      </label>
    </div>
    {error && <p role="alert" className="text-[12.5px] text-red-200">{error}</p>}
    {meta && <div className="space-y-4">
      <dl className="grid gap-2 text-[12.5px] sm:grid-cols-2">
        <div><dt className="text-white/45">Território</dt><dd className="text-white/85">{meta.contexto.territorio_rotulo} ({meta.contexto.municipios_n.toLocaleString('pt-BR')} municípios, {meta.contexto.referencia})</dd></div>
        <div><dt className="text-white/45">Período</dt><dd className="text-white/85">{collectionPeriodLabel(meta)} · {meta.contexto.granularidade} · {meta.linhas.toLocaleString('pt-BR')} linhas</dd></div>
        <div className="sm:col-span-2"><dt className="text-white/45">Fontes</dt><dd className="text-white/85">{meta.contexto.fontes.join('; ')}</dd></div>
      </dl>
      {meta.contexto.cids.length > 0 && <div className="flex flex-wrap gap-1.5" aria-label="CID-10 da coleta">{meta.contexto.cids.map((c) => <ActiveChip key={c.codigo} label={`${c.codigo} · ${c.rotulo}`} />)}</div>}
      <CollectionOriginsSummary collection={meta} />
      <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-[12px]">
        <caption className="pb-2 text-left text-white/45">Fluxo de extração</caption>
        <thead className="text-white/45"><tr><th className="py-1 pr-2 font-medium">Etapa</th><th className="py-1 pr-2 font-medium">Antes</th><th className="py-1 pr-2 font-medium">Excluídos</th><th className="py-1 pr-2 font-medium">Depois</th><th className="py-1 font-medium">Fonte</th></tr></thead>
        <tbody className="text-white/80">{meta.fluxo.map((f, i) => <tr key={i} className="border-t border-white/[0.05] align-top">
          <td className="py-1.5 pr-2">{f.etapa}{f.motivo ? <span className="block text-white/45">{f.motivo}</span> : null}</td>
          <td className="py-1.5 pr-2 tabular-nums">{f.n_antes?.toLocaleString('pt-BR') ?? '-'}</td><td className="py-1.5 pr-2 tabular-nums">{f.excluidos?.toLocaleString('pt-BR') ?? '-'}</td>
          <td className="py-1.5 pr-2 tabular-nums">{f.n_depois?.toLocaleString('pt-BR') ?? '-'}</td><td className="py-1.5">{f.fonte}</td></tr>)}</tbody>
      </table></div>
      <CollectionMethodsSection collection={meta} />
      {recipe?.variaveis && <Button type="button" variant="secondary" onClick={() => onRecipe(recipe)}>Carregar esta receita para regerar o script</Button>}
    </div>}
  </section>;
}
