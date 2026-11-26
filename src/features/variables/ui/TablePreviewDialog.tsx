/**
 * Prévia das abas de dados (a aba `dados` e uma aba por comparação) com edição: renomear (clique no nome), tirar
 * colunas inúteis (×) e desfazer (Ctrl+Z / ⌘Z). As edições vão para a receita (saida.colunas_excluidas /
 * colunas_renomeadas) e o script as aplica ao gravar, em todas as abas. Mesmo modal escuro do módulo Estatística.
 */
import { useRef, useState, type KeyboardEvent } from 'react';
import { Lock, RotateCcw, Table2, Undo2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { NOME_COLUNA_VALIDO, type ColumnEdits, type PreviewColumn, type SheetPreview } from '../preview';

export interface TablePreviewDialogProps {
  /** Abas na ordem da planilha: `dados` primeiro, depois as comparações. */
  sheets: SheetPreview[] | null;
  onClose: () => void;
  /** Sem ele, a prévia é só leitura. */
  onEdit?: (edits: ColumnEdits) => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function HeaderCell({ coluna, nomesEmUso, editable, onRename, onRemove }: {
  coluna: PreviewColumn; nomesEmUso: ReadonlySet<string>; editable: boolean; onRename: (nome: string) => void; onRemove: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(coluna.nome);
  const valido = NOME_COLUNA_VALIDO.test(texto) && (texto === coluna.nome || !nomesEmUso.has(texto));
  const salvar = () => {
    setEditando(false);
    if (valido && texto !== coluna.nome) onRename(texto); else setTexto(coluna.nome);
  };
  return <th scope="col" className="group/col border-b border-border px-2 py-1.5 align-bottom">
    <div className="flex items-center gap-1">
      {editando ? <input autoFocus value={texto} aria-label={`Novo nome da coluna ${coluna.nome}`} aria-invalid={!valido}
        title={valido ? undefined : 'Use letras, números e "_", sem espaços, e um nome que ainda não exista.'}
        onChange={(e) => setTexto(e.currentTarget.value)} onBlur={salvar}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); salvar(); } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTexto(coluna.nome); setEditando(false); } }}
        className={cn('w-[min(14rem,40vw)] rounded-md border bg-black/60 px-1.5 py-0.5 font-mono text-xs font-bold text-foreground outline-none', valido ? 'border-white/25' : 'border-red-400/70')} />
        : <button type="button" disabled={!editable} onClick={() => { setTexto(coluna.nome); setEditando(true); }} title={editable ? 'Clique para renomear' : undefined}
          aria-label={editable ? `Renomear a coluna ${coluna.nome}` : coluna.nome}
          className="whitespace-nowrap rounded font-mono text-xs font-bold text-foreground outline-none hover:underline hover:decoration-white/30 hover:decoration-dotted hover:underline-offset-4 focus-visible:ring-1 focus-visible:ring-white/40 disabled:hover:no-underline">
          {coluna.nome}
        </button>}
      {editable && !editando && (coluna.protegida
        ? <span title="Identifica cada linha: não pode sair" className="text-white/25"><Lock aria-hidden className="size-3" /></span>
        : <button type="button" onClick={onRemove} aria-label={`Tirar a coluna ${coluna.nome}`} title="Tirar esta coluna (Ctrl+Z desfaz)"
          className="rounded p-0.5 text-white/30 opacity-60 outline-none transition-opacity hover:bg-white/[0.08] hover:text-white group-hover/col:opacity-100 focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-white/40">
          <X aria-hidden className="size-3" />
        </button>)}
    </div>
    <span className="block whitespace-nowrap text-[0.6875rem] text-muted-foreground">
      {coluna.nome !== coluna.original ? <span title={`Nome original: ${coluna.original}`}>era {coluna.original}{coluna.origem ? ` · ${coluna.origem}` : ''}</span> : coluna.origem || ' '}
      {coluna.unidade && <span data-unidade="" title="Unidade de medida (também na aba metadados da planilha)" className="text-white/55"> · {coluna.unidade}</span>}
    </span>
  </th>;
}

