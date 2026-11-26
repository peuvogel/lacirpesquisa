/** Problemas e soluções do sistema escolhido: o que aparece, por quê e como resolver (com comandos para copiar). */
import { useState } from 'react';
import { Check, ChevronDown, Copy, LifeBuoy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { copyToClipboardWithMeta } from '@/components/ui/CopyButton';
import type { TroubleItem, TutorialSystem } from '../instructions';
import { TerminalMock } from './TerminalMock';

function CommandLine({ cmd }: { cmd: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-black/50 py-1 pl-3 pr-1">
    <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre font-mono text-[11.5px] text-emerald-100/90">{cmd}</code>
    <button type="button" aria-label={`Copiar: ${cmd}`} onClick={async () => { setCopied(await copyToClipboardWithMeta(cmd)); window.setTimeout(() => setCopied(false), 1800); }}
      className="shrink-0 rounded-md p-1.5 text-white/45 outline-none hover:bg-white/[0.06] hover:text-white focus-visible:ring-1 focus-visible:ring-white/40">
      {copied ? <Check aria-hidden className="size-3.5 text-emerald-300" /> : <Copy aria-hidden className="size-3.5" />}
    </button>
  </div>;
}

/** `embutido`: dentro da aba "Ajuda" do tutorial (sem caixa própria; o título já está na aba). */
/** `system`: o terminal simulado de cada problema usa a janela desse sistema (Terminal do Mac, PowerShell…). */
export function Troubleshooting({ items, systemLabel, embutido = false, system = 'mac' }: { items: readonly TroubleItem[]; systemLabel: string; embutido?: boolean; system?: TutorialSystem }) {
  return <section aria-label={`Problemas e soluções: ${systemLabel}`} className={embutido ? undefined : 'rounded-2xl border border-white/[0.06] p-3 sm:p-4'}>
    <h3 className={cn('flex items-center gap-2 text-[13.5px] font-semibold text-white', embutido && 'sr-only')}><LifeBuoy aria-hidden className="size-4 text-white/55" /> Problemas e soluções <span className="font-normal text-white/40">· {systemLabel}</span></h3>
    <p className={cn('text-[12px] text-white/45', !embutido && 'mt-1')}>Se algo der errado, procure a mensagem abaixo. Rodar o mesmo comando de novo nunca perde o que já foi baixado.</p>
    <ul className="mt-3 divide-y divide-white/[0.05]">
      {items.map((item) => <li key={item.id}>
        <details className="group py-2">
          <summary className="flex cursor-pointer list-none items-start gap-2 rounded-lg py-1 text-[12.5px] text-white/80 outline-none hover:text-white focus-visible:ring-1 focus-visible:ring-white/30 [&::-webkit-details-marker]:hidden">
            <ChevronDown aria-hidden className={cn('mt-0.5 size-3.5 shrink-0 text-white/35 transition-transform group-open:rotate-180 motion-reduce:transition-none')} />
            <span className="min-w-0">{item.sintoma}</span>
          </summary>
          <div className="space-y-2 pb-1 pl-5.5 pt-1 text-[12px] leading-relaxed">
            {item.tela && <TerminalMock system={system} lines={item.tela} label={`Como aparece na tela: ${item.sintoma}`} />}
            <p className="text-white/50"><span className="text-white/35">Por quê: </span>{item.porque}</p>
            <ol className="space-y-2">
              {item.passos.map((passo, i) => <li key={i} className="text-white/75">
                {item.passos.length > 1 && <span className="mr-1 tabular-nums text-white/35">{i + 1}.</span>}{passo.texto}
                {passo.cmd && <CommandLine cmd={passo.cmd} />}
              </li>)}
            </ol>
          </div>
        </details>
      </li>)}
    </ul>
  </section>;
}
