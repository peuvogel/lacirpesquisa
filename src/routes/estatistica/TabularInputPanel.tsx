import { useRef, useState, type ChangeEvent, type DragEvent, type ReactElement } from 'react';
import { AlertTriangle, Copy, Eraser, FileText, LoaderCircle, Upload } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { UseTabularInputResult } from '@/shared/data-input/useTabularInput';
import { ColumnPreviewTable } from './ColumnPreviewTable';
import { PastePreviewTable } from './PastePreviewTable';

const ACCEPTED_FILE_TYPES = '.csv,.txt,.tsv,.xlsx';

/** Ação sobre a caixa de dados: ícone de dois quadradinhos + rótulo simples sem fundos nem pílulas. */
function TableActionButton({
  icon,
  label,
  onClick,
}: {
  icon: ReactElement;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group/action flex items-center gap-1.5 px-2 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer select-none"
    >
      <span
        aria-hidden
        className="text-muted-foreground transition-colors duration-150 group-hover/action:text-foreground [&>svg]:size-4"
      >
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );
}

export interface TabularInputPanelProps extends UseTabularInputResult {
  onConfirm?: (confirmed: { headers: string[]; rows: string[][] }) => void;
  onUseExample?: () => void;
  onClear?: () => void;
  onRawTextChange?: (text: string) => void;
  onFileSelect?: (file: File) => void;
  pendingAction?: string | null;
  onConfirmPendingAction?: () => void;
  onCancelPendingAction?: () => void;
  /** When false, loaded data is acknowledged without rendering ColumnPreviewTable (01-10 flow). */
  showPreview?: boolean;
  allowParquet?: boolean;
}

/**
 * Textarea + file dropzone + friendly error Alert.
 * On successful parse, shows a clear visual OK state (morph target for scroll flow).
 */
