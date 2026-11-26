/** Instruções por sistema operacional para instalar o uv e rodar o script gerado. */
import { PACKAGE_NAME, PACKAGE_PYTHON } from './collectorPackage';
import { PINNED, SCRIPT_FILENAME } from './scriptGenerator';
import { unitToShow } from './territoryVariables';

export type OperatingSystem = 'mac' | 'windows' | 'linux';

export const UV_INSTALL: Record<OperatingSystem, string> = {
  mac: 'curl -LsSf https://astral.sh/uv/install.sh | sh',
  linux: 'curl -LsSf https://astral.sh/uv/install.sh | sh',
  windows: 'powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"',
};

export const UV_CHECK = 'uv --version';

/**
 * Limpa a tela depois de gravar o script: o terminal mostra o texto colado (milhares de linhas) e não há como colar
 * sem eco, mas dá para apagá-lo antes da coleta começar, ficando só o progresso. Só num terminal de verdade (quem roda
 * pela IA ou redireciona a saída não recebe códigos de controle). \033[3J apaga também a rolagem (Terminal, iTerm2,
 * GNOME); no Windows, Clear-Host limpa o buffer do console.
 */
const SAVED_MESSAGE = 'Script salvo. Começando a coleta.';
const CLEAR_UNIX = `[ -t 1 ] && printf '\\033[2J\\033[3J\\033[H'; echo "${SAVED_MESSAGE}"`;
const CLEAR_WINDOWS = `if ($Host.Name -eq 'ConsoleHost') { try { Clear-Host } catch { } }; Write-Host '${SAVED_MESSAGE}'`;

/**
 * Bloco único: cria a pasta, grava o script, limpa da tela o texto colado e roda `uv run`. No Windows, grava com o
 * cmdlet Set-Content (funciona até no PowerShell em modo de linguagem restrita de máquinas corporativas, que bloqueia
 * chamadas .NET); o PowerShell 5.1 grava UTF-8 com BOM, e por isso a 1ª linha do script é um comentário: o uv acha o
 * bloco "# /// script" na linha 2.
 */
export function pasteBlock(os: OperatingSystem, script: string): string {
  if (os === 'windows') {
    if (/^'@/m.test(script)) throw new Error('O script contém uma linha iniciada por \'@ e não pode ir num here-string do PowerShell.');
    return [
      '& {',
      'New-Item -ItemType Directory -Force "$HOME\\LACIR-coletor" -ErrorAction Stop | Out-Null',
      'Set-Location -LiteralPath "$HOME\\LACIR-coletor" -ErrorAction Stop',
      "$lacir = @'",
      script.replace(/\r?\n$/, ''),
      "'@",
      `Set-Content -LiteralPath '.\\${SCRIPT_FILENAME}' -Value $lacir -Encoding UTF8 -ErrorAction Stop`,
      CLEAR_WINDOWS,
      `uv run ${SCRIPT_FILENAME}`,
      '}',
      '',
    ].join('\n');
  }
  if (/^LACIR_FIM_DO_SCRIPT$/m.test(script)) throw new Error('Delimitador do heredoc presente no script.');
  // Silencia PS2 durante a colagem (evita milhares de `cmdand cmdand cmdand heredoc>` no zsh do macOS), restaura antes
  // de rodar (e em caso de erro) e termina com \n para iniciar automaticamente ao concluir a colagem.
  return [
    '_p=${PS2-}; PS2=""',
    `mkdir -p ~/LACIR-coletor && cd ~/LACIR-coletor && cat > ${SCRIPT_FILENAME} <<'LACIR_FIM_DO_SCRIPT' && { PS2="$_p"; ${CLEAR_UNIX}; uv run ${SCRIPT_FILENAME}; } || { _s=$?; PS2="$_p"; (exit $_s); }`,
    script.replace(/\n$/, ''),
    'LACIR_FIM_DO_SCRIPT',
    '',
  ].join('\n');
}

/**
 * Comando curto pelo pacote lacir-coletor (PyPI): uma linha, com a receita compacta no fim. Instala o uv se faltar
 * (instalador oficial da Astral), como o comando completo. A receita só tem letras, números, "-" e "_": vai sem aspas
 * em zsh, bash, PowerShell e cmd.
 */
