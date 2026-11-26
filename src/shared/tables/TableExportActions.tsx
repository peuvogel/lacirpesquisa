import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, FileSpreadsheet, FileText, Image, LoaderCircle } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import '@/shared/charts/statisticalFigures.css';
import {
  copyTableText,
  downloadTableCsv,
  downloadTablePng,
  downloadTableSvg,
  downloadTableText,
  type ExportableTable,
} from './tableExports';

interface TableExportActionsProps {
  table: ExportableTable;
  className?: string;
}

export function TableExportActions({ table, className }: TableExportActionsProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportError, setExportError] = useState('');
  const copyTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  if (!table.headers.length || !table.rows.length) return null;

  const handleCopy = async () => {
    try {
      await copyTableText(table);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadPng = async () => {
    if (exportingPng) return;
    setExportingPng(true);
    setExportError('');
    try {
      await downloadTablePng(table);
      setOpen(false);
    } catch {
      setExportError('Não foi possível baixar o PNG. Tente novamente ou escolha SVG.');
    } finally {
      setExportingPng(false);
    }
  };

  return (
    <div className={`inline-flex items-center gap-1${className ? ` ${className}` : ''}`}>
      {/* Sem botão "Copiar" solto: o único botão de copiar dos resultados é "Copiar para IA". Copiar a tabela fica no menu. */}
      <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setExportError(''); }}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="lacir-figure-action !min-h-[28px] !rounded-full !px-2.5 !py-1 !text-[11px]"
            aria-label={`Exportar tabela ${table.title}`}
            title="Copiar a tabela ou baixar em PNG, SVG, texto ou CSV"
            aria-busy={exportingPng}
          >
            <Download size={13} aria-hidden />
            <span>Baixar</span>
            <ChevronDown size={11} aria-hidden />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="lacir-figure-export z-[60]">
          <p>Copiar ou baixar</p>
          <button type="button" disabled={exportingPng} aria-label={`Copiar tabela ${table.title}`} onClick={() => { void handleCopy(); }}>
            {copied ? <Check size={17} aria-hidden /> : <Copy size={17} aria-hidden />}
            <span>{copied ? 'Copiado' : 'Copiar como texto'}<small>Cola em planilha ou documento</small></span>
          </button>
          <button type="button" disabled={exportingPng} onClick={() => { void handleDownloadPng(); }}>
            {exportingPng ? <LoaderCircle className="animate-spin" size={17} aria-hidden /> : <Image size={17} aria-hidden />}
            <span>{exportingPng ? 'Preparando PNG…' : 'Imagem PNG'}<small>Alta resolução · fundo branco</small></span>
          </button>
          <button type="button" disabled={exportingPng} onClick={() => { downloadTableSvg(table); setOpen(false); }}>
            <Image size={17} aria-hidden />
            <span>Vetor SVG<small>Editável · amplia sem perder qualidade</small></span>
          </button>
          <button type="button" disabled={exportingPng} onClick={() => { downloadTableText(table); setOpen(false); }}>
            <FileText size={17} aria-hidden />
            <span>Texto (.txt)<small>Tabela formatada em texto</small></span>
          </button>
          <button type="button" disabled={exportingPng} onClick={() => { downloadTableCsv(table); setOpen(false); }}>
            <FileSpreadsheet size={17} aria-hidden />
            <span>Dados CSV<small>Planilha separada por vírgulas</small></span>
          </button>
          {exportError && <div className="lacir-figure-export__error" role="alert">{exportError}</div>}
        </PopoverContent>
      </Popover>
    </div>
  );
}

