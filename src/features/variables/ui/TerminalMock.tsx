/** Janelas simuladas (terminal, busca do sistema, pastas) usadas no tutorial e na caixa do comando. */
import type { ReactNode } from 'react';
import { File, FileSpreadsheet, FileText, Folder, Search, TerminalSquare } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { TutorialSystem } from '../instructions';

export type MockLine = { text: string; kind?: 'cmd' | 'out' | 'ok' | 'warn' | 'dim' };

const PROMPT: Record<TutorialSystem, string> = { mac: 'voce@Mac ~ %', win10: 'PS C:\\Users\\voce>', win11: 'PS C:\\Users\\voce>', linux: 'voce@linux:~$' };
const TITLE: Record<TutorialSystem, string> = { mac: 'Terminal', win10: 'Windows PowerShell', win11: 'Windows PowerShell', linux: 'Terminal' };

function WindowChrome({ system, title, children, className }: { system: TutorialSystem; title: string; children: ReactNode; className?: string }) {
  if (system === 'win10') {
    return <div className={cn('overflow-hidden border border-[#2b5797] bg-[#012456] shadow-xl', className)}>
      <div className="flex items-center justify-between bg-white px-2 py-1 text-[11px] text-black">
        <span className="flex items-center gap-1.5"><TerminalSquare aria-hidden className="size-3 text-[#012456]" />{title}</span>
        <span aria-hidden className="flex gap-3 text-black/70"><span>─</span><span>☐</span><span>✕</span></span>
      </div>
      {children}
    </div>;
  }
  if (system === 'win11') {
    return <div className={cn('overflow-hidden rounded-lg border border-white/10 bg-[#0c0c0c] shadow-xl', className)}>
      <div className="flex items-center justify-between bg-[#202020] pl-2 text-[11px] text-white/80">
        <span className="flex items-center gap-1.5 rounded-t-md bg-[#0c0c0c] px-3 py-1.5"><TerminalSquare aria-hidden className="size-3 text-sky-300" />{title}<span aria-hidden className="ml-2 text-white/40">✕</span></span>
        <span aria-hidden className="flex gap-4 px-3 text-white/60"><span>─</span><span>☐</span><span>✕</span></span>
      </div>
      {children}
    </div>;
  }
  return <div className={cn('overflow-hidden rounded-xl border border-white/10 bg-[#111214] shadow-xl', className)}>
    <div className={cn('relative flex items-center px-3 py-2', system === 'linux' ? 'bg-[#2c2c2c]' : 'bg-[#2a2a2d]')}>
      <span aria-hidden className="flex gap-1.5">
        <span className="size-3 rounded-full bg-[#ff5f57]" /><span className="size-3 rounded-full bg-[#febc2e]" /><span className="size-3 rounded-full bg-[#28c840]" />
      </span>
      <span className="absolute left-1/2 -translate-x-1/2 text-[11px] text-white/55">{title}</span>
    </div>
    {children}
  </div>;
}

/** Terminal simulado com prompt do sistema e linhas coloridas por tipo. */
export function TerminalMock({ system, lines, className, label, children }: { system: TutorialSystem; lines: MockLine[]; className?: string; label?: string; children?: ReactNode }) {
  const tone = { cmd: 'text-white', out: 'text-white/70', ok: 'text-emerald-300', warn: 'text-amber-200', dim: 'text-white/35 italic' };
  return <WindowChrome system={system} title={TITLE[system]} className={className}>
    <div className={cn('max-h-80 overflow-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed', system === 'win10' ? 'text-[#eeedf0]' : '')} role="img" aria-label={label ?? `Terminal simulado: ${lines.map((l) => l.text).join(' / ').slice(0, 300)}`}>
      {lines.map((line, i) => <div key={i} className={cn('whitespace-pre-wrap break-all', tone[line.kind ?? 'out'])}>
        {line.kind === 'cmd' && <span className="mr-1.5 select-none text-emerald-400/80">{PROMPT[system]}</span>}{line.text}
      </div>)}
      {children}
    </div>
  </WindowChrome>;
}

/** Teclas para apertar. */
export function Keys({ keys }: { keys: string[] }) {
  return <span className="inline-flex items-center gap-1 align-middle">
    {keys.map((k, i) => <span key={i} className="inline-flex items-center gap-1">
      {i > 0 && <span aria-hidden className="text-white/40">+</span>}
      <kbd className="rounded-md border border-white/20 border-b-[3px] bg-white/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-semibold text-white/90">{k}</kbd>
    </span>)}
  </span>;
}