export function packageCommand(os: OperatingSystem, plan: { versao: string; receita: string; pyarrow: boolean }): string {
  return withUv(os, `uvx --python ${PACKAGE_PYTHON}${plan.pyarrow ? ` --with ${PINNED.pyarrow}` : ''} ${PACKAGE_NAME}@${plan.versao} ${plan.receita}`);
}

/** Prefixo de uma linha: instala o uv (instalador oficial da Astral) se faltar e o põe no PATH desta janela. */
function withUv(os: OperatingSystem, run: string): string {
  return os === 'windows'
    ? `if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { ${UV_INSTALL.windows}; $env:Path = "$HOME\\.local\\bin;$env:Path" }; ${run}`
    : `command -v uv >/dev/null 2>&1 || curl -LsSf https://astral.sh/uv/install.sh | sh; export PATH="$HOME/.local/bin:$PATH"; ${run}`;
}

/** Caminho "baixar": instala o uv se faltar e roda o lacir_coleta*.py mais recente de Downloads (uma linha). */
export function downloadRunFullCommand(os: OperatingSystem): string {
  return withUv(os, downloadedRunCommand(os));
}

/**
 * Alternativa ao colar: rodar o .py baixado. Baixar de novo sem apagar o anterior faz o navegador renomear
 * ("lacir_coleta (1).py" no Chrome/Edge, "lacir_coleta-2.py" no Safari, "lacir_coleta(1).py" no Firefox), e
 * `uv run lacir_coleta.py` rodaria a coleta ANTIGA. Por isso o comando roda o lacir_coleta*.py mais recente da pasta
 * Downloads (downloads pela metade, .crdownload/.part, não casam com *.py) e avisa se não achar nenhum. O próprio
 * script ainda confere a data de geração gravada nele e oferece rodar o mais novo, se houver um ao lado.
 */
export function downloadedRunCommand(os: OperatingSystem): string {
  const naoAchou = 'Não achei nenhum lacir_coleta*.py em Downloads. Baixe o script de novo no site.';
  return os === 'windows'
    ? `& { Set-Location -LiteralPath "$HOME\\Downloads" -ErrorAction Stop; $f = Get-ChildItem -Filter 'lacir_coleta*.py' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($f) { $n = $f.Name; Write-Host "Rodando o script mais recente: $n"; uv run $n } else { Write-Host '${naoAchou}' } }`
    : `cd ~/Downloads && f="$( (ls -t lacir_coleta*.py) 2>/dev/null | head -n 1)"; if [ -n "$f" ]; then echo "Rodando o script mais recente: $f"; uv run "$f"; else echo "${naoAchou}"; fi`;
}

/* ───────────── problemas e soluções (por sistema) ───────────── */

export type TroubleSystem = 'mac' | 'windows' | 'linux' | 'todos';

export interface TroubleItem {
  id: string;
  sistemas: TroubleSystem[];
  /** O que a pessoa vê (mensagem ou comportamento). */
  sintoma: string;
  porque: string;
  /** Passos; `cmd` é um comando para copiar no terminal daquele sistema. */
  passos: Array<{ texto: string; cmd?: string }>;
  /** O que aparece na tela (mostrado como um terminal simulado na Ajuda). `cmd` = linha digitada; `warn` = erro. */
  tela?: Array<{ text: string; kind?: 'cmd' | 'out' | 'ok' | 'warn' | 'dim' }>;
}

/**
 * Problemas mais comuns ao rodar o comando, com a solução. Fontes: documentação do uv (instalação, certificados),
 * Microsoft (modo de linguagem do PowerShell, Acesso controlado a pastas, Terminal do Windows) e Apple (Arquivos e
 * Pastas). As proteções que dá para automatizar já estão no script (pasta alternativa, Edição Rápida, máquina acordada).
 */