export function TablePreviewDialog({ sheets, onClose, onEdit }: TablePreviewDialogProps) {
  // Histórico de edições: sobrevive a fechar e abrir a prévia enquanto a página estiver aberta.
  const historico = useRef<ColumnEdits[]>([]);
  const [, forcar] = useState(0);
  const [abaAtiva, setAbaAtiva] = useState(0);
  const indiceAba = sheets?.length ? Math.min(abaAtiva, sheets.length - 1) : 0;
  const sheet = sheets?.[indiceAba] ?? null;
  const preview = sheet?.preview ?? null;
  const editavel = Boolean(onEdit);
  const linhas = preview?.totalRows;

  const aplicar = (proximas: ColumnEdits) => {
    if (!preview || !onEdit) return;
    historico.current.push(preview.edicoes);
    forcar((n) => n + 1);
    onEdit(proximas);
  };
  const desfazer = () => {
    const anterior = historico.current.pop();
    if (!anterior || !onEdit) return;
    forcar((n) => n + 1);
    onEdit(anterior);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const alvo = e.target as HTMLElement;
    if (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA') return; // o campo de renomear tem o próprio desfazer
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); desfazer(); }
  };

  const nomes = new Set(preview?.colunas.map((c) => c.nome) ?? []);
  const editado = Boolean(preview && (preview.removidas.length || preview.colunas.some((c) => c.nome !== c.original)));
  return <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open) { setAbaAtiva(0); onClose(); } }}>
    <DialogContent onKeyDown={onKeyDown}
      className="gap-0 overflow-hidden rounded-[18px] border border-white/[0.09] bg-[#0c0c0f] p-0 text-zinc-100 shadow-[0_24px_70px_-12px_rgba(0,0,0,0.8)] ring-0 sm:max-w-[min(1040px,calc(100vw-2rem))] [&>[data-slot=dialog-close]]:top-4 [&>[data-slot=dialog-close]]:right-4 [&>[data-slot=dialog-close]]:rounded-lg [&>[data-slot=dialog-close]]:text-zinc-500 [&>[data-slot=dialog-close]]:hover:bg-white/[0.06] [&>[data-slot=dialog-close]]:hover:text-zinc-200">
      {preview && sheet && sheets && <>
        <div className="px-6 pt-6 pb-4">
          <DialogHeader className="gap-0 pr-8">
            <div className="flex items-start gap-3.5">
              <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.03] text-zinc-300">
                <Table2 className="size-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-[16px] leading-snug font-semibold tracking-[-0.015em] text-zinc-100">Prévia da tabela</DialogTitle>
                <DialogDescription className="pt-1.5 text-[13px] leading-[1.6] text-zinc-400">
                  {sheets.length > 1 ? `Aba ${sheet.aba} (também em ${sheet.csv}): ` : ''}{preview.headers.length} colunas{linhas !== null && linhas !== undefined ? ` · ${linhas.toLocaleString('pt-BR')} linhas previstas` : ''}. {preview.nota}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          {editavel && <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] text-zinc-500">
            <span>Clique no nome para renomear · × tira a coluna · {isMac ? '⌘Z' : 'Ctrl+Z'} desfaz</span>
            <span className="ml-auto flex gap-1.5">
              <button type="button" onClick={desfazer} disabled={!historico.current.length}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] px-2 py-1 text-zinc-300 outline-none hover:border-white/20 hover:text-white focus-visible:ring-1 focus-visible:ring-white/40 disabled:opacity-35">
                <Undo2 aria-hidden className="size-3" /> Desfazer
              </button>
              {editado && <button type="button" onClick={() => aplicar({ excluidas: [], renomeadas: {} })}
                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] px-2 py-1 text-zinc-300 outline-none hover:border-white/20 hover:text-white focus-visible:ring-1 focus-visible:ring-white/40">
                <RotateCcw aria-hidden className="size-3" /> Restaurar tudo
              </button>}
            </span>
          </div>}
        </div>
        {sheets.length > 1 && <div role="tablist" aria-label="Abas da planilha" className="flex gap-1 overflow-x-auto border-t border-white/[0.06] px-4 pt-2">
          {sheets.map((s, i) => <button key={s.aba} type="button" role="tab" aria-selected={i === indiceAba} onClick={() => setAbaAtiva(i)}
            className={cn('shrink-0 rounded-t-lg border border-b-0 px-3 py-1.5 text-[12px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/40',
              i === indiceAba ? 'border-white/[0.1] bg-white/[0.06] text-zinc-100' : 'border-transparent text-zinc-500 hover:text-zinc-200')}>
            {s.aba}
          </button>)}
        </div>}
        <div role="group" aria-label={`Prévia da aba ${sheet.aba}`} className="max-h-[min(58vh,540px)] overflow-auto border-t border-white/[0.06] px-3 py-2">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 z-10 bg-[#0c0c0f]">
              <tr>{preview.colunas.map((c) => <HeaderCell key={c.original} coluna={c} nomesEmUso={nomes} editable={editavel}
                onRename={(nome) => aplicar({ ...preview.edicoes, renomeadas: { ...preview.edicoes.renomeadas, [c.original]: nome } })}
                onRemove={() => aplicar({ ...preview.edicoes, excluidas: [...preview.edicoes.excluidas, c.original] })} />)}</tr>
            </thead>
            <tbody>{preview.rows.map((row, r) => <tr key={r}>
              {preview.colunas.map((c, i) => <td key={c.original} className="whitespace-nowrap px-2 py-1 font-mono text-xs text-muted-foreground">{row[i] ?? ''}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        {preview.removidas.length > 0 && <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] px-6 py-2.5" aria-label="Colunas tiradas">
          <span className="mr-1 text-[11.5px] text-zinc-500">Tiradas (clique para devolver):</span>
          {preview.removidas.map((c) => <button key={c.original} type="button" disabled={!editavel}
            onClick={() => aplicar({ ...preview.edicoes, excluidas: preview.edicoes.excluidas.filter((x) => x !== c.original) })}
            className="rounded-md border border-white/[0.08] px-1.5 py-0.5 font-mono text-[11px] text-zinc-400 line-through decoration-white/30 outline-none hover:border-white/25 hover:text-zinc-100 hover:no-underline focus-visible:ring-1 focus-visible:ring-white/40">
            {c.nome}
          </button>)}
        </div>}
      </>}
    </DialogContent>
  </Dialog>;
}