/** Busca do sistema simulada (Spotlight, pesquisa do Windows 10, menu Iniciar do Windows 11). */
export function SystemSearchMock({ system, typed, result, detail }: { system: TutorialSystem; typed: string; result: string; detail: string }) {
  if (system === 'mac') {
    return <div role="img" aria-label={`Spotlight com "${typed}" digitado e o resultado ${result}`} className="mx-auto max-w-sm overflow-hidden rounded-2xl border border-white/15 bg-[#2b2b30]/95 shadow-2xl">
      <div className="flex items-center gap-2 px-4 py-3 text-[18px] text-white"><Search aria-hidden className="size-5 text-white/60" />{typed}<span aria-hidden className="h-5 w-[2px] animate-pulse bg-white/80 motion-reduce:animate-none" /></div>
      <div className="flex items-center gap-2 border-t border-white/10 bg-[#0a64d8] px-4 py-2 text-[13px] text-white"><TerminalSquare aria-hidden className="size-4" />{result}<span className="ml-auto text-white/70">{detail}</span></div>
    </div>;
  }
  if (system === 'win10') {
    return <div role="img" aria-label={`Pesquisa do Windows 10 com "${typed}" digitado e o resultado ${result}`} className="mx-auto max-w-sm overflow-hidden border border-white/10 bg-[#1f1f1f] shadow-2xl">
      <p className="px-3 pt-3 text-[11px] text-white/55">Melhor correspondência</p>
      <div className="m-2 flex items-center gap-2 bg-white/[0.12] px-3 py-2 text-[13px] text-white"><TerminalSquare aria-hidden className="size-6 text-sky-300" /><span><span className="block">{result}</span><span className="block text-[11px] text-white/60">{detail}</span></span></div>
      <div className="flex items-center gap-2 bg-[#2b2b2b] px-3 py-2 text-[13px] text-white/90"><Search aria-hidden className="size-4 text-white/60" />{typed}</div>
    </div>;
  }
  if (system === 'win11') {
    return <div role="img" aria-label={`Menu Iniciar do Windows 11 com "${typed}" digitado e o resultado ${result}`} className="mx-auto max-w-sm overflow-hidden rounded-xl border border-white/10 bg-[#242424] p-3 shadow-2xl">
      <div className="flex items-center gap-2 rounded-full border-b-2 border-sky-400 bg-[#1c1c1c] px-4 py-2 text-[13px] text-white"><Search aria-hidden className="size-4 text-white/60" />{typed}</div>
      <p className="px-1 pt-3 text-[11px] text-white/55">Melhor correspondência</p>
      <div className="mt-1 flex items-center gap-2 rounded-md bg-white/[0.08] px-3 py-2 text-[13px] text-white"><TerminalSquare aria-hidden className="size-6 text-sky-300" /><span><span className="block">{result}</span><span className="block text-[11px] text-white/60">{detail}</span></span></div>
    </div>;
  }
  return <TerminalMock system="linux" lines={[{ text: 'Atalho: Ctrl + Alt + T abre o terminal', kind: 'dim' }]} />;
}

/** Pasta de saída simulada (Finder / Explorador de Arquivos). */
export function FolderMock({ system }: { system: TutorialSystem }) {
  const mac = system === 'mac';
  const files = [
    { name: 'dados.xlsx', icon: FileSpreadsheet, note: 'abra no site' }, { name: 'dados.csv', icon: FileSpreadsheet, note: '' },
    { name: 'lacir-coleta.json', icon: File, note: '' }, { name: 'LEIA-ME.txt', icon: FileText, note: 'como citar' }, { name: 'cache', icon: Folder, note: 'pode apagar depois' },
  ];
  return <div role="img" aria-label="Pasta LACIR-coleta com dados.xlsx, dados.csv, lacir-coleta.json, LEIA-ME.txt e cache" className={cn('overflow-hidden border border-white/10 bg-[#1d1d20] shadow-xl', mac ? 'rounded-xl' : 'rounded-md')}>
    <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-white/70">
      {mac ? <span aria-hidden className="flex gap-1.5"><span className="size-2.5 rounded-full bg-[#ff5f57]" /><span className="size-2.5 rounded-full bg-[#febc2e]" /><span className="size-2.5 rounded-full bg-[#28c840]" /></span> : <Folder aria-hidden className="size-3.5 text-amber-300" />}
      <span className="truncate">{mac ? 'Downloads › LACIR-coleta-20261124-1430' : 'Este Computador › Downloads › LACIR-coleta-20261124-1430'}</span>
    </div>
    <ul className="divide-y divide-white/[0.05] text-[12.5px]">{files.map(({ name, icon: Icon, note }) =>
      <li key={name} className="flex items-center gap-2 px-3 py-1.5 text-white/85"><Icon aria-hidden className={cn('size-4', name === 'cache' ? 'text-amber-300' : name.endsWith('.xlsx') || name.endsWith('.csv') ? 'text-emerald-300' : 'text-white/50')} />{name}{note && <span className="ml-auto text-[11px] text-white/40">{note}</span>}</li>)}</ul>
  </div>;
}