export const TROUBLESHOOTING: readonly TroubleItem[] = [
  { id: 'admin', sistemas: ['todos'], sintoma: 'Preciso ser administrador?',
    porque: 'Não. O uv e o Python que ele baixa ficam na sua pasta de usuário; o script grava em Downloads (ou na Área de Trabalho).',
    passos: [{ texto: 'Abra o terminal normal, sem "Executar como administrador" e sem sudo. Rodar como administrador cria arquivos que depois seu usuário não consegue apagar.' }] },
  { id: 'win-uv-path', sistemas: ['windows'], sintoma: "'uv' não é reconhecido como nome de cmdlet, função, arquivo de script ou programa operável",
    porque: 'O uv foi instalado, mas esta janela do PowerShell ainda não enxerga a pasta dele (o PATH só é lido quando a janela abre).',
    passos: [{ texto: 'Feche o PowerShell, abra de novo e cole o comando outra vez. Ou, na mesma janela:', cmd: '$env:Path = "$env:USERPROFILE\\.local\\bin;$env:Path"' },
      { texto: 'Se a instalação pelo comando falhou, instale pelo winget (vem no Windows 10 e 11):', cmd: 'winget install --id=astral-sh.uv -e' }] ,
    tela: [{ text: 'uv run lacir_coleta.py', kind: 'cmd' }, { text: "uv : O termo 'uv' não é reconhecido como nome de cmdlet, função, arquivo de script ou programa operável.", kind: 'warn' }, { text: 'Verifique a grafia do nome ou, se um caminho tiver sido incluído, veja se o caminho está correto e tente novamente.', kind: 'warn' }] },
  { id: 'win-cmd', sistemas: ['windows'], sintoma: "'$lacir' não é reconhecido como um comando interno ou externo",
    porque: 'O comando foi colado no Prompt de Comando (cmd), não no PowerShell.',
    passos: [{ texto: 'Abra o Windows PowerShell (ou o Terminal do Windows 11). A linha começa com "PS C:\\…". Cole o comando ali.' }] ,
    tela: [{ text: "C:\\Users\\voce>$lacir = @'" }, { text: "'$lacir' não é reconhecido como um comando interno", kind: 'warn' }, { text: 'ou externo, um programa operável ou um arquivo em lotes.', kind: 'warn' }] },
  { id: 'win-policy', sistemas: ['windows'], sintoma: 'A execução de scripts foi desabilitada neste sistema',
    porque: 'A política de execução do PowerShell barra scripts. O comando do site já instala o uv com -ExecutionPolicy ByPass, que vale só para aquele processo.',
    passos: [{ texto: 'Se ainda assim bloquear (política definida pelo TI da instituição), instale o uv pelo winget e cole o comando de novo:', cmd: 'winget install --id=astral-sh.uv -e' }] ,
    tela: [{ text: "irm https://astral.sh/uv/install.ps1 | iex", kind: 'cmd' }, { text: 'iex : O arquivo não pode ser carregado porque a execução de scripts foi desabilitada neste sistema.', kind: 'warn' }] },
  { id: 'win-clm', sistemas: ['windows'], sintoma: 'Erro citando "modo de linguagem" ou "ConstrainedLanguage" ao instalar o uv',
    porque: 'Computadores gerenciados (hospital, faculdade) podem travar o PowerShell em modo restrito. O comando do site grava o script só com cmdlets e funciona nesse modo; o instalador do uv pode não funcionar.',
    passos: [{ texto: 'Para conferir o modo:', cmd: '$ExecutionContext.SessionState.LanguageMode' },
      { texto: 'Se aparecer ConstrainedLanguage, instale o uv pelo winget ou peça ao TI; em último caso, use um computador pessoal.', cmd: 'winget install --id=astral-sh.uv -e' }] ,
    tela: [{ text: '$ExecutionContext.SessionState.LanguageMode', kind: 'cmd' }, { text: 'ConstrainedLanguage', kind: 'warn' }] },
  { id: 'win-paste', sistemas: ['windows'], sintoma: 'Aviso ao colar ("texto com várias linhas" ou "texto muito grande") ou colagem que demora',
    porque: 'O Terminal do Windows pede confirmação antes de colar várias linhas; o PowerShell antigo cola linha por linha e pode demorar com um script grande.',
    passos: [{ texto: 'Confirme a colagem no aviso. Se demorar mais de 1 minuto, use o botão "Baixar lacir_coleta.py" e rode só:', cmd: downloadedRunCommand('windows') }] },
  { id: 'win-quickedit', sistemas: ['windows'], sintoma: 'A coleta "congelou" depois de clicar na janela (título começa com "Selecionar")',
    porque: 'Na Edição Rápida do console, clicar seleciona texto e pausa o programa. O script desliga a Edição Rápida enquanto roda, mas consoles antigos podem ignorar.',
    passos: [{ texto: 'Aperte Esc (ou Enter) para soltar a seleção: a coleta continua de onde estava.' }] ,
    tela: [{ text: 'Título da janela: Selecionar Windows PowerShell', kind: 'warn' }, { text: '  ━━━━━━━━━━━╸━━━━━━━━━━━━━━━━━  31%  Etapa 1 de 3: SIH/SUS · 3 de 9 arquivos', kind: 'dim' }, { text: '(a barra parou: aperte Esc para continuar)', kind: 'dim' }] },
  { id: 'win-cfa', sistemas: ['windows'], sintoma: 'Notificação "Alterações não autorizadas bloqueadas" ou o script avisa que não conseguiu gravar em Downloads',
    porque: 'O Acesso controlado a pastas (proteção contra ransomware do Windows) ou o antivírus impede programas de gravar em Documentos, Imagens e Área de Trabalho.',
    passos: [{ texto: 'O script já grava em outra pasta e mostra o caminho no início. Para liberar: Segurança do Windows › Proteção contra vírus e ameaças › Gerenciar proteção contra ransomware › permita o python.exe indicado na notificação.' },
      { texto: 'Ou escolha uma pasta fora das protegidas:', cmd: 'uv run lacir_coleta.py --saida C:\\LACIR' }] ,
    tela: [{ text: 'Segurança do Windows', kind: 'warn' }, { text: 'Alterações não autorizadas bloqueadas' }, { text: 'O Acesso controlado a pastas bloqueou python.exe de fazer alterações em Documentos.', kind: 'dim' }] },
  { id: 'win-av', sistemas: ['windows'], sintoma: '"Este aplicativo foi bloqueado" ou o uv some depois de instalado',
    porque: 'Antivírus corporativo ou regras do TI (AppLocker) podem bloquear ou pôr em quarentena programas na pasta do usuário.',
    passos: [{ texto: 'Restaure o uv da quarentena do antivírus ou peça ao TI para liberar %USERPROFILE%\\.local\\bin\\uv.exe. Sem liberação, use um computador pessoal.' }] ,
    tela: [{ text: 'uv run lacir_coleta.py', kind: 'cmd' }, { text: 'Este aplicativo foi bloqueado pelo administrador do sistema.', kind: 'warn' }] },
  { id: 'pacote', sistemas: ['todos'], sintoma: '"No solution found", "lacir-coletor was not found in the package registry" ou erro ao baixar o pacote',
    porque: 'O comando curto baixa o pacote lacir-coletor do PyPI (o mesmo repositório de onde vêm o openpyxl e o datasus-dbc). Um uv muito antigo, uma rede que bloqueia o PyPI ou um proxy de instituição atrapalham.',
    passos: [{ texto: 'Atualize o uv e cole o comando de novo:', cmd: 'uv self update' },
      { texto: 'Se a rede bloqueia o PyPI, use o botão "Baixar lacir_coleta.py": o script baixado roda do mesmo jeito (ainda precisa do PyPI para o openpyxl, então teste em outra rede).' }] ,
    tela: [{ text: 'uvx --python 3.12 lacir-coletor@1.0.0 L1…', kind: 'cmd' }, { text: '  × No solution found when resolving tool dependencies:', kind: 'warn' }, { text: "  ╰─▶ Because lacir-coletor was not found in the package registry and you require lacir-coletor==1.0.0, we can conclude that your requirements are unsatisfiable.", kind: 'warn' }] },
  { id: 'mac-uv-path', sistemas: ['mac', 'linux'], sintoma: 'zsh: command not found: uv  (ou bash: uv: command not found)',
    porque: 'O uv foi instalado em ~/.local/bin, mas este terminal ainda não procura programas ali.',
    passos: [{ texto: 'Abra um terminal novo, ou nesta janela rode:', cmd: 'source $HOME/.local/bin/env' }] ,
    tela: [{ text: 'uv run lacir_coleta.py', kind: 'cmd' }, { text: 'zsh: command not found: uv', kind: 'warn' }] },
  { id: 'mac-tcc', sistemas: ['mac'], sintoma: 'Pergunta "Terminal deseja acessar arquivos na pasta Downloads" ou "Operation not permitted"',
    porque: 'O macOS só deixa o Terminal mexer em Downloads, Documentos e Mesa depois que você autoriza.',
    passos: [{ texto: 'Clique em Permitir. Se já negou: Ajustes do Sistema › Privacidade e Segurança › Arquivos e Pastas › Terminal › ative a pasta. Feche e abra o Terminal e rode o comando de novo.' },
      { texto: 'Enquanto isso, o script grava na Área de Trabalho ou em ~/LACIR-dados e mostra o caminho no início.' }] ,
    tela: [{ text: '“Terminal” gostaria de acessar arquivos na pasta Downloads.', kind: 'warn' }, { text: '        [ Não Permitir ]   [ Permitir ]' }] },
  { id: 'mac-sudo', sistemas: ['mac', 'linux'], sintoma: 'Permission denied em ~/.local ou ~/.cache depois de usar sudo',
    porque: 'Com sudo, os arquivos do uv ficaram do administrador, e seu usuário não consegue mais usá-los.',
    passos: [{ texto: 'Devolva os arquivos ao seu usuário e rode o comando sem sudo:', cmd: 'sudo chown -R "$USER" ~/.local ~/.cache' }] ,
    tela: [{ text: 'uv run lacir_coleta.py', kind: 'cmd' }, { text: 'error: failed to create directory `/Users/voce/.cache/uv`: Permission denied (os error 13)', kind: 'warn' }] },
  { id: 'mac-heredoc', sistemas: ['mac', 'linux'], sintoma: 'O terminal fica mostrando "heredoc>" e não roda',
    porque: 'A colagem foi cortada antes do fim do script.',
    passos: [{ texto: 'Aperte Ctrl+C, copie de novo pelo botão "Copiar comando completo" e cole tudo de uma vez.' }] ,
    tela: [{ text: 'mkdir -p ~/LACIR-coletor && cd ~/LACIR-coletor && cat > lacir_coleta.py <<\'LACIR_FIM_DO_SCRIPT\' …', kind: 'cmd' }, { text: 'heredoc>', kind: 'warn' }, { text: 'heredoc>', kind: 'warn' }] },
  { id: 'mac-sleep', sistemas: ['mac'], sintoma: 'A coleta parou quando o Mac dormiu',
    porque: 'O script impede o repouso por inatividade (caffeinate) enquanto roda, mas fechar a tampa ainda põe o Mac para dormir.',
    passos: [{ texto: 'Deixe a tampa aberta e o carregador ligado. Se parou, rode o mesmo comando: continua de onde estava.' }] ,
    tela: [{ text: '  ━━━━━━━━━━━━━━━━━━━━╸━━━━━━━━  64%  Etapa 1 de 3: SIH/SUS · 6 de 9 arquivos', kind: 'dim' }, { text: '(o Mac dormiu com a tampa fechada: a barra ficou parada aqui)', kind: 'dim' }] },
  { id: 'xoff', sistemas: ['mac', 'linux'], sintoma: 'A tela parou de atualizar depois de apertar Ctrl+S',
    porque: 'Ctrl+S pausa a saída do terminal (o programa segue, mas a tela trava).',
    passos: [{ texto: 'Aperte Ctrl+Q para destravar.' }] ,
    tela: [{ text: '  ━━━━━━━━━━━╸━━━━━━━━━━━━━━━━━  31%  Etapa 1 de 3: SIH/SUS', kind: 'dim' }, { text: '(depois de Ctrl+S a tela não atualiza: aperte Ctrl+Q)', kind: 'dim' }] },
  { id: 'python3', sistemas: ['mac'], sintoma: '"xcrun: error: invalid active developer path" ou pedido para instalar as ferramentas de linha de comando',
    porque: 'Isso aparece ao digitar python3. Não é preciso: o uv traz o Python certo.',
    passos: [{ texto: 'Rode sempre com uv:', cmd: 'uv run lacir_coleta.py' }] ,
    tela: [{ text: 'python3 lacir_coleta.py', kind: 'cmd' }, { text: 'xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun', kind: 'warn' }] },
  { id: 'ssl', sistemas: ['todos'], sintoma: '"certificate verify failed", "invalid peer certificate" ou "UnknownIssuer"',
    porque: 'Redes de hospital/faculdade com proxy ou antivírus que inspeciona HTTPS trocam o certificado; também acontece com data e hora do computador erradas.',
    passos: [{ texto: 'Confira a data e a hora do computador e teste em outra rede (ex.: roteador do celular).' },
      { texto: 'Para o uv usar os certificados do sistema (onde o TI instala o certificado da instituição). No Mac/Linux:', cmd: 'export UV_SYSTEM_CERTS=1' },
      { texto: 'Windows (PowerShell):', cmd: '$env:UV_SYSTEM_CERTS = "1"' },
      { texto: 'Se a rede exige proxy, defina também HTTPS_PROXY com o endereço que o TI informar. Para o Python, aponte SSL_CERT_FILE para o certificado raiz da instituição.' }] ,
    tela: [{ text: 'uv run lacir_coleta.py', kind: 'cmd' }, { text: 'error: Request failed after 3 retries', kind: 'warn' }, { text: '  Caused by: invalid peer certificate: UnknownIssuer', kind: 'warn' }] },
  { id: 'ftp', sistemas: ['todos'], sintoma: 'Fica em "conectando…" e não baixa, ou "ESTA REDE BLOQUEIA O DATASUS"',
    porque: 'O DATASUS só entrega SIH, SIM, SINASC, SINAN e CNES por FTP (porta 21). Redes de visitante e de instituições (ex.: UFBA-VISITANTE) liberam só a navegação na web e bloqueiam FTP. O script testa isso logo no início e, se for a rede, para em poucos segundos dizendo qual é.',
    passos: [{ texto: 'Conecte o computador a outra rede (roteador do celular/4G ou a internet de casa) e rode o mesmo comando: a coleta continua de onde parou.' },
      { texto: 'Para só testar a rede, sem coletar nada:', cmd: 'uv run lacir_coleta.py --testar-rede' },
      { texto: 'Se outros servidores FTP respondem e só o DATASUS não, o problema é no DATASUS (costuma ficar fora do ar): tente mais tarde.' }] ,
    tela: [{ text: 'Testando a rede (FTP do DATASUS, IBGE, OMS)…', kind: 'dim' }, { text: 'ERRO: ESTA REDE BLOQUEIA O DATASUS. O computador navega na web normalmente, mas a rede bloqueia FTP (porta 21), e o DATASUS só entrega os arquivos do SIH, SIM, SINASC, SINAN e CNES por FTP (ftp.datasus.gov.br).', kind: 'warn' }, { text: 'Rede: UFBA-VISITANTE (pelo endereço 200-128-56-33.rev4.ufba.br)' }, { text: 'O que fazer: conecte o computador a outra rede (roteador do celular/4G ou a internet de casa) e rode o mesmo comando. Nada se perde: a coleta continua de onde parou.' }] },
  { id: 'resume', sistemas: ['todos'], sintoma: 'A coleta parou no meio (internet caiu, erro de rede, Ctrl+C)',
    porque: 'Quando a coleta para, o script mostra um menu: [1] retomar agora (depois de trocar de rede, por exemplo), [2] deixar para depois ou [3] cancelar e apagar a coleta, com confirmação. Os arquivos já baixados ficam na pasta cache/ com SHA-256 conferido.',
    passos: [{ texto: 'Para continuar depois, rode o mesmo comando: a coleta continua de onde parou, sem baixar de novo o que já chegou.' },
      { texto: 'Para desistir e apagar a coleta inacabada (pede confirmação):', cmd: 'uv run lacir_coleta.py --cancelar' }] ,
    tela: [{ text: 'ERRO: não consegui acessar ftp.datasus.gov.br (conexão perdida no meio do arquivo RDSP2403.dbc).', kind: 'warn' }, { text: 'A COLETA PAROU. O que você quer fazer?', kind: 'warn' }, { text: '  [1] Retomar agora: continua de onde parou (o que já foi baixado não baixa de novo)' }, { text: '  [2] Deixar para depois: guarda tudo; para continuar, rode o mesmo comando de novo' }, { text: '  [3] Cancelar e apagar esta coleta' }, { text: 'Digite 1/2/3 (ou a palavra) e aperte Enter: ', kind: 'warn' }] },
  { id: 'duplicado', sistemas: ['todos'], sintoma: 'Rodou a coleta antiga em vez da nova (arquivo "lacir_coleta (1).py" ou "lacir_coleta-2.py")',
    porque: 'Ao baixar o script de novo sem apagar o anterior, o navegador renomeia o arquivo novo. O comando do site já roda o lacir_coleta*.py mais recente de Downloads, e o script avisa se houver um gerado depois dele na mesma pasta, oferecendo rodar o mais novo.',
    passos: [{ texto: 'Responda [1] no aviso para rodar o mais novo, ou apague os lacir_coleta*.py antigos de Downloads.' }] ,
    tela: [{ text: '! ATENÇÃO: nesta pasta há uma coleta gerada no site DEPOIS desta:', kind: 'warn' }, { text: '    mais nova: lacir_coleta (1).py  (gerada em 26/11/2026 às 09:30)' }, { text: '    esta:      lacir_coleta.py  (gerada em 25/11/2026 às 18:12)' }, { text: '  [1] Rodar a mais nova (lacir_coleta (1).py)' }, { text: '  [2] Continuar com esta (lacir_coleta.py)' }] },
  { id: 'disk', sistemas: ['todos'], sintoma: '"Espaço insuficiente", "Falta espaço no disco" ou "o disco encheu"',
    porque: 'Cada arquivo do DATASUS é baixado, descomprimido num temporário e apagado depois do filtro. O script confere o espaço antes de cada arquivo e, se faltar, diz quanto há, quanto precisa e quais coletas antigas ocupam espaço (com o caminho de cada uma). Ao terminar, apaga os temporários da própria coleta.',
    passos: [{ texto: 'Apague só os temporários das coletas anteriores (as planilhas prontas ficam):', cmd: 'uv run lacir_coleta.py --limpar' },
      { texto: 'Ou grave em outro disco (pendrive, HD externo):', cmd: 'uv run lacir_coleta.py --saida CAMINHO' }] ,
    tela: [{ text: 'ERRO: Falta espaço no disco para RDSP2401.dbc: há 312 MB livres e preciso de 1,2 GB (incluindo 200 MB de folga).', kind: 'warn' }, { text: 'Coletas antigas com temporários para apagar: LACIR-coleta-20261120-1015 (840 MB)' }, { text: 'Para apagar só os temporários: uv run lacir_coleta.py --limpar' }] },
  { id: 'where', sistemas: ['todos'], sintoma: 'Onde ficou a planilha? Deu erro e quero mandar para alguém',
    porque: 'O script mostra no início a pasta exata da coleta (em Downloads, na Área de Trabalho ou em ~/LACIR-dados) e, no fim, o caminho completo de cada arquivo.',
    passos: [{ texto: 'Abra dados.xlsx nessa pasta. Se deu erro, a mensagem diz a pasta e grava erro.txt nela com os detalhes técnicos: envie esse arquivo para quem te ajuda.' }] ,
    tela: [{ text: 'Arquivos salvos neste computador:' }, { text: '  …/Downloads/LACIR-coleta-20261126-0930/dados.xlsx  (412 KB)  ← abra este no site Bioestatística LACIR', kind: 'ok' }, { text: 'ERRO: … Detalhes gravados em: …/LACIR-coleta-20261126-0930/erro.txt', kind: 'warn' }] },
  { id: 'dbc', sistemas: ['todos'], sintoma: 'Aviso de "leitor .dbc em Python puro"',
    porque: 'Em processadores sem o leitor compilado, o script usa o descompressor embutido, igual no resultado e mais lento.',
    passos: [{ texto: 'Nada a fazer. Para forçar esse leitor em qualquer computador:', cmd: 'uv run lacir_coleta.py --leitor-dbc python' }] ,
    tela: [{ text: 'Leitor .dbc: descompressor blast em Python puro LACIR 1.1.0 + leitor DBF LACIR 1.1.0', kind: 'warn' }] },
];

