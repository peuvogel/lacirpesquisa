/** Gerar: animação de terminal enquanto o script é montado, estimativa, comando completo, tutorial por sistema e prompt para IA. */
import { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, Check, Copy, Download, Eye, LifeBuoy, Play } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { copyToClipboardWithMeta } from '@/components/ui/CopyButton';
import { SpecularButton } from '@/components/ui/specularButton/SpecularButton';
import { TerminalText } from '@/components/ui/TerminalText';
import type { AnalysisTerminalEntry } from '@/features/advanced-analysis/workerProtocol';
import { FILTER_PANEL_FONT } from '@/components/ui/topicTree/filters/filterChrome';
import { aiPrompt, commandSystem, downloadRunFullCommand, fullCommand, packageCommand, troubleshootingFor, type TutorialSystem } from '../instructions';
import { PACKAGE_NAME, type PackagePlan } from '../collectorPackage';
import { Troubleshooting } from './Troubleshooting';
import { TablePreviewDialog } from './TablePreviewDialog';
import type { ColumnEdits, SheetPreview } from '../preview';
import { SetupTutorial } from './SetupTutorial';
import { formatDuration, type SourceEstimate } from '../recipe';
import { SCRIPT_FILENAME, type GeneratedScript } from '../scriptGenerator';
import type { CollectionRecipe } from '../types';

const CONNECTOR_LABELS: Record<string, string> = {
  'conector:sih': 'SIH/SUS', 'conector:sim': 'SIM', 'conector:sinasc': 'SINASC', 'conector:sinan': 'SINAN', 'conector:painel': 'Painel Oncologia',
  'conector:cnes': 'CNES', 'conector:sisab': 'SISAB/e-Gestor', 'conector:ibge': 'IBGE/SIDRA', 'conector:altitude': 'altitude', 'conector:nasa_power': 'NASA POWER',
  'conector:pm25': 'PM2,5 (Zenodo)', 'conector:inpe': 'INPE Queimadas', 'conector:vigitel': 'VIGITEL', 'conector:mineracao': 'ANM (mineração)',
  'conector:internacional': 'fontes internacionais', 'bloco:dbc': 'leitor .dbc', 'bloco:registros': 'filtros de registros',
};

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export type PackageRun = Extract<PackagePlan, { ok: true }>;

export function terminalLines(out: GeneratedScript, municipios: number, ufsBusca: string[], estimates: SourceEstimate[], catalogVersion: string, pacote?: PackageRun | null): Array<Omit<AnalysisTerminalEntry, 'id'>> {
  const mb = estimates.reduce((sum, e) => sum + e.mb, 0);
  const files = estimates.reduce((sum, e) => sum + e.arquivos, 0);
  return [
    { kind: 'command', text: `lacir gerar --variaveis ${(out.config.variaveis as unknown[]).length} --municipios ${municipios}` },
    { kind: 'step', text: `lendo catálogo ${catalogVersion}…`, detail: 'ok' },
    ...out.blocks.map((block) => ({ kind: 'step' as const, text: `montando ${block.startsWith('bloco') ? '' : 'conector '}${CONNECTOR_LABELS[block] ?? block}…`, detail: 'ok' })),
    { kind: 'iter', text: `${municipios.toLocaleString('pt-BR')} municípios${ufsBusca.length ? ` · arquivos de registros das UFs ${ufsBusca.join(', ')}` : ''}` },
    { kind: 'step', text: 'estimando tamanho…', detail: `~${mb.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB · ${files.toLocaleString('pt-BR')} arquivos/consultas` },
    { kind: 'step', text: 'fixando dependências…', detail: out.dependencies.map((d) => d.split(';')[0]).join(', ') },
    { kind: 'ok', text: `${SCRIPT_FILENAME} pronto`, detail: `${(out.bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB · Python ${out.requiresPython}` },
    ...(pacote ? [{ kind: 'ok' as const, text: 'comando curto pronto', detail: `${PACKAGE_NAME} ${pacote.versao} (PyPI) · receita de ${pacote.receita.length.toLocaleString('pt-BR')} caracteres` }] : []),
  ];
}