export function TabularInputPanel({
  status,
  rawText,
  setRawText,
  setFile,
  headers,
  bodyRows,
  recognizedColumns,
  importSummary,
  error,
  onConfirm,
  onUseExample,
  onClear,
  onRawTextChange,
  onFileSelect,
  pendingAction,
  onConfirmPendingAction,
  onCancelPendingAction,
  showPreview = true,
  allowParquet = false,
}: TabularInputPanelProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  // Enquanto a caixa está focada o usuário está editando o texto, então as
  // ações saem da frente. O estado é da textarea, não do wrapper: com
  // `focus-within` os botões sumiriam ao receberem o próprio clique.
  const [isEditing, setIsEditing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Colar traz uma tabela nova e passa pelo guarda de "Substituir dados";
  // digitar é edição do próprio texto e não pode virar uma pergunta a cada
  // tecla — era o que fazia o Enter abrir a confirmação em vez de quebrar linha.
  const pastedRef = useRef(false);

  function handleTextareaPaste() {
    pastedRef.current = true;
  }

  function handleTextareaChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const camePasted = pastedRef.current;
    pastedRef.current = false;
    if (camePasted && onRawTextChange) onRawTextChange(event.target.value);
    else setRawText(event.target.value);
  }

  async function handlePasteClick() {
    try {
      const text = await navigator.clipboard?.readText();
      if (text?.trim()) {
        (onRawTextChange ?? setRawText)(text);
        return;
      }
    } catch {
      // Permissão negada ou API indisponível — cai no fallback abaixo.
    }
    textareaRef.current?.focus();
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) {
      if (onFileSelect) onFileSelect(file);
      else void setFile(file);
    }
    event.target.value = '';
  }

  // A caixa inteira (textarea + rodapé de upload) é a zona de soltura, então o
  // arrasto só é interceptado quando traz arquivos — largar texto dentro da
  // textarea continua funcionando como antes.
  function isFileDrag(event: DragEvent<HTMLDivElement>) {
    const types = event.dataTransfer?.types;
    return !types || Array.from(types).includes('Files');
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    setIsDragOver(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      if (onFileSelect) onFileSelect(file);
      else void setFile(file);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    setIsDragOver(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    // Passar de um filho para outro dispara dragleave no container; sem esta
    // checagem o destaque piscaria ao cruzar textarea → rodapé.
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setIsDragOver(false);
  }

  function handleConfirm(confirmed: { headers: string[]; rows: string[][] }) {
    onConfirm?.(confirmed);
  }

  const loadedOk = status === 'loaded';
  const hasData =
    rawText.trim().length > 0 ||
    status === 'loaded' ||
    status === 'parsing' ||
    headers.length > 0;

  return (
    <div className="space-y-4">
      {status === 'idle' ? (
        <div className="lacir-field-enter">
          <div className="flex items-center gap-2">
            <Copy className="size-4 text-foreground shrink-0" aria-hidden />
            <h2 className="text-lg font-bold text-foreground">Cole ou envie seus dados</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Cole uma tabela copiada do DataSUS/TABNET, digite valores separados por <code>;</code> ou envie um
            arquivo {allowParquet ? 'CSV, TSV, TXT, XLSX ou Parquet' : 'CSV, TSV, TXT ou XLSX'}. Detectamos as colunas automaticamente.
          </p>
        </div>
      ) : null}


      {/* Colar e enviar arquivo moram na MESMA caixa tracejada, sem divisória
          extra: as ações e o atalho de upload ficam agrupados no centro. */}
      <div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        data-dropzone="true"
        data-drag-over={isDragOver ? 'true' : undefined}
        className={cn(
          'overflow-hidden rounded-lg border-2 border-dashed transition-colors duration-250',
          status === 'loaded'
            ? 'animate-pulse-input-green border-emerald-500/50 bg-emerald-500/[0.02]'
            : status === 'error'
            ? 'animate-pulse-input-red border-red-500/50 bg-red-500/[0.02]'
            : 'border-border bg-background hover:border-white/40',
          isDragOver &&
            'border-primary bg-primary/10 shadow-[0_0_24px_rgba(32,153,120,0.35),inset_0_0_16px_rgba(32,153,120,0.12)]',
        )}
      >
        <div className="relative">
          <textarea
            ref={textareaRef}
            aria-label="Cole aqui os dados copiados do DataSUS/TABNET"
            value={rawText}
            onChange={handleTextareaChange}
            onPaste={handleTextareaPaste}
            onFocus={() => setIsEditing(true)}
            onBlur={() => setIsEditing(false)}
            rows={10}
            className="block w-full resize-y border-0 bg-transparent px-3 py-2 text-foreground outline-none"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 'var(--text-data)',
              lineHeight: 'var(--text-data--line-height)',
            }}
          />

          {/* Permanece montado mesmo escondido: alternar opacidade (e não
              desmontar) mantém os botões consultáveis por nome acessível. */}
          <div
            data-editing={isEditing ? 'true' : undefined}
            className={cn(
              'pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-4 transition-opacity duration-200',
              isEditing ? 'opacity-0' : 'opacity-100',
            )}
          >
            <div
              role="group"
              aria-label="Ações da tabela"
              className={cn(
                'flex flex-wrap items-center justify-center gap-2',
                isEditing ? 'pointer-events-none' : 'pointer-events-auto',
              )}
            >
              <TableActionButton
                icon={<Copy />}
                label="Colar dados"
                onClick={handlePasteClick}
              />
              {onClear && hasData ? (
                <TableActionButton
                  icon={<Eraser />}
                  label="Apagar"
                  onClick={onClear}
                />
              ) : null}
              {onUseExample ? (
                <TableActionButton
                  icon={<FileText />}
                  label="Usar exemplo"
                  onClick={onUseExample}
                />
              ) : null}
            </div>

            <label
              className={cn(
                'group/upload flex cursor-pointer flex-wrap items-center justify-center gap-1.5 text-center text-xs transition-colors duration-200',
                isEditing ? 'pointer-events-none' : 'pointer-events-auto',
                isDragOver ? 'text-primary' : 'text-muted-foreground/80 hover:text-foreground',
              )}
            >
              <Upload
                className={cn(
                  'size-3.5 shrink-0 transition-transform duration-200 group-hover/upload:scale-105',
                  isDragOver ? 'text-primary' : 'text-muted-foreground/70 group-hover/upload:text-foreground',
                )}
              />
              <span>
                Arraste um arquivo {allowParquet ? 'CSV, TSV, TXT, XLSX ou Parquet' : 'CSV, TSV, TXT ou XLSX'} aqui ou clique para selecionar
              </span>
              <input
                type="file"
                accept={allowParquet ? `${ACCEPTED_FILE_TYPES},.parquet` : ACCEPTED_FILE_TYPES}
                onChange={handleFileInputChange}
                className="sr-only"
                aria-label={allowParquet ? 'Selecionar arquivo de dados (.csv, .txt, .tsv, .xlsx, .parquet)' : 'Selecionar arquivo de dados (.csv, .txt, .tsv, .xlsx)'}
              />
            </label>
          </div>
        </div>

        {/* A conferência acontece aqui dentro, colada ao texto que a gerou: sem
            isto os dados só viravam tabela no passo seguinte, e era preciso
            confiar na leitura do parser sem ver nada. Enquanto analisa ou dá
            erro não aparece — o aviso abaixo já diz o que houve. */}
        {loadedOk && headers.length ? (
          <div className="lacir-field-enter border-t-2 border-dashed border-inherit">
            <PastePreviewTable headers={headers} bodyRows={bodyRows} />
          </div>
        ) : null}
      </div>

      {status === 'parsing' ? (
        <div
          role="status"
          aria-live="polite"
          className="lacir-field-enter relative overflow-hidden rounded-[14px] border border-white/[0.08] bg-[#0c0c0f]/95 px-4 py-3.5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.65)]"
        >
          <div className="flex items-center gap-3">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-white/[0.08] bg-white/[0.03] text-zinc-200">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-medium leading-tight text-zinc-100">
                Analisando os dados…
              </p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-400">
                Detectando delimitador, cabeçalhos e tipos das colunas
              </p>
            </div>
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-white/[0.04]"
          >
            <div className="lacir-indeterminate-bar h-full w-2/5 bg-gradient-to-r from-transparent via-white/45 to-transparent" />
          </div>
        </div>
      ) : null}

      {status === 'error' && error ? (() => {
        const isLimitError = /excede o (limite|tamanho)/i.test(error.message);
        return (
          <div aria-live="polite" className="lacir-field-enter">
            <Alert variant="destructive">
              <AlertTitle>
                {isLimitError ? 'Os dados excedem o limite suportado' : 'Não conseguimos reconhecer esses dados'}
              </AlertTitle>
              <AlertDescription>
                <p className="font-bold">{error.message}</p>
                <p className="mt-1">
                  {isLimitError ? (
                    'Remova colunas não utilizadas ou filtre o período/recorte antes de exportar e tente novamente.'
                  ) : (
                    <>
                      Confira se há pelo menos duas colunas e tente novamente. Aceitamos texto colado do DataSUS/TABNET,{' '}
                      <code>;</code>, vírgula decimal, CSV ou Excel.
                    </>
                  )}
                </p>
                {error.details.length > 0 ? (
                  <details className="mt-2">
                    <summary className="cursor-pointer font-bold">Ver detalhes</summary>
                    <ul className="mt-1 list-disc pl-4">
                      {error.details.map((detail, index) => (
                        <li key={index}>{detail}</li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </AlertDescription>
            </Alert>
          </div>
        );
      })() : null}

      {status === 'loaded' && showPreview ? (
        <ColumnPreviewTable
          headers={headers}
          bodyRows={bodyRows}
          recognizedColumns={recognizedColumns}
          onConfirm={handleConfirm}
          onClear={onClear}
        />
      ) : null}
      <Dialog open={Boolean(pendingAction)} onOpenChange={(open) => { if (!open) onCancelPendingAction?.(); }}>
        <DialogContent className="gap-0 overflow-hidden rounded-[18px] border border-white/[0.09] bg-[#0c0c0f] p-0 text-zinc-100 shadow-[0_24px_70px_-12px_rgba(0,0,0,0.8)] ring-0 sm:max-w-[440px] [&>[data-slot=dialog-close]]:top-4 [&>[data-slot=dialog-close]]:right-4 [&>[data-slot=dialog-close]]:rounded-lg [&>[data-slot=dialog-close]]:text-zinc-500 [&>[data-slot=dialog-close]]:hover:bg-white/[0.06] [&>[data-slot=dialog-close]]:hover:text-zinc-200">
          <div className="px-6 pt-6 pb-5">
            <DialogHeader className="gap-0 pr-8">
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.03] text-zinc-300">
                  <AlertTriangle className="size-4" aria-hidden />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-500">
                    Alterações não salvas
                  </p>
                  <DialogTitle className="text-[16px] leading-snug font-semibold tracking-[-0.015em] text-zinc-100">
                    {pendingAction}
                  </DialogTitle>
                </div>
              </div>
              <DialogDescription className="pt-3 text-[13px] leading-[1.6] text-zinc-400">
                {pendingAction === 'Substituir dados'
                  ? 'Há edições na tabela atual. Deseja substituí-las?'
                  : 'Há edições na tabela atual. Deseja descartá-las?'}
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-white/[0.07] bg-white/[0.015] px-6 py-3.5 sm:flex-row sm:items-center sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              className="h-9 rounded-[10px] border border-red-500/20 bg-red-500/[0.08] px-3.5 text-[13px] font-medium text-red-400 hover:border-red-500/35 hover:bg-red-500/[0.15] hover:text-red-300"
              onClick={onConfirmPendingAction}
            >
              {pendingAction === 'Substituir dados' ? 'Substituir tabela' : 'Descartar alterações'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-9 rounded-[10px] bg-zinc-100 px-4 text-[13px] font-medium text-zinc-950 hover:bg-white hover:text-zinc-950"
              onClick={onCancelPendingAction}
            >
              Manter tabela
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