export function troubleshootingFor(system: OperatingSystem): TroubleItem[] {
  return TROUBLESHOOTING.filter((t) => t.sistemas.includes(system) || t.sistemas.includes('todos'));
}

/* ───────────── comando completo (um colar só) ───────────── */

/** Sistemas do tutorial: o comando do Windows 10 e do 11 é o mesmo (PowerShell); muda só como abrir. */
export type TutorialSystem = 'mac' | 'win10' | 'win11' | 'linux';
export const commandSystem = (system: TutorialSystem): OperatingSystem => (system === 'win10' || system === 'win11' ? 'windows' : system);

/**
 * Comando completo para colar no terminal: instala o uv se faltar (instalador oficial da Astral), põe o uv no
 * PATH da sessão, cria a pasta, grava o script e roda.
 */
export function fullCommand(os: OperatingSystem, script: string): string {
  if (os === 'windows') {
    return [
      `if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { ${UV_INSTALL.windows}; $env:Path = "$HOME\\.local\\bin;$env:Path" }`,
      pasteBlock('windows', script),
    ].join('\n');
  }
  return [
    'command -v uv >/dev/null 2>&1 || curl -LsSf https://astral.sh/uv/install.sh | sh',
    'export PATH="$HOME/.local/bin:$PATH"',
    pasteBlock(os, script),
  ].join('\n');
}

