/**
 * Tutorial visual da coleta, por sistema, em dois caminhos: colar o comando (o script vai junto, ou a linha curta do
 * pacote) ou baixar o lacir_coleta.py e rodar uma linha curta. Mostra o terminal como ele fica de verdade: em branco
 * enquanto recebe o texto colado, a coleta andando (as mesmas linhas do script), o menu de parar e a pasta final.
 */
import type { ReactNode } from 'react';
import { Download, FileCode2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { commandPreview, type TutorialSystem } from '../instructions';
import { FolderMock, Keys, SystemSearchMock, TerminalMock, type MockLine } from './TerminalMock';

const OPEN: Record<TutorialSystem, { text: ReactNode; search?: { typed: string; result: string; detail: string }; alt: string }> = {
  mac: { text: <>Aperte <Keys keys={['⌘ Command', 'Espaço']} /> para abrir o Spotlight, digite <strong>Terminal</strong> e aperte <Keys keys={['Enter']} />.</>,
    search: { typed: 'Terminal', result: 'Terminal', detail: 'Aplicativo' }, alt: 'Sem Spotlight: Finder → Aplicativos → Utilitários → Terminal.' },
  win10: { text: <>Aperte a tecla <Keys keys={['⊞ Windows']} />, digite <strong>PowerShell</strong> e clique em <strong>Windows PowerShell</strong>. Não precisa abrir como administrador.</>,
    search: { typed: 'PowerShell', result: 'Windows PowerShell', detail: 'Aplicativo' }, alt: 'Ou: clique com o botão direito no menu Iniciar → Windows PowerShell.' },
  win11: { text: <>Aperte a tecla <Keys keys={['⊞ Windows']} />, digite <strong>Terminal</strong> e aperte <Keys keys={['Enter']} />. Ele abre no PowerShell.</>,
    search: { typed: 'Terminal', result: 'Terminal', detail: 'Aplicativo do sistema' }, alt: 'Ou: clique com o botão direito no botão Iniciar → Terminal.' },
  linux: { text: <>Aperte <Keys keys={['Ctrl', 'Alt', 'T']} /> (ou procure <strong>Terminal</strong> no menu de aplicativos).</>, alt: '' },
};

const PASTE: Record<TutorialSystem, ReactNode> = {
  mac: <>Clique dentro do Terminal, aperte <Keys keys={['⌘ Command', 'V']} /> e depois <Keys keys={['Enter']} />.</>,
  win10: <>Clique dentro da janela azul e aperte <Keys keys={['Ctrl', 'V']} /> (ou clique com o botão direito, que também cola). Depois aperte <Keys keys={['Enter']} />.</>,
  win11: <>Clique dentro do Terminal, aperte <Keys keys={['Ctrl', 'V']} /> e depois <Keys keys={['Enter']} />.</>,
  linux: <>Clique dentro do terminal, aperte <Keys keys={['Ctrl', 'Shift', 'V']} /> e depois <Keys keys={['Enter']} />.</>,
};

const PASTE_VARIAS_LINHAS: ReactNode = <>Clique dentro do Terminal e aperte <Keys keys={['Ctrl', 'V']} />. O Windows avisa que o texto tem várias linhas: clique em <strong>Colar mesmo assim</strong>. Depois aperte <Keys keys={['Enter']} />.</>;

const windows = (s: TutorialSystem) => s === 'win10' || s === 'win11';
/** Tecla de parar, como o script escreve (no Mac, control+C: ⌘C só copia). */
export const teclaParar = (s: TutorialSystem) => (s === 'mac' ? 'control+C' : 'Ctrl+C');
const pasta = (s: TutorialSystem) => (windows(s) ? 'C:\\Users\\voce\\Downloads\\LACIR-coleta-20261126-0930' : '/Users/voce/Downloads/LACIR-coleta-20261126-0930');
const LINHA = '════════════════════════════════════════════════════════════════════════';

/** A coleta no terminal, com as mesmas linhas que lacir_coleta.py escreve (início, etapas e as 3 linhas que se redesenham). */
export function telaColeta(s: TutorialSystem): MockLine[] {
  return [
    { text: 'Installed 3 packages in 0.4s', kind: 'dim' },
    { text: LINHA },
    { text: 'LACIR · Coletor de variáveis 1.1.0' },
    { text: 'Pasta desta coleta (planilha final e tudo o mais ficam aqui):' },
    { text: `  ${pasta(s)}` },
    { text: 'Espaço livre nesse disco: 48.210 MB (~47 GB)' },
    { text: LINHA },
    { text: 'Deixe esta janela aberta (pode minimizar). Se a internet cair, rode o mesmo comando: a coleta continua de onde parou.' },
    { text: `Para parar ou cancelar a qualquer momento, aperte ${teclaParar(s)}: aparece um menu para retomar, deixar para depois ou cancelar e apagar.` },
    { text: '' },
    { text: '[1/4] SIH/SUS: baixando e filtrando registros' },
    { text: '  ━━━━━━━━━━━━━━━━━╸━━━━━━━━━━━  42%  Etapa 1 de 4: SIH/SUS · 4 de 9 arquivos · restante ~1 min · 38 s', kind: 'ok' },
    { text: '    ⠹ ↓ 5/9 RDSE2405.dbc  58%  0,4 MB de 0,7 MB  1,2 MB/s', kind: 'out' },
    { text: `    ${teclaParar(s)} para parar ou cancelar (dá para retomar depois)`, kind: 'dim' },
  ];
}

/** O fim da coleta: o tempo e o caminho de cada arquivo. */
export function telaFim(s: TutorialSystem): MockLine[] {
  const sep = windows(s) ? '\\' : '/';
  return [
    { text: LINHA },
    { text: 'Pronto em 2 min 10 s · 18,4 MB baixados nesta execução.', kind: 'ok' },
    { text: 'Arquivos salvos neste computador:' },
    { text: `  ${pasta(s)}${sep}dados.xlsx  (412 KB)  ← abra este no site Bioestatística LACIR`, kind: 'ok' },
    { text: `  ${pasta(s)}${sep}LEIA-ME.txt  (3 KB)` },
    { text: `  ${pasta(s)}${sep}dados.csv  (96 KB)` },
    { text: LINHA },
  ];
}

/** O menu que aparece ao apertar Ctrl+C (ou quando a internet cai). */
export function telaParou(s: TutorialSystem): MockLine[] {
  return [
    { text: '^C', kind: 'dim' },
    { text: 'Interrompido por você.' },
    { text: `Pasta desta coleta: ${pasta(s)}` },
    { text: '────────────────────────────────────────────────────────────────────────', kind: 'dim' },
    { text: 'A COLETA PAROU. O que você quer fazer?', kind: 'warn' },
    { text: 'Você apertou Ctrl+C. Nada se perdeu.' },
    { text: '' },
    { text: '  [1] Retomar agora: continua de onde parou (o que já foi baixado não baixa de novo)' },
    { text: '  [2] Deixar para depois: guarda tudo; para continuar, rode o mesmo comando de novo' },
    { text: `  [3] Cancelar e apagar esta coleta: apaga a pasta ${pasta(s)} (12,3 MB já baixados)` },
    { text: '' },
    { text: 'Digite 1/2/3 (ou a palavra) e aperte Enter: ', kind: 'warn' },
  ];
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return <li className="grid gap-3 sm:grid-cols-[2rem_minmax(0,1fr)]">
    <span aria-hidden className="flex size-7 items-center justify-center rounded-full border border-white/15 text-[12px] font-semibold text-white/80">{n}</span>
    <div className="min-w-0 space-y-3"><h4 className="text-[13.5px] font-semibold text-white"><span className="sr-only">Passo {n}: </span>{title}</h4>{children}</div>
  </li>;
}

/** Terminal logo depois de colar: o texto chegando e a janela sem mostrar nada por um tempo. */
function TerminalEsperando({ system, command }: { system: TutorialSystem; command: string }) {
  const primeira = commandPreview(command)[0] ?? command;
  return <TerminalMock system={system} lines={[{ text: primeira.length > 96 ? `${primeira.slice(0, 96)}…` : primeira, kind: 'cmd' }]}
    label="Terminal logo depois de colar: o comando aparece e a janela fica um tempo sem mostrar nada">
    <div aria-hidden className="mt-2 flex h-24 items-center justify-center rounded-md border border-dashed border-white/10 text-[11px] text-white/30">
      <span className="inline-flex items-center gap-2"><span className="size-1.5 animate-pulse rounded-full bg-white/40 motion-reduce:animate-none" />terminal em branco: espere, ele está recebendo o comando</span>
    </div>
  </TerminalMock>;
}

/** Barra de download do navegador e a pasta Downloads com o script. */
function DownloadMock({ system }: { system: TutorialSystem }) {
  return <div role="img" aria-label="O navegador baixou lacir_coleta.py para a pasta Downloads" className="space-y-2">
    <div className="mx-auto flex max-w-sm items-center gap-3 rounded-xl border border-white/10 bg-[#1d1d20] px-3 py-2 shadow-xl">
      <Download aria-hidden className="size-4 text-emerald-300" />
      <span className="min-w-0 flex-1"><span className="block truncate text-[12.5px] text-white/85">lacir_coleta.py</span><span className="block text-[11px] text-white/40">Concluído · 205 KB</span></span>
    </div>
    <div className={cn('mx-auto max-w-sm overflow-hidden border border-white/10 bg-[#1d1d20] shadow-xl', system === 'mac' ? 'rounded-xl' : 'rounded-md')}>
      <div className="border-b border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11.5px] text-white/60">{system === 'mac' ? 'Downloads' : 'Este Computador › Downloads'}</div>
      <p className="flex items-center gap-2 px-3 py-1.5 text-[12.5px] text-white/85"><FileCode2 aria-hidden className="size-4 text-sky-300" />lacir_coleta.py<span className="ml-auto text-[11px] text-white/40">agora</span></p>
    </div>
  </div>;
}

/**
 * `modo`: "colar" = o comando leva o script inteiro; "pacote" = a linha curta do lacir-coletor (uvx); "baixar" = baixar o
 * lacir_coleta.py e colar `comandoBaixado`, que roda o mais recente de Downloads.
 */
export function SetupTutorial({ system, command, modo = 'colar', comandoBaixado = '' }: { system: TutorialSystem; command: string; modo?: 'pacote' | 'colar' | 'baixar'; comandoBaixado?: string }) {
  const open = OPEN[system];
  const linhas = (cmd: string) => commandPreview(cmd).map((text, i): MockLine => ({ text, kind: i === 0 ? 'cmd' : text.startsWith('…') ? 'dim' : 'out' }));
  const abrir = (n: number) => <Step key="abrir" n={n} title={`Abrir o ${windows(system) ? (system === 'win10' ? 'PowerShell' : 'Terminal') : 'Terminal'}`}>
    <p>{open.text}</p>
    {open.search && <SystemSearchMock system={system} {...open.search} />}
    {open.alt && <p className="text-[12px] text-white/45">{open.alt}</p>}
  </Step>;
  const passos: ReactNode[] = [];
  if (modo === 'baixar') {
    passos.push(<Step key="baixar" n={1} title="Baixar o script">
      <p>Clique em <strong>Baixar lacir_coleta.py</strong>. O arquivo vai para a pasta <strong>Downloads</strong> (se o navegador perguntar onde salvar, escolha Downloads).</p>
      <DownloadMock system={system} />
    </Step>);
    passos.push(abrir(2));
    passos.push(<Step key="colar" n={3} title="Colar a linha que roda o script">
      <p>Copie a linha abaixo e cole no terminal. Ela instala o <strong>uv</strong> se ainda não tiver e roda o lacir_coleta.py mais recente de Downloads (baixou de novo? ela pega o último).</p>
      <TerminalMock system={system} lines={linhas(comandoBaixado)} label="Linha que roda o script baixado" />
      <p>{PASTE[system]} Começa na hora: o terminal mostra logo a pasta da coleta.</p>
    </Step>);
  } else {
    passos.push(abrir(1));
    passos.push(<Step key="colar" n={2} title="Copiar e colar o comando">
      {modo === 'pacote'
        ? <p>Use o botão <strong>Copiar comando</strong>. É uma linha só: instala o <strong>uv</strong> se ainda não tiver, baixa o pacote <strong>lacir-coletor</strong> (só na primeira vez) e começa a coleta com a receita do fim do comando.</p>
        : <p>Use o botão <strong>Copiar comando</strong>. O comando instala o <strong>uv</strong> se ainda não tiver, grava o script na pasta <code className="font-mono text-[12px]">LACIR-coletor</code> e começa a coleta.</p>}
      <p>{modo === 'pacote' || system !== 'win11' ? PASTE[system] : PASTE_VARIAS_LINHAS}</p>
      {system === 'win11' && modo === 'colar' && <div role="img" aria-label="Aviso do Terminal do Windows 11 sobre colar várias linhas, com o botão Colar mesmo assim" className="mx-auto max-w-sm rounded-lg border border-white/10 bg-[#2b2b2b] p-4 text-[12.5px] text-white shadow-xl">
        <p className="font-semibold">Aviso</p><p className="mt-1 text-white/75">Você está prestes a colar um texto que contém várias linhas. Se você colar esse texto no shell, ele poderá resultar na execução inesperada de comandos. Deseja continuar?</p>
        <div className="mt-3 flex justify-end gap-2"><span className="rounded bg-sky-500 px-3 py-1 text-black">Colar mesmo assim</span><span className="rounded bg-white/10 px-3 py-1">Cancelar</span></div>
      </div>}
      {modo === 'colar' ? <>
        <p><strong>Depois de colar, o terminal fica um tempo em branco</strong>, sem mostrar nada (de segundos a um ou dois minutos num território grande): ele está recebendo o script. Não feche a janela nem aperte nada; quando terminar, a tela é limpa e a coleta começa sozinha.</p>
        <TerminalEsperando system={system} command={command} />
      </> : <TerminalMock system={system} lines={linhas(command)} label="Comando no terminal" />}
    </Step>);
  }
  const n0 = passos.length;
  passos.push(<Step key="acompanhar" n={n0 + 1} title="Acompanhar a coleta">
    <p>É assim que a coleta aparece. Na primeira vez, o uv baixa o Python e os pacotes (cerca de 1 minuto). As três últimas linhas se redesenham no lugar: a barra geral, o arquivo de agora (% baixado, MB, velocidade) e como parar.</p>
    <TerminalMock system={system} lines={telaColeta(system)} label="A coleta em andamento no terminal" />
    <p>No fim, o terminal mostra onde ficou cada arquivo:</p>
    <TerminalMock system={system} lines={telaFim(system)} label="Fim da coleta, com o caminho de cada arquivo" />
  </Step>);
  passos.push(<Step key="parar" n={n0 + 2} title="Parar, retomar ou cancelar">
    <p>Aperte <Keys keys={system === 'mac' ? ['control', 'C'] : ['Ctrl', 'C']} />{system === 'mac' && <> (a tecla <strong>control</strong>, não a ⌘)</>} a qualquer momento. Aparece este menu: digite <strong>1</strong> para retomar, <strong>2</strong> para deixar para depois (rode o mesmo comando quando quiser) ou <strong>3</strong> para cancelar e apagar a coleta. O que já foi baixado nunca baixa de novo.</p>
    <TerminalMock system={system} lines={telaParou(system)} label="Menu depois de apertar Ctrl+C" />
  </Step>);
  passos.push(<Step key="pasta" n={n0 + 3} title="Abrir a pasta com a planilha">
    <p>{system === 'mac' ? <>No Finder, aperte <Keys keys={['⌥ Option', '⌘ Command', 'L']} /> para abrir Downloads.</> : windows(system) ? <>Aperte <Keys keys={['⊞ Windows', 'E']} /> para abrir o Explorador de Arquivos e entre em <strong>Downloads</strong>.</> : <>Abra a pasta Downloads no gerenciador de arquivos.</>} Procure a pasta <strong>LACIR-coleta</strong> com a data e a hora. Se o sistema não deixar gravar em Downloads, ela fica na Área de Trabalho ou em <code className="font-mono text-[12px]">LACIR-dados</code>.</p>
    <FolderMock system={system} />
  </Step>);
  passos.push(<Step key="analisar" n={n0 + 4} title="Analisar no site">
    <p>Volte ao Bioestatística LACIR, aba <strong>Estatística</strong>, e abra o <strong>dados.xlsx</strong>. O contexto (CID, território e anos), o fluxograma da extração e o "Copiar para IA" já vêm preenchidos.</p>
  </Step>);
  return <ol className="space-y-6 text-[13px] leading-relaxed text-white/75">{passos}</ol>;
}