function CopyTextButton({ text, label, copiedLabel, primary = false, title }: { text: () => string; label: string; copiedLabel: string; primary?: boolean; title?: string }) {
  const [copied, setCopied] = useState(false);
  const reduceMotion = useReducedMotion();
  useEffect(() => { if (!copied) return; const t = window.setTimeout(() => setCopied(false), 2200); return () => window.clearTimeout(t); }, [copied]);
  const transition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const };
  const row = 'col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap';
  const content = <span aria-live="polite" className="relative -my-0.5 inline-grid items-center justify-items-center overflow-hidden py-0.5">
    {/* Rótulos invisíveis reservam a largura máxima para o botão nunca mudar de tamanho ao alternar. */}
    <span aria-hidden className={cn('invisible pointer-events-none select-none', row)}>
      <Copy className="size-4 shrink-0" />
      <span>{label}</span>
    </span>
    <span aria-hidden className={cn('invisible pointer-events-none select-none', row)}>
      <Check className="size-4 shrink-0" />
      <span>{copiedLabel}</span>
    </span>
    <AnimatePresence initial={false} mode="sync">
      {copied ? (
        <motion.span
          key="copied"
          initial={reduceMotion ? false : { opacity: 0, y: 8, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, filter: 'blur(3px)' }}
          transition={transition}
          className={row}
        >
          <Check aria-hidden className={cn('size-4 shrink-0', primary ? 'text-emerald-300' : 'text-emerald-400')} strokeWidth={2.25} />
          <span>{copiedLabel}</span>
        </motion.span>
      ) : (
        <motion.span
          key="idle"
          initial={reduceMotion ? false : { opacity: 0, y: -8, filter: 'blur(3px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8, filter: 'blur(3px)' }}
          transition={transition}
          className={row}
        >
          <Copy aria-hidden className="size-4 shrink-0" />
          <span>{label}</span>
        </motion.span>
      )}
    </AnimatePresence>
  </span>;
  const copy = async () => setCopied(await copyToClipboardWithMeta(text()));
  if (primary) return <SpecularButton tone="accent" size="lg" radius={16} onClick={copy} className="w-full sm:w-auto">
    {content}
  </SpecularButton>;
  return <Button type="button" variant="outline" size="sm" title={title} onClick={copy}>
    {content}
  </Button>;
}

export interface GeneratedBundle {
  out: GeneratedScript;
  estimates: SourceEstimate[];
  municipios: number;
  ufsBusca: string[];
  catalogVersion: string;
  /** Coleta pelo pacote lacir-coletor publicado: o comando é uma linha com a receita compacta. Sem ele, o script colado. */
  pacote?: PackageRun | null;
  /** Resumo legível para o prompt de IA. */
  resumo: { territorio: string; periodo: string; saida: string; grupos?: string };
}

export interface GeneratePanelProps {
  recipe: CollectionRecipe;
  disabled: boolean;
  disabledReason?: string;
  onGenerate: () => Promise<GeneratedBundle>;
  /** Prévia das abas de dados (`dados` e uma por comparação: colunas e primeiras linhas) sem rodar nada. */
  preview?: () => SheetPreview[];
  /** Edições feitas na prévia (tirar/renomear colunas): vão para a receita. */
  onPreviewEdit?: (edits: ColumnEdits) => void;
  /** Quantas colunas já foram tiradas/renomeadas (aviso discreto ao lado dos botões). */
  previewEdits?: { excluidas: number; renomeadas: number };
  /** Clique em "Gerar" com algo faltando: a página rola até o campo e o destaca. */
  onBlocked?: () => void;
}

interface Generation {
  recipe: CollectionRecipe;
  status: 'running' | 'done' | 'error';
  entries: AnalysisTerminalEntry[];
  result: GeneratedBundle | null;
}

const SYSTEMS: Array<[TutorialSystem, string]> = [['mac', 'Mac'], ['win10', 'Windows 10'], ['win11', 'Windows 11'], ['linux', 'Linux']];
/** Barra do tutorial: Windows, Mac e Linux; no Windows, a versão (10 ou 11) muda só as telas. */
const FAMILIES: Array<['windows' | 'mac' | 'linux', string]> = [['windows', 'Windows'], ['mac', 'Mac'], ['linux', 'Linux']];
const familyOf = (s: TutorialSystem) => (s === 'win10' || s === 'win11' ? 'windows' : s);

function TutorialDialog({ open, onOpenChange, system, onSystemChange, command, runCommand, pacote }: {
  open: boolean; onOpenChange: (open: boolean) => void; system: TutorialSystem; onSystemChange: (s: TutorialSystem) => void; command: string; runCommand: string; pacote: PackageRun | null;
}) {
  const family = familyOf(system);
  /** Caminho do tutorial: colar o comando (botão Copiar comando) ou baixar o arquivo (botão Baixar lacir_coleta.py). */
  const [via, setVia] = useState<'colar' | 'baixar'>('colar');
  /** Aba do pop-up: o passo a passo ou a ajuda (problemas e soluções do sistema escolhido). */
  const [aba, setAba] = useState<'passos' | 'ajuda'>('passos');
  const systemLabel = SYSTEMS.find(([value]) => value === system)?.[1] ?? '';
  const tab = (on: boolean) => cn('rounded-lg px-3 py-1.5 text-[12.5px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/40',
    on ? 'bg-white/[0.1] text-white' : 'text-zinc-400 hover:text-zinc-100');
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      overlayClassName="lacir-tutorial-overlay bg-black/55 supports-backdrop-filter:backdrop-blur-[3px]"
      className="lacir-tutorial-dialog gap-0 overflow-hidden rounded-[18px] border border-white/[0.09] bg-[#0c0c0f] p-0 text-zinc-100 shadow-[0_24px_70px_-12px_rgba(0,0,0,0.8)] ring-0 sm:max-w-[min(860px,calc(100vw-2rem))] [&>[data-slot=dialog-close]]:top-4 [&>[data-slot=dialog-close]]:right-4">
      <div className="space-y-3 px-6 pt-6 pb-3">
        <DialogHeader className="gap-0 pr-8">
          <DialogTitle className="text-[16px] font-semibold text-zinc-100">Tutorial: rodar a coleta no seu computador</DialogTitle>
          <DialogDescription className="pt-1.5 text-[13px] leading-[1.6] text-zinc-400">O site só monta a receita. Você cola o comando no terminal e recebe a planilha na pasta Downloads.</DialogDescription>
        </DialogHeader>
        <div role="tablist" aria-label="Partes do tutorial" className="flex gap-1 border-b border-white/[0.06] pb-2">
          {([['passos', 'Passo a passo'], ['ajuda', 'Ajuda']] as const).map(([valor, rotulo]) => <button key={valor} type="button" role="tab" aria-selected={aba === valor}
            id={`tutorial-aba-${valor}`} aria-controls={`tutorial-painel-${valor}`} onClick={() => setAba(valor)}
            className={cn('inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/40',
              aba === valor ? 'bg-white/[0.1] text-white' : 'text-zinc-400 hover:text-zinc-100')}>
            {valor === 'ajuda' && <LifeBuoy aria-hidden className="size-3.5" />}{rotulo}
          </button>)}
        </div>
        <nav aria-label="Sistema operacional do tutorial" className="flex flex-wrap items-center gap-1">
          {FAMILIES.map(([f, label]) => <button key={f} type="button" aria-current={family === f ? 'page' : undefined} className={tab(family === f)}
            onClick={() => onSystemChange(f === 'windows' ? (family === 'windows' ? system : 'win11') : f)}>{label}</button>)}
          {family === 'windows' && <span role="radiogroup" aria-label="Versão do Windows" className="ml-2 flex gap-1 border-l border-white/[0.08] pl-2">
            {(['win10', 'win11'] as const).map((w) => <button key={w} type="button" role="radio" aria-checked={system === w} onClick={() => onSystemChange(w)}
              className={cn('rounded-md px-2 py-1 text-[11.5px] outline-none focus-visible:ring-1 focus-visible:ring-white/40', system === w ? 'bg-white/[0.08] text-white' : 'text-zinc-500 hover:text-zinc-200')}>{w === 'win10' ? '10' : '11'}</button>)}
          </span>}
        </nav>
      </div>
      <div role="tabpanel" id={`tutorial-painel-${aba}`} aria-labelledby={`tutorial-aba-${aba}`} className="max-h-[min(66vh,640px)] space-y-4 overflow-y-auto border-t border-white/[0.06] px-6 py-5">
        {aba === 'passos' ? <>
          <div role="radiogroup" aria-label="Caminho do tutorial" className="flex w-fit items-center gap-1 rounded-xl border border-white/[0.06] bg-white/[0.02] p-1">
            {([['colar', 'Colar o comando'], ['baixar', `Baixar ${SCRIPT_FILENAME}`]] as const).map(([v, rotulo]) => <button key={v} type="button" role="radio" aria-checked={via === v} onClick={() => setVia(v)}
              className={cn('rounded-lg px-2.5 py-1 text-[12px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/40', via === v ? 'bg-white/[0.1] text-white' : 'text-white/45 hover:text-white/80')}>{rotulo}</button>)}
          </div>
          <SetupTutorial system={system} command={command} modo={via === 'baixar' ? 'baixar' : pacote ? 'pacote' : 'colar'} comandoBaixado={runCommand} />
          <p className="text-[12px] text-white/45">Deu algum erro? Veja a aba <button type="button" onClick={() => setAba('ajuda')} className="text-white/75 underline decoration-white/25 underline-offset-2 outline-none hover:text-white focus-visible:ring-1 focus-visible:ring-white/40">Ajuda</button>: cada problema tem a imagem do que aparece na tela.</p>
        </> : <Troubleshooting embutido items={troubleshootingFor(commandSystem(system))} systemLabel={systemLabel} system={system} />}
      </div>
    </DialogContent>
  </Dialog>;
}

function detectSystem(): TutorialSystem {
  if (typeof navigator === 'undefined') return 'mac';
  const ua = `${navigator.userAgent ?? ''} ${navigator.platform ?? ''}`;
  if (/Windows NT 10\.0/.test(ua)) return 'win11'; // 10 e 11 se apresentam iguais; o tutorial deixa trocar
  if (/Windows|Win32|Win64/.test(ua)) return 'win10';
  if (/Linux/i.test(ua) && !/Android/i.test(ua)) return 'linux';
  return 'mac';
}

export function GeneratePanel({ recipe, disabled, disabledReason, onGenerate, preview, onPreviewEdit, previewEdits, onBlocked }: GeneratePanelProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  /** Cada clique com algo faltando faz o botão tremer de novo (a chave reinicia a animação). */
  const [tremor, setTremor] = useState(0);
  // Recalculada a cada render: cada edição muda a receita e a prévia acompanha.
  const previewData: SheetPreview[] | null = previewOpen && preview ? preview() : null;
  const id = useId();
  const [generation, setGeneration] = useState<Generation | null>(null);
  const current = generation?.recipe === recipe ? generation : null;
  const result = current?.result;
  const running = current?.status === 'running';
  const [system, setSystem] = useState<TutorialSystem>(detectSystem);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const family = familyOf(system);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [recipe]);

  async function generate() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setTutorialOpen(false);
    setGeneration({ recipe, status: 'running', entries: [], result: null });
    try {
      const made = await onGenerate();
      if (controller.signal.aborted) return;
      const lines = terminalLines(made.out, made.municipios, made.ufsBusca, made.estimates, made.catalogVersion, made.pacote).map((line, i) => ({ ...line, id: i + 1 }));
      const finish = () => setGeneration({ recipe, status: 'done', entries: lines, result: made });
      if (prefersReducedMotion()) { finish(); return; }
      const timers = lines.map((line, i) => window.setTimeout(() => {
        setGeneration((prev) => prev?.recipe === recipe ? { ...prev, entries: [...prev.entries, line] } : prev);
      }, 160 * (i + 1)));
      timers.push(window.setTimeout(finish, 160 * (lines.length + 1)));
      controller.signal.addEventListener('abort', () => timers.forEach(window.clearTimeout), { once: true });
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : 'Não foi possível gerar o script.';
      setGeneration({ recipe, status: 'error', entries: [{ id: 1, kind: 'error', text: message }], result: null });
    }
  }

  function download() {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([result.out.script], { type: 'text/x-python;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = SCRIPT_FILENAME; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const os = commandSystem(system);
  const systemLabel = SYSTEMS.find(([value]) => value === system)?.[1] ?? '';
  const pacote = result?.pacote ?? null;
  // Copiar e colar basta: com o pacote publicado, uma linha curta; sem ele, o comando leva o script inteiro.
  const command = result ? (pacote ? packageCommand(os, pacote) : fullCommand(os, result.out.script)) : '';
  const prompt = () => {
    if (!result) return '';
    const variaveis = (result.out.config.variaveis as Array<{ coluna: string; rotulo_pt: string; fonte_primaria: string; unidade?: string }>);
    return aiPrompt({ os, command, pacote: pacote?.versao, variables: variaveis, territory: result.resumo.territorio, municipios: result.municipios, period: result.resumo.periodo, output: result.resumo.saida, groups: result.resumo.grupos });
  };
  const edicoes = previewEdits ? [previewEdits.excluidas ? `${previewEdits.excluidas} coluna${previewEdits.excluidas > 1 ? 's' : ''} tirada${previewEdits.excluidas > 1 ? 's' : ''}` : '',
    previewEdits.renomeadas ? `${previewEdits.renomeadas} renomeada${previewEdits.renomeadas > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') : '';
  // Sem caixa nem título: o botão centralizado fecha a página, com a prévia logo abaixo.
  return <section aria-label="Gerar o comando de coleta" className="space-y-4 pt-2" style={{ fontFamily: FILTER_PANEL_FONT }}>
    <div className="flex flex-col items-center gap-1.5 text-center">
      <span key={tremor} className={cn('inline-block', tremor > 0 && 'lacir-tremer')}>
        <SpecularButton type="button" tone="accent" size="lg" radius={16} className={cn('whitespace-nowrap', disabled && 'opacity-60')}
          onClick={() => { if (disabled) { setTremor((n) => n + 1); onBlocked?.(); } else void generate(); }}
          disabled={running} aria-disabled={disabled || undefined} aria-busy={running || undefined} aria-describedby={disabled && disabledReason ? `${id}-why` : undefined}>
          <Play aria-hidden className="size-4 fill-current" /> {running ? 'Gerando comando…' : result ? 'Gerar de novo' : 'Gerar comando de coleta'}
        </SpecularButton>
      </span>
      {preview && <button type="button" disabled={disabled} onClick={() => setPreviewOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] text-white/55 outline-none transition-colors hover:text-white focus-visible:ring-1 focus-visible:ring-white/40 disabled:opacity-40 disabled:hover:text-white/55">
        <Eye aria-hidden className="size-3.5" /> Ver prévia
      </button>}
      {edicoes && <span className="text-[11px] text-white/35">{edicoes}</span>}
      {disabled && disabledReason && <p id={`${id}-why`} className="max-w-md text-[12px] text-white/45">{disabledReason}</p>}
    </div>
    <TablePreviewDialog sheets={previewData} onClose={() => setPreviewOpen(false)} onEdit={onPreviewEdit} />
    {current && <TerminalText open entries={current.entries} status={current.status} title="lacir-coletor · montando o script" />}
    {result && <div className="flex flex-col items-center gap-2.5">
      {/* Sistema do comando copiado centralizado e Tutorial no canto superior direito no mesmo nível. */}
      <div className="flex w-full flex-wrap items-center justify-center gap-2 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-center">
        <div className="hidden sm:block" aria-hidden />
        <div role="radiogroup" aria-label="Sistema do comando" className="flex items-center justify-self-center gap-1 rounded-xl border border-white/[0.06] bg-white/[0.02] p-1">
          {FAMILIES.map(([f, label]) => <button key={f} type="button" role="radio" aria-checked={family === f}
            onClick={() => setSystem(f === 'windows' ? (family === 'windows' ? system : 'win11') : f)}
            className={cn('rounded-lg px-2.5 py-1 text-[11.5px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-white/40', family === f ? 'bg-white/[0.1] text-white' : 'text-white/45 hover:text-white/80')}>{label}</button>)}
        </div>
        <div className="flex justify-end sm:justify-self-end">
          <Button type="button" variant="outline" size="sm" onClick={() => setTutorialOpen(true)}><BookOpen aria-hidden className="size-4" /> Tutorial</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <CopyTextButton text={() => command} label="Copiar comando" copiedLabel="Comando copiado" primary />
        <SpecularButton size="lg" radius={16} onClick={download} className="w-full sm:w-auto"><Download aria-hidden className="size-4" /> Baixar {SCRIPT_FILENAME}</SpecularButton>
      </div>
      {pacote && <code aria-label="Comando que vai ser copiado" className="block max-h-24 w-full max-w-3xl overflow-y-auto break-all rounded-xl border border-white/[0.06] bg-black/40 px-3 py-2 text-left font-mono text-[11.5px] leading-relaxed text-white/60">{command}</code>}
      <div className="flex justify-center">
        <CopyTextButton text={prompt} label="Copiar para IA" copiedLabel="Prompt copiado" title={`Copia um prompt com a receita e o comando completo para ${systemLabel}.`} />
      </div>
      <TutorialDialog open={tutorialOpen} onOpenChange={setTutorialOpen} system={system} onSystemChange={setSystem} command={command} runCommand={downloadRunFullCommand(os)} pacote={pacote} />
    </div>}
    {result && <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-left text-[12.5px]">
          <caption className="pb-2 text-left text-[12px] text-white/45">Estimativa (ordem de grandeza; depende da rede e do servidor)</caption>
          <thead className="text-white/45"><tr><th className="py-1 pr-3 font-medium">Fonte</th><th className="py-1 pr-3 font-medium">Arquivos/consultas</th><th className="py-1 pr-3 font-medium">Download</th><th className="py-1 font-medium">Tempo</th></tr></thead>
          <tbody className="text-white/80">{result.estimates.map((e) => <tr key={e.fonte} className="border-t border-white/[0.05]">
            <td className="py-1.5 pr-3">{e.rotulo}</td><td className="py-1.5 pr-3 tabular-nums">{e.arquivos.toLocaleString('pt-BR')}</td>
            <td className="py-1.5 pr-3 tabular-nums">{e.mb.toLocaleString('pt-BR')} MB</td><td className="py-1.5 tabular-nums">{formatDuration(e.segundos)}</td></tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>;
}