/** Versão para exibir: o corpo do script fica resumido (a cópia leva tudo). */
export function commandPreview(command: string, keepHead = 6, keepTail = 2): string[] {
  const lines = command.trimEnd().split('\n');
  const start = lines.findIndex((line) => line.startsWith('# /// script'));
  const end = lines.findIndex((line, i) => i > start && (line === 'LACIR_FIM_DO_SCRIPT' || line === "'@"));
  if (start < 0 || end < 0 || end - start <= keepHead + keepTail + 1) return lines;
  const hidden = end - start - keepHead - keepTail;
  return [...lines.slice(0, start + keepHead), `… ${hidden.toLocaleString('pt-BR')} linhas do script (vão inteiras quando você copia) …`, ...lines.slice(end - keepTail)];
}

export interface AiPromptInput {
  os: OperatingSystem;
  command: string;
  /** Versão do pacote lacir-coletor quando o comando é o curto (uvx); sem ela, o comando grava e roda o script. */
  pacote?: string;
  variables: Array<{ coluna: string; rotulo_pt: string; fonte_primaria: string; unidade?: string }>;
  territory: string;
  municipios: number;
  period: string;
  output: string;
  groups?: string;
}

/** Prompt para uma IA com acesso ao terminal (Claude Code, Codex, Cursor…) gerar a planilha com o script. */
export function aiPrompt({ os, command, pacote, variables, territory, municipios, period, output, groups }: AiPromptInput): string {
  const shell = os === 'windows' ? 'PowerShell (Windows)' : os === 'mac' ? 'Terminal (macOS, zsh)' : 'terminal (Linux, bash)';
  return [
    'Você é um assistente com acesso ao meu terminal. Preciso gerar uma planilha de dados públicos de saúde com o Coletor de variáveis do Bioestatística LACIR.',
    '',
    '## O que a planilha deve ter',
    `- Território: ${territory} (${municipios.toLocaleString('pt-BR')} municípios)`,
    `- Período: ${period}`,
    `- Saída: ${output}`,
    ...(groups ? [`- Grupos de comparação: ${groups}`] : []),
    '- Variáveis:',
    // A unidade de medida vai junto (mesma regra da prévia): "°C", "mm", "m", "%"… para a IA não supor a escala.
    ...variables.map((v) => {
      const unidade = unitToShow({ unidade: v.unidade ?? '', rotulo_pt: v.rotulo_pt }, '');
      return `  - ${v.coluna}: ${v.rotulo_pt} (${unidade ? `unidade: ${unidade}; ` : ''}fonte: ${v.fonte_primaria})`;
    }),
    '',
    '## Regras',
    ...(pacote ? [
      `1. Use SOMENTE o comando abaixo: ele roda o pacote ${PACKAGE_NAME} ${pacote} do PyPI (versão fixada) com a receita no fim (o texto que começa com L1). Não escreva outro coletor, não troque a versão e não invente nem complete dados.`,
      '2. Não altere a receita (o texto L1…) sem me perguntar: ela é a seleção feita no site.',
      `3. Rode no ${shell}. O comando instala o uv (gerenciador oficial da Astral) se faltar e roda \`uvx ${PACKAGE_NAME}@${pacote}\`.`,
    ] : [
      '1. Use SOMENTE o script abaixo (Python, um arquivo, dependências fixadas). Não escreva outro coletor, não baixe outro código e não invente nem complete dados.',
      '2. Não altere o bloco CONFIG do script sem me perguntar.',
      `3. Rode no ${shell}. O comando abaixo instala o uv (gerenciador oficial da Astral) se faltar, grava o script em ~/LACIR-coletor e roda \`uv run lacir_coleta.py\`.`,
    ]),
    '4. Se der erro de rede (FTP do DATASUS fora do ar, proxy, firewall), tente de novo depois; o script retoma de onde parou. Não contorne com outras fontes.',
    '5. Ao terminar, me diga: a pasta LACIR-coleta-… criada, o número de linhas e colunas do dados.xlsx, os avisos impressos no fim e o resumo da aba "fluxo" (atrição da extração).',
    '6. Não abra nem copie dados que identifiquem pessoas (o script já não coleta nome, CNS ou endereço).',
    '',
    '## Comando (copie e rode exatamente assim)',
    '```' + (os === 'windows' ? 'powershell' : 'bash'),
    command,
    '```',
  ].join('\n');
}
