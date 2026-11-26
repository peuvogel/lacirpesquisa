import { useId, useMemo } from 'react';
import { Database } from 'lucide-react';
import { CopyButton } from '@/components/ui/CopyButton';
import { collectionMethodsText, columnOrigin, collectionPeriodLabel } from '../collectionReport';
import type { CollectionMetadata } from '../types';

/** Resumo e origem de cada coluna de uma planilha do Coletor LACIR (tooltip + texto acessível). */
export function CollectionOriginsSummary({ collection }: { collection: CollectionMetadata }) {
  const ctx = collection.contexto;
  const columns = collection.metadados.filter((m) => m.sistema !== 'estrutura');
  return <details className="group rounded-lg border border-border/70 bg-card/40 px-3 py-2 text-sm" data-testid="collection-origins">
    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <Database className="size-3.5 text-muted-foreground" aria-hidden />
      <span className="font-medium text-foreground">Base do Coletor LACIR</span>
      <span className="text-muted-foreground">
        {ctx.territorio_rotulo} · {collectionPeriodLabel(collection)} · {collection.linhas.toLocaleString('pt-BR')} linhas · origem de {columns.length} colunas
      </span>
    </summary>
    <p className="mt-2 text-xs text-muted-foreground">Contexto, fluxograma e relatório para IA foram preenchidos a partir das abas de metadados. Passe o mouse ou abra cada coluna para ver a origem.</p>
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Origem das colunas">
      {columns.map((m) => {
        const origin = columnOrigin(collection, m.variavel) ?? '';
        return <li key={m.variavel}>
          <details className="rounded-md border border-border/70 px-2 py-0.5 open:w-full open:max-w-xl">
            <summary title={origin} className="cursor-pointer list-none font-mono text-[11px] text-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{m.variavel}</summary>
            <p className="whitespace-pre-line py-1 text-xs text-muted-foreground">{origin}</p>
          </details>
        </li>;
      })}
    </ul>
  </details>;
}

/** Texto-modelo da seção de métodos, gerado dos metadados da coleta. */
export function CollectionMethodsSection({ collection }: { collection: CollectionMetadata }) {
  const id = useId();
  const text = useMemo(() => collectionMethodsText(collection), [collection]);
  return <section className="space-y-2 border-t border-border pt-4" aria-labelledby={id}>
    <div className="flex items-center justify-between gap-2">
      <h3 id={id} className="font-medium">Texto de métodos: obtenção dos dados</h3>
      <CopyButton value={text} variant="secondary" size="sm" copyLabel="Copiar texto de métodos" copiedLabel="Texto de métodos copiado" />
    </div>
    <p className="rounded-md border border-border/70 bg-card/40 p-3 text-sm leading-relaxed text-foreground/90">{text}</p>
    <p className="text-xs text-muted-foreground">Gerado das abas metadados, fluxo e contexto da planilha do Coletor LACIR. Revise antes de usar no manuscrito.</p>
  </section>;
}
