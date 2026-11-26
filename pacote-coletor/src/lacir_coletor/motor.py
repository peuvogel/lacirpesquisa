# LACIR · Coletor de variáveis. Rode com: uv run lacir_coleta.py
# /// script
# requires-python = ">=3.10,<3.13"  # @@REQUIRES_PYTHON@@
# dependencies = [
#   "openpyxl==3.1.5",  # @@DEPENDENCIAS@@
# ]
# ///
"""
LACIR · Coletor de variáveis (script gerado pelo site Bioestatística LACIR).

O que este script faz, no SEU computador:
  1. lê a receita do bloco CONFIG abaixo (variáveis, território, período e formato de saída);
  2. baixa os arquivos públicos (FTP do DATASUS, APIs do IBGE, SISAB, NASA etc.) para uma pasta de cache;
  3. filtra, deriva e agrega as variáveis;
  4. grava dados.xlsx (abas dados, metadados, proveniencia, fluxo, contexto e parametros), dados.csv,
     lacir-coleta.json e LEIA-ME.txt na pasta LACIR-coleta-AAAAMMDD-HHMM.

Como rodar:  uv run lacir_coleta.py          (opções: uv run lacir_coleta.py --ajuda)
Se cair no meio, rode de novo: o script retoma de onde parou (arquivos já baixados ficam no cache).

Este arquivo não usa eval, não baixa nem executa outro código e não coleta dados que identifiquem
pessoas (nome, CNS, endereço). N_AIH é número administrativo da AIH, usado só para deduplicar.
"""
from __future__ import annotations

import argparse
import atexit
import contextlib
import csv
import errno
import ftplib
import gzip
import hashlib
import http.client
import io
import json
import math
import os
import platform
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import traceback
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import wait as esperar_futuros
from datetime import date, datetime, timedelta
from itertools import groupby, product
from pathlib import Path

# ════════════════════════════════════════════════════════════════════════════════════════════════
# CONFIG: a receita montada no site. Você pode editar com cuidado (é JSON); o site relê a mesma
# receita na aba "parametros" da planilha e consegue regerar este script.
# ════════════════════════════════════════════════════════════════════════════════════════════════
CONFIG = json.loads(r"""
{"_modelo": "@@CONFIG@@"}
""")

SCRIPT_VERSAO = "1.1.0"
# Rodando pelo pacote lacir-coletor (uvx): o pacote preenche estes dois. PACOTE = "lacir-coletor 1.0.0"; COMANDO_PACOTE =
# o comando que o site deu (uvx … L1…), usado nas mensagens de como rodar de novo. Fora do pacote ficam None.
PACOTE: str | None = None
COMANDO_PACOTE: str | None = None
FORMATO = "lacir-coleta"
FORMATO_VERSAO = 1
USER_AGENT = "LACIR-coletor/1.0 (+Bioestatistica LACIR; coleta local de dados publicos)"

# Colunas das abas de metadados (cópia literal de src/features/variables/collectionSchema.ts).
ABAS_METADADOS = {
    "metadados": ["variavel", "rotulo", "fonte_primaria", "ferramenta_extracao", "sistema", "tabela_codigo_filtro", "periodo", "unidade",
                  "transformacao", "url_caminho", "data_acesso", "versao_competencia", "sha256", "documentacao"],
    "proveniencia": ["url", "arquivo", "fonte", "timestamp", "bytes", "sha256", "linhas_lidas", "status"],
    "fluxo": ["etapa", "n_antes", "excluidos", "motivo", "n_depois", "fonte"],
    "contexto": ["chave", "valor", "valor_json"],
    "parametros": ["parte", "json"],
}

# Aba (e CSV) das variáveis do mundo (país × ano) quando a coleta também tem dados do Brasil (WORLD_SHEET no site).
ABA_MUNDO, CSV_MUNDO = "mundo", "mundo.csv"
# Abas fixas da planilha; as comparações ganham abas próprias com nomes diferentes destes.
ABAS_RESERVADAS = {"dados", ABA_MUNDO, *ABAS_METADADOS}


def nome_aba_comparacao(c: dict, usados: set[str]) -> str:
    """Nome da aba de uma comparação: o nome dado no site, sem os caracteres que o Excel recusa, até 31 caracteres
    e sem repetir outra aba (mesma regra de comparisonSheetNames em comparisons.ts)."""
    base = (c.get("nome") or "").strip() or c["coluna"].removeprefix("grupo_").replace("_", " ")
    base = re.sub(r"\s+", " ", re.sub(r"[\[\]:*?/\\]", " ", base)).strip()[:31].strip() or "comparacao"
    nome, i = base, 2
    while nome.casefold() in usados:
        sufixo = f" ({i})"
        nome, i = base[:31 - len(sufixo)].strip() + sufixo, i + 1
    usados.add(nome.casefold())
    return nome


UF_POR_CODIGO = {"11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA", "16": "AP", "17": "TO", "21": "MA", "22": "PI",
                 "23": "CE", "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE", "29": "BA", "31": "MG", "32": "ES",
                 "33": "RJ", "35": "SP", "41": "PR", "42": "SC", "43": "RS", "50": "MS", "51": "MT", "52": "GO", "53": "DF"}
CODIGO_POR_UF = {uf: cod for cod, uf in UF_POR_CODIGO.items()}
MACRORREGIAO = {**{uf: "Norte" for uf in ("RO", "AC", "AM", "RR", "PA", "AP", "TO")},
                **{uf: "Nordeste" for uf in ("MA", "PI", "CE", "RN", "PB", "PE", "AL", "SE", "BA")},
                **{uf: "Sudeste" for uf in ("MG", "ES", "RJ", "SP")}, **{uf: "Sul" for uf in ("PR", "SC", "RS")},
                **{uf: "Centro-Oeste" for uf in ("MS", "MT", "GO", "DF")}}
NOME_UF = {"RO": "RONDONIA", "AC": "ACRE", "AM": "AMAZONAS", "RR": "RORAIMA", "PA": "PARA", "AP": "AMAPA", "TO": "TOCANTINS",
           "MA": "MARANHAO", "PI": "PIAUI", "CE": "CEARA", "RN": "RIO GRANDE DO NORTE", "PB": "PARAIBA", "PE": "PERNAMBUCO",
           "AL": "ALAGOAS", "SE": "SERGIPE", "BA": "BAHIA", "MG": "MINAS GERAIS", "ES": "ESPIRITO SANTO", "RJ": "RIO DE JANEIRO",
           "SP": "SAO PAULO", "PR": "PARANA", "SC": "SANTA CATARINA", "RS": "RIO GRANDE DO SUL", "MS": "MATO GROSSO DO SUL",
           "MT": "MATO GROSSO", "GO": "GOIAS", "DF": "DISTRITO FEDERAL"}
FTP_HOST = "ftp.datasus.gov.br"
# Página oficial das malhas municipais (códigos e nomes dos municípios usados como chave das linhas).
IBGE_MALHAS = "https://www.ibge.gov.br/geociencias/organizacao-do-territorio/estrutura-territorial/15774-malhas.html"


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Mensagens e progresso
# ════════════════════════════════════════════════════════════════════════════════════════════════
class ErroColeta(Exception):
    """Erro com mensagem em português para o usuário (sem rastro técnico)."""


class ErroRede(ErroColeta):
    """Falha de rede já diagnosticada: a mensagem diz a causa provável e o que fazer."""


class FalhaConexao(OSError):
    """Não foi possível nem abrir a conexão com o servidor (o caso típico de rede que bloqueia a porta)."""


# Pasta da coleta em andamento (para as mensagens de erro dizerem onde estão os arquivos e o erro.txt) e a barra
# de progresso (para parar o pulso da tela antes de escrever a mensagem de erro).
_PASTA_ATUAL: Path | None = None
_BASE_ATUAL: Path | None = None   # onde as pastas LACIR-coleta-* ficam (Downloads, Área de Trabalho ou --saida)
_PROGRESSO_ATUAL = None


def fmt_int(n) -> str:
    return f"{int(n):,}".replace(",", ".")


def fmt_mb(n_bytes: float) -> str:
    return f"{n_bytes / 1_048_576:.1f}".replace(".", ",") + " MB"


def fmt_tamanho(n_bytes: float) -> str:
    """Tamanho legível de arquivo: KB abaixo de 1 MB (planilhas pequenas não aparecem como "0,0 MB")."""
    return fmt_mb(n_bytes) if n_bytes >= 1_048_576 else f"{max(1, round(n_bytes / 1024))} KB"


def fmt_tempo(segundos: float) -> str:
    segundos = max(0, int(segundos))
    if segundos < 60:
        return f"{segundos} s"
    if segundos < 3600:
        return f"{segundos // 60} min {segundos % 60:02d} s"
    return f"{segundos // 3600} h {(segundos % 3600) // 60:02d} min"


# Terminal do macOS/Linux entende cores ANSI; no Windows, só depois de ativar o modo VT (preparar_terminal).
_VT_ATIVO = os.name != "nt" or bool(os.environ.get("WT_SESSION") or os.environ.get("ANSICON") or os.environ.get("TERM_PROGRAM"))


def preparar_terminal() -> None:
    """Prepara o terminal para uma coleta longa e desfaz tudo ao sair.
    - Windows: ativa UTF-8 (CP 65001) e cores (modo VT); desliga a "Edição Rápida" (QuickEdit), que PAUSA o script
      quando alguém clica na janela; e pede ao Windows para não dormir enquanto a coleta roda (SetThreadExecutionState).
    - macOS: `caffeinate -i -w <pid>` impede o repouso por inatividade enquanto este processo existir.
    Tudo é opcional: se a API não existir (IDE, terminal antigo), segue sem o ajuste."""
    global _VT_ATIVO
    restaurar: list = []
    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes
            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            k32.GetStdHandle.argtypes, k32.GetStdHandle.restype = [wintypes.DWORD], wintypes.HANDLE
            k32.GetConsoleMode.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
            k32.SetConsoleMode.argtypes = [wintypes.HANDLE, wintypes.DWORD]
            k32.SetThreadExecutionState.argtypes, k32.SetThreadExecutionState.restype = [wintypes.DWORD], wintypes.DWORD
            cp_original = k32.GetConsoleOutputCP()
            if cp_original and cp_original != 65001 and k32.SetConsoleOutputCP(65001):
                restaurar.append(lambda cp=cp_original: k32.SetConsoleOutputCP(cp))
            saida, entrada = k32.GetStdHandle(-11 & 0xFFFFFFFF), k32.GetStdHandle(-10 & 0xFFFFFFFF)
            modo = wintypes.DWORD()
            if k32.GetConsoleMode(saida, ctypes.byref(modo)):
                original_out = modo.value
                if k32.SetConsoleMode(saida, original_out | 0x0004):  # ENABLE_VIRTUAL_TERMINAL_PROCESSING
                    _VT_ATIVO = True
                    restaurar.append(lambda: k32.SetConsoleMode(saida, original_out))
            if k32.GetConsoleMode(entrada, ctypes.byref(modo)) and modo.value & 0x0040:  # ENABLE_QUICK_EDIT_MODE
                original_in = modo.value
                if k32.SetConsoleMode(entrada, (original_in & ~0x0040) | 0x0080):  # mantém ENABLE_EXTENDED_FLAGS
                    restaurar.append(lambda: k32.SetConsoleMode(entrada, original_in))
            if k32.SetThreadExecutionState(0x80000000 | 0x00000001):  # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
                restaurar.append(lambda: k32.SetThreadExecutionState(0x80000000))
        except Exception:  # noqa: BLE001 (sem console do Windows, ex.: saída redirecionada)
            pass
    for fluxo in (sys.stdout, sys.stderr):
        try:
            if os.name == "nt":
                fluxo.reconfigure(encoding="utf-8", errors="replace")
            else:
                fluxo.reconfigure(errors="replace")
        except (AttributeError, OSError, LookupError):
            with contextlib.suppress(AttributeError, OSError):
                fluxo.reconfigure(errors="replace")
    if sys.platform == "darwin" and shutil.which("caffeinate"):
        try:
            proc = subprocess.Popen(["caffeinate", "-i", "-w", str(os.getpid())], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            restaurar.append(proc.terminate)
        except OSError:
            pass

    def desfazer() -> None:
        for f in reversed(restaurar):
            with contextlib.suppress(Exception):
                f()
    atexit.register(desfazer)


def _suporta(texto: str, fluxo) -> bool:
    try:
        texto.encode(getattr(fluxo, "encoding", None) or "ascii")
        return True
    except (UnicodeEncodeError, LookupError):
        return False


def desenhar_barra(fracao: float, largura: int = 24, unicode: bool = True) -> str:
    """Barra de texto com 1/8 de célula de resolução: ████▋░░░ (ou ####--- em terminal sem Unicode). Num terminal
    com cor, `barra_colorida` troca os caracteres pelo estilo ━━━╸── em degradê verde, com a mesma largura."""
    fracao = min(1.0, max(0.0, fracao))
    if not unicode:
        cheio = int(round(fracao * largura))
        return "#" * cheio + "-" * (largura - cheio)
    oitavos = int(round(fracao * largura * 8))
    cheio, resto = divmod(oitavos, 8)
    return "█" * cheio + (_OITAVOS[resto] if resto else "") + "░" * (largura - cheio - (1 if resto else 0))


_OITAVOS = " ▏▎▍▌▋▊▉"
# Degradê da barra: verde escuro → verde claro (256 cores; com cor de 24 bits, interpola esmeralda 600 → 300).
_VERDES_256 = (28, 34, 35, 41, 42, 48, 84, 120)
_ESMERALDA = ((5, 150, 105), (110, 231, 183))
_TRILHO_256 = 237  # parte vazia da barra: cinza escuro discreto


def _cor_24bits() -> bool:
    return os.environ.get("COLORTERM", "").lower() in ("truecolor", "24bit") or bool(os.environ.get("WT_SESSION"))


def barra_colorida(barra: str, finas: bool = True, cor24: bool = False) -> str:
    """Pinta a barra plana de `desenhar_barra`: o preenchido em degradê verde (a cor acompanha a posição, então a
    ponta fica mais clara à medida que avança), a ponta parcial como ╸ e o trilho vazio em cinza escuro."""
    n = len(barra)
    if not n:
        return barra
    partes = []
    for i, ch in enumerate(barra):
        vazio = ch in "░-"
        if vazio:
            partes.append(f"\x1b[38;5;{_TRILHO_256}m" + ("━" if finas else ch))
            continue
        t = i / max(1, n - 1)
        if cor24:
            (r0, g0, b0), (r1, g1, b1) = _ESMERALDA
            partes.append(f"\x1b[38;2;{round(r0 + (r1 - r0) * t)};{round(g0 + (g1 - g0) * t)};{round(b0 + (b1 - b0) * t)}m")
        else:
            partes.append(f"\x1b[38;5;{_VERDES_256[min(len(_VERDES_256) - 1, int(t * len(_VERDES_256)))]}m")
        if ch in _OITAVOS[1:]:
            partes.append("╸" if finas else ch)
        else:
            partes.append("━" if finas and ch == "█" else ch)
    return "".join(partes) + "\x1b[0m"


# Como parar: no Mac o atalho é control+C (⌘C só copia). Aparece fixo embaixo do progresso e no início da coleta.
TECLA_PARAR = "control+C" if platform.system() == "Darwin" else "Ctrl+C"
DICA_PARAR = f"{TECLA_PARAR} para parar ou cancelar (dá para retomar depois)"


class Progresso:
    """Tela limpa num terminal de verdade (Terminal do macOS, PowerShell, Terminal do Windows): três linhas que se
    redesenham no lugar, sem texto rolando.

        ━━━━━━━━━━━━━━━━━╸━━━━━━━━━━━  52%  Etapa 1 de 3: SIH/SUS · 674 de 1.296 arquivos · restante ~12 min · 8 min
        ⠹ ↓ 674/1296 RDSP2203.dbc  45%  1,4 MB de 3,1 MB  2,3 MB/s
        Ctrl+C para parar ou cancelar (dá para retomar depois)

    A 1ª é o progresso geral da coleta; a 2ª, o que está acontecendo agora (conectando, baixando, lendo, avisos de
    nova tentativa); a 3ª, fixa, diz como parar (o Ctrl+C abre o menu: retomar, deixar para depois ou cancelar e apagar). Com a saída redirecionada para um arquivo (sem terminal), vira um registro em linhas comuns:
    etapas, arquivos e marcos de 25/50/75%."""

    INTERVALO = 0.08  # s entre redesenhos (~12 fps)
    _SPINNER_UNI = ("⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏")
    _SPINNER_ASC = ("|", "/", "-", "\\")

    def __init__(self, total_etapas: int, fluxo=None):
        self.total = max(1, total_etapas)
        self.atual = 0
        self.inicio = time.time()
        self.out = fluxo or sys.stdout
        self.tty = bool(getattr(self.out, "isatty", lambda: False)()) and os.environ.get("TERM") != "dumb"
        self.unicode = _suporta("█▌░↓≡…⠋", self.out)
        self.vt = self.tty and _VT_ATIVO                  # dá para subir o cursor: duas linhas fixas
        self.cor = self.vt and not os.environ.get("NO_COLOR")
        self.finas = self.unicode and _suporta("━╸✓", self.out)  # barra no estilo ━━━╸── (console antigo: blocos)
        self.cor24 = self.cor and _cor_24bits()
        self._lock = threading.RLock()
        self._linhas_vivas = 0   # quantas linhas da área viva estão desenhadas (0 a 3)
        self._viva_len = 0       # largura da linha única (terminal sem cursor)
        self._ultimo = 0.0
        self._quadro = 0
        self._marcos: dict[str, int] = {}
        self._lote: tuple[int, int, float] | None = None
        self._titulo = ""
        self._atividade: tuple[str, str] = ("", "")   # (ícone, texto) da 2ª linha
        self._frac_atividade: float | None = None
        self.posicao = ""   # "3/36": arquivo atual dentro do lote
        self.baixado = 0    # bytes baixados nesta execução
        # Conexões e downloads em andamento (podem estar em outras threads, baixando o próximo arquivo do lote).
        self._conexoes: dict[str, list] = {}   # nome → [servidor, início, etapa, último aviso impresso (s), da thread principal?]
        self._downloads: dict[str, list] = {}  # nome → [feito, total, início, já tinha, hora do último byte, da thread principal?]
        self._esperando: str | None = None     # arquivo que a tela está esperando (o resto aparece só como resumo)
        self._pulso: threading.Thread | None = None
        self._parar = threading.Event()

    def _spin(self) -> str:
        frames = self._SPINNER_UNI if self.unicode else self._SPINNER_ASC
        ch = frames[self._quadro % len(frames)]
        self._quadro += 1
        return ch

    # ── lotes de arquivos ──
    def iniciar_lote(self, total: int) -> None:
        with self._lock:
            self._lote = (0, max(1, total), time.time())

    def avancar_lote(self, feitos: int) -> None:
        with self._lock:
            if self._lote is not None:
                _, total, ini = self._lote
                self._lote = (feitos, total, ini)

    def encerrar_lote(self) -> None:
        with self._lock:
            self._lote = None
            self.posicao = ""

    # ── linhas fixas: só no registro sem terminal, ou para o resumo final ──
    def _linha(self, texto: str) -> None:
        with self._lock:
            self._apagar_viva()
            print(texto, file=self.out, flush=True)

    def etapa(self, titulo: str) -> None:
        with self._lock:
            self.atual += 1
            self._titulo = titulo
            self._frac_atividade = None
            self._atividade = ("", "")
        if self.tty:
            self._garantir_pulso()
            self._desenhar(forcar=True)
            return
        decorrido = time.time() - self.inicio
        self._linha(f"\n[{self.atual}/{self.total}] {titulo}" + (f"  ·  {fmt_tempo(decorrido)} decorridos" if decorrido >= 1 else ""))

    def info(self, texto: str) -> None:
        if self.tty:
            self._mostrar("·", texto, None, forcar=True)
        else:
            self._linha(f"    {texto}")

    def aviso(self, texto: str) -> None:
        if self.tty:
            self._mostrar("!", texto, None, forcar=True)
        else:
            self._linha(f"    ! {texto}")

    def arquivo(self, i: int, n: int, nome: str, tamanho: int | None, status: str, inicio_lote: float) -> None:
        """Arquivo do lote concluído: avança a barra geral; no terminal, aparece só de passagem na 2ª linha."""
        decorrido = time.time() - inicio_lote
        restante = (decorrido / i) * (n - i) if i else 0
        tam = f" · {fmt_tamanho(tamanho)}" if tamanho else ""
        with self._lock:
            if i >= n:
                self.posicao = ""
                self._lote = None
            else:
                self.avancar_lote(i)
            self._frac_atividade = None
        if self.tty:
            self._mostrar("✓" if self.finas else "+", f"{nome}{tam} · {status}", None, forcar=True)
            return
        fim = f" · restante ~{fmt_tempo(restante)}" if i < n else " · lote concluído"
        self._linha(f"    {i}/{n} {nome}{tam} · {status}{fim}")

    # ── área viva: 2 linhas redesenhadas no lugar ──
    def _colorir(self, barra: str) -> str:
        if not self.cor:
            return barra
        return barra_colorida(barra, self.finas, self.cor24)

    def _mostrar(self, icone: str, texto: str, fracao: float | None, forcar: bool = False) -> None:
        """Atualiza a 2ª linha (o que está acontecendo agora) e, com `fracao`, o avanço dentro da etapa."""
        if not self.tty:
            return
        with self._lock:
            self._atividade = (icone, texto)
            self._frac_atividade = fracao
        self._desenhar(forcar)

    def _viva(self, prefixo: str, fracao: float | None, sufixo: str, forcar: bool = False) -> None:
        """Compatibilidade: o ícone é o 1º caractere visível do prefixo; o resto vira o texto da 2ª linha."""
        limpo = prefixo.strip()
        icone, _, resto = limpo.partition(" ")
        self._mostrar(icone, f"{resto} {sufixo}".strip(), fracao, forcar)

    def _fracao_etapa(self) -> float:
        if self._lote is not None:
            feitos, total, _ = self._lote
            return min(1.0, (feitos + min(1.0, max(0.0, self._frac_atividade or 0.0))) / total)
        return min(1.0, max(0.0, self._frac_atividade or 0.0))

    def _textos(self, largura: int) -> tuple[str, str, str, str]:
        """(linha 1 sem cor, barra, percentual, linha 2 sem cor)."""
        geral = min(1.0, (max(0, self.atual - 1) + self._fracao_etapa()) / self.total) if self.atual else 0.0
        barra = desenhar_barra(geral, 28 if largura >= 110 else 18 if largura >= 70 else 10, self.unicode)
        pct = f"{geral * 100:3.0f}%"
        extras = []
        if self._lote is not None:
            feitos, total, ini = self._lote
            extras.append(f"{fmt_int(feitos)} de {fmt_int(total)} arquivos")
            if feitos:
                extras.append(f"restante ~{fmt_tempo((time.time() - ini) / feitos * (total - feitos))}")
        extras.append(fmt_tempo(time.time() - self.inicio))
        inicio = f"  {barra} {pct}  "
        cauda = " · " + " · ".join(extras)
        if self.atual:
            rotulo = f"Etapa {self.atual} de {self.total}: "
            # Falta espaço: encurta o título da etapa, nunca a contagem de arquivos nem o tempo restante.
            cabe = largura - len(inicio) - len(rotulo) - len(cauda)
            titulo = self._titulo if len(self._titulo) <= cabe else self._cortar(self._titulo, max(4, cabe), self.unicode)
            linha1 = inicio + rotulo + titulo + cauda
        else:
            linha1 = inicio + "Preparando…" + cauda
        icone, texto = self._atividade
        linha2 = f"    {self._spin()} {(icone + ' ') if icone else ''}{texto or 'trabalhando…'}"
        return linha1, barra, pct, linha2

    @staticmethod
    def _cortar(texto: str, largura: int, unicode: bool) -> str:
        if len(texto) <= largura:
            return texto
        reticencias = "…" if unicode else "..."
        return texto[: largura - len(reticencias)] + reticencias

    def _desenhar(self, forcar: bool = False) -> None:
        if not self.tty:
            return
        agora = time.time()
        with self._lock:
            if not forcar and agora - self._ultimo < self.INTERVALO:
                return
            self._ultimo = agora
            largura = max(40, shutil.get_terminal_size((100, 20)).columns) - 1  # nunca quebra a linha
            linha1, barra, pct, linha2 = self._textos(largura)
            linha1, linha2 = self._cortar(linha1, largura, self.unicode), self._cortar(linha2, largura, self.unicode)
            if not self.vt:  # console sem cursor: tudo numa linha só, redesenhada com \r
                unica = self._cortar(f"{linha1.strip()}  |  {linha2.strip()}", largura, self.unicode)
                self.out.write("\r" + unica + " " * max(0, self._viva_len - len(unica)))
                self._viva_len = len(unica)
                self._linhas_vivas = 1
                self.out.flush()
                return
            if self.cor:
                inicio = f"  {barra} {pct}"
                if linha1.startswith(inicio):
                    linha1 = f"  {self._colorir(barra)} \x1b[1;38;5;120m{pct}\x1b[0m\x1b[1m{linha1[len(inicio):]}\x1b[0m"
                icone = self._atividade[0]
                tinta = "\x1b[33m" if icone == "!" else "\x1b[2m"
                linha2 = f"    \x1b[38;5;42m{linha2[4:5]}\x1b[0m{tinta}{linha2[5:]}\x1b[0m"
            linha3 = self._cortar(f"    {DICA_PARAR}", largura, self.unicode)
            if self.cor:
                linha3 = f"\x1b[2m{linha3}\x1b[0m"
            subir = "\x1b[1A" * (self._linhas_vivas - 1) if self._linhas_vivas >= 2 else ""
            self.out.write(f"{subir}\r\x1b[2K{linha1}\n\x1b[2K{linha2}\n\x1b[2K{linha3}")
            self.out.flush()
            self._linhas_vivas = 3

    def _apagar_viva(self) -> None:
        if not self.tty or not self._linhas_vivas:
            return
        if self._linhas_vivas >= 2:
            self.out.write("\r\x1b[2K" + "\x1b[1A\r\x1b[2K" * (self._linhas_vivas - 1))
        else:
            self.out.write("\r" + " " * self._viva_len + "\r")
            self._viva_len = 0
        self.out.flush()
        self._linhas_vivas = 0

    def limpar(self) -> None:
        with self._lock:
            self._apagar_viva()

    def _marco(self, chave: str, fracao: float, texto: str) -> None:
        nivel = int(fracao * 4)
        if 0 < nivel < 4 and self._marcos.get(chave, 0) < nivel:
            self._marcos[chave] = nivel
            self._linha(f"    {texto}")

    def _pos(self) -> str:
        return f"{self.posicao} " if self.posicao else ""

    # ── conexões: a 2ª linha continua viva (segundos contando) enquanto o servidor não responde ──
    def esperar(self, nome: str | None) -> str | None:
        """Marca o arquivo que a tela acompanha (o que o lote está esperando); devolve o anterior."""
        with self._lock:
            anterior, self._esperando = self._esperando, nome
            return anterior

    def _visivel(self, nome: str) -> bool:
        return nome == self._esperando or (self._esperando is None and threading.current_thread() is threading.main_thread())

    def conectando(self, nome: str, servidor: str = "", etapa: str = "", reiniciar: bool = False) -> None:
        """Começo (ou nova etapa) de uma conexão. A linha aparece na hora e um pulso a redesenha com os segundos
        passando, para a tela nunca ficar parada sem explicação. `reiniciar`: nova tentativa, os segundos recomeçam."""
        with self._lock:
            c = self._conexoes.get(nome)
            if c is None or reiniciar:
                self._conexoes[nome] = [servidor, time.time(), etapa, 0, threading.current_thread() is threading.main_thread()]
            else:
                c[0], c[2] = servidor or c[0], etapa or c[2]
            visivel = self._visivel(nome)
        self._garantir_pulso()
        if visivel:
            self._desenhar_conexao(nome)

    def fim_download(self, nome: str) -> None:
        with self._lock:
            self._conexoes.pop(nome, None)
            self._downloads.pop(nome, None)

    def somar_baixado(self, n: int) -> None:
        with self._lock:
            self.baixado += n

    def _desenhar_conexao(self, nome: str) -> None:
        with self._lock:
            c = self._conexoes.get(nome)
            if not c:
                return
            servidor, inicio, etapa = c[0], c[1], c[2]
            seg = int(time.time() - inicio)
            onde = f"{servidor}, " if servidor else ""
            texto = f"{self._pos()}{nome}  " + (etapa or "conectando…") + (f" ({onde}{seg} s)" if seg else (f" ({servidor})" if servidor else ""))
            if seg >= 10:
                texto += " · o servidor está demorando para responder"
            self._mostrar("", texto, None, forcar=True)

    def _garantir_pulso(self) -> None:
        with self._lock:
            if self._pulso is None or not self._pulso.is_alive():
                self._parar.clear()
                self._pulso = threading.Thread(target=self._pulsar, name="lacir-pulso", daemon=True)
                self._pulso.start()

    def _pulsar(self) -> None:
        """4 vezes por segundo: o spinner gira e o tempo anda mesmo quando nada muda; conexão parada ganha os segundos
        na tela; download sem bytes há 5 s diz que parou. Sem terminal, escreve uma linha aos 15 s e depois a cada 30 s."""
        while not self._parar.wait(0.25):
            with self._lock:
                alvo = self._esperando
                if alvo is None:  # sem espera explícita: só o que a thread principal está baixando (nunca o "próximo")
                    alvo = next((n for n, c in self._conexoes.items() if c[4]), None) or next((n for n, d in self._downloads.items() if d[5]), None)
                agora = time.time()
                if alvo is not None and alvo in self._conexoes:
                    c = self._conexoes[alvo]
                    if self.tty:
                        self._desenhar_conexao(alvo)
                    else:
                        seg = int(agora - c[1])
                        if seg >= 15 and seg - c[3] >= (15 if not c[3] else 30):
                            c[3] = seg
                            self._linha(f"    … {alvo}: {c[2] or 'conectando'} {c[0]} há {seg} s")
                    continue
                if not self.tty:
                    continue
                if alvo is not None and alvo in self._downloads:
                    feito, total, inicio, ja, ultimo, _ = self._downloads[alvo]
                    parado = int(agora - ultimo)
                    if parado >= 5:
                        texto = f"{self._pos()}{alvo}  {fmt_tamanho(feito)}" + (f" de {fmt_tamanho(total)}" if total else "") + f" · sem receber dados há {parado} s (aguardando o servidor)"
                        self._mostrar("↓" if self.unicode else "v", texto, feito / total if total else None, forcar=True)
                        continue
                if self.atual and self._linhas_vivas:
                    self._desenhar(forcar=True)  # só o spinner e o relógio

    def encerrar(self) -> None:
        self._parar.set()
        self.limpar()

    def _fundo(self) -> str:
        """Resumo do que está baixando em segundo plano (o próximo arquivo do lote) para a linha de leitura."""
        outros = [n for n in list(self._downloads) + list(self._conexoes) if n != self._esperando]
        if not outros:
            return ""
        nome = outros[0]
        d = self._downloads.get(nome)
        if d and d[1]:
            return f" · ↓ próximo {d[0] / d[1] * 100:.0f}%" if self.unicode else f" · baixando o próximo {d[0] / d[1] * 100:.0f}%"
        return " · conectando para o próximo"

    def baixando(self, nome: str, feito: int, total: int | None, inicio: float, ja: int = 0) -> None:
        """Download: %, tamanho, velocidade e tempo restante na 2ª linha (ja = bytes que já estavam no .part)."""
        with self._lock:
            self._conexoes.pop(nome, None)
            d = self._downloads.get(nome)
            if d is None or d[0] != feito:
                self._downloads[nome] = [feito, total, inicio, ja, time.time(), threading.current_thread() is threading.main_thread()]
            if not self._visivel(nome):
                return
        vel = (feito - ja) / max(1e-6, time.time() - inicio)
        seta = "↓" if self.unicode else "v"
        if total:
            fracao = min(1.0, feito / total)
            resto = (total - feito) / vel if vel > 0 else 0
            sufixo = f"{fracao * 100:3.0f}%  {fmt_tamanho(feito)} de {fmt_tamanho(total)}  {fmt_mb(vel)}/s  ~{fmt_tempo(resto)}"
        else:
            fracao, sufixo = None, f"{fmt_tamanho(feito)}  {fmt_mb(vel)}/s"
        self._mostrar(seta, f"{self._pos()}{nome}  {sufixo}", fracao, forcar=bool(total) and feito >= total)
        if not self.tty and total and total >= 5 * 1_048_576:
            self._marco(f"d:{nome}", fracao, f"{nome}: {fracao * 100:.0f}% ({fmt_mb(feito)} de {fmt_mb(total)})")

    def lendo(self, nome: str, feitos: int, total: int, mantidos: int) -> None:
        """Leitura do arquivo: registros lidos de N e quantos ficaram depois dos filtros."""
        fracao = feitos / total if total else None
        pct = f"{fracao * 100:3.0f}%  " if fracao is not None else ""
        self._mostrar("≡" if self.unicode else ">", f"{self._pos()}{nome}  lendo {pct}{fmt_int(feitos)} de {fmt_int(total)} registros · {fmt_int(mantidos)} mantidos{self._fundo()}",
                      fracao, forcar=feitos >= total)

    def descomprimindo(self, nome: str, feito: int, total: int) -> None:
        if total > 0:
            fracao: float | None = feito / total
            texto = f"descomprimindo {fracao * 100:3.0f}% (leitor em Python puro, mais lento)"
            forcar = feito >= total
        else:
            fracao, texto, forcar = None, "descomprimindo .dbc…", True
        self._mostrar("", f"{self._pos()}{nome}  {texto}{self._fundo()}", fracao, forcar=forcar)

    def contagem(self, rotulo: str, feitos: int, total: int, inicio: float, unidade: str) -> None:
        """Consultas em lote (ex.: NASA POWER, IBGE, SISAB, escrita da planilha): N de M e tempo restante."""
        resto = (time.time() - inicio) / feitos * (total - feitos) if feitos else 0
        fracao = feitos / total if total else 1
        self._mostrar("", f"{rotulo}  {fracao * 100:3.0f}%  {fmt_int(feitos)} de {fmt_int(total)} {unidade} · restante ~{fmt_tempo(resto)}",
                      fracao, forcar=feitos >= total or feitos <= 1)
        if not self.tty and total >= 20:
            self._marco(f"c:{rotulo}", fracao, f"{rotulo}: {fmt_int(feitos)} de {fmt_int(total)} {unidade}")


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Pasta de saída: Downloads → Área de Trabalho/Mesa → ~/LACIR-dados
# ════════════════════════════════════════════════════════════════════════════════════════════════
def _pasta_conhecida_windows(nome: str) -> Path | None:
    """Pasta real do Windows (Known Folder), inclusive quando redirecionada para o OneDrive."""
    guids = {"Downloads": "{374DE290-123F-4565-9164-39C4925E467B}", "Desktop": "{B4BFCC3A-DB2C-424C-B029-7FE99A87C641}"}
    try:
        import ctypes
        from ctypes import wintypes

        class GUID(ctypes.Structure):
            _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD), ("Data3", wintypes.WORD), ("Data4", wintypes.BYTE * 8)]

        guid = GUID()
        ctypes.windll.ole32.CLSIDFromString(ctypes.c_wchar_p(guids[nome]), ctypes.byref(guid))
        caminho = ctypes.c_wchar_p()
        if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(caminho)) != 0:
            return None
        valor = caminho.value
        ctypes.windll.ole32.CoTaskMemFree(caminho)
        return Path(valor) if valor else None
    except Exception:  # noqa: BLE001 (fora do Windows ou API indisponível)
        return None


def _xdg_user_dir(nome: str, home: Path) -> Path | None:
    """Linux: `xdg-user-dir DOWNLOAD` (ou o arquivo ~/.config/user-dirs.dirs), que respeita nomes localizados."""
    try:
        saida = subprocess.run(["xdg-user-dir", nome], capture_output=True, text=True, timeout=5)
        caminho = saida.stdout.strip()
        if saida.returncode == 0 and caminho and Path(caminho) != home:
            return Path(caminho)
    except (OSError, subprocess.SubprocessError):
        pass
    arquivo = home / ".config" / "user-dirs.dirs"
    if arquivo.is_file():
        for linha in arquivo.read_text(encoding="utf-8", errors="replace").splitlines():
            m = re.match(rf'XDG_{nome}_DIR="(.+)"', linha.strip())
            if m:
                return Path(m.group(1).replace("$HOME", str(home)))
    return None


def pode_gravar(pasta: Path) -> bool:
    """Testa de verdade: cria e apaga um arquivo (permissão, disco somente leitura, antivírus)."""
    try:
        if not pasta.is_dir():
            return False
        teste = pasta / f".lacir-teste-{os.getpid()}"
        teste.write_bytes(b"ok")
        teste.unlink()
        return True
    except OSError:
        return False


def candidatas_pasta_base(home: Path | None = None, sistema: str | None = None) -> list[Path]:
    """Ordem de preferência: Downloads real do sistema → Área de Trabalho/Mesa (inclui OneDrive) → ~/LACIR-dados."""
    home = home or Path.home()
    sistema = sistema or platform.system()
    downloads: list[Path] = []
    desktops: list[Path] = []
    if sistema == "Windows":
        for nome, destino in (("Downloads", downloads), ("Desktop", desktops)):
            p = _pasta_conhecida_windows(nome)
            if p:
                destino.append(p)
    elif sistema == "Linux":
        for nome, destino in (("DOWNLOAD", downloads), ("DESKTOP", desktops)):
            p = _xdg_user_dir(nome, home)
            if p:
                destino.append(p)
    downloads += [home / "Downloads", home / "Transferências", home / "Descargas"]
    desktops += [home / "Desktop", home / "Área de Trabalho", home / "Area de Trabalho", home / "Mesa",
                 home / "OneDrive" / "Desktop", home / "OneDrive" / "Área de Trabalho", home / "OneDrive" / "Mesa"]
    vistos, ordem = set(), []
    for p in downloads + desktops:
        chave = str(p).lower()
        if chave not in vistos:
            vistos.add(chave)
            ordem.append(p)
    return ordem


def escolher_pasta_base(home: Path | None = None, sistema: str | None = None, preferida: str | None = None) -> Path:
    """Devolve a primeira pasta gravável; se nenhuma servir, cria ~/LACIR-dados."""
    home = home or Path.home()
    if preferida:
        alvo = Path(preferida).expanduser()
        alvo.mkdir(parents=True, exist_ok=True)
        if not pode_gravar(alvo):
            raise ErroColeta(f"Não consigo gravar em {alvo}. Escolha outra pasta com --saida.")
        return alvo
    for pasta in candidatas_pasta_base(home, sistema):
        if pode_gravar(pasta):
            return pasta
    alvo = home / "LACIR-dados"
    try:
        alvo.mkdir(parents=True, exist_ok=True)
    except OSError as erro:
        raise ErroColeta(f"Não encontrei pasta gravável (Downloads, Área de Trabalho) e não consegui criar {alvo}: {erro}") from erro
    if not pode_gravar(alvo):
        raise ErroColeta(f"Criei {alvo}, mas não consigo gravar nela. Verifique permissões ou antivírus.")
    return alvo


def dica_permissao(sistema: str | None = None) -> str:
    """Como liberar a gravação em Downloads/Área de Trabalho, por sistema."""
    sistema = sistema or platform.system()
    if sistema == "Darwin":
        return ("No macOS, o Terminal só grava em Downloads, Documentos e Mesa depois de autorizado: Ajustes do Sistema › "
                "Privacidade e Segurança › Arquivos e Pastas › Terminal › ative a pasta (ou dê Acesso Total ao Disco ao Terminal); "
                "depois feche e abra o Terminal.")
    if sistema == "Windows":
        return ("No Windows, o 'Acesso controlado a pastas' (proteção contra ransomware) ou o antivírus bloqueia gravações em "
                "Documentos/Área de Trabalho: Segurança do Windows › Proteção contra vírus e ameaças › Gerenciar proteção contra "
                "ransomware › permita o python.exe indicado na notificação de bloqueio.")
    return "Confira as permissões da pasta (ls -ld) e se o disco não está montado como somente leitura."


def dica_pasta_bloqueada(base: Path, sistema: str | None = None, home: Path | None = None) -> str:
    """Se a pasta preferida (Downloads) existe mas recusou a gravação, explica onde os arquivos foram parar e como liberar."""
    primeira = next((c for c in candidatas_pasta_base(home, sistema) if c.is_dir()), None)
    if primeira is None or base == primeira:
        return ""
    return f"Não consegui gravar em {primeira}; usei {base}. {dica_permissao(sistema)}"


def _mb_em_pasta(pasta: Path) -> float:
    total = 0
    if not pasta.is_dir():
        return 0.0
    for raiz, _, arquivos in os.walk(pasta):
        for nome in arquivos:
            with contextlib.suppress(OSError):
                total += (Path(raiz) / nome).stat().st_size
    return total / 1_048_576


def _fmt_espaco_mb(mb: float) -> str:
    texto = f"{mb:,.0f}".replace(",", ".") + " MB"
    if mb >= 1024:
        texto += f" (~{mb / 1024:,.1f}".replace(",", "X").replace(".", ",").replace("X", ".") + " GB)"
    return texto


class ErroEspaco(ErroColeta):
    """Falta de espaço percebida antes de gravar: a mensagem diz quanto há, quanto falta e o que dá para apagar."""


def comando_do_script(argumentos: str = "", arquivo: str | None = None) -> str:
    """O comando para rodar este script de novo (com aspas se o nome tiver espaço, ex.: "lacir_coleta (1).py")."""
    if COMANDO_PACOTE and arquivo is None:
        return COMANDO_PACOTE + (f" {argumentos}" if argumentos else "")
    nome = arquivo or (Path(sys.argv[0]).name if sys.argv and sys.argv[0].endswith(".py") else "lacir_coleta.py")
    if " " in nome or "(" in nome:
        nome = f'"{nome}"'
    return f"uv run {nome}" + (f" {argumentos}" if argumentos else "")


def _base_da_coleta(pasta: Path) -> Path:
    for ancestral in [pasta, *pasta.parents]:
        if ancestral.name.startswith("LACIR-coleta-"):
            return ancestral.parent
    return pasta


def coletas_anteriores(base: Path, exceto: Path | None = None) -> list[dict]:
    """Pastas LACIR-coleta-* em `base`, com o status e o espaço de arquivos temporários (cache/ e downloads pela metade)."""
    out = []
    for pasta in sorted(base.glob("LACIR-coleta-*")):
        if not pasta.is_dir() or (exceto is not None and pasta.resolve() == exceto.resolve()):
            continue
        status = "?"
        with contextlib.suppress(OSError, ValueError):
            status = json.loads((pasta / "estado.json").read_text(encoding="utf-8")).get("status", "?")
        out.append({"pasta": pasta, "status": {"concluida": "concluída", "em_andamento": "inacabada"}.get(status, status),
                    "temporarios_mb": _mb_em_pasta(pasta / "cache"), "total_mb": _mb_em_pasta(pasta),
                    "tem_dados": any(pasta.glob("dados*"))})
    return out


def sugestoes_de_espaco(base: Path, exceto: Path | None = None) -> str:
    linhas = []
    antigas = [c for c in coletas_anteriores(base, exceto) if c["temporarios_mb"] >= 1]
    if antigas:
        total = sum(c["temporarios_mb"] for c in antigas)
        linhas.append(f"Coletas anteriores em {base} guardam {_fmt_espaco_mb(total)} de arquivos temporários que podem ser apagados:")
        for c in sorted(antigas, key=lambda c: -c["temporarios_mb"])[:8]:
            linhas.append(f"  {c['pasta']}  ({_fmt_espaco_mb(c['temporarios_mb'])} temporários, coleta {c['status']})")
        linhas.append(f"Para apagar só esses temporários (as planilhas prontas ficam): {comando_do_script('--limpar')}")
    linhas.append(f"Ou grave em outro disco (pendrive, HD externo): {comando_do_script('--saida CAMINHO_DA_PASTA')}")
    return "\n".join(linhas)


def exigir_espaco(pasta: Path, necessario_bytes: int, para: str, folga_mb: float = 150) -> None:
    """Confere o espaço ANTES de gravar um arquivo grande, para o erro sair claro em vez de 'disco cheio' no meio."""
    livre = shutil.disk_usage(pasta).free
    precisa = necessario_bytes + folga_mb * 1_048_576
    if livre < precisa:
        raise ErroEspaco(f"Falta espaço no disco para {para}: há {_fmt_espaco_mb(livre / 1_048_576)} livres e preciso de "
                         f"{_fmt_espaco_mb(precisa / 1_048_576)} (incluindo {folga_mb:.0f} MB de folga). Pasta: {pasta}\n"
                         + sugestoes_de_espaco(_base_da_coleta(pasta), _PASTA_ATUAL))


def limpar_coletas(base: Path, exceto: Path | None = None, saida=None) -> float:
    """--limpar: apaga cache/ (temporários) das coletas anteriores; pasta que nunca gerou planilha some inteira."""
    saida = saida or sys.stdout
    liberado = 0.0
    for c in coletas_anteriores(base, exceto):
        if (c["pasta"] / "cache").exists():
            shutil.rmtree(c["pasta"] / "cache", ignore_errors=True)
            liberado += c["temporarios_mb"]
        if not c["tem_dados"]:
            shutil.rmtree(c["pasta"], ignore_errors=True)
            print(f"  apagada (nunca gerou planilha): {c['pasta']}", file=saida)
        elif c["temporarios_mb"] >= 0.1:
            print(f"  temporários apagados ({_fmt_espaco_mb(c['temporarios_mb'])}): {c['pasta']}", file=saida)
    return liberado


def verificar_espaco(pasta: Path, necessario_mb: float, manter_dbc: bool = False) -> float:
    """Aborta com mensagem clara se faltar espaço. Sem --manter-dbc, cada .dbc é apagado logo após o filtro, então o
    pico real em disco é 1 arquivo descomprimido + JSONs filtrados + planilhas finais (muito menor que o total baixado)."""
    existente = next((a for a in [pasta, *pasta.parents] if a.exists()), Path.home())  # a pasta pode ainda não existir
    livre_mb = shutil.disk_usage(existente).free / 1_048_576
    ja_cache = _mb_em_pasta(pasta / "cache")
    if manter_dbc:
        exigido = aviso = max(250.0, necessario_mb * 1.5 + 200.0 - ja_cache)
    else:
        # Sem --manter-dbc, o pico é 1 a 3 .dbc + 1 .dbf temporário (até ~400 MB) + os registros filtrados (pequenos
        # com recorte de doença). Abaixo do mínimo não começa; entre o mínimo e o pico estimado, começa avisando e
        # confere o espaço exato antes de cada arquivo (exigir_espaco).
        exigido = max(250.0, 400.0 + necessario_mb * 0.01 - ja_cache)
        aviso = max(exigido, min(necessario_mb * 1.5, 600.0 + necessario_mb * 0.04) + 150.0 - ja_cache)
    if livre_mb < exigido:
        raise ErroEspaco(f"Espaço insuficiente no disco de {pasta}: {_fmt_espaco_mb(livre_mb)} livres, a coleta precisa de pelo menos "
                         f"{_fmt_espaco_mb(exigido)} (arquivos temporários + planilhas).\n" + sugestoes_de_espaco(pasta.parent, pasta))
    if livre_mb < aviso:
        print(f"! Pouco espaço livre ({_fmt_espaco_mb(livre_mb)}): esta coleta pode chegar a usar {_fmt_espaco_mb(aviso)} no pico. "
              "Antes de cada arquivo confiro o espaço e, se faltar, paro com um aviso claro (nada se perde).", flush=True)
    return livre_mb


def tamanho_dbf_do_dbc(caminho: Path) -> int:
    """Tamanho exato do .dbf que sai do .dbc: o cabeçalho DBF fica descomprimido no início do .dbc."""
    try:
        with open(caminho, "rb") as f:
            cab = f.read(12)
    except OSError:
        return 0
    if len(cab) < 12:
        return 0
    n, tam_cab, tam_reg = int.from_bytes(cab[4:8], "little"), int.from_bytes(cab[8:10], "little"), int.from_bytes(cab[10:12], "little")
    return tam_cab + n * tam_reg + 1 if 0 < tam_reg < 100_000 and n < 500_000_000 else 0


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Download robusto: cache com SHA-256, retomada (.part), retentativas com espera crescente
# ════════════════════════════════════════════════════════════════════════════════════════════════
def sha256_arquivo(caminho: Path) -> str:
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


class Rede:
    """Baixa arquivos e consultas com limite de conexões por servidor (respeita IBGE, NASA etc.)."""

    LIMITES = {"power.larc.nasa.gov": 3, "apisidra.ibge.gov.br": 2, "servicodados.ibge.gov.br": 2,
               "api.opentopodata.org": 1, FTP_HOST: 2}

    def __init__(self, cache: Path, progresso: Progresso):
        self.cache = cache
        self.progresso = progresso
        self.manifesto_path = cache / "manifesto.json"
        self.manifesto = json.loads(self.manifesto_path.read_text(encoding="utf-8")) if self.manifesto_path.exists() else {}
        self.proveniencia: list[dict] = []
        self._semaforos: dict[str, threading.Semaphore] = {}
        self._lock = threading.Lock()
        self._ssl = ssl.create_default_context()
        self._verificados: set[str] = set()   # baixados e conferidos nesta execução (não recalcula o SHA-256)
        self.cancelar = threading.Event()     # interrompe downloads em segundo plano quando a coleta para com erro
        self._bloqueio_conferido = False
        self._bloqueio: ErroRede | None = None  # rede que bloqueia FTP, já diagnosticada: vale para todos os downloads

    def _semaforo(self, host: str) -> threading.Semaphore:
        with self._lock:
            if host not in self._semaforos:
                self._semaforos[host] = threading.Semaphore(self.LIMITES.get(host, 2))
            return self._semaforos[host]

    def _salvar_manifesto(self) -> None:
        with self._lock:
            tmp = self.manifesto_path.with_name(f"manifesto.{threading.get_ident()}.tmp")
            tmp.write_text(json.dumps(self.manifesto, ensure_ascii=False, indent=1), encoding="utf-8")
            os.replace(tmp, self.manifesto_path)

    def registrar(self, url: str, arquivo: str, fonte: str, caminho: Path | None, status: str, linhas: int = 0,
                  conteudo: bytes | None = None, tamanho_conhecido: int | None = None, sha_conhecido: str | None = None) -> dict:
        if caminho is not None and caminho.exists():
            tamanho = caminho.stat().st_size
            sha = sha_conhecido or self.manifesto.get(caminho.relative_to(self.cache).as_posix(), {}).get("sha256") or sha256_arquivo(caminho)
        elif tamanho_conhecido is not None or sha_conhecido:
            tamanho, sha = int(tamanho_conhecido or 0), sha_conhecido or ""
        elif conteudo is not None:
            tamanho, sha = len(conteudo), hashlib.sha256(conteudo).hexdigest()
        else:
            tamanho, sha = 0, ""
        item = {"url": url, "arquivo": arquivo, "fonte": fonte, "timestamp": datetime.now().astimezone().isoformat(timespec="seconds"),
                "bytes": tamanho, "sha256": sha, "linhas_lidas": linhas, "status": status}
        with self._lock:
            self.proveniencia.append(item)
        return item

    def baixar(self, url: str, relativo: str, fonte: str, tentativas: int = 4, binario: bool = True) -> Path:
        """Baixa `url` para cache/<relativo>. Reaproveita o cache se o SHA-256 conferir; retoma .part. Pode rodar em
        outra thread (o lote baixa o próximo arquivo enquanto lê o atual)."""
        destino = self.cache / relativo
        destino.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            registro = self.manifesto.get(relativo)
            ja_conferido = relativo in self._verificados
        if destino.exists() and registro and registro.get("sha256"):
            if destino.stat().st_size == registro.get("bytes") and (ja_conferido or sha256_arquivo(destino) == registro["sha256"]):
                return destino
        parcial = destino.with_name(destino.name + ".part")
        host = urllib.parse.urlparse(url).hostname or ""
        nome = Path(relativo).name
        principal = threading.current_thread() is threading.main_thread()
        anterior = self.progresso.esperar(nome) if principal else None
        ultimo_erro: Exception | None = None
        falhas_de_conexao = 0
        try:
            for tentativa in range(1, tentativas + 1):
                if self.cancelar.is_set():
                    raise ErroColeta("download cancelado")
                if self._bloqueio is not None and url.startswith("ftp://"):
                    raise self._bloqueio
                try:
                    with self._semaforo(host):
                        if url.startswith("ftp://"):
                            self._baixar_ftp(url, parcial)
                        else:
                            self._baixar_http(url, parcial)
                    if binario:
                        with open(parcial, "rb") as f:
                            inicio = f.read(512).lstrip().lower()
                        if inicio.startswith(b"<!doctype html") or inicio.startswith(b"<html"):
                            parcial.unlink(missing_ok=True)
                            raise ErroColeta(f"O servidor devolveu uma página HTML em vez do arquivo ({url}).")
                    os.replace(parcial, destino)
                    sha = sha256_arquivo(destino)
                    with self._lock:
                        self.manifesto[relativo] = {"url": url, "bytes": destino.stat().st_size, "sha256": sha,
                                                    "baixado_em": datetime.now().astimezone().isoformat(timespec="seconds")}
                        self._verificados.add(relativo)
                    self._salvar_manifesto()
                    return destino
                except (FileNotFoundError, ErroRede, ErroEspaco):
                    raise
                except (OSError, urllib.error.URLError, http.client.HTTPException, ftplib.Error, socket.timeout, ErroColeta) as erro:
                    ultimo_erro = erro
                    if self.cancelar.is_set():
                        raise ErroColeta("download cancelado") from erro
                    if isinstance(erro, PermissionError) or getattr(erro, "errno", None) == errno.ENOSPC:
                        raise
                    if isinstance(erro, urllib.error.HTTPError) and erro.code in (400, 404, 410):
                        raise FileNotFoundError(url) from erro
                    if isinstance(erro, ftplib.error_perm) and str(erro).startswith("550"):
                        raise FileNotFoundError(url) from erro
                    if isinstance(erro, FalhaConexao):
                        falhas_de_conexao += 1
                        # Duas vezes sem conseguir nem conectar: confere se a rede (ex.: trocou para a UFBA-VISITANTE) bloqueia FTP.
                        if falhas_de_conexao >= 2 and url.startswith("ftp://"):
                            self._conferir_bloqueio_ftp()
                    if tentativa == tentativas:
                        break
                    espera = min(30, 3 * 2 ** (tentativa - 1))
                    if isinstance(erro, ftplib.error_temp):
                        espera = max(espera, 15)  # 421: servidor cheio; dá um tempo antes de insistir
                    if self.progresso._visivel(nome):  # os downloads à frente tentam de novo em silêncio
                        self.progresso.aviso(f"{nome}: {descrever_erro(erro)} (tentativa {tentativa} de {tentativas}). Tento de novo em {espera} s.")
                    if self.cancelar.wait(espera):
                        raise ErroColeta("download cancelado") from erro
            raise ErroColeta(_mensagem_rede(url, ultimo_erro))
        finally:
            self.progresso.fim_download(nome)
            if principal:
                self.progresso.esperar(anterior)
                self.progresso.limpar()

    def _conferir_bloqueio_ftp(self) -> None:
        """Teste rápido no meio da coleta (ex.: o computador mudou para a UFBA-VISITANTE): se nenhum servidor FTP
        responde mas a web sim, a rede bloqueia FTP. O diagnóstico é guardado e vale para todos os downloads."""
        with self._lock:
            ja_feito = self._bloqueio_conferido
            self._bloqueio_conferido = True
        if not ja_feito:
            with ThreadPoolExecutor(max_workers=4) as pool:
                ftp = list(pool.map(lambda h: testar_porta(h, 21), (FTP_HOST, *CONTROLES_FTP)))
                web = testar_porta(CONTROLE_WEB, 443)
            if all(ftp) and not web:
                self._bloqueio = ErroRede(mensagem_ftp_bloqueado(identificar_rede()))
        if self._bloqueio is not None:
            raise self._bloqueio

    def _baixar_http(self, url: str, parcial: Path) -> None:
        """GET em blocos de 256 KB, retomando o .part (Range) e alimentando a barra de download."""
        ja = parcial.stat().st_size if parcial.exists() else 0
        nome = parcial.name.removesuffix(".part")
        servidor = urllib.parse.urlparse(url).hostname or ""
        self.progresso.conectando(nome, servidor, reiniciar=True)
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **({"Range": f"bytes={ja}-"} if ja else {})})
        try:
            resp = urllib.request.urlopen(req, timeout=LEITURA_S, context=self._ssl)
        except urllib.error.HTTPError as erro:
            if erro.code == 416 and ja:
                if erro.headers and erro.headers.get("Content-Range") == f"bytes */{ja}":
                    return  # o servidor confirmou que o .part já tem o arquivo inteiro
                parcial.unlink(missing_ok=True)
            raise
        except urllib.error.URLError as erro:
            if isinstance(erro.reason, (socket.timeout, TimeoutError, ConnectionRefusedError, socket.gaierror)):
                raise FalhaConexao(errno.ETIMEDOUT, _sem_conexao(servidor, erro.reason)) from erro
            raise
        with resp:
            tamanho = resp.headers.get("Content-Length")
            if resp.status == 206:
                intervalo = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+|\*)", resp.headers.get("Content-Range", ""))
                if not intervalo or int(intervalo[1]) != ja:
                    parcial.unlink(missing_ok=True)
                    raise ErroColeta(f"O servidor não retomou {nome} no ponto esperado.")
                total = int(intervalo[3]) if intervalo[3] != "*" else int(intervalo[2]) + 1
            else:
                ja = 0  # servidor ignorou o Range: recomeça
                total = int(tamanho) if tamanho and tamanho.isdigit() else None
            if total:
                exigir_espaco(parcial.parent, total - ja, f"baixar {nome} ({fmt_mb(total - ja)})")
            feito, inicio = ja, time.time()
            with open(parcial, "ab" if ja else "wb") as f:
                while True:
                    if self.cancelar.is_set():
                        raise ErroColeta("download cancelado")
                    bloco = resp.read(1 << 18)
                    if not bloco:
                        break
                    f.write(bloco)
                    feito += len(bloco)
                    self.progresso.somar_baixado(len(bloco))
                    self.progresso.baixando(nome, feito, total, inicio, ja)
            if total is not None and feito != total:
                if feito > total:
                    parcial.unlink(missing_ok=True)
                raise ErroColeta(f"Download incompleto de {nome}: {fmt_mb(feito)} de {fmt_mb(total)}.")

    def _baixar_ftp(self, url: str, parcial: Path) -> None:
        """RETR binário com retomada (REST) e barra de download (tamanho pelo SIZE do servidor). Cada etapa aparece
        na tela (conectando, entrando, abrindo o canal de dados), com os segundos passando."""
        alvo = urllib.parse.urlparse(url)
        ja = parcial.stat().st_size if parcial.exists() else 0
        pasta, nome = alvo.path.rsplit("/", 1)
        self.progresso.conectando(nome, alvo.hostname or "", "conectando…", reiniciar=True)
        ftp = ftplib.FTP(timeout=CONECTAR_S, encoding="latin-1")
        try:
            try:
                ftp.connect(alvo.hostname)
            except (socket.timeout, TimeoutError, ConnectionRefusedError, socket.gaierror) as erro:
                raise FalhaConexao(errno.ETIMEDOUT, _sem_conexao(alvo.hostname or "", erro)) from erro
            # Conectou: daqui em diante, espera até LEITURA_S por resposta (inclusive para abrir o canal de dados).
            ftp.timeout = LEITURA_S
            if ftp.sock is not None:
                ftp.sock.settimeout(LEITURA_S)
            self.progresso.conectando(nome, alvo.hostname or "", "entrando no servidor…")
            ftp.login()
            ftp.set_pasv(True)
            ftp.cwd(pasta)
            ftp.voidcmd("TYPE I")
            total = ftp.size(nome)
            if total is not None and parcial.exists() and ja == total:
                return
            if total is not None and ja > total:
                ja = 0
            if total:
                exigir_espaco(parcial.parent, total - ja, f"baixar {nome} ({fmt_mb(total - ja)})")
            self.progresso.conectando(nome, alvo.hostname or "", "abrindo o canal de dados…")
            feito, inicio = [ja], time.time()
            with open(parcial, "ab" if ja else "wb") as f:
                def gravar(bloco: bytes) -> None:
                    if self.cancelar.is_set():
                        raise ErroColeta("download cancelado")
                    f.write(bloco)
                    feito[0] += len(bloco)
                    self.progresso.somar_baixado(len(bloco))
                    self.progresso.baixando(nome, feito[0], total, inicio, ja)
                try:
                    ftp.retrbinary(f"RETR {nome}", gravar, blocksize=1 << 16, rest=ja or None)
                except (socket.timeout, TimeoutError, ConnectionRefusedError) as erro:
                    if feito[0] == ja:  # nem um byte: o canal de dados (porta alta, modo passivo) não abriu
                        raise FalhaConexao(errno.ETIMEDOUT, f"{alvo.hostname} aceitou a conexão, mas o canal de dados do FTP não abriu "
                                                            "(a rede pode estar bloqueando o FTP passivo)") from erro
                    raise
            if total is not None and feito[0] != total:
                if feito[0] > total:
                    parcial.unlink(missing_ok=True)
                raise ErroColeta(f"Download incompleto de {nome}: {fmt_mb(feito[0])} de {fmt_mb(total)}.")
        finally:
            with contextlib.suppress(OSError, EOFError, ftplib.Error):
                ftp.close()

    def listar_ftp(self, pasta: str) -> list[str]:
        for tentativa in range(1, 4):
            try:
                with self._semaforo(FTP_HOST), ftplib.FTP(FTP_HOST, timeout=CONECTAR_S, encoding="latin-1") as ftp:
                    ftp.sock.settimeout(LEITURA_S)
                    ftp.login()
                    ftp.cwd(pasta)
                    return ftp.nlst()
            except (OSError, ftplib.Error) as erro:
                if tentativa == 3:
                    raise ErroColeta(_mensagem_rede(f"ftp://{FTP_HOST}{pasta}", erro)) from erro
                time.sleep(2 ** tentativa)
        return []

    def get_texto(self, url: str, fonte: str, tentativas: int = 5, cache_rel: str | None = None, cabecalhos: dict | None = None) -> str:
        """GET de API com cache em disco (cache_rel) e retentativas."""
        if cache_rel:
            alvo = self.cache / cache_rel
            if alvo.exists() and alvo.stat().st_size > 0:
                return alvo.read_text(encoding="utf-8")
        host = urllib.parse.urlparse(url).hostname or ""
        ultimo: Exception | None = None
        for tentativa in range(1, tentativas + 1):
            try:
                with self._semaforo(host):
                    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/plain, */*", **(cabecalhos or {})})
                    with urllib.request.urlopen(req, timeout=LEITURA_S, context=self._ssl) as resp:
                        bruto = resp.read()
                texto = bruto.decode("utf-8", errors="replace")
                if cache_rel:
                    alvo = self.cache / cache_rel
                    alvo.parent.mkdir(parents=True, exist_ok=True)
                    alvo.write_text(texto, encoding="utf-8")
                return texto
            except (OSError, urllib.error.URLError, socket.timeout) as erro:
                ultimo = erro
                if isinstance(erro, PermissionError) or getattr(erro, "errno", None) == errno.ENOSPC:
                    raise
                if isinstance(erro, urllib.error.HTTPError) and erro.code in (400, 404):
                    raise FileNotFoundError(url) from erro
                if tentativa == tentativas:
                    break
                espera = min(60, 2 ** tentativa)
                if isinstance(erro, urllib.error.HTTPError) and erro.code == 429:
                    espera = min(120, 10 * tentativa)
                time.sleep(espera)
        raise ErroColeta(_mensagem_rede(url, ultimo))


def _erro_certificado(erro: Exception | None) -> bool:
    causa = getattr(erro, "reason", erro)
    return isinstance(causa, ssl.SSLCertVerificationError) or "CERTIFICATE_VERIFY_FAILED" in str(erro)


def _mensagem_rede(url: str, erro: Exception | None) -> str:
    host = urllib.parse.urlparse(url).hostname or url
    if _erro_certificado(erro):
        return (f"Não consegui uma conexão segura com {host}: o certificado não foi aceito ({erro}). Causas comuns: data e hora do "
                "computador erradas, ou rede de faculdade/hospital que inspeciona conexões HTTPS (proxy ou antivírus). Confira o relógio, "
                "teste em outra rede (ex.: roteador do celular) ou peça ao TI o certificado raiz da instituição e rode com a variável "
                "SSL_CERT_FILE apontando para ele.")
    dica = ("O FTP do DATASUS costuma ficar fora do ar ou lento; tente mais tarde. Se o erro for de conexão, rode com "
            "--testar-rede para saber se esta rede bloqueia FTP (porta 21), como a UFBA-VISITANTE." if host == FTP_HOST else
            "Verifique a internet, proxy ou firewall da instituição e tente de novo; o script retoma do ponto em que parou.")
    return f"Não consegui acessar {host} ({ROTULO_SERVIDOR.get(host, 'servidor de dados')}) depois de várias tentativas: {descrever_erro(erro)}. {dica}"


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Diagnóstico de rede: antes de baixar, testa se esta rede deixa o computador falar com cada servidor.
# Redes de faculdade, hospital e empresa (ex.: UFBA-VISITANTE) costumam liberar só a web (HTTPS) e bloquear FTP
# (porta 21), que é o único jeito de baixar SIH, SIM, SINASC, SINAN e CNES do DATASUS. Sem este teste, o script
# ficaria minutos em "conectando…" sem explicar nada.
# ════════════════════════════════════════════════════════════════════════════════════════════════
CONECTAR_S = 20       # s para abrir a conexão; servidor que não atende nisso está fora do ar ou bloqueado
LEITURA_S = 60        # s sem receber nenhum dado no meio da conversa com o servidor
TESTE_REDE_S = 7      # s por servidor no teste inicial
CONTROLES_FTP = ("ftp.gnu.org", "ftp.debian.org")   # outros FTPs públicos: separam "a rede bloqueia FTP" de "o DATASUS caiu"
CONTROLE_WEB = "www.gov.br"
CONECTORES_FTP = {"sih", "sim", "sinasc", "sinan", "painel", "cnes", "cnes_huf"}
ROTULO_SERVIDOR = {
    FTP_HOST: "DATASUS por FTP (SIH, SIM, SINASC, SINAN, CNES, Painel Oncologia)",
    "apisidra.ibge.gov.br": "IBGE (SIDRA)", "servicodados.ibge.gov.br": "IBGE (serviço de dados)",
    "power.larc.nasa.gov": "NASA POWER (clima)", "cdn.who.int": "OMS (Mortality Database)", "ghoapi.azureedge.net": "OMS (GHO)",
    "extranet.who.int": "OMS (tuberculose)", "api.worldbank.org": "Banco Mundial", "hdr.undp.org": "PNUD (IDH)",
    "relatorioaps-prd.saude.gov.br": "SISAB (atenção primária)", "dadosabertos.anm.gov.br": "ANM (mineração)",
    "dataserver-coids.inpe.br": "INPE (queimadas)", "zenodo.org": "Zenodo (PM2,5)", "svs.aids.gov.br": "Vigitel",
    "api.open-meteo.com": "Open-Meteo (altitude)", "api.opentopodata.org": "OpenTopoData (altitude)", "www.ibasecretariat.org": "IBAS (amianto)",
}
_REDES_DE_PROVEDOR = ("rnp.br",)  # backbone acadêmico: não diz de que instituição é a rede


def descrever_erro(erro: BaseException | None) -> str:
    """Erro de rede ou de arquivo em português claro (sem o nome técnico da exceção quando dá para evitar)."""
    if erro is None:
        return "erro desconhecido"
    if isinstance(erro, FalhaConexao):
        return erro.strerror or "não consegui abrir a conexão"
    if isinstance(erro, urllib.error.HTTPError):
        return f"o servidor respondeu com o erro HTTP {erro.code} ({erro.reason})"
    if isinstance(erro, urllib.error.URLError) and isinstance(erro.reason, BaseException):
        return descrever_erro(erro.reason)
    if isinstance(erro, socket.gaierror):
        return "não encontrei o endereço do servidor (DNS): a internet caiu ou a rede bloqueia esse site"
    if isinstance(erro, (socket.timeout, TimeoutError)):
        return "o servidor parou de responder (tempo de espera esgotado)"
    if isinstance(erro, ConnectionRefusedError):
        return "o servidor recusou a conexão"
    if isinstance(erro, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, http.client.RemoteDisconnected, http.client.IncompleteRead)):
        return "a conexão caiu no meio do caminho"
    if isinstance(erro, ftplib.error_temp):
        return f"o servidor do DATASUS está ocupado ou limitando conexões ({str(erro)[:90]})"
    if isinstance(erro, ftplib.Error):
        return f"o servidor FTP respondeu: {str(erro)[:120]}"
    if isinstance(erro, ssl.SSLError):
        return f"falha na conexão segura (SSL): {erro}"
    if isinstance(erro, ErroColeta):
        return str(erro)
    if isinstance(erro, OSError) and erro.strerror:
        return erro.strerror
    return f"{type(erro).__name__}: {erro}"


def _sem_conexao(host: str, erro: BaseException) -> str:
    if isinstance(erro, socket.gaierror):
        return f"não encontrei o endereço de {host} (DNS)"
    if isinstance(erro, ConnectionRefusedError):
        return f"{host} recusou a conexão"
    return f"{host} não respondeu em {CONECTAR_S} s"


def testar_porta(host: str, porta: int, timeout: float = TESTE_REDE_S) -> str:
    """'' se a conexão abriu; senão a causa em português."""
    try:
        with socket.create_connection((host, porta), timeout=timeout):
            return ""
    except socket.gaierror:
        return "endereço não encontrado (DNS)"
    except (socket.timeout, TimeoutError):
        return f"sem resposta em {timeout:.0f} s"
    except ConnectionRefusedError:
        return "conexão recusada"
    except OSError as erro:
        return descrever_erro(erro)


def _rodar(cmd: list[str], timeout: float = 5) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, errors="replace")
        return r.stdout if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def nome_wifi(sistema: str | None = None) -> str:
    """Nome da rede Wi-Fi, quando o sistema deixa ler (o macOS 15+ esconde sem permissão de localização)."""
    sistema = sistema or platform.system()
    if sistema == "Darwin":
        for interface in ("en0", "en1"):
            m = re.search(r"^\s*SSID\s*:\s*(.+?)\s*$", _rodar(["ipconfig", "getsummary", interface]), re.M)
            if m and "redacted" not in m.group(1).lower():
                return m.group(1)
    elif sistema == "Windows":
        m = re.search(r"^\s*SSID\s*:\s*(.+?)\s*$", _rodar(["netsh", "wlan", "show", "interfaces"]), re.M)
        if m:
            return m.group(1)
    else:
        nome = _rodar(["iwgetid", "-r"]).strip()
        if nome:
            return nome
        for linha in _rodar(["nmcli", "-t", "-f", "active,ssid", "dev", "wifi"]).splitlines():
            if linha.startswith(("yes:", "sim:")):
                return linha.split(":", 1)[1]
    return ""


def servidores_dns(sistema: str | None = None) -> list[str]:
    sistema = sistema or platform.system()
    if sistema == "Darwin":
        texto, padrao = _rodar(["scutil", "--dns"]), r"nameserver\[\d+\]\s*:\s*(\d+\.\d+\.\d+\.\d+)"
    elif sistema == "Windows":
        texto = _rodar(["powershell", "-NoProfile", "-Command", "(Get-DnsClientServerAddress -AddressFamily IPv4).ServerAddresses"], 10)
        padrao = r"^\s*(\d+\.\d+\.\d+\.\d+)\s*$"
    else:
        texto, padrao = _rodar(["resolvectl", "dns"]), r"(\d+\.\d+\.\d+\.\d+)"
        if not texto:
            with contextlib.suppress(OSError):
                texto = Path("/etc/resolv.conf").read_text(encoding="utf-8", errors="replace")
    ips: list[str] = []
    for ip in re.findall(padrao, texto, re.M):
        if ip not in ips and not ip.startswith(("127.", "0.")):
            ips.append(ip)
    return ips[:4]


def _nome_reverso(ip: str, timeout: float = 3) -> str:
    achado = [""]

    def consultar() -> None:
        with contextlib.suppress(OSError):
            achado[0] = socket.gethostbyaddr(ip)[0].lower()
    t = threading.Thread(target=consultar, daemon=True)
    t.start()
    t.join(timeout)
    return achado[0]


def identificar_rede() -> dict:
    """Nome do Wi-Fi (se o sistema deixar ler) e a instituição dona da rede, pelo nome dos servidores de DNS dela
    (ex.: 200-128-56-33.rev4.ufba.br → ufba.br). Nada sai do computador além das consultas de DNS da própria rede."""
    dns = [n for n in (_nome_reverso(ip) for ip in servidores_dns()) if n]
    dominio = ""
    for nome in dns:
        partes = nome.split(".")
        if len(partes) >= 3 and partes[-1] == "br" and partes[-2] in ("edu", "gov", "org", "com", "net", "mil"):
            candidato = ".".join(partes[-3:])
        elif len(partes) >= 2:
            candidato = ".".join(partes[-2:])
        else:
            continue
        if candidato not in _REDES_DE_PROVEDOR:
            dominio = candidato
            break
    return {"wifi": nome_wifi(), "dns": dns, "dominio": dominio}


def descrever_rede(rede: dict) -> str:
    """Frase sobre a rede em que o computador está (o caso UFBA-VISITANTE tem aviso próprio)."""
    wifi, dominio, dns = rede.get("wifi", ""), rede.get("dominio", ""), rede.get("dns") or []
    visitante = any(p in wifi.upper() for p in ("VISITANTE", "GUEST", "CONVIDADO", "VISITOR"))
    ufba = "UFBA" in wifi.upper() or dominio == "ufba.br"
    if ufba:
        qual = f'Você está na rede Wi-Fi "{wifi}", da UFBA.' if wifi else (
            f"Você está na rede da UFBA (o servidor de nomes dela é {dns[0]}), provavelmente a UFBA-VISITANTE.")
        return qual + " A UFBA-VISITANTE libera só a navegação na web e bloqueia FTP."
    if wifi and visitante:
        return f'Você está na rede Wi-Fi "{wifi}". Redes de visitante costumam liberar só a navegação na web.'
    if wifi:
        return f'Rede Wi-Fi: "{wifi}"' + (f" ({dominio})." if dominio else ".")
    if dominio:
        return f"A rede pertence a {dominio} (pelo servidor de nomes {dns[0]})."
    return ""


def mensagem_ftp_bloqueado(rede: dict) -> str:
    sobre = descrever_rede(rede)
    return ("ESTA REDE BLOQUEIA O DATASUS. O computador navega na web normalmente, mas a rede bloqueia FTP (porta 21), "
            f"e o DATASUS só entrega os arquivos do SIH, SIM, SINASC, SINAN e CNES por FTP ({FTP_HOST}). Testei também "
            f"outros servidores FTP ({', '.join(CONTROLES_FTP)}) e nenhum respondeu: o problema é a rede, não o DATASUS nem o script."
            + (f"\n{sobre}" if sobre else "")
            + "\nO que fazer: conecte o computador a outra rede (roteador do celular/4G ou a internet de casa) e rode o mesmo comando. "
              "Nada se perde: a coleta continua de onde parou. Se precisar usar esta rede, peça ao setor de TI para liberar FTP "
              f"(porta 21 e portas passivas) para {FTP_HOST}.")


def hosts_da_coleta(cfg: dict) -> dict[str, int]:
    """Servidores que esta coleta vai usar (host → porta)."""
    hosts: dict[str, int] = {}
    nacionais = [v for v in cfg["variaveis"] if v.get("fonte") != "internacional"]
    for v in cfg["variaveis"]:
        conector = v["coleta"]["conector"]
        if conector in CONECTORES_FTP or v.get("acesso") == "ftp":
            hosts[FTP_HOST] = 21
            continue
        endpoint = str(v.get("endpoint") or "")
        if endpoint.startswith(("http://", "https://")):
            alvo = urllib.parse.urlparse(endpoint)
            if alvo.hostname:
                hosts[alvo.hostname] = alvo.port or (443 if alvo.scheme == "https" else 80)
    if any(v.get("agregacao") == "media-ponderada-pop" for v in nacionais) or any(v["id"] in ("deriv_taxa", "ibge_populacao") for v in nacionais):
        hosts.setdefault("apisidra.ibge.gov.br", 443)
    return hosts


def diagnosticar_rede(cfg: dict, saida=None, so_relatorio: bool = False) -> dict[str, str]:
    """Testa, em paralelo e em poucos segundos, cada servidor da coleta. Se o DATASUS não responde, descobre por quê
    (rede bloqueia FTP, DATASUS fora do ar ou sem internet) e para com a explicação, em vez de ficar tentando."""
    saida = saida or sys.stdout
    hosts = hosts_da_coleta(cfg)
    if not hosts:
        return {}
    ok, falha = ("✓", "✗") if _suporta("✓✗", saida) else ("ok", "FALHOU")
    print(f"Testando a conexão com {len(hosts)} servidor{'es' if len(hosts) > 1 else ''} desta coleta…", file=saida, flush=True)
    with ThreadPoolExecutor(max_workers=8) as pool:
        resultado = dict(zip(hosts, pool.map(lambda h: testar_porta(h, hosts[h]), hosts)))
    for host, erro in resultado.items():
        print(f"  {falha if erro else ok} {ROTULO_SERVIDOR.get(host, host)} ({host}{':' + str(hosts[host]) if hosts[host] not in (80, 443) else ''})"
              + (f": {erro}" if erro else ""), file=saida, flush=True)
    falhas = {h: e for h, e in resultado.items() if e}
    if not falhas:
        return resultado
    with ThreadPoolExecutor(max_workers=3) as pool:
        web = pool.submit(testar_porta, CONTROLE_WEB, 443)
        outros_ftp = list(pool.map(lambda h: testar_porta(h, 21), CONTROLES_FTP)) if FTP_HOST in falhas else []
        web = web.result()
    if web and len(falhas) == len(resultado):
        msg = ("SEM INTERNET (ou a rede bloqueia tudo): nenhum servidor respondeu, nem o site do governo (www.gov.br). "
               "Confira o Wi-Fi ou o cabo e se a rede pede login numa página (rede de visitante, hotel); depois rode o mesmo comando.")
        if so_relatorio:
            print(msg, file=saida)
            return resultado
        raise ErroRede(msg)
    if FTP_HOST in falhas:
        if all(outros_ftp):
            msg = mensagem_ftp_bloqueado(identificar_rede())
        elif not testar_porta(FTP_HOST, 21, 15):
            msg = ""  # respondeu na segunda tentativa, com mais paciência: só estava lento
        else:
            msg = (f"O FTP do DATASUS ({FTP_HOST}) não respondeu, mas outros servidores FTP responderam nesta rede: o problema está "
                   "no DATASUS, que costuma ficar fora do ar ou sobrecarregado. Tente de novo mais tarde (o mesmo comando continua "
                   "de onde parou).")
        if msg:
            if so_relatorio:
                print(msg, file=saida)
                return resultado
            raise ErroRede(msg)
    for host in falhas:
        if host != FTP_HOST:
            print(f"  ! {ROTULO_SERVIDOR.get(host, host)} não respondeu agora; vou tentar de novo quando chegar a vez dele.", file=saida, flush=True)
    return resultado


# ════════════════════════════════════════════════════════════════════════════════════════════════
# >>> bloco:dbc
# Arquivos .dbc do DATASUS = cabeçalho DBF + corpo comprimido no formato PKWare DCL ("implode").
# Leitor principal: datasus-dbc (Rust). Alternativa embutida: descompressor "blast" em Python puro
# (tradução do blast.c de Mark Adler, domínio público zlib), usada se o pacote não estiver disponível.
# ════════════════════════════════════════════════════════════════════════════════════════════════
class _Huffman:
    __slots__ = ("count", "symbol")

    def __init__(self, rep: bytes):
        lengths: list[int] = []
        for byte in rep:
            lengths.extend([byte & 15] * ((byte >> 4) + 1))
        self.count = [0] * 14
        for length in lengths:
            self.count[length] += 1
        offs = [0] * 14
        for length in range(1, 13):
            offs[length + 1] = offs[length] + self.count[length]
        self.symbol = [0] * len(lengths)
        for sym, length in enumerate(lengths):
            if length:
                self.symbol[offs[length]] = sym
                offs[length] += 1


_LITLEN = bytes([11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8, 9, 7, 6, 7, 8, 7, 6, 55, 8, 23, 24, 12, 11, 7, 9, 11,
                 12, 6, 7, 22, 5, 7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11, 8, 11, 9, 12, 8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6,
                 21, 6, 10, 53, 8, 7, 24, 10, 27, 44, 253, 253, 253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45, 44, 173])
_LENLEN = bytes([2, 35, 36, 53, 38, 23])
_DISTLEN = bytes([2, 20, 53, 230, 247, 151, 248])
_BASE = (3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264)
_EXTRA = (0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8)


def blast_descomprimir(dados: bytes, saida, ao_avancar=None) -> int:
    """Descomprime PKWare DCL (implode) em Python puro, gravando em `saida` (arquivo binário). Devolve bytes gravados.
    `ao_avancar(lidos, total)` recebe o avanço sobre os bytes comprimidos (a cada ~1 MB gravado)."""
    litcode, lencode, distcode = _Huffman(_LITLEN), _Huffman(_LENLEN), _Huffman(_DISTLEN)
    pos, bitbuf, bitcnt = 0, 0, 0
    n = len(dados)

    def bits(need: int) -> int:
        nonlocal pos, bitbuf, bitcnt
        val = bitbuf
        while bitcnt < need:
            if pos >= n:
                raise ErroColeta("Arquivo .dbc truncado (fim inesperado dos dados comprimidos).")
            val |= dados[pos] << bitcnt
            pos += 1
            bitcnt += 8
        bitbuf = val >> need
        bitcnt -= need
        return val & ((1 << need) - 1)

    def decode(h: _Huffman) -> int:
        code = first = index = 0
        count_ = h.count
        for length in range(1, 14):
            code |= bits(1) ^ 1
            count = count_[length]
            if code < first + count:
                return h.symbol[index + code - first]
            index += count
            first += count
            first <<= 1
            code <<= 1
        raise ErroColeta("Código Huffman inválido no .dbc.")

    lit = bits(8)
    dict_bits = bits(8)
    if lit > 1 or not 4 <= dict_bits <= 6:
        raise ErroColeta("Cabeçalho PKWare DCL inválido no .dbc.")
    janela = bytearray()
    gravado = 0
    while True:
        if bits(1):
            sym = decode(lencode)
            length = _BASE[sym] + bits(_EXTRA[sym])
            if length == 519:
                break
            extra_bits = 2 if length == 2 else dict_bits
            dist = (decode(distcode) << extra_bits) + bits(extra_bits) + 1
            if dist > len(janela):
                raise ErroColeta("Distância inválida no .dbc.")
            inicio = len(janela) - dist
            if dist >= length:
                janela += janela[inicio:inicio + length]
            else:
                for i in range(length):
                    janela.append(janela[inicio + i])
        else:
            janela.append(decode(litcode) if lit else bits(8))
        if len(janela) >= 1 << 20:
            saida.write(janela[:-4096])
            gravado += len(janela) - 4096
            del janela[:-4096]
            if ao_avancar:
                ao_avancar(pos, n)
    saida.write(janela)
    return gravado + len(janela)


def _leitor_dbc_disponivel() -> str:
    if os.environ.get("LACIR_LEITOR_DBC") == "python":
        return "python"
    try:
        import datasus_dbc  # noqa: F401
        return "rust"
    except ImportError:
        return "python"


def versao_pacote(nome: str) -> str:
    try:
        from importlib.metadata import version
        return version(nome)
    except Exception:  # noqa: BLE001
        return "não instalado"


def ferramenta_dbc() -> str:
    if _leitor_dbc_disponivel() == "rust":
        return f"datasus-dbc {versao_pacote('datasus-dbc')} (descompressão) + leitor DBF LACIR {SCRIPT_VERSAO}"
    return f"descompressor blast em Python puro LACIR {SCRIPT_VERSAO} + leitor DBF LACIR {SCRIPT_VERSAO}"


def dbc_para_dbf(dbc: Path, dbf: Path, ao_avancar=None) -> None:
    """Converte .dbc em .dbf (arquivo temporário apagado depois da leitura)."""
    if _leitor_dbc_disponivel() == "rust":
        import datasus_dbc
        datasus_dbc.decompress(str(dbc), str(dbf))
        return
    bruto = dbc.read_bytes()
    tam_cabecalho = bruto[8] | (bruto[9] << 8)
    with open(dbf, "wb") as saida:
        saida.write(bruto[:tam_cabecalho])
        blast_descomprimir(bruto[tam_cabecalho + 4:], saida, ao_avancar)


class LeitorDBF:
    """Leitor DBF mínimo: lê só os campos pedidos, fatiando o registro (rápido e sem dependências)."""

    def __init__(self, caminho: Path):
        self.caminho = caminho
        with open(caminho, "rb") as f:
            cab = f.read(32)
            self.n_registros = int.from_bytes(cab[4:8], "little")
            self.tam_cabecalho = int.from_bytes(cab[8:10], "little")
            self.tam_registro = int.from_bytes(cab[10:12], "little")
            self.campos: dict[str, tuple[int, int]] = {}
            deslocamento = 1
            while True:
                d = f.read(32)
                if not d or d[0] == 0x0D:
                    break
                nome = d[:11].split(b"\x00")[0].decode("latin-1").strip().upper()
                tamanho = d[16]
                self.campos[nome] = (deslocamento, deslocamento + tamanho)
                deslocamento += tamanho

    def registros(self, nomes: list[str], ao_avancar=None):
        """Gera dicionários {campo: texto} só com os campos existentes entre `nomes`.
        `ao_avancar(lidos)` é chamado a cada lote de 8.192 registros (barra de leitura)."""
        fatias = [(nome, self.campos[nome]) for nome in nomes if nome in self.campos]
        tam = self.tam_registro
        with open(self.caminho, "rb") as f:
            f.seek(self.tam_cabecalho)
            restantes = self.n_registros
            while restantes > 0:
                if ao_avancar:
                    ao_avancar(self.n_registros - restantes)
                lote = min(restantes, 8192)
                bloco = f.read(tam * lote)
                if not bloco:
                    break
                restantes -= lote
                for i in range(0, len(bloco) - tam + 1, tam):
                    if bloco[i] == 0x2A:  # registro apagado
                        continue
                    yield {nome: bloco[i + a:i + b].decode("latin-1").strip() for nome, (a, b) in fatias}
# <<< bloco:dbc


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Normalizações (mesmas regras dos conectores R validados do projeto)
# ════════════════════════════════════════════════════════════════════════════════════════════════
def remover_acentos(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto or "") if unicodedata.category(c) != "Mn")


def norm_nome(texto: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", remover_acentos(texto).upper())


def codmun6(valor) -> str | None:
    texto = re.sub(r"\D", "", str(valor or ""))
    if len(texto) in (6, 7) and texto[:2] in UF_POR_CODIGO:
        return texto[:6]
    return None


def cnes7(valor) -> str | None:
    texto = re.sub(r"\D", "", str(valor or ""))
    return texto.zfill(7) if texto and len(texto) <= 7 else None


def expandir_cids(codigos: list[str]) -> list[str]:
    """'S20-S29' → S20…S29; 'J86.0' → J860. Prefixos sem ponto, como no normalizar_cid10_prefixos() do R."""
    out: list[str] = []
    for bruto in codigos:
        token = bruto.upper().replace(".", "").replace("\u2013", "-").replace("\u2014", "-").strip()
        m = re.fullmatch(r"([A-Z])(\d{2})-([A-Z])(\d{2})", token)
        if m and m.group(1) == m.group(3):
            out += [f"{m.group(1)}{i:02d}" for i in range(int(m.group(2)), int(m.group(4)) + 1)]
        elif m:
            for letra in range(ord(m.group(1)), ord(m.group(3)) + 1):
                ini = int(m.group(2)) if chr(letra) == m.group(1) else 0
                fim = int(m.group(4)) if chr(letra) == m.group(3) else 99
                out += [f"{chr(letra)}{i:02d}" for i in range(ini, fim + 1)]
        elif token:
            out.append(token)
    return sorted(set(out))


def comeca_com(valor: str, prefixos: tuple[str, ...]) -> bool:
    return bool(valor) and valor.replace(".", "").upper().startswith(prefixos)


def idade_anos(idade: str, cod: str | None) -> float | None:
    """SIH: IDADE + COD_IDADE (2 dias, 3 meses, 4 anos, 5 = 100 + anos). SIM/SINASC: 3 dígitos (4xx anos, 5xx 100+)."""
    try:
        valor = float(idade)
    except (TypeError, ValueError):
        return None
    if cod is not None and cod != "":
        if cod == "4":
            return valor
        if cod == "5":
            return valor if valor >= 100 else 100 + valor
        if cod == "3":
            return round(valor / 12, 4)
        if cod == "2":
            return round(valor / 365.25, 4)
        if cod in ("0", "1"):
            return round(valor / 8766, 4)
        return None
    texto = str(idade).strip().zfill(3)
    if not re.fullmatch(r"[0-5]\d{2}", texto) or texto in ("000", "999"):
        return None
    unidade, v = texto[0], int(texto[1:])
    return {"4": float(v), "5": 100.0 + v, "3": round(v / 12, 4), "2": round(v / 365.25, 4), "1": round(v / 8766, 4), "0": round(v / 525960, 6)}[unidade]


def data_iso(valor: str) -> str | None:
    """Aceita AAAAMMDD, DDMMAAAA, DD/MM/AAAA e AAAA-MM-DD."""
    texto = (valor or "").strip()
    if not texto:
        return None
    for formato in ("%Y%m%d", "%d%m%Y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            d = datetime.strptime(texto[:10] if "-" in texto or "/" in texto else texto, formato).date()
            if 1900 <= d.year <= 2100:
                return d.isoformat()
        except ValueError:
            continue
    return None


def numero(valor, decimal_virgula: bool = False):
    if valor is None:
        return None
    texto = str(valor).strip()
    if texto in ("", "-", "...", "..", "X", "NA"):
        return None
    if decimal_virgula:
        texto = texto.replace(".", "").replace(",", ".")
    try:
        x = float(texto)
    except ValueError:
        return None
    return int(x) if x.is_integer() and abs(x) < 1e15 else x


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Calendário (cálculo local): feriados, Carnaval, Corpus Christi, São João, períodos e harmônicos
# ════════════════════════════════════════════════════════════════════════════════════════════════
def pascoa(ano: int) -> date:
    """Computus gregoriano anônimo (Meeus/Jones/Butcher), a mesma fórmula do estudo de feriados."""
    a, b, c = ano % 19, ano // 100, ano % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l_ = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l_) // 451
    mes = (h + l_ - 7 * m + 114) // 31
    dia = ((h + l_ - 7 * m + 114) % 31) + 1
    return date(ano, mes, dia)


def carnaval(ano: int) -> list[date]:
    """Sábado a terça de Carnaval: Páscoa − 50 a − 47 dias."""
    p = pascoa(ano)
    return [p - timedelta(days=k) for k in (50, 49, 48, 47)]


def corpus_christi(ano: int) -> date:
    return pascoa(ano) + timedelta(days=60)


def sexta_santa(ano: int) -> date:
    return pascoa(ano) - timedelta(days=2)


def feriados_nacionais(ano: int) -> set[date]:
    fixos = [(1, 1), (4, 21), (5, 1), (9, 7), (10, 12), (11, 2), (11, 15), (12, 25)]
    if ano >= 2024:
        fixos.append((11, 20))  # Dia Nacional de Zumbi e da Consciência Negra (Lei 14.759/2023)
    return {date(ano, m, d) for m, d in fixos} | {sexta_santa(ano)}


def datas_festivas(ano: int) -> set[date]:
    return feriados_nacionais(ano) | set(carnaval(ano)) | {date(ano, 6, 23), date(ano, 6, 24), date(ano, 12, 24), date(ano, 12, 31), corpus_christi(ano)}


def calendario_dia(d: date, cal_cfg: dict, nordeste: bool = False, k_harm: int = 2) -> dict:
    """Todas as variáveis de calendário de um dia civil."""
    ano = d.year
    festivas = datas_festivas(ano) | datas_festivas(ano - 1) | datas_festivas(ano + 1)
    janela = int(cal_cfg.get("janela_feriados", 1))
    md = (d.month, d.day)
    covid = cal_cfg.get("covid", {})
    inicio_pand = covid.get("pandemia_inicio", "2020-03")
    inicio_pos = covid.get("pos_inicio", "2022-01")
    ym = f"{d.year:04d}-{d.month:02d}"
    zika = cal_cfg.get("zika", {})
    # Sábado e domingo (6 e 7); com a opção do site, a sexta-feira (5) também conta.
    inicio_fds = 5 if cal_cfg.get("sexta_fim_de_semana") else 6
    out = {
        "data": d.isoformat(), "ano": ano, "mes": d.month, "trimestre": (d.month - 1) // 3 + 1, "dia_semana": d.isoweekday(),
        "fim_de_semana": int(d.isoweekday() >= inicio_fds), "feriado_nacional": int(d in feriados_nacionais(ano)),
        "carnaval": int(d in carnaval(ano)), "sexta_santa": int(d == sexta_santa(ano)), "corpus_christi": int(d == corpus_christi(ano)),
        "sao_joao": int(md in ((6, 23), (6, 24))), "sao_joao_nordeste": int(md in ((6, 23), (6, 24)) and nordeste),
        "natal": int(md in ((12, 24), (12, 25))), "ano_novo": int(md in ((12, 31), (1, 1))),
        "janela_feriado": int(any(abs((d - f).days) <= janela for f in festivas)),
        "dia_seguinte_feriado": int((d - timedelta(days=1)) in festivas),
        "periodo_covid": "pre_pandemia" if ym < inicio_pand else ("pandemia" if ym < inicio_pos else "pos_pandemia"),
        "periodo_zika": "pre_zika" if ano < int(zika.get("epidemia_inicio", 2015)) else ("epidemia_zika" if ano < int(zika.get("pos_inicio", 2017)) else "pos_zika"),
    }
    t = d.timetuple().tm_yday
    for k in range(1, k_harm + 1):
        out[f"sen{k}"] = round(math.sin(2 * math.pi * k * t / 365.25), 6)
        out[f"cos{k}"] = round(math.cos(2 * math.pi * k * t / 365.25), 6)
    return out


def dias_entre(inicio: date, fim: date):
    d = inicio
    while d <= fim:
        yield d
        d += timedelta(days=1)


def mes_seguinte(ano: int, mes: int, k: int = 1) -> tuple[int, int]:
    total = ano * 12 + (mes - 1) + k
    return total // 12, total % 12 + 1


def ultimo_dia(ano: int, mes: int) -> date:
    a, m = mes_seguinte(ano, mes)
    return date(a, m, 1) - timedelta(days=1)


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Contexto da coleta: receita, território, períodos e registro de metadados por coluna
# ════════════════════════════════════════════════════════════════════════════════════════════════
class Coleta:
    def __init__(self, cfg: dict, pasta: Path, rede: Rede, progresso: Progresso):
        self.cfg = cfg
        self.receita = cfg["receita"]
        self.pasta = pasta
        self.cache = rede.cache
        self.rede = rede
        self.p = progresso
        self.vars = {v["id"]: v for v in cfg["variaveis"] if v["id"] != "sih_n_aih" and v["coluna"].lower() != "n_aih"}
        self.fontes = cfg.get("fontes", {})
        self.fluxo: list[dict] = []
        self.meta: dict[str, dict] = {}
        self.avisos: list[str] = []
        terr = self.receita["territorio"]
        self.municipios: list[str] = list(terr.get("municipios") or [])
        self.set_municipios = set(self.municipios)
        # Brasil e mundo na mesma coleta: as variáveis do mundo vão para a aba "mundo"; a aba dados fica com o resto.
        nacionais = [v for v in self.vars.values() if v["fonte"] != "internacional"]
        self.so_internacional = bool(self.vars) and not nacionais
        self.so_calendario_sem_territorio = not self.municipios and bool(nacionais) and all(v["fonte"] == "calendario" for v in nacionais)
        geo = cfg.get("geo", {})
        self.geo_mun = geo.get("municipios", {})
        self.geo_rs = geo.get("regioes", {})
        self.geo_macro = geo.get("macros", {})
        self.sedes = {k: tuple(v) for k, v in (cfg.get("sedes") or {}).items()}
        self.ufs_territorio = sorted({UF_POR_CODIGO[m[:2]] for m in self.municipios if m[:2] in UF_POR_CODIGO}, key=lambda uf: CODIGO_POR_UF[uf])
        self.ufs_busca = list(terr.get("ufs_busca") or self.ufs_territorio)
        if terr.get("busca_completa"):
            self.ufs_busca = sorted(UF_POR_CODIGO.values(), key=lambda uf: CODIGO_POR_UF[uf])
        self.referencia = terr.get("referencia", "residencia")
        per = self.receita["periodo"]
        self.inicio = date(int(per["inicio"][:4]), int(per["inicio"][5:7]), 1)
        self.fim = ultimo_dia(int(per["fim"][:4]), int(per["fim"][5:7]))
        self.grao = per.get("granularidade", "mes")
        # Granularidade Dia: o período pode começar e terminar no meio do mês (dia_inicio e dia_fim do site).
        if self.grao == "dia":
            if per.get("dia_inicio"):
                self.inicio = self.inicio.replace(day=max(1, min(int(per["dia_inicio"]), ultimo_dia(self.inicio.year, self.inicio.month).day)))
            if per.get("dia_fim"):
                self.fim = self.fim.replace(day=max(1, min(int(per["dia_fim"]), self.fim.day)))
        self.saida = self.receita["saida"]
        self.buffer = max([0] + list(self.saida.get("lags") or []) + [max(0, int(self.saida.get("media_movel") or 0) - 1)])
        # Início estendido para defasagens (dias ou meses antes do período, pelo calendário civil)
        self.inicio_estendido = self.inicio - timedelta(days=self.buffer) if self.grao == "dia" else date(*mes_seguinte(self.inicio.year, self.inicio.month, -self.buffer), 1)
        self.acessos: dict[str, list[dict]] = defaultdict(list)
        # Grupos de comparação (A vs B…). Cada grupo combina até três condições: doenças (recortes CID/SIGTAP),
        # meses (AAAA-MM a AAAA-MM) e municípios. Condição ausente = sem restrição naquela dimensão.
        # O "tipo" (doencas, periodo, territorio, composto) só descreve a comparação.
        self.comparacoes = [c for c in (self.receita.get("comparacoes") or []) if len(c.get("grupos") or []) >= 1]
        self.defs_grupos: list[dict[str, dict]] = [{g["nome"]: definicao_grupo(c, g) for g in c["grupos"]} for c in self.comparacoes]

    # ── geografia ──
    def uf(self, cm: str) -> str:
        return UF_POR_CODIGO.get(cm[:2], "")

    def unidade(self, cm: str) -> tuple:
        """Chave da unidade de saída para um município."""
        nivel = self.saida.get("nivel", "municipio")
        info = self.geo_mun.get(cm, [cm, "", ""])
        rs = info[1]
        if nivel in ("municipio", "registro"):
            return (cm,)
        if nivel == "regiao-saude":
            return (rs,)
        if nivel == "macro-saude":
            return (self.geo_rs.get(rs, ["", ""])[1],)
        if nivel == "uf":
            return (self.uf(cm),)
        if nivel == "macrorregiao":
            return (MACRORREGIAO.get(self.uf(cm), ""),)
        return ("BR",)

    def colunas_unidade(self) -> list[str]:
        if self.so_calendario_sem_territorio:
            return []
        return {"municipio": ["codmun6", "municipio", "uf"], "regiao-saude": ["cod_regiao_saude", "nome_regiao_saude", "uf"],
                "macro-saude": ["cod_macro_saude", "nome_macro_saude", "uf"], "uf": ["uf"], "macrorregiao": ["macrorregiao"],
                "brasil": ["territorio"]}[self.saida.get("nivel", "municipio")]

    def rotulo_territorio(self) -> str:
        """Nome do território escolhido (para a linha "total do território"): "Sergipe", "Norte + Nordeste", "Bahia, exceto Salvador"."""
        sel = (self.receita.get("territorio") or {}).get("selecoes") or []
        incluidos = [s.get("rotulo", "") for s in sel if not s.get("excluir") and s.get("rotulo")]
        excluidos = [s.get("rotulo", "") for s in sel if s.get("excluir") and s.get("rotulo")]
        if not incluidos:
            return "Território da coleta"
        rotulo = " + ".join(incluidos[:3]) + (f" + {len(incluidos) - 3} seleções" if len(incluidos) > 3 else "")
        return rotulo + (f", exceto {', '.join(excluidos[:3])}" if excluidos else "")

    def valores_unidade(self, chave: tuple) -> list:
        if self.so_calendario_sem_territorio:
            return []
        nivel = self.saida.get("nivel", "municipio")
        k = chave[0]
        if nivel == "municipio":
            return [k, self.geo_mun.get(k, [k])[0], self.uf(k)]
        if nivel == "regiao-saude":
            return [k, self.geo_rs.get(k, [""])[0], UF_POR_CODIGO.get(k[:2], "")]
        if nivel == "macro-saude":
            return [k, self.geo_macro.get(k, ""), UF_POR_CODIGO.get(k[:2], "")]
        if nivel == "brasil":
            return [self.rotulo_territorio()]
        return [k]

    def unidades(self) -> list[tuple]:
        if self.so_calendario_sem_territorio:
            return [()]
        vistos: dict[tuple, None] = {}
        for cm in self.municipios:
            vistos.setdefault(self.unidade(cm), None)
        return list(vistos)

    # ── períodos de saída ──
    def periodos(self, inicio: date | None = None) -> list[tuple]:
        ini = inicio or self.inicio
        if self.grao == "dia":
            return [(d.isoformat(),) for d in dias_entre(ini, self.fim)]
        if self.grao == "mes":
            out, (a, m) = [], (ini.year, ini.month)
            while (a, m) <= (self.fim.year, self.fim.month):
                out.append((f"{a:04d}-{m:02d}",))
                a, m = mes_seguinte(a, m)
            return out
        return [(f"{a:04d}",) for a in range(ini.year, self.fim.year + 1)]

    def periodo_de(self, iso: str) -> tuple:
        if self.grao == "dia":
            return (iso,)
        if self.grao == "mes":
            return (iso[:7],)
        return (iso[:4],)

    def colunas_periodo(self) -> list[str]:
        return {"dia": ["data", "ano", "mes"], "mes": ["data_mes", "ano", "mes"], "ano": ["ano"]}[self.grao]

    def valores_periodo(self, chave: tuple) -> list:
        k = chave[0]
        if self.grao == "dia":
            return [k, int(k[:4]), int(k[5:7])]
        if self.grao == "mes":
            return [f"{k}-01", int(k[:4]), int(k[5:7])]
        return [int(k)]

    def dias_do_periodo(self, chave: tuple) -> tuple[date, date]:
        k = chave[0]
        if self.grao == "dia":
            d = date.fromisoformat(k)
            return d, d
        if self.grao == "mes":
            return date(int(k[:4]), int(k[5:7]), 1), ultimo_dia(int(k[:4]), int(k[5:7]))
        return date(int(k), 1, 1), date(int(k), 12, 31)

    def deslocar(self, chave: tuple, k: int) -> tuple:
        """Período k unidades antes (calendário civil)."""
        if self.grao == "dia":
            return ((date.fromisoformat(chave[0]) - timedelta(days=k)).isoformat(),)
        if self.grao == "mes":
            a, m = mes_seguinte(int(chave[0][:4]), int(chave[0][5:7]), -k)
            return (f"{a:04d}-{m:02d}",)
        return (f"{int(chave[0]) - k:04d}",)

    # ── metadados ──
    def registrar_coluna(self, coluna: str, var: dict | None = None, **campos) -> None:
        base = {}
        if var:
            codigos = var.get("codigos") or {}
            filtro = "; ".join(var.get("filtros_padrao") or []) or "; ".join(f"{k.upper()}: {', '.join(v)}" for k, v in codigos.items() if isinstance(v, list) and v)
            base = {"rotulo": var["rotulo_pt"], "fonte_primaria": var["fonte_primaria"], "ferramenta_extracao": var["ferramenta_extracao"],
                    "sistema": self.fontes.get(var["fonte"], {}).get("rotulo", var["fonte"]), "tabela_codigo_filtro": filtro,
                    "unidade": var.get("unidade", ""), "transformacao": var.get("transformacao", ""), "url_caminho": var.get("endpoint", ""),
                    "documentacao": var.get("documentacao") or self.fontes.get(var["fonte"], {}).get("documentacao", "")}
        if var and var.get("acesso") == "ftp" and var["fonte"] in ("sih", "sim", "sinasc", "sinan", "cnes", "painel-oncologia"):
            base["ferramenta_extracao"] = f"FTP DATASUS (.dbc) · {ferramenta_dbc()}"
        elif var and var["fonte"] == "pm25" and getattr(self, "versao_pm25", None):
            base["ferramenta_extracao"] = self.versao_pm25
        elif var and var["fonte"] == "meteorologia" and getattr(self, "versao_power", None):
            base["ferramenta_extracao"] = self.versao_power
        base.update({k: v for k, v in campos.items() if v is not None})
        base.setdefault("periodo", f"{self.inicio.isoformat()} a {self.fim.isoformat()}")
        atual = self.meta.get(coluna, {})
        atual.update(base)
        atual["variavel"] = coluna
        self.meta[coluna] = atual

    def acesso(self, fonte: str, item: dict) -> None:
        self.acessos[fonte].append(item)

    def resumo_acessos(self, fonte: str) -> dict:
        itens = self.acessos.get(fonte, [])
        if not itens:
            return {}
        shas = sorted(i["sha256"] for i in itens if i.get("sha256"))
        sha = shas[0] if len(shas) == 1 else (hashlib.sha256("".join(shas).encode()).hexdigest() + f" (combinado de {len(shas)} arquivos; ver aba proveniencia)" if shas else "")
        datas = sorted({i["timestamp"][:10] for i in itens})
        arquivos = sorted({i["arquivo"] for i in itens})
        return {"data_acesso": ", ".join(datas), "sha256": sha,
                "versao_competencia": ", ".join(arquivos[:12]) + (f" … (+{len(arquivos) - 12})" if len(arquivos) > 12 else ""),
                "url_caminho": itens[0]["url"] if len(itens) == 1 else f"{len(itens)} arquivos/consultas: {itens[0]['url']} …"}

    def passo(self, fonte: str, etapa: str, n_antes, excluidos, motivo: str, n_depois) -> None:
        self.fluxo.append({"etapa": etapa, "n_antes": n_antes, "excluidos": excluidos, "motivo": motivo, "n_depois": n_depois, "fonte": fonte})


# ════════════════════════════════════════════════════════════════════════════════════════════════
# >>> bloco:registros
# Fontes de registros individuais (SIH, SIM, SINASC, SINAN, Painel Oncologia): baixa os .dbc,
# filtra território e recortes ao ler, deriva colunas e devolve uma linha por registro.
# ════════════════════════════════════════════════════════════════════════════════════════════════
RACA_SIH = {"01": "branca", "02": "preta", "03": "parda", "04": "amarela", "05": "indigena", "99": "sem_informacao"}
RACA_SIM = {"1": "branca", "2": "preta", "3": "amarela", "4": "parda", "5": "indigena"}


def haversine_km(a: tuple[float, float] | None, b: tuple[float, float] | None) -> float | None:
    if not a or not b:
        return None
    lat1, lon1, lat2, lon2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return round(2 * 6371.0088 * math.asin(math.sqrt(h)), 2)


def recortes_da_fonte(col: Coleta, fonte: str) -> list[dict]:
    return [v for v in col.vars.values() if v["fonte"] == fonte and v["coleta"].get("tipo") == "recorte"]


def campos_da_fonte(col: Coleta, fonte: str) -> list[dict]:
    return [v for v in col.vars.values() if v["fonte"] == fonte and v["coleta"].get("tipo") == "campo"]


def casa_recorte(spec: dict, r: dict, fonte: str) -> bool:
    """Verdadeiro se o registro bruto atende ao recorte (CID, SIGTAP, anomalia ou regra do SINAN)."""
    if spec.get("todos"):
        return True
    if fonte == "sih":
        if spec.get("proc"):
            return r.get("PROC_REA", "") in spec["_proc"]
        campos = ["DIAG_PRINC"] if spec.get("campos_diag", "principal") == "principal" else ["DIAG_PRINC", "DIAG_SECUN"] + [f"DIAGSEC{i}" for i in range(1, 10)]
        return any(comeca_com(r.get(c, ""), spec["_diag"]) for c in campos)
    if fonte == "sim":
        if comeca_com(r.get("CAUSABAS", ""), spec["_diag"]):
            return True
        if spec.get("mencao") == "qualquer":
            linhas = " ".join(r.get(c, "") for c in ("LINHAA", "LINHAB", "LINHAC", "LINHAD", "LINHAII")).upper().replace(".", "")
            return any(re.search(rf"(^|[^A-Z0-9]){p}", linhas) for p in spec["_diag"])
        return False
    if fonte == "sinasc":
        if spec.get("idanomal"):
            return r.get("IDANOMAL", "") == "1"
        cod = r.get("CODANOMAL", "").upper().replace(".", "")
        return any(p in cod for p in spec["_diag"])
    if fonte == "sinan":
        regra = spec.get("regra")
        if regra == "tb_pleural":
            return r.get("FORMA") in ("2", "3") and ("1" in (r.get("EXTRAPU1_N"), r.get("EXTRAPU2_N")))
        if regra == "diag_esp":
            return comeca_com(r.get("DIAG_ESP", ""), spec["_diag"])
        return True
    if fonte == "painel":
        return comeca_com(r.get("DIAG_DETH", ""), spec["_diag"])
    return False


def preparar_specs(recortes: list[dict]) -> None:
    for v in recortes:
        spec = v["coleta"]
        spec["_diag"] = tuple(expandir_cids(spec.get("diag") or spec.get("causa") or spec.get("anomalia") or spec.get("diag_esp") or []))
        spec["_proc"] = frozenset(spec.get("proc") or [])


CAMPOS_SIH = ["N_AIH", "IDENT", "ANO_CMPT", "MES_CMPT", "CNES", "MUNIC_RES", "MUNIC_MOV", "SEXO", "IDADE", "COD_IDADE", "RACA_COR", "CAR_INT",
              "PROC_REA", "DIAG_PRINC", "DIAG_SECUN"] + [f"DIAGSEC{i}" for i in range(1, 10)] + [
              "CID_ASSO", "DT_INTER", "DT_SAIDA", "DIAS_PERM", "MORTE", "UTI_MES_TO", "UTI_INT_TO", "MARCA_UTI", "VAL_TOT", "NAT_JUR"]


def causa_externa(r: dict) -> str:
    for campo in [f"DIAGSEC{i}" for i in range(1, 10)] + ["DIAG_SECUN"]:
        v = (r.get(campo) or "").upper()
        if re.match(r"^[V-Y]\d", v):
            if v.startswith("V"):
                return "transporte"
            if re.match(r"^W[01]", v):
                return "queda"
            if re.match(r"^X9[3-5]", v):
                return "agressao_arma_fogo"
            if v.startswith("X99"):
                return "agressao_objeto_cortante"
            if re.match(r"^(X8[5-9]|X9|Y0)", v):
                return "agressao_outros"
            return "outras_causas_externas"
    return "nao_informada"


def derivar_sih(r: dict, col: Coleta) -> dict:
    """Padronização das variáveis da AIH (mesmas regras de padronizar_aih() do projeto)."""
    res, inte = codmun6(r.get("MUNIC_RES")), codmun6(r.get("MUNIC_MOV"))
    idade = idade_anos(r.get("IDADE", ""), r.get("COD_IDADE", ""))
    sexo = r.get("SEXO", "")
    uti = numero(r.get("UTI_INT_TO")) or 0
    uti_mes = numero(r.get("UTI_MES_TO")) or 0
    diarias = uti if uti else uti_mes
    marca = (r.get("MARCA_UTI") or "").strip()
    dt = data_iso(r.get("DT_INTER", ""))
    nat = r.get("NAT_JUR", "")
    d = {
        "ident_aih": r.get("IDENT", ""), "cnes": cnes7(r.get("CNES")), "codmun6_res": res, "codmun6_int": inte,
        "uf_residencia": col.uf(res) if res else None, "uf_internacao": r.get("_UF"), "regiao_residencia": MACRORREGIAO.get(col.uf(res) if res else "", None),
        "ano_competencia": numero(r.get("ANO_CMPT")) or r.get("_ANO"), "mes_competencia": numero(r.get("MES_CMPT")) or r.get("_MES"),
        "data_internacao": dt, "data_saida": data_iso(r.get("DT_SAIDA", "")),
        "idade_anos": round(idade, 2) if idade is not None and 0 <= idade <= 130 else None,
        "sexo": "M" if sexo == "1" else ("F" if sexo in ("2", "3") else "I"),
        "sexo_masculino": 1 if sexo == "1" else (0 if sexo in ("2", "3") else None),
        "raca_cor": RACA_SIH.get(r.get("RACA_COR", ""), "sem_informacao"),
        "carater_internacao": r.get("CAR_INT", ""), "urgencia": 1 if r.get("CAR_INT") == "02" else (0 if r.get("CAR_INT") else None),
        "procedimento_sigtap": r.get("PROC_REA", ""), "cid10_principal": (r.get("DIAG_PRINC") or "").upper(),
        "cid10_secundario": (r.get("DIAG_SECUN") or "").upper(),
        "cids_secundarios": ";".join(v.upper() for v in (r.get(f"DIAGSEC{i}", "") for i in range(1, 10)) if v),
        "cid_associado": (r.get("CID_ASSO") or "").upper(),
        "obito_hospitalar": 1 if r.get("MORTE") == "1" else 0, "dias_permanencia": numero(r.get("DIAS_PERM")),
        "diarias_uti": diarias, "uso_uti": int(diarias > 0 or marca not in ("", "0", "00")),
        "valor_total_reais": round(float(numero(r.get("VAL_TOT")) or 0), 2),
        "natureza_juridica_cod": nat, "natureza_juridica_grupo": {"1": "publico", "2": "privado", "3": "filantropico"}.get(nat[:1], None) if nat else None,
        "dia_semana_internacao": date.fromisoformat(dt).isoweekday() if dt else None,
        "fim_de_semana_internacao": int(date.fromisoformat(dt).isoweekday() >= (5 if (getattr(col, "receita", None) or {}).get("calendario", {}).get("sexta_fim_de_semana") else 6)) if dt else None,
        "internacao_fora_municipio": int(res != inte) if res and inte else None,
        "distancia_res_int_km": haversine_km(col.sedes.get(res or ""), col.sedes.get(inte or "")),
        "causa_externa_grupo": causa_externa(r),
    }
    return d


def _caminho_processado(col: Coleta, relativo: str) -> Path:
    """Registros já filtrados de um .dbc (retomada sem baixar de novo), comprimidos com gzip."""
    return col.cache / "processado" / (relativo.replace("/", "_") + ".json.gz")


def ler_dbc(col: Coleta, url: str, relativo: str, fonte: str, campos: list[str], filtro, extra: dict | None = None) -> tuple[list[dict], int, dict]:
    """Baixa, descomprime, lê e filtra um .dbc. Resultado filtrado fica em cache (retomada); o .dbc bruto é apagado
    logo depois para economizar espaço em disco (preservando SHA-256 e tamanho na proveniência)."""
    processado = _caminho_processado(col, relativo)
    antigo = processado.with_suffix("")  # versões anteriores gravavam .json sem compressão
    nome = Path(relativo).name
    if processado.exists() or antigo.exists():
        try:
            salvo = json.loads(gzip.decompress(processado.read_bytes()) if processado.exists() else antigo.read_text(encoding="utf-8"))
        except (ValueError, OSError, EOFError):
            salvo = {}
        reg = col.rede.manifesto.get(relativo, {})
        sha_salvo = salvo.get("sha256", "")
        sha_ok = bool(sha_salvo) and (not reg.get("sha256") or reg.get("sha256") == sha_salvo)
        if sha_ok and salvo.get("assinatura") == col.assinatura_filtro:
            caminho_cache = col.cache / relativo
            bytes_salvos = salvo.get("bytes") if salvo.get("bytes") is not None else reg.get("bytes")
            item = col.rede.registrar(url, nome, fonte, caminho_cache if caminho_cache.exists() else None,
                                      "cache (já processado)", salvo["lidos"],
                                      tamanho_conhecido=bytes_salvos, sha_conhecido=sha_salvo)
            col.acesso(fonte, item)
            return salvo["linhas"], salvo["lidos"], salvo.get("contagens", {})
    caminho = col.rede.baixar(url, relativo, fonte)
    tamanho_dbc = caminho.stat().st_size if caminho.exists() else 0
    sha = col.rede.manifesto.get(relativo, {}).get("sha256") or (sha256_arquivo(caminho) if caminho.exists() else "")
    dbf = caminho.with_suffix(".dbf.tmp")
    tamanho_dbf = tamanho_dbf_do_dbc(caminho)
    if tamanho_dbf:
        exigir_espaco(caminho.parent, tamanho_dbf, f"descomprimir {nome} ({fmt_mb(tamanho_dbf)} temporários, apagados logo depois)")
    try:
        col.p.descomprimindo(nome, 0, 0)
        dbc_para_dbf(caminho, dbf, lambda feito, total: col.p.descomprimindo(nome, feito, total))
        leitor = LeitorDBF(dbf)
        linhas, contagens = [], defaultdict(int)
        lidos = 0
        for r in leitor.registros(campos, lambda k: col.p.lendo(nome, k, leitor.n_registros, len(linhas))):
            lidos += 1
            if extra:
                r.update(extra)
            motivo = filtro(r)
            if motivo:
                contagens[motivo] += 1
                continue
            linhas.append(r)
        col.p.lendo(nome, lidos, leitor.n_registros, len(linhas))
    finally:
        col.p.limpar()
        dbf.unlink(missing_ok=True)
    processado.parent.mkdir(parents=True, exist_ok=True)
    tmp_proc = processado.with_name(processado.name + ".tmp")
    conteudo = json.dumps({"sha256": sha, "bytes": tamanho_dbc, "assinatura": col.assinatura_filtro, "lidos": lidos, "linhas": linhas,
                           "contagens": contagens}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    tmp_proc.write_bytes(gzip.compress(conteudo, compresslevel=3))
    os.replace(tmp_proc, processado)
    antigo.unlink(missing_ok=True)
    item = col.rede.registrar(url, nome, fonte, caminho, "baixado", lidos, tamanho_conhecido=tamanho_dbc, sha_conhecido=sha)
    col.acesso(fonte, item)
    if not getattr(col, "manter_dbc", False):
        caminho.unlink(missing_ok=True)
    return linhas, lidos, dict(contagens)


def _filtro_territorio_e_recorte(col: Coleta, fonte_spec: str, campo_ref: str, recortes: list[dict], fonte_rotulo: str):
    def filtro(r: dict) -> str | None:
        cm = codmun6(r.get(campo_ref))
        if cm not in col.set_municipios:
            return "fora_territorio"
        if recortes and not any(casa_recorte(v["coleta"], r, fonte_spec) for v in recortes):
            return "fora_recorte"
        return None
    return filtro


PREBUSCA = 2  # arquivos do DATASUS baixados à frente enquanto o atual é descomprimido e lido


def _esperar(futuro):
    """Espera o download em segundo plano em fatias curtas: no Windows, uma espera sem prazo segura o Ctrl+C até o
    arquivo terminar de baixar (minutos num .dbc grande)."""
    while not futuro.done():
        esperar_futuros([futuro], timeout=0.3)
    return futuro.result()


def lote_arquivos(col: Coleta, titulo: str, tarefas: list[tuple], fonte: str):
    """Processa uma lista de (url, relativo, campos, filtro, extra) com progresso; ignora arquivos inexistentes.
    Enquanto um arquivo é descomprimido e lido, os próximos (até PREBUSCA) já vão sendo baixados em segundo plano:
    a rede e o processador trabalham ao mesmo tempo, em vez de um esperar o outro."""
    inicio = time.time()
    resultados = []
    col.p.iniciar_lote(len(tarefas))
    pool = ThreadPoolExecutor(max_workers=PREBUSCA, thread_name_prefix="lacir-baixa")
    futuros: dict[str, object] = {}

    def ja_processado(relativo: str) -> bool:
        proc = _caminho_processado(col, relativo)
        return proc.exists() or proc.with_suffix("").exists()

    def agendar(j: int) -> None:
        url, relativo = tarefas[j][0], tarefas[j][1]
        if relativo not in futuros and not ja_processado(relativo):
            futuros[relativo] = pool.submit(col.rede.baixar, url, relativo, fonte)

    deu_certo = False
    try:
        for i, (url, relativo, campos, filtro, extra) in enumerate(tarefas, 1):
            for j in range(i - 1, min(len(tarefas), i + PREBUSCA)):
                agendar(j)
            col.p.posicao = f"{i}/{len(tarefas)}"
            nome = Path(relativo).name
            try:
                futuro = futuros.pop(relativo, None)
                if futuro is not None:
                    anterior = col.p.esperar(nome)
                    try:
                        _esperar(futuro)
                    finally:
                        col.p.esperar(anterior)
                        col.p.limpar()
                linhas, lidos, cont = ler_dbc(col, url, relativo, fonte, campos, filtro, extra)
                tamanho = (col.cache / relativo).stat().st_size if (col.cache / relativo).exists() else col.rede.manifesto.get(relativo, {}).get("bytes")
                col.p.arquivo(i, len(tarefas), nome, tamanho, f"{fmt_int(lidos)} registros, {fmt_int(len(linhas))} mantidos", inicio)
                resultados.append((linhas, lidos, cont, extra or {}))
            except FileNotFoundError:
                col.p.aviso(f"{nome} não existe no servidor (competência ainda não publicada?); ignorado.")
                col.avisos.append(f"{titulo}: arquivo {nome} não publicado: período sem dados nessa UF/competência.")
                col.rede.registrar(url, nome, fonte, None, "inexistente no servidor")
                col.p.avancar_lote(i)
        deu_certo = True
    finally:
        if not deu_certo:
            col.rede.cancelar.set()  # erro: os downloads à frente param no próximo bloco
        pool.shutdown(wait=deu_certo, cancel_futures=True)
        col.p.encerrar_lote()
    return resultados
# <<< bloco:registros


# >>> conector:sih
def coletar_sih(col: Coleta) -> list[dict]:
    """SIH/SUS: arquivos RD{UF}{AA}{MM}.dbc; filtros de território (residência/internação), recortes CID/SIGTAP,
    IDENT = 1 e N_AIH deduplicado (mantida a competência mais recente)."""
    recortes = recortes_da_fonte(col, "sih")
    preparar_specs(recortes)
    base = col.receita["periodo"].get("base_sih", "competencia")
    margem = int(col.receita["periodo"].get("margem_competencias", 6)) if base == "data-internacao" else 0
    ufs = col.ufs_busca if col.referencia == "residencia" else col.ufs_territorio
    campo_ref = "MUNIC_RES" if col.referencia == "residencia" else "MUNIC_MOV"
    filtro = _filtro_territorio_e_recorte(col, "sih", campo_ref, recortes, "SIH")
    tarefas = []
    a, m = col.inicio.year, col.inicio.month
    fim_a, fim_m = mes_seguinte(col.fim.year, col.fim.month, margem)
    while (a, m) <= (fim_a, fim_m):
        for uf in ufs:
            nome = f"RD{uf}{a % 100:02d}{m:02d}.dbc"
            tarefas.append((f"ftp://{FTP_HOST}/dissemin/publicos/SIHSUS/200801_/Dados/{nome}", f"sih/{nome}", CAMPOS_SIH, filtro, {"_UF": uf, "_ANO": a, "_MES": m}))
        a, m = mes_seguinte(a, m)
    resultados = lote_arquivos(col, "SIH/SUS", tarefas, "sih")
    lidos = sum(r[1] for r in resultados)
    fora_terr = sum(r[2].get("fora_territorio", 0) for r in resultados)
    fora_rec = sum(r[2].get("fora_recorte", 0) for r in resultados)
    linhas = [l for r in resultados for l in r[0]]
    col.passo("SIH/SUS", f"AIHs lidas nos arquivos RD ({', '.join(ufs)}; {len(tarefas)} arquivos)", None, None, "", lidos)
    col.passo("SIH/SUS", "Território", lidos, fora_terr, f"{'residência (MUNIC_RES)' if col.referencia == 'residencia' else 'internação (MUNIC_MOV)'} fora dos {fmt_int(len(col.municipios))} municípios", lidos - fora_terr)
    n = lidos - fora_terr
    if recortes:
        desc = "; ".join(f"{v['rotulo_pt'].replace('Internações: ', '')}" for v in recortes)
        col.passo("SIH/SUS", "Recortes CID/SIGTAP", n, fora_rec, f"não atendem a nenhum recorte ({desc})", n - fora_rec)
        n -= fora_rec
    mantidas = [l for l in linhas if l.get("IDENT") != "5"]
    col.passo("SIH/SUS", "AIH de continuidade", n, n - len(mantidas), "IDENT = 5 (AIH de continuidade)", len(mantidas))
    n = len(mantidas)
    mantidas.sort(key=lambda l: (l.get("N_AIH", ""), -int(l.get("_ANO", 0)), -int(l.get("_MES", 0))))
    unicas, vistos = [], set()
    for l in mantidas:
        chave = l.get("N_AIH")
        if chave and chave in vistos:
            continue
        vistos.add(chave)
        unicas.append(l)
    col.passo("SIH/SUS", "Deduplicação", n, n - len(unicas), "N_AIH duplicado (mantida a competência mais recente)", len(unicas))
    n = len(unicas)
    if base == "data-internacao":
        ini, fim = col.inicio.isoformat(), col.fim.isoformat()
        dentro = [l for l in unicas if (d := data_iso(l.get("DT_INTER", ""))) and ini <= d <= fim]
        col.passo("SIH/SUS", "Período (data da internação)", n, n - len(dentro), f"DT_INTER fora de {col.inicio:%d/%m/%Y}–{col.fim:%d/%m/%Y} ou inválida", len(dentro))
        unicas = dentro
    else:
        ini, fim = (col.inicio.year, col.inicio.month), (col.fim.year, col.fim.month)
        unicas = [l for l in unicas if ini <= (int(l.get("_ANO")), int(l.get("_MES"))) <= fim]
    out = []
    for l in unicas:
        d = derivar_sih(l, col)
        d["_raw"] = l
        d["_ref"] = d["codmun6_res"] if col.referencia == "residencia" else d["codmun6_int"]
        d["_data"] = d["data_internacao"] if base == "data-internacao" or not l.get("_ANO") else (d["data_internacao"] or f"{int(l['_ANO']):04d}-{int(l['_MES']):02d}-01")
        if base == "competencia":
            d["_periodo_data"] = f"{int(l['_ANO']):04d}-{int(l['_MES']):02d}-01" if col.grao != "dia" else (d["data_internacao"] or f"{int(l['_ANO']):04d}-{int(l['_MES']):02d}-01")
        else:
            d["_periodo_data"] = d["data_internacao"]
        d["_recortes"] = [v["id"] for v in recortes if casa_recorte(v["coleta"], l, "sih")] if recortes else []
        out.append(d)
    # Volume anual do hospital dentro da coorte
    volume = defaultdict(int)
    for d in out:
        volume[(d["cnes"], d["ano_competencia"])] += 1
    for d in out:
        d["volume_cnes_ano"] = volume[(d["cnes"], d["ano_competencia"])]
    col.passo("SIH/SUS", "Coorte final do SIH", None, None, "", len(out))
    return out
# <<< conector:sih


# >>> conector:sim
CAMPOS_SIM = ["DTOBITO", "IDADE", "SEXO", "RACACOR", "CODMUNRES", "CODMUNOCOR", "LOCOCOR", "CAUSABAS", "LINHAA", "LINHAB", "LINHAC", "LINHAD", "LINHAII", "CIRCOBITO"]


def coletar_sim(col: Coleta) -> list[dict]:
    """SIM: arquivos DO{UF}{AAAA}.dbc organizados por UF de residência (anos recentes em PRELIM)."""
    recortes = recortes_da_fonte(col, "sim")
    preparar_specs(recortes)
    ufs = col.ufs_territorio if col.referencia == "residencia" else col.ufs_busca
    campo_ref = "CODMUNRES" if col.referencia == "residencia" else "CODMUNOCOR"
    filtro = _filtro_territorio_e_recorte(col, "sim", campo_ref, recortes, "SIM")
    tarefas = []
    for ano in range(col.inicio.year, col.fim.year + 1):
        for uf in ufs:
            nome = f"DO{uf}{ano}.dbc"
            tarefas.append((f"ftp://{FTP_HOST}/dissemin/publicos/SIM/CID10/DORES/{nome}", f"sim/{nome}", CAMPOS_SIM, filtro, {"_ANO": ano}))
    resultados = []
    inicio = time.time()
    col.p.iniciar_lote(len(tarefas))
    try:
        for i, (url, rel, campos, filt, extra) in enumerate(tarefas, 1):
            col.p.posicao = f"{i}/{len(tarefas)}"
            for tentativa_url in (url, url.replace("/SIM/CID10/DORES/", "/SIM/PRELIM/DORES/")):
                try:
                    linhas, lidos, cont = ler_dbc(col, tentativa_url, rel, "sim", campos, filt, extra)
                    tam = col.rede.manifesto.get(rel, {}).get("bytes")
                    col.p.arquivo(i, len(tarefas), Path(rel).name + (" (preliminar)" if "PRELIM" in tentativa_url else ""), tam, f"{fmt_int(lidos)} óbitos, {fmt_int(len(linhas))} mantidos", inicio)
                    resultados.append((linhas, lidos, cont))
                    break
                except FileNotFoundError:
                    continue
            else:
                col.avisos.append(f"SIM: {Path(rel).name} não publicado (nem final nem preliminar).")
                col.p.aviso(f"{Path(rel).name} não publicado; ignorado.")
                col.p.avancar_lote(i)
    finally:
        col.p.encerrar_lote()
    lidos = sum(r[1] for r in resultados)
    fora_terr = sum(r[2].get("fora_territorio", 0) for r in resultados)
    fora_rec = sum(r[2].get("fora_recorte", 0) for r in resultados)
    col.passo("SIM", f"Óbitos lidos nos arquivos DO ({', '.join(ufs)})", None, None, "", lidos)
    col.passo("SIM", "Território", lidos, fora_terr, f"{'residência (CODMUNRES)' if col.referencia == 'residencia' else 'ocorrência (CODMUNOCOR)'} fora do território", lidos - fora_terr)
    n = lidos - fora_terr
    if recortes:
        col.passo("SIM", "Recortes de causa", n, fora_rec, "causa fora dos recortes selecionados", n - fora_rec)
    out = []
    ini, fim = col.inicio.isoformat(), col.fim.isoformat()
    fora_periodo = 0
    for linhas, _, _ in resultados:
        for l in linhas:
            dt = data_iso(l.get("DTOBITO", ""))
            if not dt or not ini <= dt <= fim:
                fora_periodo += 1
                continue
            idade = idade_anos(l.get("IDADE", ""), None)
            d = {"data_obito": dt, "idade_anos": round(idade, 2) if idade is not None else None,
                 "sexo": {"1": "M", "2": "F"}.get(l.get("SEXO", ""), "I"), "sexo_masculino": 1 if l.get("SEXO") == "1" else (0 if l.get("SEXO") == "2" else None),
                 "raca_cor": RACA_SIM.get(l.get("RACACOR", ""), "sem_informacao"), "causa_basica": l.get("CAUSABAS", ""),
                 "codmun6_res": codmun6(l.get("CODMUNRES")), "codmun6_ocor": codmun6(l.get("CODMUNOCOR")),
                 "local_ocorrencia": l.get("LOCOCOR", ""), "circunstancia": l.get("CIRCOBITO", "")}
            d["_ref"] = d["codmun6_res"] if col.referencia == "residencia" else d["codmun6_ocor"]
            d["_data"] = d["_periodo_data"] = dt
            d["_recortes"] = [v["id"] for v in recortes if casa_recorte(v["coleta"], l, "sim")] if recortes else []
            out.append(d)
    col.passo("SIM", "Período (data do óbito)", len(out) + fora_periodo, fora_periodo, "DTOBITO fora do período ou inválida", len(out))
    return out
# <<< conector:sim


# >>> conector:sinasc
CAMPOS_SINASC = ["DTNASC", "CODMUNRES", "CODMUNNASC", "IDANOMAL", "CODANOMAL", "SEXO", "PESO", "GESTACAO"]


def coletar_sinasc(col: Coleta) -> list[dict]:
    """SINASC: DN{UF}{AAAA}.dbc por UF de residência da mãe; anomalias por substring em CODANOMAL."""
    recortes = recortes_da_fonte(col, "sinasc")
    preparar_specs(recortes)
    ufs = col.ufs_territorio if col.referencia == "residencia" else col.ufs_busca
    campo_ref = "CODMUNRES" if col.referencia == "residencia" else "CODMUNNASC"
    filtro = _filtro_territorio_e_recorte(col, "sinasc", campo_ref, recortes, "SINASC")
    resultados, inicio = [], time.time()
    tarefas = [(ano, uf) for ano in range(col.inicio.year, col.fim.year + 1) for uf in ufs]
    col.p.iniciar_lote(len(tarefas))
    try:
        for i, (ano, uf) in enumerate(tarefas, 1):
            col.p.posicao = f"{i}/{len(tarefas)}"
            nome = f"DN{uf}{ano}.dbc"
            for pasta in ("SINASC/1996_/Dados/DNRES", "SINASC/PRELIM/DNRES"):
                try:
                    linhas, lidos, cont = ler_dbc(col, f"ftp://{FTP_HOST}/dissemin/publicos/{pasta}/{nome}", f"sinasc/{nome}", "sinasc", CAMPOS_SINASC, filtro, {"_ANO": ano})
                    tam = col.rede.manifesto.get(f"sinasc/{nome}", {}).get("bytes")
                    col.p.arquivo(i, len(tarefas), nome, tam, f"{fmt_int(lidos)} nascimentos, {fmt_int(len(linhas))} mantidos", inicio)
                    resultados.append((linhas, lidos, cont))
                    break
                except FileNotFoundError:
                    continue
            else:
                col.avisos.append(f"SINASC: {nome} não publicado.")
                col.p.avancar_lote(i)
    finally:
        col.p.encerrar_lote()
    lidos = sum(r[1] for r in resultados)
    fora = sum(r[2].get("fora_territorio", 0) for r in resultados)
    col.passo("SINASC", f"Nascidos vivos lidos ({', '.join(ufs)})", None, None, "", lidos)
    col.passo("SINASC", "Território", lidos, fora, "residência da mãe fora do território" if col.referencia == "residencia" else "nascimento fora do território", lidos - fora)
    out, ini, fim = [], col.inicio.isoformat(), col.fim.isoformat()
    for linhas, _, _ in resultados:
        for l in linhas:
            dt = data_iso(l.get("DTNASC", ""))
            if not dt or not ini <= dt <= fim:
                continue
            d = {"data_nascimento": dt, "sexo": {"1": "M", "2": "F"}.get(l.get("SEXO", ""), "I"), "peso_gramas": numero(l.get("PESO")),
                 "gestacao": l.get("GESTACAO", ""), "codanomal": l.get("CODANOMAL", ""), "codmun6_res": codmun6(l.get("CODMUNRES"))}
            d["_ref"] = codmun6(l.get(campo_ref))
            d["_data"] = d["_periodo_data"] = dt
            d["_recortes"] = [v["id"] for v in recortes if casa_recorte(v["coleta"], l, "sinasc")]
            out.append(d)
    col.passo("SINASC", "Período e recortes", lidos - fora, lidos - fora - len(out), "data de nascimento fora do período ou fora dos recortes", len(out))
    return out
# <<< conector:sinasc


# >>> conector:sinan
CAMPOS_SINAN = {"TUBE": ["ID_MN_RESI", "ID_MUNICIP", "DT_NOTIFIC", "DT_DIAG", "NU_ANO", "FORMA", "EXTRAPU1_N", "EXTRAPU2_N", "SITUA_ENCE", "CS_SEXO", "NU_IDADE_N"],
                "PNEU": ["ID_MN_RESI", "ID_MUNICIP", "DT_NOTIFIC", "DT_DIAG", "NU_ANO", "DIAG_ESP", "SILICA", "ASBESTO", "CS_SEXO", "NU_IDADE_N"]}
# Demais agravos (todos os do FTP): campos comuns às fichas do SINAN; o leitor ignora os que o arquivo não tiver.
CAMPOS_SINAN_PADRAO = ["ID_MN_RESI", "ID_MUNICIP", "DT_NOTIFIC", "DT_DIAG", "NU_ANO", "SITUA_ENCE", "CS_SEXO", "NU_IDADE_N"]


def coletar_sinan(col: Coleta) -> list[dict]:
    """SINAN: arquivos nacionais {AGRAVO}BR{AA}.dbc (FINAIS e, se ausente, PRELIM)."""
    recortes = recortes_da_fonte(col, "sinan")
    preparar_specs(recortes)
    campos_vars = campos_da_fonte(col, "sinan")
    agravos = sorted({v["coleta"]["agravo"] for v in recortes + campos_vars})
    campo_ref = "ID_MN_RESI" if col.referencia == "residencia" else "ID_MUNICIP"
    out = []
    ini, fim = col.inicio.isoformat(), col.fim.isoformat()
    for agravo in agravos:
        recs = [v for v in recortes if v["coleta"]["agravo"] == agravo]
        filtro_base = _filtro_territorio_e_recorte(col, "sinan", campo_ref, recs, "SINAN")
        sem_residencia: list[bool] = []

        def filtro(r: dict, base=filtro_base, marca=sem_residencia) -> str | None:
            # Algumas fichas (ex.: surtos de DTA) não têm município de residência: vale o de notificação.
            if campo_ref not in r and "ID_MUNICIP" in r:
                r[campo_ref] = r["ID_MUNICIP"]
                if not marca:
                    marca.append(True)
            return base(r)
        lidos_total, fora_total, fora_periodo, inicio = 0, 0, 0, time.time()
        anos = list(range(col.inicio.year, col.fim.year + 1))
        col.p.iniciar_lote(len(anos))
        try:
            for i, ano in enumerate(anos, 1):
                col.p.posicao = f"{i}/{len(anos)}"
                nome = f"{agravo}BR{ano % 100:02d}.dbc"
                for pasta in ("FINAIS", "PRELIM"):
                    try:
                        linhas, lidos, cont = ler_dbc(col, f"ftp://{FTP_HOST}/dissemin/publicos/SINAN/DADOS/{pasta}/{nome}", f"sinan/{nome}", "sinan", CAMPOS_SINAN.get(agravo, CAMPOS_SINAN_PADRAO), filtro, {"_ANO": ano})
                        tam = col.rede.manifesto.get(f"sinan/{nome}", {}).get("bytes")
                        col.p.arquivo(i, len(anos), f"{nome} ({pasta})", tam, f"{fmt_int(lidos)} notificações, {fmt_int(len(linhas))} mantidas", inicio)
                        lidos_total += lidos
                        fora_total += sum(cont.values())
                        for l in linhas:
                            dt = data_iso(l.get("DT_DIAG", "")) or data_iso(l.get("DT_NOTIFIC", ""))
                            ano_arquivo = f"{ano}-01-01"
                            if dt:
                                dentro = ini <= dt <= fim
                            else:
                                dentro = (col.grao == "ano" or col.saida.get("modo") == "microdado") and ini <= ano_arquivo and fim >= f"{ano}-12-31"
                            if not dentro:
                                fora_periodo += 1
                                continue
                            d = {"_agravo": agravo, "ano": ano, "codmun6_res": codmun6(l.get("ID_MN_RESI")),
                                 "situa_ence_1": int(l.get("SITUA_ENCE") == "1"), "situa_ence_2": int(l.get("SITUA_ENCE") == "2"),
                                 "situa_ence_3": int(l.get("SITUA_ENCE") == "3"), "situa_ence_vazio": int(not l.get("SITUA_ENCE")),
                                 "silica_1": int(l.get("SILICA") == "1"), "asbesto_1": {"1": 1, "2": 0}.get(l.get("ASBESTO"))}
                            d["_ref"] = codmun6(l.get(campo_ref))
                            d["_data"] = dt
                            d["_periodo_data"] = dt or ano_arquivo
                            d["_recortes"] = [v["id"] for v in recs if casa_recorte(v["coleta"], l, "sinan")]
                            out.append(d)
                        break
                    except FileNotFoundError:
                        continue
                else:
                    col.avisos.append(f"SINAN: {nome} não publicado.")
                    col.p.avancar_lote(i)
        finally:
            col.p.encerrar_lote()
        if sem_residencia and col.referencia == "residencia":
            col.avisos.append(f"SINAN {agravo}: a ficha não traz o município de residência; foi usado o município de notificação.")
        col.passo("SINAN", f"Notificações {agravo} lidas", None, None, "", lidos_total)
        col.passo("SINAN", f"{agravo}: território e recortes", lidos_total, fora_total, "fora do território ou dos recortes", lidos_total - fora_total)
        col.passo("SINAN", f"{agravo}: período", lidos_total - fora_total, fora_periodo,
                  "data de diagnóstico ou notificação fora do intervalo ou granularidade não disponível", lidos_total - fora_total - fora_periodo)
    return out
# <<< conector:sinan


# >>> conector:painel
CAMPOS_PAINEL = ["DIAG_DETH", "ESTADIAM", "TRATAMENTO", "TEMPO_TRAT", "DT_DIAG", "DT_TRAT", "ANO_DIAGN", "MUN_RESID", "MUN_TRATAM", "MUN_DIAG", "IDADE", "SEXO"]
TRATAMENTO_DESC = {"1": "Cirurgia", "2": "Quimioterapia", "3": "Radioterapia", "4": "Ambos", "5": "Sem informação de tratamento"}


def coletar_painel(col: Coleta) -> list[dict]:
    """Painel Oncologia: POBR{AAAA}.dbc; sentinelas de TEMPO_TRAT (99999 e < −90) viram vazio."""
    recortes = recortes_da_fonte(col, "painel-oncologia")
    preparar_specs(recortes)
    campo_ref = "MUN_RESID" if col.referencia == "residencia" else "MUN_TRATAM"
    filtro = _filtro_territorio_e_recorte(col, "painel", campo_ref, recortes, "Painel")
    brutos, lidos_total, fora_total, data_corte = [], 0, 0, None
    anos = list(range(col.inicio.year, col.fim.year + 1))
    inicio = time.time()
    col.p.iniciar_lote(len(anos))
    try:
        for i, ano in enumerate(anos, 1):
            col.p.posicao = f"{i}/{len(anos)}"
            nome = f"POBR{ano}.dbc"
            try:
                linhas, lidos, cont = ler_dbc(col, f"ftp://{FTP_HOST}/dissemin/publicos/PAINEL_ONCOLOGIA/DADOS/{nome}", f"painel/{nome}", "painel-oncologia", CAMPOS_PAINEL, filtro, {"_ANO": ano})
            except FileNotFoundError:
                col.avisos.append(f"Painel Oncologia: {nome} não publicado.")
                col.p.avancar_lote(i)
                continue
            tam = col.rede.manifesto.get(f"painel/{nome}", {}).get("bytes")
            col.p.arquivo(i, len(anos), nome, tam, f"{fmt_int(lidos)} casos, {fmt_int(len(linhas))} mantidos", inicio)
            lidos_total += lidos
            fora_total += sum(cont.values())
            brutos += linhas
            for l in linhas:
                dt = data_iso(l.get("DT_TRAT", ""))
                if dt and (data_corte is None or dt > data_corte):
                    data_corte = dt
    finally:
        col.p.encerrar_lote()
    col.passo("Painel Oncologia", "Casos lidos", None, None, "", lidos_total)
    col.passo("Painel Oncologia", "Território e recortes", lidos_total, fora_total, "fora do território ou do CID selecionado", lidos_total - fora_total)
    out = []
    for l in brutos:
        tt = numero(l.get("TEMPO_TRAT"))
        tt = None if tt is None or tt == 99999 or tt < -90 else int(tt)
        est = (l.get("ESTADIAM") or "").strip()
        dt_diag = data_iso(l.get("DT_DIAG", ""))
        idade = numero(l.get("IDADE"))
        sexo = l.get("SEXO", "")
        evento = int(tt is not None)
        seg = max(tt, 0) if evento else ((date.fromisoformat(data_corte) - date.fromisoformat(dt_diag)).days if data_corte and dt_diag else None)
        d = {"ano_diagnostico": numero(l.get("ANO_DIAGN")), "data_diagnostico": dt_diag, "data_tratamento": data_iso(l.get("DT_TRAT", "")),
             "idade_anos": idade if idade is not None and 0 <= idade < 999 else None,
             "sexo_masculino": 1 if sexo in ("M", "1") else (0 if sexo in ("F", "2", "3") else None),
             "estadiamento": est, "estadio_avancado": 1 if est in ("3", "4") else (0 if est in ("0", "1", "2") else None),
             "tratamento": TRATAMENTO_DESC.get((l.get("TRATAMENTO") or "").strip()),
             "tempo_ate_tratamento_dias": tt,
             "faixa_tempo_tratamento": "Sem informação de tratamento" if tt is None else ("Até 30 dias" if tt <= 30 else ("31 - 60 dias" if tt <= 60 else "Mais de 60 dias")),
             "atraso_maior_60d": None if tt is None else int(tt > 60), "evento_tratamento": evento, "tempo_seguimento_dias": seg,
             "codmun6_res": codmun6(l.get("MUN_RESID"))}
        d["_ref"] = codmun6(l.get(campo_ref))
        d["_data"] = d["_periodo_data"] = dt_diag or f"{l.get('_ANO')}-01-01"
        d["_recortes"] = [v["id"] for v in recortes if casa_recorte(v["coleta"], l, "painel")]
        out.append(d)
    if data_corte:
        col.avisos.append(f"Painel Oncologia: data de corte para censura = {data_corte} (maior DT_TRAT nos arquivos lidos).")
    return out
# <<< conector:painel


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Fontes por área (município × tempo). Cada conector devolve {variavel_id: {(codmun6, chave_tempo): valor}}
# chave_tempo: 'AAAA-MM-DD', 'AAAA-MM', 'AAAA' ou '' (estático).
# ════════════════════════════════════════════════════════════════════════════════════════════════
# >>> conector:cnes
def coletar_cnes(col: Coleta) -> dict:
    """CNES (PF, EQ, LT, SR, HB, ST): uma competência por ano (mês do CONFIG, padrão dezembro). Valores por município do
    estabelecimento e por CNES (para ligar às AIHs no microdado)."""
    vars_cnes = [v for v in col.vars.values() if v["coleta"]["conector"] == "cnes"]
    mes_cfg = int(col.saida.get("cnes_mes") or 12)
    tipos = sorted({v["coleta"]["arquivo"] for v in vars_cnes})
    campos = {"PF": ["CNES", "CODUFMUN", "CBO"], "EQ": ["CNES", "CODUFMUN", "TIPEQUIP", "CODEQUIP", "QT_EXIST", "QT_USO"],
              "LT": ["CNES", "CODUFMUN", "CODLEITO", "QT_EXIST", "QT_SUS"], "SR": ["CNES", "CODUFMUN", "SERV_ESP", "CLASS_SR"],
              "HB": ["CNES", "CODUFMUN", "SGRUPHAB", "CMPT_INI", "CMPT_FIM"], "ST": ["CNES", "CODUFMUN", "TP_UNID"]}
    ufs = col.ufs_busca if any(v["fonte"] == "sih" for v in col.vars.values()) and col.saida.get("modo") == "microdado" else col.ufs_territorio
    resultado = {v["id"]: {} for v in vars_cnes}
    por_cnes = {v["id"]: {} for v in vars_cnes}
    for ano in range(col.inicio.year, col.fim.year + 1):
        mes = mes_cfg if (ano, mes_cfg) <= (col.fim.year, col.fim.month) else col.fim.month
        for tipo in tipos:
            filtros_tipo = [v["coleta"]["filtro"] for v in vars_cnes if v["coleta"]["arquivo"] == tipo]

            def filtro_cnes(r: dict, filtros=filtros_tipo, tipo=tipo, comp=f"{ano:04d}{mes:02d}") -> str | None:
                # Habilitação só conta se vigente na competência lida.
                if tipo == "HB" and not (r.get("CMPT_INI", "") <= comp <= (r.get("CMPT_FIM") or "999999")):
                    return "fora_vigencia"
                if tipo == "EQ":
                    r["COD_EQUIP_4D"] = (r.get("TIPEQUIP", "").zfill(2) + r.get("CODEQUIP", "").zfill(2)) if r.get("TIPEQUIP") else r.get("CODEQUIP", "").zfill(4)
                if tipo == "LT":
                    r["CODLEITO"] = str(int(r["CODLEITO"])) if r.get("CODLEITO", "").isdigit() else r.get("CODLEITO", "")
                if any(all(r.get(c, "") in vals for c, vals in f.items()) for f in filtros):
                    return None
                return "fora_filtro"

            tarefas = []
            for uf in ufs:
                nome = f"{tipo}{uf}{ano % 100:02d}{mes:02d}.dbc"
                tarefas.append((f"ftp://{FTP_HOST}/dissemin/publicos/CNES/200508_/Dados/{tipo}/{nome}", f"cnes/{nome}", campos[tipo], filtro_cnes, {"_UF": uf}))
            for linhas, _, _, _ in lote_arquivos(col, f"CNES-{tipo}", tarefas, "cnes"):
                for v in [v for v in vars_cnes if v["coleta"]["arquivo"] == tipo]:
                    spec = v["coleta"]
                    acum, estabs = defaultdict(float), defaultdict(set)
                    acum_cnes = defaultdict(float)
                    for r in linhas:
                        if not all(r.get(campo, "") in valores for campo, valores in spec["filtro"].items()):
                            continue
                        cm, cn = codmun6(r.get("CODUFMUN")), cnes7(r.get("CNES"))
                        if spec["medida"] == "soma":
                            x = float(numero(r.get(spec["campo_valor"])) or 0)
                            acum[cm] += x
                            acum_cnes[cn] += x
                        elif spec["medida"] == "linhas":
                            acum[cm] += 1
                            acum_cnes[cn] += 1
                        else:
                            estabs[cm].add(cn)
                            acum_cnes[cn] = 1
                    tabela = {cm: len(s) for cm, s in estabs.items()} if spec["medida"] == "cnes_distintos" else acum
                    for cm, valor in tabela.items():
                        resultado[v["id"]][(cm, f"{ano:04d}")] = resultado[v["id"]].get((cm, f"{ano:04d}"), 0) + valor
                    for cn, valor in acum_cnes.items():
                        por_cnes[v["id"]][(cn, f"{ano:04d}")] = por_cnes[v["id"]].get((cn, f"{ano:04d}"), 0) + valor
        for v in vars_cnes:  # municípios sem registro = 0 (o CNES lista todos os estabelecimentos)
            for cm in col.municipios:
                resultado[v["id"]].setdefault((cm, f"{ano:04d}"), 0)
    col.passo("CNES", f"Competências lidas: mês {mes_cfg:02d} de cada ano ({', '.join(tipos)})", len(col.municipios), None, "municípios sem estabelecimento no filtro recebem 0", len(col.municipios))
    col.por_cnes = getattr(col, "por_cnes", {})
    col.por_cnes.update(por_cnes)
    return resultado


def coletar_cnes_huf(col: Coleta) -> dict:
    out = {}
    for v in [v for v in col.vars.values() if v["coleta"]["conector"] == "cnes_huf"]:
        lista = set(v["coleta"]["cnes"])
        col.por_cnes = getattr(col, "por_cnes", {})
        col.por_cnes[v["id"]] = {(cn, ""): 1 for cn in lista}
        out[v["id"]] = {}
        col.acesso("cnes", {"url": v["endpoint"], "arquivo": "HUF_MEC.dbf (lista embutida)", "timestamp": datetime.now().astimezone().isoformat(timespec="seconds"), "sha256": hashlib.sha256(",".join(sorted(lista)).encode()).hexdigest()})
    return out
# <<< conector:cnes


# >>> conector:sisab
def coletar_sisab(col: Coleta) -> dict:
    """SISAB/e-Gestor: /cobertura/aps (2021+) e /cobertura/ab (2008–2020), por UF e competência."""
    vars_s = [v for v in col.vars.values() if v["coleta"]["conector"] == "sisab"]
    out = {v["id"]: {} for v in vars_s}
    ufs = col.ufs_territorio
    for tipo in sorted({v["coleta"]["tipo"] for v in vars_s}):
        anos = [a for a in range(col.inicio_estendido.year, col.fim.year + 1) if (a >= 2021 if tipo == "aps" else 2008 <= a <= 2020)]
        total_req, feitas_req, ini_sisab = len(anos) * len(ufs), 0, time.time()
        for ano in anos:
            m_ini = col.inicio_estendido.month if ano == col.inicio_estendido.year else 1
            m_fim = col.fim.month if ano == col.fim.year else 12
            if col.grao == "ano":
                m_ini = m_fim = 12 if ano < col.fim.year or col.fim.month == 12 else col.fim.month
            for uf in ufs:
                url = (f"https://relatorioaps-prd.saude.gov.br/cobertura/{tipo}?unidadeGeografica=MUNICIPIO"
                       f"&nuCompInicio={ano}{m_ini:02d}&nuCompFim={ano}{m_fim:02d}&coUf={CODIGO_POR_UF[uf]}")
                texto = col.rede.get_texto(url, "sisab", cache_rel=f"sisab/{tipo}_{uf}_{ano}_{m_ini:02d}_{m_fim:02d}.json")
                feitas_req += 1
                col.p.contagem(f"SISAB {tipo.upper()}", feitas_req, total_req, ini_sisab, "consultas")
                dados = json.loads(texto) if texto.strip().startswith("[") else []
                item = col.rede.registrar(url, f"cobertura_{tipo}_{uf}_{ano}", "sisab", None, "consulta", len(dados), texto.encode())
                col.acesso("sisab", item)
                for r in dados:
                    cm = codmun6(r.get("coMunicipioIbge"))
                    comp = str(r.get("nuComp", ""))
                    mes = int(comp[4:6]) if re.fullmatch(r"\d{6}", comp) else (int(comp[:2]) if re.fullmatch(r"\d{2}/\d{4}", comp) else None)
                    if cm not in col.set_municipios or mes is None:
                        continue
                    for v in [v for v in vars_s if v["coleta"]["tipo"] == tipo]:
                        bruto = r.get(v["coleta"]["campo"])
                        x = numero(str(bruto).replace(",", "")) if isinstance(bruto, str) and tipo == "ab" else numero(bruto)
                        if x is not None and v["coleta"].get("truncar"):
                            x = min(max(x, 0), 100)
                        out[v["id"]][(cm, f"{ano:04d}-{mes:02d}")] = x
            col.p.info(f"SISAB {tipo.upper()} {ano}: {len(ufs)} UF(s) consultada(s)")
        col.p.limpar()
    for v in vars_s:
        faltam = len({cm for cm in col.municipios} - {cm for cm, _ in out[v["id"]]})
        col.passo("SISAB", f"{v['rotulo_pt']}", len(col.municipios), faltam, "municípios sem valor publicado no período", len(col.municipios) - faltam)
    return out
# <<< conector:sisab


# >>> conector:ibge
def _sidra(col: Coleta, tabela: str, variavel: str, periodo: str, classificacao: str, codigos7: list[str], nivel: str = "n6") -> list[dict]:
    linhas = []
    lotes = [codigos7[i:i + 100] for i in range(0, len(codigos7), 100)] if nivel == "n6" else [["all"]]
    ini_sidra = time.time()
    for idx, lote in enumerate(lotes, 1):
        alvo = ",".join(lote)
        url = f"https://apisidra.ibge.gov.br/values/t/{tabela}/{nivel}/{alvo}/v/{variavel}/p/{periodo}" + (f"/{classificacao}" if classificacao else "")
        chave = hashlib.sha256(url.encode()).hexdigest()[:16]
        texto = col.rede.get_texto(url, "ibge", cache_rel=f"ibge/sidra_{tabela}_{chave}.json")
        dados = json.loads(texto)
        item = col.rede.registrar(url, f"SIDRA t/{tabela} v/{variavel} p/{periodo}", "ibge", None, "consulta", max(0, len(dados) - 1), texto.encode())
        col.acesso(f"sidra:{tabela}:{variavel}", item)
        linhas += dados[1:]
        if len(lotes) > 1 and col.p:
            col.p.contagem(f"IBGE t/{tabela} ({periodo})", idx, len(lotes), ini_sidra, "lotes")
    if len(lotes) > 1 and col.p:
        col.p.limpar()
    return linhas


def codigos7(col: Coleta) -> list[str]:
    return [col.geo_mun.get(cm, [cm, "", cm])[2] for cm in col.municipios]


def coletar_populacao(col: Coleta) -> dict:
    """População anual: estimativas (t/6579), censos 2000/2010 (t/202) e 2022 (t/4709). 2007 e 2023 ficam vazios."""
    estimativas = {2001, 2002, 2003, 2004, 2005, 2006, 2008, 2009, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2024, 2025, 2026}
    anos = list(range(col.inicio_estendido.year, col.fim.year + 1))
    if not any(v["coleta"]["conector"] == "ibge_populacao" for v in col.vars.values()):
        anos = [2022]
    out: dict = {}
    for ano in anos:
        if ano in estimativas:
            linhas, fonte = _sidra(col, "6579", "9324", str(ano), "", codigos7(col)), "estimativa t/6579"
        elif ano in (2000, 2010):
            linhas, fonte = _sidra(col, "202", "93", str(ano), "c1/0/c2/0", codigos7(col)), "Censo t/202"
        elif ano == 2022:
            linhas, fonte = _sidra(col, "4709", "93", "2022", "", codigos7(col)), "Censo t/4709"
        else:
            col.avisos.append(f"IBGE: não há população municipal oficial para {ano} (fica vazio).")
            col.passo("IBGE", f"População {ano}", len(col.municipios), len(col.municipios), "sem estimativa/censo publicado", 0)
            continue
        for r in linhas:
            cm = codmun6(r.get("D1C"))
            if cm:
                out[(cm, f"{ano:04d}")] = numero(r.get("V"))
        col.p.info(f"População {ano} ({fonte}): {fmt_int(sum(1 for (cm, a) in out if a == f'{ano:04d}'))} municípios")
    col.populacao = out
    return {"ibge_populacao": out}


def coletar_sidra_vars(col: Coleta) -> dict:
    """Variáveis do Censo 2022, CEMPRE e Gini (tabelas SIDRA declaradas no catálogo)."""
    out = {}
    for v in [v for v in col.vars.values() if v["coleta"]["conector"] == "sidra"]:
        s = v["coleta"]
        nivel = s.get("nivel", "n6")
        periodo = s["periodo"]
        if v["id"].startswith("cempre_") and col.fim.year < 2021:
            periodo = str(max(2006, col.fim.year))
        linhas = _sidra(col, s["tabela"], s["variavel"], periodo, s.get("classificacao", ""), codigos7(col) if nivel == "n6" else ["all"], nivel)
        valores, sigilo = defaultdict(float), {}
        for r in linhas:
            bruto = r.get("V", "")
            if nivel == "n3":
                uf = UF_POR_CODIGO.get(str(r.get("D1C", ""))[:2])
                for cm in col.municipios:
                    if col.uf(cm) == uf:
                        valores[cm] = numero(bruto)
                continue
            cm = codmun6(r.get("D1C"))
            if not cm:
                continue
            if bruto == "X":
                sigilo[cm] = 1
                continue
            x = 0 if bruto == "-" else numero(bruto)
            if x is not None:
                valores[cm] = (valores.get(cm, 0) or 0) + x if s.get("somar_categorias") else x
        out[v["id"]] = {(cm, ""): x for cm, x in valores.items()}
        if s.get("sigilo"):
            out[v["id"] + "__sigilo"] = {(cm, ""): sigilo.get(cm, 0) for cm in col.municipios}
            if any(sigilo.values()):
                col.avisos.append(f"{v['rotulo_pt']}: {sum(sigilo.values())} município(s) com valor sob sigilo ('X').")
        col.p.info(f"{v['rotulo_pt']}: {fmt_int(len(valores))} municípios")
    return out


def coletar_geo(col: Coleta) -> dict:
    """Atributos estáticos embutidos (crosswalk 2024 e sedes IBGE 2010)."""
    out = {}
    for v in [v for v in col.vars.values() if v["coleta"]["conector"] == "geo"]:
        campo = v["coleta"]["campo"]
        tab = {}
        for cm in col.municipios:
            nome, rs, _ = (col.geo_mun.get(cm) or ["", "", ""])[:3]
            macro = col.geo_rs.get(rs, ["", ""])[1]
            sede = col.sedes.get(cm)
            tab[(cm, "")] = {"regiao_saude": rs, "regiao_saude_nome": col.geo_rs.get(rs, [""])[0], "macro_saude": macro,
                             "macro_saude_nome": col.geo_macro.get(macro, ""), "uf": col.uf(cm), "macrorregiao": MACRORREGIAO.get(col.uf(cm)),
                             "municipio_nome": nome, "sede_lat": sede[0] if sede else None, "sede_lon": sede[1] if sede else None}[campo]
        out[v["id"]] = tab
    return out
# <<< conector:ibge


# >>> conector:altitude
def coletar_altitude(col: Coleta) -> dict:
    """Open-Meteo Elevation (Copernicus DEM GLO-90) e OpenTopoData SRTM 90 m, até 100 pontos por consulta."""
    out = {}
    pontos = [(cm, col.sedes[cm]) for cm in col.municipios if cm in col.sedes]
    for v in [v for v in col.vars.values() if v["coleta"]["conector"] == "altitude"]:
        tab, ini_alt = {}, time.time()
        for i in range(0, len(pontos), 100):
            lote = pontos[i:i + 100]
            if v["coleta"]["servico"] == "open-meteo":
                url = ("https://api.open-meteo.com/v1/elevation?latitude=" + ",".join(f"{p[0]:.5f}" for _, p in lote)
                       + "&longitude=" + ",".join(f"{p[1]:.5f}" for _, p in lote))
                dados = json.loads(col.rede.get_texto(url, "altitude", cache_rel=f"altitude/openmeteo_{i}_{hashlib.sha256(url.encode()).hexdigest()[:12]}.json"))
                valores = dados.get("elevation", [])
            else:
                url = "https://api.opentopodata.org/v1/srtm90m?locations=" + "|".join(f"{p[0]:.5f},{p[1]:.5f}" for _, p in lote)
                dados = json.loads(col.rede.get_texto(url, "altitude", cache_rel=f"altitude/srtm_{i}_{hashlib.sha256(url.encode()).hexdigest()[:12]}.json"))
                valores = [r.get("elevation") for r in dados.get("results", [])]
                time.sleep(1.1)  # limite público do OpenTopoData: 1 consulta/s
            item = col.rede.registrar(url, f"{v['coleta']['servico']} lote {i // 100 + 1}", "altitude", None, "consulta", len(lote), json.dumps(dados).encode())
            col.acesso(v["id"], item)
            for (cm, _), alt in zip(lote, valores):
                tab[(cm, "")] = alt
            if col.p and len(pontos) > 100:
                col.p.contagem(f"Altitude ({v['coleta']['servico']})", min(i + len(lote), len(pontos)), len(pontos), ini_alt, "municípios")
        if col.p and len(pontos) > 100:
            col.p.limpar()
        out[v["id"]] = tab
    return out
# <<< conector:altitude


# >>> conector:nasa_power
def coletar_nasa_power(col: Coleta) -> dict:
    """NASA POWER (MERRA-2), série diária no ponto da sede municipal; uma consulta por município (3 em paralelo)."""
    vars_m = [v for v in col.vars.values() if v["coleta"]["conector"] == "nasa_power"]
    params = sorted({v["coleta"]["parametro"] for v in vars_m})
    ini, fim = col.inicio_estendido, col.fim
    pontos = [(cm, col.sedes[cm]) for cm in col.municipios if cm in col.sedes]
    out = {v["id"]: {} for v in vars_m}
    inicio = time.time()
    feito = [0]
    lock = threading.Lock()

    def um(cm_p):
        cm, (lat, lon) = cm_p
        url = (f"https://power.larc.nasa.gov/api/temporal/daily/point?parameters={','.join(params)}&community=AG"
               f"&longitude={lon:.5f}&latitude={lat:.5f}&start={ini:%Y%m%d}&end={fim:%Y%m%d}&format=JSON")
        texto = col.rede.get_texto(url, "meteorologia", cache_rel=f"nasa_power/{cm}_{ini:%Y%m%d}_{fim:%Y%m%d}_{'-'.join(params)}.json")
        dados = json.loads(texto)
        api = (dados.get("header") or {}).get("api") or {}
        if api.get("version"):
            col.versao_power = f"API NASA POWER {api.get('name', '')} {api['version']} (temporal/daily/point, community AG)".replace("  ", " ")
        item = col.rede.registrar(url, f"POWER {cm}", "meteorologia", None, "consulta", len(dados["properties"]["parameter"].get(params[0], {})), texto.encode())
        col.acesso("meteorologia", item)
        with lock:
            feito[0] += 1
            col.p.contagem("NASA POWER", feito[0], len(pontos), inicio, "municípios")
        return cm, dados

    with ThreadPoolExecutor(max_workers=3) as pool:
        for cm, dados in pool.map(um, pontos):
            fill = dados.get("header", {}).get("fill_value", -999)
            for v in vars_m:
                serie = dados["properties"]["parameter"].get(v["coleta"]["parametro"], {})
                for chave, valor in serie.items():
                    if valor is None or valor == fill:
                        continue
                    out[v["id"]][(cm, f"{chave[:4]}-{chave[4:6]}-{chave[6:8]}")] = valor
    col.p.limpar()
    col.p.info(f"NASA POWER: {fmt_int(len(pontos))} municípios consultados ({', '.join(params)})")
    col.versao_power = getattr(col, "versao_power", None) or "API NASA POWER (temporal/daily/point, community AG)"
    return out
# <<< conector:nasa_power


# >>> conector:pm25
def coletar_pm25(col: Coleta) -> dict:
    """PM2,5 diário municipal (CAMS EAC4; Fiocruz, Zenodo 22046144): baixa o parquet nacional (43 MB) uma vez."""
    import pyarrow.parquet as pq
    url = "https://zenodo.org/records/22046144/files/pm25_mean_mean.parquet?download=1"
    caminho = col.rede.baixar(url, "pm25/pm25_mean_mean.parquet", "pm25")
    tabela = pq.read_table(caminho, columns=["code_muni", "date", "value"])
    item = col.rede.registrar(url, "pm25_mean_mean.parquet", "pm25", caminho, "baixado", tabela.num_rows)
    col.acesso("pm25", item)
    codes, datas, valores = tabela.column("code_muni").to_pylist(), tabela.column("date").to_pylist(), tabela.column("value").to_pylist()
    ini, fim = col.inicio_estendido.isoformat(), col.fim.isoformat()
    out = {}
    for c, d, x in zip(codes, datas, valores):
        cm = codmun6(c)
        if cm not in col.set_municipios or x is None:
            continue
        iso = d.isoformat() if hasattr(d, "isoformat") else str(d)[:10]
        if ini <= iso <= fim:
            out[(cm, iso)] = round(float(x), 4)
    col.versao_pm25 = f"Zenodo 22046144 · pyarrow {versao_pacote('pyarrow')}"
    return {"pm25_media_ugm3": out}
# <<< conector:pm25


# >>> conector:inpe
def coletar_inpe(col: Coleta) -> dict:
    """Focos do satélite de referência (INPE). O arquivo anual traz município e UF por nome: casamos com os nomes IBGE."""
    nomes = {}
    for cm in col.municipios:
        nomes[(norm_nome(NOME_UF.get(col.uf(cm), "")), norm_nome(col.geo_mun.get(cm, [""])[0]))] = cm
    out: dict = defaultdict(int)
    sem_municipio = 0
    for ano in range(col.inicio_estendido.year, col.fim.year + 1):
        nome = f"focos_br_ref_{ano}.zip"
        url = f"https://dataserver-coids.inpe.br/queimadas/queimadas/focos/csv/anual/Brasil_sat_ref/{nome}"
        try:
            caminho = col.rede.baixar(url, f"inpe/{nome}", "inpe")
        except FileNotFoundError:
            col.avisos.append(f"INPE: {nome} não publicado.")
            continue
        n = 0
        with zipfile.ZipFile(caminho) as z:
            membro = next(m for m in z.namelist() if m.lower().endswith(".csv"))
            with z.open(membro) as f:
                for r in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                    n += 1
                    cm = codmun6(r.get("municipio_id")) if r.get("municipio_id") else nomes.get((norm_nome(r.get("estado", "")), norm_nome(r.get("municipio", ""))))
                    if not cm:
                        sem_municipio += 1
                        continue
                    dia = (r.get("data_pas") or r.get("data_hora_gmt") or "")[:10]
                    if col.inicio_estendido.isoformat() <= dia <= col.fim.isoformat():
                        out[(cm, dia)] += 1
        item = col.rede.registrar(url, nome, "inpe", caminho, "baixado", n)
        col.acesso("inpe", item)
    col.passo("INPE", "Focos de calor fora do território ou sem município casado", None, sem_municipio, "município/UF do foco fora da seleção", None)
    tabela = dict(out)
    for cm in col.municipios:  # dias sem foco = 0
        for d in dias_entre(col.inicio_estendido, col.fim):
            tabela.setdefault((cm, d.isoformat()), 0)
    return {"inpe_focos_calor": tabela}
# <<< conector:inpe


# >>> conector:vigitel
CAPITAIS_VIGITEL = {1: "280030", 2: "150140", 3: "310620", 4: "140010", 5: "500270", 6: "510340", 7: "410690", 8: "420540", 9: "230440",
                    10: "520870", 11: "250750", 12: "160030", 13: "270430", 14: "130260", 15: "240810", 16: "172100", 17: "431490",
                    18: "110020", 19: "261160", 20: "120040", 21: "330455", 22: "292740", 23: "211130", 24: "355030", 25: "221100",
                    26: "320530", 27: "530010"}  # código `cidade` do dicionário oficial VIGITEL 2006–2024 → IBGE


def coletar_vigitel(col: Coleta) -> dict:
    """VIGITEL 2006–2024: fumante = q60 ∈ {1, 2}; peso = pesorake2025 normalizado pela média do ano."""
    url = "https://svs.aids.gov.br/daent/cgdnt/vigitel/vigitel-2006-2024-peso-rake-csv.zip"
    caminho = col.rede.baixar(url, "vigitel/vigitel-2006-2024-peso-rake-csv.zip", "vigitel")
    anos = set(range(col.inicio.year, col.fim.year + 1))
    soma_peso_ano, regs = defaultdict(float), []
    with zipfile.ZipFile(caminho) as z:
        membro = next(m for m in z.namelist() if m.lower().endswith(".csv"))
        with z.open(membro) as f:
            leitor = csv.DictReader(io.TextIOWrapper(f, encoding="latin-1"), delimiter=";" if b";" in z.open(membro).readline() else ",")
            n_ano = defaultdict(int)
            for r in leitor:
                ano = numero(r.get("ano"))
                peso = numero(r.get("pesorake2025") or r.get("pesorake"), decimal_virgula="," in (r.get("pesorake2025") or ""))
                if ano is None or peso is None:
                    continue
                soma_peso_ano[ano] += peso
                n_ano[ano] += 1
                if ano not in anos:
                    continue
                cm = CAPITAIS_VIGITEL.get(int(numero(r.get("cidade")) or 0))
                if cm not in col.set_municipios:
                    continue
                q60 = (r.get("q60") or "").strip()
                fum = numero(r.get("fumante")) if r.get("fumante") not in (None, "") else (1 if q60 in ("1", "2") else (0 if q60 == "3" else None))
                regs.append((cm, int(ano), peso, fum))
    media = {a: soma_peso_ano[a] / n_ano[a] for a in n_ano if n_ano[a]}
    num, den, cont = defaultdict(float), defaultdict(float), defaultdict(int)
    for cm, ano, peso, fum in regs:
        cont[(cm, f"{ano}")] += 1
        if fum is None:
            continue
        w = peso / media[ano]
        num[(cm, f"{ano}")] += w * fum
        den[(cm, f"{ano}")] += w
    item = col.rede.registrar(url, "vigitel-2006-2024-peso-rake-csv.zip", "vigitel", caminho, "baixado", sum(n_ano.values()))
    col.acesso("vigitel", item)
    return {"vigitel_fumantes_ponderada": {k: round(100 * num[k] / den[k], 3) for k in den if den[k]}, "vigitel_entrevistas": dict(cont)}
# <<< conector:vigitel


# >>> conector:mineracao
def _csv_anm(col: Coleta, url: str, relativo: str):
    caminho = col.rede.baixar(url, relativo, "mineracao")
    with open(caminho, "rb") as f:
        bruto = f.read(4096)
    codificacao = "utf-8-sig" if bruto.startswith(b"\xef\xbb\xbf") else "latin-1"
    return caminho, codificacao


def coletar_cfem(col: Coleta) -> dict:
    """CFEM (ANM): arrecadação por município, substância e mês (dadosabertos.anm.gov.br/CFEM)."""
    vars_c = [v for v in col.vars.values() if v["coleta"]["conector"] == "cfem"]
    blocos = [(2002, 2006), (2007, 2011), (2012, 2016), (2017, 2021), (2022, 2026)]
    out = {v["id"]: defaultdict(float) for v in vars_c}
    fatores_t = {"T": 1, "TONELADA": 1, "TONELADAS": 1, "KG": 0.001, "QUILOGRAMA": 0.001, "QUILOGRAMAS": 0.001}
    unidades_descartadas = 0
    for a, b in blocos:
        if b < col.inicio.year or a > col.fim.year:
            continue
        nome = f"CFEM_Arrecadacao_{a}_{b}.csv"
        url = f"https://dadosabertos.anm.gov.br/CFEM/{nome}"
        caminho, cod = _csv_anm(col, url, f"anm/{nome}")
        n = 0
        with open(caminho, encoding=cod, newline="") as f:
            for r in csv.DictReader(f, delimiter=","):
                n += 1
                r = {remover_acentos(k).strip(): v for k, v in r.items() if k}
                ano, mes = numero(r.get("Ano")), numero(r.get("Mes"))
                cm = codmun6(r.get("CodigoMunicipio"))
                if cm not in col.set_municipios or ano is None or not col.inicio.year <= ano <= col.fim.year:
                    continue
                subst = remover_acentos(r.get("Substancia") or "").strip().upper()
                for v in vars_c:
                    s = v["coleta"]
                    alvo = s.get("substancia")
                    if alvo and subst != alvo and (alvo, subst) != ("AMIANTO", "CRISOTILA"):
                        continue
                    if s["medida"] == "valor":
                        x = numero(r.get("ValorRecolhido"), decimal_virgula=True)
                    else:
                        fator = fatores_t.get((r.get("UnidadeDeMedida") or "").strip().upper())
                        x = numero(r.get("QuantidadeComercializada"), decimal_virgula=True)
                        if fator is None:
                            unidades_descartadas += 1
                            continue
                        if x is not None:
                            x *= fator
                    if x is None:
                        continue
                    out[v["id"]][(cm, f"{int(ano):04d}-{int(mes or 1):02d}")] += x
        item = col.rede.registrar(url, nome, "mineracao", caminho, "baixado", n)
        col.acesso("mineracao", item)
    if unidades_descartadas:
        col.avisos.append(f"CFEM: {fmt_int(unidades_descartadas)} registros sem unidade de massa reconhecida ficaram fora da quantidade em toneladas.")
    return {k: dict(v) for k, v in out.items()}


def coletar_sigmine(col: Coleta) -> dict:
    """SIGMINE: lê o .dbf do shapefile de cada UF e conta processos com a substância (sem município nos atributos)."""
    out = {}
    for v in [v for v in col.vars.values() if v["coleta"]["conector"] == "sigmine"]:
        tab = {}
        for uf in col.ufs_territorio:
            url = f"https://dadosabertos.anm.gov.br/SIGMINE/PROCESSOS_MINERARIOS/{uf}.zip"
            caminho = col.rede.baixar(url, f"anm/SIGMINE_{uf}.zip", "mineracao")
            with zipfile.ZipFile(caminho) as z:
                membro = next(m for m in z.namelist() if m.lower().endswith(".dbf"))
                tmp = col.cache / "anm" / f"_{uf}.dbf"
                tmp.write_bytes(z.read(membro))
            n = sum(1 for r in LeitorDBF(tmp).registros(["SUBS"]) if remover_acentos(r.get("SUBS", "")).upper() == v["coleta"]["substancia"])
            tmp.unlink(missing_ok=True)
            for cm in col.municipios:
                if col.uf(cm) == uf:
                    tab[(cm, "")] = n
            item = col.rede.registrar(url, f"SIGMINE {uf}.zip", "mineracao", caminho, "baixado", n)
            col.acesso(v["id"], item)
        out[v["id"]] = tab
        col.avisos.append(f"{v['rotulo_pt']}: valor da UF repetido em cada município (o SIGMINE não traz município nos atributos).")
    return out


def coletar_anm_producao(col: Coleta) -> dict:
    out = {}
    for v in [v for v in col.vars.values() if v["coleta"]["conector"] == "anm_producao"]:
        url = f"https://dadosabertos.anm.gov.br/AMB/{v['coleta']['arquivo']}"
        caminho, cod = _csv_anm(col, url, f"anm/{v['coleta']['arquivo']}")
        por_uf = defaultdict(float)
        with open(caminho, encoding=cod, newline="") as f:
            for r in csv.DictReader(f):
                ano = numero(r.get("Ano base"))
                if ano is None or not col.inicio.year <= ano <= col.fim.year:
                    continue
                por_uf[(r.get("UF", ""), f"{int(ano):04d}")] += numero(r.get(v["coleta"]["campo"]), decimal_virgula=True) or 0
        out[v["id"]] = {(cm, ano): x for (uf, ano), x in por_uf.items() for cm in col.municipios if col.uf(cm) == uf}
        col.acesso(v["id"], col.rede.registrar(url, v["coleta"]["arquivo"], "mineracao", caminho, "baixado"))
        col.avisos.append(f"{v['rotulo_pt']}: dado estadual repetido em cada município da UF.")
    return out


def coletar_anm_lavra(col: Coleta) -> dict:
    url = "https://dadosabertos.anm.gov.br/SCM/Portaria_de_Lavra.csv"
    caminho, cod = _csv_anm(col, url, "anm/Portaria_de_Lavra.csv")
    nomes = {(norm_nome(col.geo_mun.get(cm, [""])[0]), col.uf(cm)): cm for cm in col.municipios}
    cont = defaultdict(int)
    with open(caminho, encoding=cod, newline="") as f:
        for r in csv.DictReader(f):
            for parte in (r.get("Municipio(s)") or r.get("Município(s)") or "").split(","):
                m = re.match(r"\s*(.+?)\s*-\s*([A-Z]{2})\s*$", parte)
                if m and (cm := nomes.get((norm_nome(m.group(1)), m.group(2)))):
                    cont[(cm, "")] += 1
    col.acesso("anm_portarias_lavra", col.rede.registrar(url, "Portaria_de_Lavra.csv", "mineracao", caminho, "baixado"))
    return {"anm_portarias_lavra": {(cm, ""): cont.get((cm, ""), 0) for cm in col.municipios}}
# <<< conector:mineracao


# >>> conector:internacional
def coletar_internacional(col: Coleta) -> dict:
    """País × ano: OMS (Mortality Database, GHO, TB), Banco Mundial, PNUD e IBAS."""
    out: dict[str, dict] = {}
    anos = set(range(col.inicio.year, col.fim.year + 1))
    nomes_pais: dict[str, str] = {}
    internacionais = [v for v in col.vars.values() if v["fonte"] == "internacional"]
    mortalidade = [v for v in internacionais if v["coleta"]["conector"] == "who_mortality"]
    if mortalidade:
        out.update(_coletar_mortalidade_oms(col, mortalidade))
    for v in internacionais:
        s = v["coleta"]
        if s["conector"] == "who_mortality":
            continue
        tab: dict = {}
        if s["conector"] == "who_gho":
            url = f"https://ghoapi.azureedge.net/api/{s['indicador']}"
            texto = col.rede.get_texto(url, "internacional", cache_rel=f"internacional/gho_{s['indicador']}.json")
            dados = json.loads(texto)
            for r in dados.get("value", []):
                tipo_espaco = r.get("SpatialDimType")
                if tipo_espaco in ("COUNTRY", "GLOBAL") and (not s.get("dim1") or r.get("Dim1") in (s["dim1"], None)) and r.get("TimeDim") in anos:
                    # Total mundial da OMS (SpatialDim GLOBAL) usa o mesmo código do Banco Mundial: WLD.
                    tab[("WLD" if tipo_espaco == "GLOBAL" else r["SpatialDim"], str(r["TimeDim"]))] = r.get("NumericValue")
            col.acesso(v["id"], col.rede.registrar(url, s["indicador"], "internacional", None, "consulta", len(dados.get("value", [])), texto.encode()))
        elif s["conector"] == "worldbank":
            url = f"https://api.worldbank.org/v2/country/all/indicator/{s['indicador']}?format=json&per_page=20000&date={min(anos)}:{max(anos)}"
            texto = col.rede.get_texto(url, "internacional", cache_rel=f"internacional/wb_{s['indicador']}_{min(anos)}_{max(anos)}.json")
            dados = json.loads(texto)
            for r in (dados[1] if len(dados) > 1 and dados[1] else []):
                if r.get("countryiso3code") and r.get("value") is not None:
                    tab[(r["countryiso3code"], r["date"])] = r["value"]
                    nomes_pais.setdefault(r["countryiso3code"], r["country"]["value"])
            col.acesso(v["id"], col.rede.registrar(url, s["indicador"], "internacional", None, "consulta", len(tab), texto.encode()))
        elif s["conector"] == "who_tb":
            url = "https://extranet.who.int/tme/generateCSV.asp?ds=estimates"
            texto = col.rede.get_texto(url, "internacional", cache_rel="internacional/who_tb_estimates.csv")
            for r in csv.DictReader(io.StringIO(texto)):
                if r.get("iso3") and numero(r.get("year")) in anos:
                    tab[(r["iso3"], str(r["year"]))] = numero(r.get(s["campo"]))
                    nomes_pais.setdefault(r["iso3"], r.get("country", ""))
            col.acesso(v["id"], col.rede.registrar(url, "WHO TB estimates", "internacional", None, "consulta", len(tab), texto.encode()))
        elif s["conector"] == "undp_hdi":
            url = "https://hdr.undp.org/sites/default/files/2025_HDR/HDR25_Composite_indices_complete_time_series.csv"
            caminho = col.rede.baixar(url, "internacional/HDR25_composite.csv", "internacional", binario=False)
            with open(caminho, encoding="latin-1", newline="") as f:
                for r in csv.DictReader(f):
                    for ano in anos:
                        x = numero(r.get(f"hdi_{ano}"))
                        if r.get("iso3") and x is not None and len(r["iso3"]) == 3:
                            tab[(r["iso3"], str(ano))] = x
                            nomes_pais.setdefault(r["iso3"], r.get("country", ""))
            col.acesso(v["id"], col.rede.registrar(url, "HDR25 composite", "internacional", caminho, "baixado", len(tab)))
        elif s["conector"] == "ibas":
            url = "https://www.ibasecretariat.org/chron_ban_list.php"
            html = col.rede.get_texto(url, "internacional", cache_rel="internacional/ibas_chron_ban_list.html")
            proibicoes = {}
            for pais, ano in re.findall(r"<td[^>]*>\s*([A-Za-z][A-Za-z .,'()-]+?)\s*</td>\s*<td[^>]*>\s*(\d{4})", html):
                proibicoes.setdefault(norm_nome(pais), int(ano))
            col.ibas = proibicoes
            col.acesso(v["id"], col.rede.registrar(url, "IBAS chronology", "internacional", None, "consulta", len(proibicoes), html.encode()))
            if not proibicoes:
                col.avisos.append("IBAS: a cronologia consultada descreve restrições em texto livre. Sem anos de banimento nacional em formato identificável, a coluna fica vazia.")
        out[v["id"]] = tab
    nomes_pais["WLD"] = "Mundo (total mundial)"
    col.nomes_pais = nomes_pais
    return out


# Especificação dos arquivos e das listas CID-10 na documentação do WHO Mortality Database.
# https://www.who.int/data/data-collection-tools/who-mortality-database
WHO_MORT_BASE = "https://cdn.who.int/media/docs/default-source/world-health-data-platform/mortality-raw-data/"
WHO_MORT_PARTES = ((0, 2002), (2003, 2007), (2008, 2012), (2013, 2016), (2017, 2020), (2021, 9999))
WHO_MORT_LISTAS = ("104", "10M", "103")
WHO_MORT_CID = re.compile(r"[A-Z][0-9]{2}[0-9]?|AAA")
WHO_MORT_EXTERNAS = set(expandir_cids(["V00-Y89"]))
WHO_MORT_IDADES = (range(2, 7), *((i,) for i in range(7, 23)), (23, 24, 25))
# População-padrão mundial OMS (Ahmad et al., 2001), faixas 0–4 … 80–84 e 85+.
WHO_MORT_PESOS = (8.86, 8.69, 8.60, 8.47, 8.22, 7.93, 7.61, 7.15, 6.59, 6.04, 5.37, 4.55, 3.72, 2.96, 2.21, 1.52, 0.91, 0.635)
# Sufixos das colunas por faixa etária e por sexo na aba do mundo (os mesmos de worldSheet.ts no site).
WHO_MORT_FAIXAS = tuple([f"{i * 5}a{i * 5 + 4}" for i in range(17)] + ["85mais"])
WHO_MORT_SEXOS = (("masc", "1", "masculino"), ("fem", "2", "feminino"))
ROTULO_SOMA_MUNDO = "Mundo (soma dos países que reportaram à OMS)"


def _linhas_oms(caminho):
    with zipfile.ZipFile(caminho) as z, z.open(z.namelist()[0]) as f, io.TextIOWrapper(f, encoding="latin-1") as texto:
        yield from csv.DictReader(texto)


def _registro_nacional_oms(r: dict, anos: set[str]) -> bool:
    return r["Year"] in anos and r["Sex"] in ("1", "2", "9") and not r.get("Admin1") and not r.get("SubDiv")


def _idades_oms(r: dict, campo: str):
    if (r.get("Frmat") or "").strip() not in ("0", "00", "1", "01", "2", "02"):
        return None
    return tuple(sum(numero(r.get(f"{campo}{i}")) or 0 for i in grupo) for grupo in WHO_MORT_IDADES)


def _somar_oms(valores):
    """Soma linhas brutas (valor, idades, sexo): total e, se todas têm as faixas etárias, a soma por faixa."""
    if not valores:
        return None, None
    total = sum(r[0] for r in valores)
    idades = [r[1] for r in valores]
    return total, tuple(map(sum, zip(*idades))) if all(idades) else None


def _taxa_padronizada_oms(obitos_idades, pop_idades):
    if obitos_idades and pop_idades and all(p > 0 for p in pop_idades):
        return round(1e5 / sum(WHO_MORT_PESOS) * sum(o / p * peso for o, p, peso in zip(obitos_idades, pop_idades, WHO_MORT_PESOS)), 3)
    return None


def _medida_oms(medida: str, obitos, pop, sexo: str | None = None, faixa: int | None = None):
    """Valor de uma medida da OMS a partir das linhas brutas (valor, idades, sexo) de um país (ou de uma soma de países):
    o total, o de um sexo ("1" masculino, "2" feminino) ou o de uma faixa etária (0–4 … 85+). Óbitos sem linha naquele
    sexo valem 0; sem as faixas publicadas (formato de idade não padrão), a faixa fica vazia."""
    pop = [r for r in (pop or []) if sexo is None or r[2] == sexo]
    pop_total, pop_idades = _somar_oms(pop)
    if medida == "populacao":
        return pop_total if faixa is None else (pop_idades[faixa] if pop_idades else None)
    # Causa sem nenhuma linha no país e ano: vazia, como a coluna principal.
    if not obitos:
        return None
    todos = obitos
    obitos = [r for r in todos if sexo is None or r[2] == sexo]
    if obitos:
        total, idades = _somar_oms(obitos)
    else:
        total, idades = 0, ((0,) * len(WHO_MORT_FAIXAS) if all(r[1] for r in todos) else None)
    if medida == "taxa_padronizada":
        if faixa is None:
            return _taxa_padronizada_oms(idades, pop_idades)
        return round(idades[faixa] / pop_idades[faixa] * 1e5, 3) if idades and pop_idades and pop_idades[faixa] > 0 else None
    return total if faixa is None else (idades[faixa] if idades else None)


def _causas_oms(variavel):
    codigos = expandir_cids(variavel["coleta"].get("causa", []))
    if "AAA" in codigos:
        return ("AAA",)
    completos = {c for c in codigos if len(c) == 3}
    return tuple(c for c in codigos if len(c) == 3 or c[:3] not in completos)


def _valores_oms(bloco, alvos, alvos_idade):
    # Uma lista detalhada por país/ano nos arquivos publicados. Se coexistirem, prioriza-se a mais detalhada.
    lista = next((lista for lista in WHO_MORT_LISTAS if any(r["List"] == lista for r in bloco)), None)
    causas = defaultdict(lambda: defaultdict(list))
    soma_sem_aaa = defaultdict(int)
    total_aaa = defaultdict(int)
    resumo_externo = {"103": "Y34", "104": "Y349"}.get(lista)
    externos_resumidos = defaultdict(list)
    externos_detalhados = set()
    for r in bloco:
        codigo, sexo = r["Cause"], r["Sex"]
        if not WHO_MORT_CID.fullmatch(codigo) or (r["List"] != lista and (codigo != "AAA" or lista is not None)):
            continue
        valor = numero(r["Deaths1"])
        if valor is None:
            continue
        if codigo == "AAA":
            total_aaa[sexo] += valor
        else:
            soma_sem_aaa[sexo] += valor
        if codigo == resumo_externo:
            idades = _idades_oms(r, "Deaths") if WHO_MORT_EXTERNAS & alvos_idade else None
            externos_resumidos[sexo].append((valor, idades, sexo))
        elif codigo[:3] in WHO_MORT_EXTERNAS:
            externos_detalhados.add(sexo)
        if codigo[:3] in alvos:
            idades = _idades_oms(r, "Deaths") if codigo[:3] in alvos_idade else None
            causas[codigo[:3]][sexo].append((codigo, valor, idades))
    valores = defaultdict(list)
    incompletos = set()
    # Anexo da OMS: sem outras causas externas detalhadas, Y34 (103) ou Y349 (104) representa V00–Y89.
    sexos_resumidos = set(externos_resumidos) - externos_detalhados
    for categoria, sexos in causas.items():
        for sexo, linhas in sexos.items():
            if sexo in sexos_resumidos and categoria == "Y34":
                linhas = [linha for linha in linhas if linha[0] != resumo_externo]
            subtotal = [(valor, idades, sexo) for codigo, valor, idades in linhas if codigo == categoria]
            detalhes = [(valor, idades, sexo) for codigo, valor, idades in linhas if codigo != categoria]
            for codigo, valor, idades in linhas:
                if codigo != categoria:
                    valores[codigo].append((valor, idades, sexo))
            if subtotal and not detalhes:
                incompletos.add(categoria)
            fecha_com_aaa = sexo in total_aaa and total_aaa[sexo] == soma_sem_aaa[sexo]
            subtotal_repetido = (lista != "10M" and not fecha_com_aaa and subtotal and detalhes
                                  and sum(r[0] for r in subtotal) == sum(r[0] for r in detalhes))
            valores[categoria].extend(detalhes if subtotal_repetido else subtotal + detalhes)
    totais_externos = [r for sexo in sexos_resumidos for r in externos_resumidos[sexo]]
    return lista, valores, incompletos, totais_externos


def _coletar_mortalidade_oms(col: Coleta, variaveis: list[dict]) -> dict:
    """Uma leitura de cada ZIP usado para todas as causas, população e taxas da seleção."""
    anos = {str(ano) for ano in range(col.inicio.year, col.fim.year + 1)}
    ids_pop = {v["id"] for v in variaveis if v["coleta"]["medida"] == "populacao"}
    ids_taxa = {v["id"] for v in variaveis if v["coleta"]["medida"] == "taxa_padronizada"}
    alvos_por_var = {v["id"]: _causas_oms(v) for v in variaveis if v["id"] not in ids_pop}
    alvos = {c[:3] for codigos in alvos_por_var.values() for c in codigos}
    # Aba do mundo (opções de "Óbitos no mundo"): faixas etárias em todas as medidas, sexo e somas por continente/mundo.
    mundo_cfg = col.receita.get("mundo") or {}
    por_faixa = bool(mundo_cfg.get("faixa_etaria"))
    com_idade = ids_taxa | (set(alvos_por_var) if por_faixa else set())
    alvos_idade = {c[:3] for vid in com_idade for c in alvos_por_var[vid]}
    # Linhas brutas (valor, idades, sexo) de cada causa e da população, para os estratos e as somas da aba do mundo.
    col.oms_bruto = {vid: {} for vid in alvos_por_var}
    col.oms_pop = {}
    col.oms_reportou = set()
    vars_externas = {vid for vid, codigos in alvos_por_var.items() if any(c[:3] in WHO_MORT_EXTERNAS for c in codigos)}
    vars_todas_externas = {vid for vid in vars_externas if WHO_MORT_EXTERNAS.issubset(alvos_por_var[vid])}
    out = {v["id"]: {} for v in variaveis}

    nome = "mort_country_codes.zip"
    caminho = col.rede.baixar(WHO_MORT_BASE + nome, "who/" + nome, "internacional")
    col.who_nomes = {r["country"]: r["name"] for r in _linhas_oms(caminho)}
    registro = col.rede.registrar(WHO_MORT_BASE + nome, nome, "internacional", caminho, "lido", len(col.who_nomes))
    for vid in out:
        col.acesso(vid, registro)

    pop = {}
    if ids_pop or ids_taxa:
        idade_pop = bool(ids_taxa) or (por_faixa and bool(ids_pop))
        nome = "mort_pop.zip"
        caminho = col.rede.baixar(WHO_MORT_BASE + nome, "who/" + nome, "internacional")
        linhas_pop = defaultdict(list)
        for r in _linhas_oms(caminho):
            if _registro_nacional_oms(r, anos) and (valor := numero(r.get("Pop1"))) is not None:
                linhas_pop[(r["Country"], r["Year"])].append((valor, _idades_oms(r, "Pop") if idade_pop else None, r["Sex"]))
        pop = {chave: _somar_oms(linhas) for chave, linhas in linhas_pop.items()}
        col.oms_pop = dict(linhas_pop)
        for vid in ids_pop:
            out[vid].update({chave: valor for chave, (valor, _) in pop.items()})
        registro = col.rede.registrar(WHO_MORT_BASE + nome, nome, "internacional", caminho, "lido", sum(map(len, linhas_pop.values())))
        for vid in ids_pop | ids_taxa:
            col.acesso(vid, registro)

    vistos = set()
    for parte, (inicio, fim) in enumerate(WHO_MORT_PARTES, 1):
        if not alvos or fim < col.inicio.year or inicio > col.fim.year:
            continue
        nome = f"morticd10_part{parte}.zip"
        try:
            caminho = col.rede.baixar(WHO_MORT_BASE + nome, "who/" + nome, "internacional")
        except FileNotFoundError:
            col.avisos.append(f"OMS: arquivo {nome} indisponível. A parte correspondente do período fica sem valores.")
            continue
        linhas = (r for r in _linhas_oms(caminho) if _registro_nacional_oms(r, anos))
        lidas = 0
        for chave, registros in groupby(linhas, key=lambda r: (r["Country"], r["Year"])):
            if chave in vistos:
                raise ErroColeta(f"OMS: {nome} trouxe blocos repetidos para o mesmo país e ano.")
            vistos.add(chave)
            col.oms_reportou.add(chave)
            bloco = list(registros)
            lidas += len(bloco)
            lista, valores, incompletos, totais_externos = _valores_oms(bloco, alvos, alvos_idade)
            for vid, codigos in alvos_por_var.items():
                # O país/ano foi publicado. Uma causa sem detalhe suficiente ou sem valor informado fica vazia.
                combos_externos = not totais_externos or vid not in vars_externas or vid in vars_todas_externas
                combina = combos_externos and all(len(c) == 3 or c in valores or (lista == "104" and c[:3] not in incompletos) for c in codigos)
                if not combina:
                    out[vid][chave] = None
                    col.oms_bruto[vid][chave] = None
                    continue
                somandos = [r for c in codigos for r in valores.get(c, ())]
                if vid in vars_todas_externas:
                    somandos += totais_externos
                col.oms_bruto[vid][chave] = somandos
                total, idades = _somar_oms(somandos)
                if vid in ids_taxa:
                    _, popula = pop.get(chave, (None, None))
                    total = _taxa_padronizada_oms(idades, popula)
                out[vid][chave] = total
        registro = col.rede.registrar(WHO_MORT_BASE + nome, nome, "internacional", caminho, "lido", lidas)
        for vid in alvos_por_var:
            col.acesso(vid, registro)
    return out
# <<< conector:internacional


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Montagem da tabela final
# ════════════════════════════════════════════════════════════════════════════════════════════════
AGREGADORES_TEMPO = {"soma": sum, "media": lambda xs: sum(xs) / len(xs), "mediana": lambda xs: sorted(xs)[len(xs) // 2] if len(xs) % 2 else (sorted(xs)[len(xs) // 2 - 1] + sorted(xs)[len(xs) // 2]) / 2,
                     "maximo": max, "minimo": min}


def grao_da_var(v: dict, tabela: dict) -> str:
    chaves = [k[1] for k in list(tabela)[:50]]
    if not chaves or all(c == "" for c in chaves):
        return "estatico"
    tam = len(chaves[0])
    return {10: "dia", 7: "mes", 4: "ano"}.get(tam, "estatico")


def valor_area(col: Coleta, v: dict, tabela: dict, municipios: list[str], ini: date, fim: date) -> float | None:
    """Valor de uma variável por área numa célula (conjunto de municípios × intervalo de datas)."""
    x = _valor_area(col, v, tabela, municipios, ini, fim)
    return round(x, 4) if isinstance(x, float) else x


def _valor_area(col: Coleta, v: dict, tabela: dict, municipios: list[str], ini: date, fim: date) -> float | None:
    grao = col._graos.get(v["id"]) or grao_da_var(v, tabela)
    col._graos[v["id"]] = grao
    regra_tempo = v["coleta"].get("agregacao_temporal") or ("soma" if v["agregacao"] == "soma" and v["fonte"] in ("inpe", "mineracao") else "media")
    if v["id"] == "ibge_populacao":
        regra_tempo = "media"
    por_mun = {}
    for cm in municipios:
        if grao == "estatico":
            x = tabela.get((cm, ""))
            if x is not None:
                por_mun[cm] = x
            continue
        if grao == "dia":
            chaves = [d.isoformat() for d in dias_entre(ini, fim)]
        elif grao == "mes":
            chaves, (a, m) = [], (ini.year, ini.month)
            while (a, m) <= (fim.year, fim.month):
                chaves.append(f"{a:04d}-{m:02d}")
                a, m = mes_seguinte(a, m)
            if v["fonte"] == "sisab" and col.grao == "ano":
                chaves = [chaves[-1]]  # anual = competência de dezembro (ou a última do período)
        else:
            chaves = [f"{a:04d}" for a in range(ini.year, fim.year + 1)]
        xs = [tabela[(cm, c)] for c in chaves if tabela.get((cm, c)) is not None]
        if xs:
            por_mun[cm] = AGREGADORES_TEMPO[regra_tempo](xs)
    if not por_mun:
        return None
    regra = v["agregacao"]
    xs = list(por_mun.values())
    if len(municipios) == 1:
        return xs[0]
    if regra in ("soma", "contagem"):
        return sum(xs)
    if regra == "media-ponderada-pop":
        pesos = {cm: peso_populacional(col, cm) for cm in por_mun}
        total = sum(pesos.values())
        return sum(por_mun[cm] * pesos[cm] for cm in por_mun) / total if total else sum(xs) / len(xs)
    if regra in AGREGADORES_TEMPO:
        return AGREGADORES_TEMPO[regra](xs)
    distintos = set(xs)
    return xs[0] if len(distintos) == 1 else None


def peso_populacional(col: Coleta, cm: str) -> float:
    """Peso para médias ponderadas: população de 2022 (Censo) ou, na falta, a do ano mais recente coletado."""
    if (cm, "2022") in col.populacao and col.populacao[(cm, "2022")]:
        return col.populacao[(cm, "2022")]
    anos = sorted((a for (c, a) in col.populacao if c == cm), reverse=True)
    return (col.populacao.get((cm, anos[0])) or 0) if anos else 0


def pessoas_ano(col: Coleta, municipios: list[str], ini: date, fim: date, exigir_completa: bool = False) -> float | None:
    total, falta = 0.0, False
    for ano in range(ini.year, fim.year + 1):
        a, b = max(ini, date(ano, 1, 1)), min(fim, date(ano, 12, 31))
        frac = ((b - a).days + 1) / (366 if ano % 4 == 0 and (ano % 100 or ano % 400 == 0) else 365)
        for cm in municipios:
            p = col.populacao.get((cm, f"{ano:04d}"))
            if exigir_completa and (p is None or p <= 0):
                return None
            if p is None:
                falta = True
                continue
            total += p * frac
    return None if falta and total == 0 else round(total, 3)


def cobertura_registros_taxa(col: Coleta, fonte: str, agravo: str | None, muns: list[str],
                             inicio: date, fim: date, arquivos: set[str]) -> bool:
    """Confere se os arquivos que podem alimentar o numerador da célula foram lidos.
    Os nomes em arquivos (maiúsculos) são os registrados por ler_dbc após leitura ou validação do cache.
    """
    if not muns or inicio > fim:
        return False
    if fonte == "sinan":
        # A data do diagnóstico pode anteceder a data de notificação do arquivo.
        anos = range(inicio.year, max(fim.year, col.fim.year) + 1)
        return bool(agravo) and all(f"{agravo.upper()}BR{ano % 100:02d}.DBC" in arquivos for ano in anos)
    if fonte not in ("sih", "sim", "sinasc"):
        return False
    ufs = {col.uf(cm) for cm in muns}
    if "" in ufs:
        return False
    # SIH organiza os arquivos por UF do hospital; SIM e SINASC, por UF de residência.
    busca_em_todas_ufs = (fonte == "sih") == (col.referencia == "residencia")
    if busca_em_todas_ufs:
        ufs = set(UF_POR_CODIGO.values())
        if not ufs.issubset(col.ufs_busca):
            return False
    if fonte != "sih":
        prefixo = "DO" if fonte == "sim" else "DN"
        anos = range(inicio.year, fim.year + 1)
        return all(f"{prefixo}{uf}{ano}.DBC" in arquivos for ano in anos for uf in ufs)

    periodo = col.receita["periodo"]
    por_data_internacao = periodo.get("base_sih") == "data-internacao"
    if col.grao == "dia" and not por_data_internacao:
        return False
    fim_competencia = (fim.year, fim.month)
    if por_data_internacao:
        # Uma internação da célula pode ter sido faturada em qualquer competência posterior lida.
        fim_competencia = mes_seguinte(col.fim.year, col.fim.month, int(periodo.get("margem_competencias", 6)))
    ano, mes = inicio.year, inicio.month
    while (ano, mes) <= fim_competencia:
        if any(f"RD{uf}{ano % 100:02d}{mes:02d}.DBC" not in arquivos for uf in ufs):
            return False
        ano, mes = mes_seguinte(ano, mes)
    return True


def faixa_etaria(idade, cortes: list[int]) -> str | None:
    if idade is None:
        return None
    cortes = sorted(cortes)
    if cortes and idade < cortes[0]:  # cortes sem o 0: abaixo do primeiro não é a primeira faixa
        return f"<{cortes[0]}"
    for i, c in enumerate(cortes):
        prox = cortes[i + 1] if i + 1 < len(cortes) else None
        if prox is None or idade < prox:
            return f"{c}+" if prox is None else f"{c}-{prox - 1}"
    return None


def valor_estrato(estrato: str, d: dict, cfg_saida: dict) -> str:
    if estrato == "sexo":
        return d.get("sexo") or "I"
    if estrato == "faixa_etaria":
        return faixa_etaria(d.get("idade_anos"), cfg_saida.get("faixas_etarias") or [0, 15, 30, 45, 60, 75]) or "ignorada"
    if estrato == "raca_cor":
        return d.get("raca_cor") or "sem_informacao"
    if estrato == "carater_internacao":
        return d.get("carater_internacao") or ""
    if estrato == "ano":
        return (d.get("_data") or "")[:4]
    if estrato == "mes":
        return (d.get("_data") or "")[5:7]
    if estrato in ("cid3", "cid4"):
        cid = (d.get("cid10_principal") or d.get("causa_basica") or "").replace(".", "")
        return cid[: 3 if estrato == "cid3" else 4]
    if estrato == "procedimento":
        return d.get("procedimento_sigtap") or ""
    if estrato == "natureza_juridica":
        return d.get("natureza_juridica_grupo") or ""
    if estrato == "uti":
        return str(d.get("uso_uti", ""))
    if estrato == "desfecho":
        return "obito" if d.get("obito_hospitalar") == 1 else "alta"
    return ""


def definicao_grupo(c: dict, g: dict) -> dict:
    """Condições de um grupo. Em comparações só de doenças ou só de território, lista vazia = grupo vazio."""
    recortes = g.get("recortes") or []
    municipios = g.get("municipios") or []
    return {
        "recortes": set(recortes) if recortes or c.get("tipo") == "doencas" else None,
        "muns": set(municipios) if municipios or c.get("tipo") == "territorio" else None,
        "inicio": g.get("inicio") or None,
        "fim": g.get("fim") or None,
    }


def grupo_aceita(defn: dict, d: dict, mes: str) -> bool:
    """O registro atende a todas as condições do grupo (doença, mês AAAA-MM e município)?"""
    if defn["muns"] is not None and (d.get("_ref") or "") not in defn["muns"]:
        return False
    if defn["inicio"] or defn["fim"]:
        if not mes or not (defn["inicio"] or "0000-00") <= mes <= (defn["fim"] or "9999-99"):
            return False
    if defn["recortes"] is not None and not defn["recortes"].intersection(d.get("_recortes") or ()):
        return False
    return True


def grupos_de_cada_comparacao(col: Coleta, d: dict, mes: str) -> list[list[str]]:
    """Para cada comparação, os grupos (na ordem definida) a que o registro pertence."""
    return [[g["nome"] for g in c["grupos"] if grupo_aceita(defs[g["nome"]], d, mes)] for c, defs in zip(col.comparacoes, col.defs_grupos)]


def grupos_do_registro(col: Coleta, d: dict) -> list[tuple]:
    """Combinações de grupos (uma por comparação) a que o registro pertence; vazio = fora dos grupos.
    No agregado, o mês é o mesmo que posiciona o registro na grade de saída."""
    listas = grupos_de_cada_comparacao(col, d, (d.get("_periodo_data") or d.get("_data") or "")[:7])
    if any(not nomes for nomes in listas):
        return []
    return list(product(*listas)) if listas else [()]


def grupos_da_celula(col: Coleta, muns: list[str], ini: date, fim: date | None = None) -> list[tuple]:
    """Combinações de grupos válidas para uma unidade × período: o território do grupo precisa tocar a unidade
    e os meses do grupo precisam cruzar o período da linha."""
    fim = fim or ini
    mes_ini, mes_fim = ini.strftime("%Y-%m"), fim.strftime("%Y-%m")
    listas = []
    for c, defs in zip(col.comparacoes, col.defs_grupos):
        nomes = []
        for g in c["grupos"]:
            defn = defs[g["nome"]]
            if defn["muns"] is not None and not any(cm in defn["muns"] for cm in muns):
                continue
            if (defn["inicio"] or "0000-00") > mes_fim or (defn["fim"] or "9999-99") < mes_ini:
                continue
            nomes.append(g["nome"])
        if not nomes:
            return []
        listas.append(nomes)
    return list(product(*listas)) if listas else [()]


def municipios_do_grupo(col: Coleta, muns: list[str], combo: tuple) -> list[str]:
    for defs, nome in zip(col.defs_grupos, combo):
        alvo = defs[nome]["muns"]
        if alvo is not None:
            muns = [cm for cm in muns if cm in alvo]
    return muns


def recortes_do_combo(col: Coleta, combo: tuple) -> set[str] | None:
    """Recortes que contam numa combinação de grupos (interseção dos grupos que restringem doença); None = todos."""
    permitidos = None
    for defs, nome in zip(col.defs_grupos, combo):
        alvo = defs[nome]["recortes"]
        if alvo is not None:
            permitidos = set(alvo) if permitidos is None else permitidos & alvo
    return permitidos


def registrar_comparacoes(col: Coleta) -> list[str]:
    cols = []
    for c in col.comparacoes:
        definicao = "; ".join(f"{g['nome']} = {g.get('descricao') or ''}".strip(" =") for g in c["grupos"])
        col.registrar_coluna(c["coluna"], None, rotulo=f"Grupo de comparação ({c['tipo']})", fonte_primaria="Definição do usuário (grupos de comparação do Coletor LACIR)",
                             ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="grupo", tabela_codigo_filtro=definicao,
                             transformacao={"doencas": "grupo dos recortes CID/SIGTAP que o registro atende", "periodo": "grupo cujo intervalo de meses contém a data",
                                            "territorio": "grupo cujos municípios contêm o município de referência"}.get(
                                 c["tipo"], "grupo cujas condições (doença, meses e/ou municípios) o registro atende"))
        cols.append(c["coluna"])
    return cols


def nome_agregado(v: dict) -> str:
    if v["agregacao"] == "soma" and v["tipo"] == "binaria":
        return f"n_{v['coluna']}"
    if v["agregacao"] in ("soma", "media", "mediana"):
        return f"{v['coluna']}_{v['agregacao']}"
    return v["coluna"]


def montar_agregado(col: Coleta, registros: dict[str, list[dict]], areas: dict[str, dict]) -> tuple[list[str], list[list]]:
    """Linhas = unidade × período (× estratos); contagens completadas com zero."""
    estratos = list(col.saida.get("estratos") or [])
    comp_cols = registrar_comparacoes(col)
    cab = col.colunas_unidade() + col.colunas_periodo() + estratos + comp_cols
    for c in col.colunas_unidade() + col.colunas_periodo():
        territorial = c not in ("data", "data_mes", "ano", "mes")
        col.registrar_coluna(c, None, rotulo=c, fonte_primaria="IBGE, malha municipal; Ministério da Saúde, Regiões e Macrorregiões de Saúde 2024" if territorial else "Calendário civil (estrutura da coleta)",
                             ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="estrutura", transformacao="chave da unidade/período de saída",
                             documentacao=IBGE_MALHAS if territorial else "")
    for e in estratos:
        col.registrar_coluna(e, None, rotulo=f"Estrato: {e}", fonte_primaria="Derivado dos registros selecionados", ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="estrato", transformacao=f"valor de {e} no registro")
    unidades = col.unidades()
    mun_por_unidade = defaultdict(list)
    for cm in col.municipios:
        mun_por_unidade[col.unidade(cm)].append(cm)
    periodos = col.periodos()
    periodos_validos = set(periodos)
    fora_grade: dict[str, int] = defaultdict(int)
    fora_grupos: dict[str, int] = defaultdict(int)
    tem_doencas = any(defn["recortes"] is not None for defs in col.defs_grupos for defn in defs.values())
    contagens: dict[tuple, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    listas: dict[tuple, dict[str, list]] = defaultdict(lambda: defaultdict(list))
    niveis_estrato = {e: set() for e in estratos}
    colunas_contagem: list[tuple[str, dict]] = []
    colunas_campo: list[tuple[str, dict]] = []
    for fonte, linhas in registros.items():
        recortes = [v for v in col.vars.values() if v["fonte"] == fonte and v["coleta"].get("tipo") == "recorte"]
        campos = [v for v in col.vars.values() if v["fonte"] == fonte and v["coleta"].get("tipo") == "campo" and v["agregacao"] != "nao-agrega"]
        colunas_contagem += [(v["coluna"], v) for v in recortes]
        colunas_campo += [(nome_agregado(v), v) for v in campos]
        if not recortes:
            colunas_contagem.append((f"registros_{fonte.replace('-', '_')}", {"id": f"_total_{fonte}", "fonte": fonte, "rotulo_pt": f"Registros ({fonte.upper()})"}))
        for d in linhas:
            if d.get("_ref") not in col.set_municipios or not d.get("_periodo_data"):
                continue
            chave_p = col.periodo_de(d["_periodo_data"])
            if chave_p not in periodos_validos:
                fora_grade[fonte] += 1
                continue
            ev = tuple(valor_estrato(e, d, col.saida) for e in estratos)
            for e, x in zip(estratos, ev):
                niveis_estrato[e].add(x)
            combos_grupo = grupos_do_registro(col, d)
            if not combos_grupo:
                fora_grupos[fonte] += 1
                continue
            for g in combos_grupo:
                # Grupo definido por doença: a linha conta só os recortes do grupo.
                permitidos = recortes_do_combo(col, g)
                rids = [rid for rid in d.get("_recortes", []) if permitidos is None or rid in permitidos]
                chave = (col.unidade(d["_ref"]), chave_p, ev, g)
                contagens[chave]["_grupo_total"] += 1
                if not recortes:
                    contagens[chave][f"_total_{fonte}"] += 1
                for rid in rids:
                    contagens[chave][rid] += 1
                for v in campos:
                    x = d.get(v["coleta"].get("campo") if fonte == "sinan" else v["coluna"])
                    if x is not None and x != "":
                        listas[chave][v["id"]].append(float(x))
    for fonte, n in fora_grade.items():
        col.passo(fonte.upper(), "Grade de saída", None, n, "data do registro fora dos períodos de saída (ex.: competência no período, internação antes dele)", None)
    for fonte, n in fora_grupos.items():
        col.passo(fonte.upper(), "Grupos de comparação", None, n, "registro fora de todos os grupos definidos (doença, período ou território)", None)
    if "sexo" in niveis_estrato:
        niveis_estrato["sexo"] |= {"M", "F"}
    combos = [()]
    for e in estratos:
        combos = [c + (n,) for c in combos for n in sorted(niveis_estrato[e])]
    vars_area = [v for v in col.vars.values() if v["id"] in areas]
    tem_taxa = "deriv_taxa" in col.vars
    if tem_doencas:
        colunas_contagem.append(("n_registros_grupo", {"id": "_grupo_total", "fonte": "grupo", "rotulo_pt": "Registros do grupo de doenças"}))
    for nome, v in colunas_contagem:
        cab.append(nome)
        if v["id"] == "_grupo_total":
            col.registrar_coluna(nome, None, rotulo="Registros no grupo de doenças (cada registro uma vez por grupo)", fonte_primaria="; ".join(sorted({col.fontes.get(f, {}).get("fonte_primaria", f) for f in registros})),
                                 ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="grupo", transformacao="contagem de registros distintos que atendem a algum recorte do grupo, na célula")
        elif not v["id"].startswith("_total_"):
            col.registrar_coluna(nome, v, **col.resumo_acessos(v["fonte"]))
        else:
            col.registrar_coluna(nome, None, rotulo=v["rotulo_pt"], fonte_primaria=col.fontes.get(v["fonte"], {}).get("fonte_primaria", ""),
                                 ferramenta_extracao=ferramenta_dbc(), sistema=v["fonte"], transformacao="contagem de registros no território e período", **col.resumo_acessos(v["fonte"]))
    for nome, v in colunas_campo:
        cab.append(nome)
        col.registrar_coluna(nome, v, transformacao=f"{v.get('transformacao', '')}; agregado por {'soma' if v['agregacao'] == 'soma' else v['agregacao']} sobre a coorte da célula", **col.resumo_acessos(v["fonte"]))
    for v in vars_area:
        cab.append(v["coluna"])
        col.registrar_coluna(v["coluna"], v, transformacao=f"{v.get('transformacao', '')}; acima do município: {v['agregacao']}", **col.resumo_acessos(_chave_acesso(v)))
        if v["id"] + "__sigilo" in areas:
            cab.append(v["coluna"] + "_sigilo")
            col.registrar_coluna(v["coluna"] + "_sigilo", v, rotulo=v["rotulo_pt"] + " (sigilo: 1 = 'X' no SIDRA)", transformacao="1 se o IBGE omitiu o valor por sigilo")
    expos = [v for v in vars_area if v["fonte"] in ("pm25", "meteorologia", "inpe")]
    lags = [int(k) for k in (col.saida.get("lags") or []) if int(k) > 0]
    mm = int(col.saida.get("media_movel") or 0)
    if expos and ("deriv_lags" in col.vars or "deriv_media_movel" in col.vars):
        for v in expos:
            for k in lags if "deriv_lags" in col.vars else []:
                cab.append(f"{v['coluna']}_lag{k}")
                col.registrar_coluna(f"{v['coluna']}_lag{k}", v, rotulo=f"{v['rotulo_pt']} (defasagem {k})", transformacao=f"valor em t−{k} ({'dias' if col.grao == 'dia' else 'meses' if col.grao == 'mes' else 'anos'}) pelo calendário civil", **col.resumo_acessos(_chave_acesso(v)))
            if mm > 1 and "deriv_media_movel" in col.vars:
                cab.append(f"{v['coluna']}_mm{mm}")
                col.registrar_coluna(f"{v['coluna']}_mm{mm}", v, rotulo=f"{v['rotulo_pt']} (média móvel {mm})", transformacao=f"média de t−{mm - 1} a t; exige os {mm} valores", **col.resumo_acessos(_chave_acesso(v)))
    calend = [v for v in col.vars.values() if v["fonte"] == "calendario" and v["coleta"]["conector"] == "calendario"]
    cal_cols = []
    for v in calend:
        campo = v["coleta"]["campo"]
        if campo in ("data", "ano", "mes") and campo in cab:
            continue
        if campo == "harmonicos":
            for k in range(1, int(col.saida.get("harmonicos") or 2) + 1):
                cal_cols += [(f"sen{k}", v), (f"cos{k}", v)]
        elif v["tipo"] == "binaria" and col.grao != "dia":
            cal_cols.append((f"dias_{campo}", v))
        elif (campo in ("dia_semana", "data") and col.grao != "dia") or (campo in ("mes", "trimestre") and col.grao == "ano"):
            continue
        else:
            cal_cols.append((campo, v))
    for nome, v in cal_cols:
        cab.append(nome)
        col.registrar_coluna(nome, v, transformacao=v.get("transformacao", "") + ("; número de dias com a data no período" if nome.startswith("dias_") else ""))
    if tem_taxa:
        den_tipo = col.saida.get("denominador", "pessoas_ano")
        fator = int(col.saida.get("taxa_por") or 100000)
        cab.append("pessoas_ano" if den_tipo == "pessoas_ano" else ("populacao_periodo" if den_tipo == "populacao" else "denominador"))
        col.registrar_coluna(cab[-1], col.vars.get("ibge_pessoas_ano") or col.vars.get("ibge_populacao"), rotulo="Denominador: " + den_tipo,
                             transformacao="Σ população anual × fração do ano coberta pela célula" if den_tipo == "pessoas_ano" else "população do ano (média dos anos da célula)", **col.resumo_acessos("sidra:6579:9324"))
        for nome, v in colunas_contagem:
            cab.append(f"taxa_{nome}")
            col.registrar_coluna(f"taxa_{nome}", col.vars["deriv_taxa"], rotulo=f"Taxa: {v.get('rotulo_pt', nome)} por {fmt_int(fator)}", unidade=f"por {fmt_int(fator)} {'pessoas-ano' if den_tipo == 'pessoas_ano' else 'habitantes'}",
                                 transformacao=f"{nome} / {den_tipo} × {fator} (numerador e denominador em colunas próprias)")
    taxas = col.cfg.get("taxas_epidemiologicas") or []
    den_pop = "pessoas_ano_taxas"
    tem_den_pop = any(t["denominador"] == den_pop for t in taxas)
    if tem_den_pop:
        cab.append(den_pop)
        col.registrar_coluna(den_pop, col.vars.get("ibge_populacao"), rotulo="Pessoas-ano das taxas epidemiológicas", unidade="pessoas-ano",
                             transformacao="Σ população anual × fração do ano na célula, com população disponível para todos os municípios")
    indices = {nome: i for i, nome in enumerate(cab)} if taxas else {}
    arquivos = {fonte: {Path(item["arquivo"]).name.upper() for item in col.acessos.get(fonte, [])} for fonte in {t["fonte"] for t in taxas}}
    for taxa in taxas:
        nome, fonte = taxa["coluna"], taxa["fonte"]
        origem = col.fontes.get(fonte, {}).get("fonte_primaria", fonte)
        if taxa["denominador"] == den_pop:
            origem += " · IBGE, população residente"
        cab.append(nome)
        col.registrar_coluna(nome, None, rotulo=taxa["rotulo"], unidade=taxa["unidade"], fonte_primaria=origem,
                             ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="calculada",
                             transformacao=f"{taxa['numerador']} / {taxa['denominador']} × {taxa['fator']}; vazio quando faltam dados ou o denominador é zero",
                             **col.resumo_acessos(fonte))
    linhas = []
    for u in unidades:
        for p in periodos:
            ini, fim = col.dias_do_periodo(p)
            for g in grupos_da_celula(col, mun_por_unidade[u], ini, fim):
                muns = municipios_do_grupo(col, mun_por_unidade[u], g)
                celula = _linhas_celula(col, u, p, g, ini, fim, muns, combos, contagens, listas, colunas_contagem, colunas_campo,
                                        vars_area, areas, expos, lags, mm, cal_cols, tem_taxa)
                if taxas:
                    den = pessoas_ano(col, muns, ini, fim, exigir_completa=True) if tem_den_pop else None
                    cobertura = {(t["fonte"], t.get("agravo")) for t in taxas}
                    cobertura = {chave: cobertura_registros_taxa(col, *chave, muns, ini, fim, arquivos[chave[0]]) for chave in cobertura}
                    for linha in celula:
                        if tem_den_pop:
                            linha.append(den)
                        for t in taxas:
                            num = linha[indices[t["numerador"]]]
                            base = linha[indices[t["denominador"]]]
                            valido = cobertura[(t["fonte"], t.get("agravo"))] and num is not None and base is not None and base > 0
                            linha.append(round(num / base * t["fator"], 4) if valido else None)
                linhas += celula
    return cab, linhas


def _linhas_celula(col, u, p, g, ini, fim, muns, combos, contagens, listas, colunas_contagem, colunas_campo, vars_area, areas, expos, lags, mm, cal_cols, tem_taxa):
    linhas = []
    if True:  # (indentação preservada do laço original: unidade × período × grupos)
        if True:
            area_vals = []
            for v in vars_area:
                area_vals.append(valor_area(col, v, areas[v["id"]], muns, ini, fim))
                if v["id"] + "__sigilo" in areas:
                    area_vals.append(max([areas[v["id"] + "__sigilo"].get((cm, ""), 0) for cm in muns] or [0]))
            lag_vals = []
            for v in expos:
                for k in lags if "deriv_lags" in col.vars else []:
                    pi, pf = col.dias_do_periodo(col.deslocar(p, k))
                    lag_vals.append(valor_area(col, v, areas[v["id"]], muns, pi, pf))
                if mm > 1 and "deriv_media_movel" in col.vars:
                    xs = [valor_area(col, v, areas[v["id"]], muns, *col.dias_do_periodo(col.deslocar(p, k))) for k in range(mm)]
                    lag_vals.append(round(sum(xs) / mm, 4) if all(x is not None for x in xs) else None)
            cal_vals = []
            if cal_cols:
                nordeste = bool(muns) and all(MACRORREGIAO.get(col.uf(cm)) == "Nordeste" for cm in muns)
                dias = [calendario_dia(d, col.receita.get("calendario", {}), nordeste, int(col.saida.get("harmonicos") or 2)) for d in dias_entre(ini, fim)]
                for nome, v in cal_cols:
                    if nome.startswith("dias_"):
                        cal_vals.append(sum(dd[nome[5:]] for dd in dias))
                    elif nome.startswith(("sen", "cos")):
                        cal_vals.append(dias[0][nome] if col.grao == "dia" else round(sum(dd[nome] for dd in dias) / len(dias), 6))
                    else:
                        cal_vals.append(dias[0][nome])
            den = None
            if tem_taxa:
                den_tipo = col.saida.get("denominador", "pessoas_ano")
                if den_tipo == "pessoas_ano":
                    den = pessoas_ano(col, muns, ini, fim)
                else:
                    pops = [sum(col.populacao.get((cm, f"{a:04d}")) or 0 for cm in muns) for a in range(ini.year, fim.year + 1)]
                    den = sum(pops) / len(pops) if pops and all(pops) else None
            for combo in combos:
                chave = (u, p, combo, g)
                linha = col.valores_unidade(u) + col.valores_periodo(p) + list(combo) + list(g)
                cont = contagens.get(chave, {})
                linha += [int(cont.get(v["id"], 0)) for _, v in colunas_contagem]
                for _, v in colunas_campo:
                    xs = listas.get(chave, {}).get(v["id"], [])
                    linha.append((round(sum(xs), 4) if v["agregacao"] == "soma" else round(AGREGADORES_TEMPO[v["agregacao"]](xs), 4)) if xs else (0 if v["agregacao"] == "soma" else None))
                linha += area_vals + lag_vals + cal_vals
                if tem_taxa:
                    fator = int(col.saida.get("taxa_por") or 100000)
                    linha.append(den)
                    linha += [round(int(cont.get(v["id"], 0)) / den * fator, 4) if den else None for _, v in colunas_contagem]
                linhas.append(linha)
    return linhas


def _chave_acesso(v: dict) -> str:
    c = v["coleta"]
    if c["conector"] == "sidra":
        return f"sidra:{c['tabela']}:{c['variavel']}"
    if c["conector"] == "ibge_populacao":
        return "sidra:6579:9324"
    if c["conector"] in ("altitude", "sigmine", "anm_producao", "cnes_huf"):
        return v["id"] if c["conector"] != "cnes_huf" else "cnes"
    if c["conector"] == "anm_lavra":
        return "anm_portarias_lavra"
    return v["fonte"]


MICRODADO_COM_REGIAO = ("regiao-saude", "macro-saude", "uf", "macrorregiao")


def montar_microdado(col: Coleta, fonte: str, linhas_reg: list[dict], areas: dict[str, dict]) -> tuple[list[str], list[list]]:
    """Uma linha por registro; variáveis por área ligadas pelo município de referência e pela data do registro."""
    campos = [v for v in col.vars.values() if v["fonte"] == fonte and v["coleta"].get("tipo") == "campo"]
    recortes = [v for v in col.vars.values() if v["fonte"] == fonte and v["coleta"].get("tipo") == "recorte"]
    comp_cols = registrar_comparacoes(col)
    # De Região de Saúde para cima ("Linhas da tabela por" no site), cada registro ganha as colunas da sua unidade,
    # pelo município de referência (residência ou ocorrência). Município e total não acrescentam colunas.
    regiao = col.colunas_unidade() if col.saida.get("nivel") in MICRODADO_COM_REGIAO else []
    cab = [v["coluna"] for v in campos] + regiao + comp_cols
    for v in campos:
        col.registrar_coluna(v["coluna"], v, **col.resumo_acessos(fonte))
    for c in regiao:
        col.registrar_coluna(c, None, rotulo=c, fonte_primaria="IBGE, malha municipal; Ministério da Saúde, Regiões e Macrorregiões de Saúde 2024",
                             ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="estrutura", transformacao="unidade do município de referência do registro",
                             documentacao=IBGE_MALHAS)
    if recortes:
        for v in recortes:
            nome = f"recorte_{v['coluna']}"
            cab.append(nome)
            col.registrar_coluna(nome, v, rotulo=f"{v['rotulo_pt']} (0/1)", unidade="0/1", transformacao="1 se o registro atende ao recorte", **col.resumo_acessos(fonte))
    if "faixa_etaria" in (col.saida.get("estratos") or []) and any(v["coluna"] == "idade_anos" for v in campos):
        cab.append("faixa_etaria")
        col.registrar_coluna("faixa_etaria", None, rotulo="Faixa etária", fonte_primaria=col.fontes.get(fonte, {}).get("fonte_primaria", ""), ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema=fonte, transformacao=f"idade_anos em faixas {col.saida.get('faixas_etarias')}")
    por_cnes = getattr(col, "por_cnes", {})
    vars_area = [v for v in col.vars.values() if v["id"] in areas or v["id"] in por_cnes]
    for v in vars_area:
        cab.append(v["coluna"])
        liga = "CNES do registro" if v["id"] in por_cnes and fonte == "sih" else "município de referência do registro"
        col.registrar_coluna(v["coluna"], v, transformacao=f"{v.get('transformacao', '')}; ligado pelo {liga} e pela data", **col.resumo_acessos(_chave_acesso(v)))
    expos = [v for v in vars_area if v["fonte"] in ("pm25", "meteorologia", "inpe")]
    lags = [int(k) for k in (col.saida.get("lags") or []) if int(k) > 0] if "deriv_lags" in col.vars else []
    for v in expos:
        for k in lags:
            cab.append(f"{v['coluna']}_lag{k}")
            col.registrar_coluna(f"{v['coluna']}_lag{k}", v, rotulo=f"{v['rotulo_pt']} (defasagem {k})", transformacao=f"valor no dia/mês t−{k} da data do registro (calendário civil)")
    calend = [v for v in col.vars.values() if v["fonte"] == "calendario" and v["coleta"]["conector"] == "calendario"]
    cal_cols = []
    for v in calend:
        campo = v["coleta"]["campo"]
        if campo == "harmonicos":
            cal_cols += [f"sen{k}" for k in range(1, int(col.saida.get("harmonicos") or 2) + 1)] + [f"cos{k}" for k in range(1, int(col.saida.get("harmonicos") or 2) + 1)]
        else:
            cal_cols.append(campo)
    for nome in cal_cols:
        v = col.vars.get(f"cal_{nome}") or col.vars.get("cal_harmonicos")
        cab.append(f"cal_{nome}" if nome in cab else nome)
        col.registrar_coluna(cab[-1], v, transformacao=(v.get("transformacao", "") if v else "") + "; calculado na data do registro")
    linhas = []
    fora_grupos = 0
    for d in linhas_reg:
        if d.get("_ref") not in col.set_municipios:
            continue
        nomes_grupos = grupos_de_cada_comparacao(col, d, (d.get("_data") or "")[:7]) if comp_cols else []
        if any(not nomes for nomes in nomes_grupos):
            fora_grupos += 1
            continue
        linha = [d.get(v["coleta"]["campo"] if fonte == "sinan" else v["coluna"]) for v in campos]
        if regiao:
            linha += col.valores_unidade(col.unidade(d["_ref"]))
        if comp_cols:
            linha += [" + ".join(nomes) for nomes in nomes_grupos]
        if recortes:
            linha += [int(v["id"] in d.get("_recortes", [])) for v in recortes]
        if "faixa_etaria" in cab:
            linha.append(faixa_etaria(d.get("idade_anos"), col.saida.get("faixas_etarias") or [0, 15, 30, 45, 60, 75]))
        dt = date.fromisoformat(d["_data"]) if d.get("_data") else None
        for v in vars_area:
            if v["id"] in por_cnes and fonte == "sih":
                tab = por_cnes[v["id"]]
                x = tab.get((d.get("cnes"), f"{dt.year:04d}" if dt else "")) if (d.get("cnes"), "") not in tab else tab.get((d.get("cnes"), ""))
                linha.append(x if x is not None else 0)
            elif dt:
                linha.append(valor_area(col, v, areas[v["id"]], [d["_ref"]], dt, dt))
            else:
                linha.append(None)
        for v in expos:
            for k in lags:
                if dt:
                    alvo = dt - timedelta(days=k) if col._graos.get(v["id"]) == "dia" else date(*mes_seguinte(dt.year, dt.month, -k), 1)
                    fim_alvo = alvo if col._graos.get(v["id"]) == "dia" else ultimo_dia(alvo.year, alvo.month)
                    linha.append(valor_area(col, v, areas[v["id"]], [d["_ref"]], alvo, fim_alvo))
                else:
                    linha.append(None)
        if cal_cols:
            cd = calendario_dia(dt, col.receita.get("calendario", {}), MACRORREGIAO.get(col.uf(d["_ref"])) == "Nordeste", int(col.saida.get("harmonicos") or 2)) if dt else {}
            linha += [cd.get(n) for n in cal_cols]
        linhas.append(linha)
    if fora_grupos:
        col.passo(fonte.upper(), "Grupos de comparação", None, fora_grupos, "registro fora de todos os grupos definidos (doença, período ou território)", None)
    return cab, linhas


def montar_internacional(col: Coleta, tabelas: dict) -> tuple[list[str], list[list]]:
    vars_i = [v for v in col.vars.values() if v["fonte"] == "internacional"]
    paises_cfg = {p.upper() for p in (col.cfg.get("paises") or [])}
    who = getattr(col, "who_nomes", {})
    nomes = dict(getattr(col, "nomes_pais", {}))
    alternativas = col.cfg.get("nomes_paises") or {}
    for iso, alcunhas in alternativas.items():
        if alcunhas:
            nomes.setdefault(iso, alcunhas[0])
    # Os códigos numéricos da OMS vêm com nomes oficiais. Só nomes com um único ISO3 são cruzados.
    candidatos = defaultdict(set)
    for iso, nome in nomes.items():
        for alternativa in [nome, *alternativas.get(iso, [])]:
            if chave := norm_nome(alternativa):
                candidatos[chave].add(iso)
    iso_por_nome = {chave: next(iter(isos)) for chave, isos in candidatos.items() if len(isos) == 1}
    iso_oms = lambda pais: iso_por_nome.get(norm_nome(who.get(pais, "")))  # noqa: E731
    chaves = set()
    vars_oms = [v for v in vars_i if v["coleta"]["conector"] == "who_mortality"]
    for v in vars_i:
        if v["coleta"]["conector"] == "who_mortality":
            nova = {}
            for (pais, ano), x in tabelas[v["id"]].items():
                iso = iso_oms(pais)
                if iso:
                    nova[(iso, ano)] = x
            tabelas[v["id"]] = nova
        chaves |= set(tabelas.get(v["id"], {}))
    if "ibas_banimento_amianto" in tabelas:
        ibas = getattr(col, "ibas", {})
        for iso in paises_cfg or nomes.keys():
            if iso == "WLD" or iso not in nomes:
                continue
            nomes_ibas = {norm_nome(n) for n in [nomes[iso], *alternativas.get(iso, [])]}
            anos_ban = {ibas[n] for n in nomes_ibas if n in ibas and iso_por_nome.get(n) == iso}
            ano_ban = next(iter(anos_ban)) if len(anos_ban) == 1 else None
            for a in range(col.inicio.year, col.fim.year + 1):
                tabelas["ibas_banimento_amianto"][(iso, str(a))] = ano_ban
                chaves.add((iso, str(a)))

    # Aba do mundo (opções de "Óbitos no mundo"): linhas por país, continente e mundo; colunas por sexo e faixa etária.
    mundo_cfg = col.receita.get("mundo") or {}
    linhas_cfg = [n for n in (mundo_cfg.get("linhas") or ["pais"]) if n in ("pais", "continente", "mundo")] or ["pais"]
    somas = any(n != "pais" for n in linhas_cfg)
    por_sexo, por_faixa = bool(mundo_cfg.get("sexo")), bool(mundo_cfg.get("faixa_etaria"))
    anos = [str(a) for a in range(col.inicio.year, col.fim.year + 1)]
    # Linhas brutas da OMS por ISO3 (para os estratos e as somas) e quem reportou em cada ano.
    bruto = {v["id"]: {} for v in vars_oms}
    for vid in bruto:
        for (pais, ano), linhas_brutas in getattr(col, "oms_bruto", {}).get(vid, {}).items():
            if iso := iso_oms(pais):
                bruto[vid][(iso, ano)] = linhas_brutas
    pop_iso = {}
    for (pais, ano), linhas_brutas in getattr(col, "oms_pop", {}).items():
        if iso := iso_oms(pais):
            pop_iso.setdefault((iso, ano), []).extend(linhas_brutas)
    reportou = {(iso, ano) for (pais, ano) in getattr(col, "oms_reportou", set()) if (iso := iso_oms(pais))}
    reportou |= {chave for v in vars_oms for chave in tabelas.get(v["id"], {})}

    def colunas_da(v: dict) -> list[tuple[str, str | None, int | None, str]]:
        """(coluna, sexo, faixa, sufixo do rótulo) de cada coluna de uma variável na aba do mundo."""
        out = [(v["coluna"], None, None, "")]
        if v["coleta"]["conector"] == "who_mortality":
            if por_sexo:
                out += [(f"{v['coluna']}_{suf}", cod, None, f" ({nome})") for suf, cod, nome in WHO_MORT_SEXOS]
            if por_faixa:
                out += [(f"{v['coluna']}_{suf}", None, i, f" ({suf.replace('a', ' a ').replace('85mais', '85 ou mais')} anos)") for i, suf in enumerate(WHO_MORT_FAIXAS)]
        return out

    chaves_cab = ["iso3", "pais", "ano"] + (["nivel"] if somas else []) + (["situacao_oms"] if vars_oms else []) + (["paises_com_dado_oms", "paises_sem_dado_oms"] if vars_oms and somas else [])
    cab = chaves_cab + [c for v in vars_i for c, *_ in colunas_da(v)]
    for c in ("iso3", "pais", "ano"):
        col.registrar_coluna(c, None, rotulo=c, fonte_primaria="Fontes internacionais (chave de ligação)", ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="estrutura", transformacao="chave país × ano")
    extras_cab = {
        "nivel": "nível da linha: país, continente ou mundo",
        "situacao_oms": "reportou à OMS no ano, sem dado (não reportou) ou soma dos que reportaram",
        "paises_com_dado_oms": "países da soma que reportaram óbitos à OMS no ano",
        "paises_sem_dado_oms": "países da soma sem dado da OMS no ano (não entram na soma)",
    }
    for c in chaves_cab[3:]:
        col.registrar_coluna(c, None, rotulo=c, fonte_primaria="WHO Mortality Database (cobertura)", ferramenta_extracao=f"Script LACIR {SCRIPT_VERSAO}", sistema="estrutura", transformacao=extras_cab[c])
    for v in vars_i:
        for coluna, sexo, faixa, sufixo in colunas_da(v):
            if coluna == v["coluna"]:
                col.registrar_coluna(coluna, v, **col.resumo_acessos(v["id"]))
            else:
                col.registrar_coluna(coluna, {**v, "rotulo_pt": v["rotulo_pt"] + sufixo}, **col.resumo_acessos(v["id"]))

    def valores_oms(v: dict, isos: list[str], ano: str, soma: bool) -> list:
        """Colunas de uma variável da OMS para um país (soma=False) ou a soma dos países que reportaram."""
        medida = v["coleta"]["medida"]
        if not soma:
            iso = isos[0]
            ob, po = bruto.get(v["id"], {}).get((iso, ano)), pop_iso.get((iso, ano))
            principal = tabelas.get(v["id"], {}).get((iso, ano))
        else:
            # Só países com valor no ano; na taxa, também com a população publicada.
            usados = [iso for iso in isos if tabelas.get(v["id"], {}).get((iso, ano)) is not None]
            ob = None if medida == "populacao" else [r for iso in usados for r in (bruto.get(v["id"], {}).get((iso, ano)) or [])]
            po = [r for iso in usados for r in (pop_iso.get((iso, ano)) or [])]
            if not usados:
                principal = None
            elif medida == "taxa_padronizada":
                principal = _medida_oms(medida, ob, po)
            else:
                principal = sum(tabelas[v["id"]][(iso, ano)] for iso in usados)
        return [principal if c == v["coluna"] else (_medida_oms(medida, ob, po, sexo, faixa) if principal is not None else None)
                for c, sexo, faixa, _ in colunas_da(v)]

    def linha_de(iso: str, nome: str, ano: str, nivel: str, situacao: str | None, cobertura: tuple, isos: list[str], soma: bool) -> list:
        base = [iso, nome, int(ano)] + ([nivel] if somas else []) + ([situacao] if vars_oms else []) + (list(cobertura) if vars_oms and somas else [])
        for v in vars_i:
            if v["coleta"]["conector"] == "who_mortality":
                base += valores_oms(v, isos, ano, soma)
            else:
                base += [tabelas.get(v["id"], {}).get((iso, ano)) if iso else None for _ in colunas_da(v)]
        return base

    linhas = []
    universo = sorted(i for i in (set(alternativas) or set(paises_cfg)) if i != "WLD")
    if "pais" in linhas_cfg:
        chaves_pais = set(chaves)
        # Com dados da OMS, cada país escolhido entra em todos os anos; quem não reportou fica com a OMS vazia.
        if vars_oms:
            chaves_pais |= {(iso, ano) for iso in (paises_cfg or set(universo)) if iso != "WLD" for ano in anos}
        for iso, ano in sorted(chaves_pais):
            if paises_cfg and iso not in paises_cfg:
                continue
            if iso == "WLD" and "mundo" in linhas_cfg:
                continue
            situacao = ("reportou" if (iso, ano) in reportou else "sem dado (não reportou à OMS)") if vars_oms else None
            linhas.append(linha_de(iso, nomes.get(iso, ""), ano, "pais", situacao, (None, None), [iso], False))

    def linha_soma(iso: str, nome: str, nivel: str, membros: list[str], ano: str) -> list:
        com = sum((i, ano) in reportou for i in membros)
        sem = len(membros) - com
        return linha_de(iso, nome, ano, nivel, f"soma de {com} de {len(membros)} países que reportaram", (com, sem), membros, True)

    if "continente" in linhas_cfg:
        continentes = defaultdict(list)
        for iso, continente in (col.cfg.get("continentes") or {}).items():
            continentes[continente].append(iso)
        for continente in sorted(continentes):
            for ano in anos:
                linhas.append(linha_soma("", continente, "continente", sorted(continentes[continente]), ano))
    if "mundo" in linhas_cfg:
        for ano in anos:
            linhas.append(linha_soma("WLD", ROTULO_SOMA_MUNDO, "mundo", universo, ano))
    return cab, linhas


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Saídas: dados.xlsx (6 abas), dados.csv, lacir-coleta.json, LEIA-ME.txt
# ════════════════════════════════════════════════════════════════════════════════════════════════
def contexto_da_coleta(col: Coleta, n_linhas: int) -> dict:
    abas = {a["coluna"]: {"aba": a["aba"], "csv": a["csv"], "linhas": a["linhas"]} for a in getattr(col, "abas_comparacao", [])}
    cids, procs = {}, {}
    for v in col.vars.values():
        if not v.get("recorte") and v["coleta"]["conector"] != "who_mortality":
            continue
        cod = v.get("codigos") or {}
        for c in cod.get("cid") or []:
            cids.setdefault(c, v["rotulo_pt"].split(": ", 1)[-1])
        rotulos = {r[:10]: r[11:] for r in (cod.get("outros") or {}).get("rotulos_sigtap", [])}
        for p in cod.get("sigtap") or []:
            procs.setdefault(p, rotulos.get(p, ""))
    regioes = sorted({col.geo_mun.get(cm, ["", ""])[1] for cm in col.municipios} - {""})
    terr = col.receita["territorio"]
    rotulo = " + ".join(s.get("rotulo", "") for s in terr.get("selecoes", [])[:3]) or ("Internacional" if any(v["fonte"] == "internacional" for v in col.vars.values()) else "")
    if len(terr.get("selecoes", [])) > 3:
        rotulo += f" + {len(terr['selecoes']) - 3} seleções"
    denominadores = [v["rotulo_pt"] for v in col.vars.values() if v["id"] in ("ibge_populacao", "ibge_pessoas_ano", "ibge_populacao_2022", "sinasc_nascidos_vivos", "sisab_populacao_sisab")]
    fontes = sorted({v["fonte_primaria"] for v in col.vars.values()})
    modo = col.saida.get("modo")
    reg = [v["fonte"] for v in col.vars.values() if v.get("recorte")]
    if col.so_calendario_sem_territorio:
        unidade = {"mes": "mês"}.get(col.grao, col.grao)
    elif modo == "microdado":
        unidade = ({"sih": "internação (AIH)", "sim": "óbito", "sinasc": "nascido vivo", "sinan": "notificação", "painel-oncologia": "caso (Painel Oncologia)"}.get(reg[0], "registro") if reg else "registro")
    elif col.so_internacional:
        unidade = "país × ano"
    else:
        unidade = f"{col.saida.get('nivel')} × {col.grao}"
    return {
        "formato": FORMATO, "versao": FORMATO_VERSAO, "gerado_em": datetime.now().astimezone().isoformat(timespec="seconds"), "script_versao": SCRIPT_VERSAO,
        "linhas": n_linhas, "periodo_inicio": col.inicio.isoformat(), "periodo_fim": col.fim.isoformat(), "granularidade": col.grao,
        "cids": [{"codigo": k, "rotulo": v} for k, v in sorted(cids.items())], "procedimentos": [{"codigo": k, "rotulo": v} for k, v in sorted(procs.items())],
        "territorio_rotulo": rotulo, "macrorregioes": sorted({MACRORREGIAO.get(uf, "") for uf in col.ufs_territorio}), "ufs": col.ufs_territorio,
        "regioes_saude": regioes, "municipios_n": len(col.municipios),
        "referencia": "residência" if col.referencia == "residencia" else "ocorrência/internação",
        "estratos": list(col.saida.get("estratos") or []), "denominadores": denominadores, "fontes": fontes, "unidade_analise": unidade,
        "comparacoes": [{"coluna": c["coluna"], "tipo": c["tipo"], **abas.get(c["coluna"], {}),
                         "grupos": [{"nome": g["nome"], "descricao": g.get("descricao") or ""} for g in c["grupos"]]} for c in col.comparacoes],
        **({"mundo": [col.aba_mundo]} if getattr(col, "aba_mundo", None) else {}),
    }


def _celula(x):
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    return x


def ajustar_colunas(col: Coleta, cab: list[str], linhas: list[list]) -> tuple[list[str], list[list]]:
    """Aplica o que o usuário fez na prévia da tabela do site: colunas tiradas (saida.colunas_excluidas) e
    renomeadas (saida.colunas_renomeadas, nome original → novo). Tudo é calculado antes (taxas, defasagens);
    só a gravação muda. Os metadados acompanham o novo nome, e a aba "parametros" guarda a receita com os ajustes."""
    # Chaves que identificam a linha nunca saem (mesma regra da prévia do site).
    protegidas = {c for c in cab if c in ("codmun6", "cod_regiao_saude", "cod_macro_saude", "territorio", "data", "data_mes", "iso3")}
    protegidas |= {c["coluna"] for c in col.comparacoes if c["coluna"] in cab}
    if not any(c in cab for c in ("codmun6", "cod_regiao_saude", "cod_macro_saude", "territorio", "iso3")) and cab and cab[0] in ("uf", "macrorregiao"):
        protegidas.add(cab[0])
    if not any(c in cab for c in ("data", "data_mes")) and "ano" in cab:
        protegidas.add("ano")
    excluir = set(col.saida.get("colunas_excluidas") or []) - protegidas
    renomear = {k: v for k, v in (col.saida.get("colunas_renomeadas") or {}).items() if v and k != v}
    tiradas = [c for c in cab if c in excluir]
    if not tiradas and not any(c in renomear for c in cab):
        return cab, linhas
    manter = [i for i, c in enumerate(cab) if c not in excluir]
    if not manter:
        raise ErroColeta("A prévia tirou todas as colunas da tabela. Restaure ao menos uma no site e gere o script de novo.")
    novo_cab = [renomear.get(cab[i], cab[i]) for i in manter]
    if len(set(novo_cab)) != len(novo_cab):
        raise ErroColeta("Dois nomes de coluna ficaram iguais depois de renomear na prévia. Ajuste no site e gere o script de novo.")
    for c in tiradas:
        col.meta.pop(c, None)
    for i in manter:
        velho, novo = cab[i], renomear.get(cab[i], cab[i])
        if novo != velho and velho in col.meta:
            m = col.meta.pop(velho)
            m["variavel"] = novo
            m["transformacao"] = "; ".join(x for x in (m.get("transformacao"), f"coluna renomeada (nome original: {velho})") if x)
            col.meta[novo] = m
    aviso = f"Colunas tiradas na prévia do site (não gravadas): {', '.join(tiradas)}."
    if tiradas and aviso not in col.avisos:
        col.avisos.append(aviso)
    return novo_cab, [[linha[i] for i in manter] for linha in linhas]


def gravar_saidas(col: Coleta, cab: list[str], linhas: list[list], abas: list[dict] | None = None) -> dict:
    from openpyxl import Workbook
    from openpyxl.cell import WriteOnlyCell

    def gravar_linha(ws, valores):
        celulas = []
        for valor in valores:
            valor = _celula(valor)
            if isinstance(valor, str) and valor.startswith("="):
                celula = WriteOnlyCell(ws, value=valor)
                celula.data_type = "s"
                valor = celula
            celulas.append(valor)
        ws.append(celulas)

    pasta = col.pasta
    ctx = contexto_da_coleta(col, len(linhas))
    abas = abas or []
    # Colunas de todas as abas de dados, na ordem em que aparecem (as das comparações depois das da aba dados).
    colunas = list(dict.fromkeys([*cab, *(c for a in abas for c in a["cab"])]))
    metadados = [{k: col.meta[c].get(k, "") if k != "variavel" else c for k in ABAS_METADADOS["metadados"]} for c in colunas if c in col.meta]
    faltando = [c for c in colunas if c not in col.meta]
    if faltando:
        raise ErroColeta(f"Erro interno: colunas sem origem registrada: {', '.join(faltando)}")
    receita_json = json.dumps(col.receita, ensure_ascii=False)
    partes = [receita_json[i:i + 30000] for i in range(0, len(receita_json), 30000)]
    wb = Workbook(write_only=True)
    ws = wb.create_sheet("dados")
    gravar_linha(ws, cab)
    ini_xlsx, total_xlsx = time.time(), len(linhas) + sum(len(a["linhas"]) for a in abas)
    escritas = 0
    for l in linhas:
        gravar_linha(ws, l)
        escritas += 1
        if col.p and total_xlsx >= 2000 and (escritas % 2000 == 0 or escritas == total_xlsx):
            col.p.contagem("Gravando dados.xlsx", escritas, total_xlsx, ini_xlsx, "linhas")
    for a in abas:
        ws = wb.create_sheet(a["aba"])
        gravar_linha(ws, a["cab"])
        for l in a["linhas"]:
            gravar_linha(ws, l)
            escritas += 1
            if col.p and total_xlsx >= 2000 and (escritas % 2000 == 0 or escritas == total_xlsx):
                col.p.contagem("Gravando dados.xlsx", escritas, total_xlsx, ini_xlsx, "linhas")
    if col.p and total_xlsx >= 2000:
        col.p.limpar()
    ws = wb.create_sheet("metadados")
    ws.append(ABAS_METADADOS["metadados"])
    for m in metadados:
        gravar_linha(ws, (str(m.get(k, "")) for k in ABAS_METADADOS["metadados"]))
    ws = wb.create_sheet("proveniencia")
    ws.append(ABAS_METADADOS["proveniencia"])
    for p in col.rede.proveniencia:
        gravar_linha(ws, (p.get(k) for k in ABAS_METADADOS["proveniencia"]))
    ws = wb.create_sheet("fluxo")
    ws.append(ABAS_METADADOS["fluxo"])
    for f in col.fluxo:
        gravar_linha(ws, (f.get(k) for k in ABAS_METADADOS["fluxo"]))
    ws = wb.create_sheet("contexto")
    ws.append(ABAS_METADADOS["contexto"])
    for chave, valor in ctx.items():
        if isinstance(valor, list):
            if chave == "comparacoes":
                legivel = "; ".join(f"aba {c.get('aba') or c['coluna']}: " + " vs ".join(g["nome"] for g in c["grupos"]) for c in valor)
            elif chave == "mundo":
                legivel = "; ".join(f"aba {a['aba']} ({a['csv']}): {fmt_int(a['linhas'])} linhas, {a['unidade']}" for a in valor)
            else:
                legivel = "; ".join(f"{x['codigo']} {x['rotulo']}".strip() if isinstance(x, dict) else str(x) for x in valor)
            gravar_linha(ws, [chave, legivel[:30000], json.dumps(valor, ensure_ascii=False)[:32000]])
        else:
            gravar_linha(ws, [chave, str(valor), ""])
    ws = wb.create_sheet("parametros")
    ws.append(ABAS_METADADOS["parametros"])
    for i, parte in enumerate(partes, 1):
        gravar_linha(ws, [i, parte])
    tmp = pasta / "dados.xlsx.tmp"
    wb.save(tmp)
    os.replace(tmp, pasta / "dados.xlsx")
    for nome_csv, cab_csv, linhas_csv in [("dados.csv", cab, linhas), *((a["csv"], a["cab"], a["linhas"]) for a in abas)]:
        with open(pasta / nome_csv, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.writer(f)
            w.writerow(cab_csv)
            for l in linhas_csv:
                w.writerow(["" if x is None else x for x in l])
    documento = {"formato": FORMATO, "versao": FORMATO_VERSAO, "gerado_em": ctx["gerado_em"], "script_versao": SCRIPT_VERSAO, "linhas": len(linhas),
                 "metadados": metadados, "proveniencia": col.rede.proveniencia, "fluxo": col.fluxo,
                 "contexto": {k: v for k, v in ctx.items() if k not in ("formato", "versao", "gerado_em", "script_versao", "linhas")}, "parametros": col.receita}
    (pasta / "lacir-coleta.json").write_text(json.dumps(documento, ensure_ascii=False, indent=1), encoding="utf-8")
    (pasta / "LEIA-ME.txt").write_text(leia_me(col, ctx, metadados), encoding="utf-8")
    return ctx


def leia_me(col: Coleta, ctx: dict, metadados: list[dict]) -> str:
    instituicoes = sorted({m["fonte_primaria"] for m in metadados if m.get("fonte_primaria") and m.get("sistema") not in ("estrutura", "estrato")})
    ferramentas = sorted({m["ferramenta_extracao"] for m in metadados if m.get("ferramenta_extracao")})
    fontes_usadas = {v["fonte"] for v in col.vars.values()}
    limitacoes = sorted({lim for v in col.vars.values() for lim in v.get("limitacoes_pt") or []}
                        | {lim for fid, f in col.fontes.items() if fid in fontes_usadas for lim in f.get("limitacoes_pt") or []})
    linhas = [
        "LACIR · Coletor de variáveis", "=" * 40, "",
        f"Gerado em: {ctx['gerado_em']} · script {SCRIPT_VERSAO}{f' ({PACOTE})' if PACOTE else ''} · catálogo {col.cfg.get('catalogo_versao', '')}",
        f"Período: {ctx['periodo_inicio']} a {ctx['periodo_fim']} ({ctx['granularidade']}) · Território: {ctx['territorio_rotulo']} ({ctx['municipios_n']} municípios) · Referência: {ctx['referencia']}",
        f"Unidade de análise: {ctx['unidade_analise']} · Linhas: {ctx['linhas']}", "",
        "ARQUIVOS", "  dados.xlsx: aba 'dados' (tabela pura) + metadados, proveniencia, fluxo, contexto e parametros",
        "  dados.csv: a mesma aba 'dados' em CSV (UTF-8)",
        *[f"  aba '{a['aba']}' e {a['csv']}: comparação {a['coluna']} ({fmt_int(a['linhas'])} linhas; mesma tabela, separada pelos grupos)" for a in getattr(col, "abas_comparacao", [])],
        *([f"  aba '{col.aba_mundo['aba']}' e {col.aba_mundo['csv']}: variáveis do mundo ({fmt_int(col.aba_mundo['linhas'])} linhas, uma por país × ano; países escolhidos no site)"] if getattr(col, "aba_mundo", None) else []),
        "  lacir-coleta.json: metadados, proveniência, fluxo, contexto e receita (para reimportar no site)",
        "  cache/: arquivos baixados (pode apagar depois; serve para retomar)", "",
        "COMO CITAR AS FONTES (instituições detentoras dos dados)",
        *[f"  - {i}" for i in instituicoes], "",
        "FERRAMENTAS USADAS NA EXTRAÇÃO (para a seção de métodos)",
        *[f"  - {t}" for t in ferramentas], *([f"  - Pacote {PACOTE} (PyPI)"] if PACOTE else []), f"  - Python {platform.python_version()} ({platform.system()} {platform.machine()})", "",
        "LIMITAÇÕES", *[f"  - {l}" for l in limitacoes], "",
        "AVISOS DESTA COLETA", *([f"  - {a}" for a in col.avisos] or ["  (nenhum)"]), "",
        "Para o padrão de planilha do projeto (1 aba 'dados', sem formatação), use a aba 'dados' ou o dados.csv.",
        "Para preencher contexto, fluxograma e relatório no site, abra o dados.xlsx no Bioestatística LACIR.",
    ]
    return "\n".join(linhas) + "\n"


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Execução
# ════════════════════════════════════════════════════════════════════════════════════════════════
COLETORES_AREA = {
    "cnes": "coletar_cnes", "cnes_huf": "coletar_cnes_huf", "sisab": "coletar_sisab", "ibge_populacao": "coletar_populacao",
    "ibge_pessoas_ano": None, "sidra": "coletar_sidra_vars", "geo": "coletar_geo", "altitude": "coletar_altitude",
    "nasa_power": "coletar_nasa_power", "pm25": "coletar_pm25", "inpe": "coletar_inpe", "vigitel": "coletar_vigitel",
    "cfem": "coletar_cfem", "sigmine": "coletar_sigmine", "anm_producao": "coletar_anm_producao", "anm_lavra": "coletar_anm_lavra",
}
COLETORES_REGISTROS = {"sih": "coletar_sih", "sim": "coletar_sim", "sinasc": "coletar_sinasc", "sinan": "coletar_sinan", "painel": "coletar_painel"}
FONTE_DO_CONECTOR_REG = {"sih": "sih", "sim": "sim", "sinasc": "sinasc", "sinan": "sinan", "painel": "painel-oncologia"}


def pasta_da_coleta(base: Path, assinatura: str) -> Path:
    """Reaproveita a última coleta inacabada com a mesma receita; senão cria LACIR-coleta-AAAAMMDD-HHMM."""
    candidatas = sorted(base.glob("LACIR-coleta-*"), reverse=True)
    for c in candidatas:
        estado = c / "estado.json"
        if estado.exists():
            try:
                e = json.loads(estado.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if e.get("assinatura") == assinatura and e.get("status") != "concluida":
                return c
    nome = f"LACIR-coleta-{datetime.now():%Y%m%d-%H%M}"
    pasta, i = base / nome, 2
    while pasta.exists():
        pasta, i = base / f"{nome}-{i}", i + 1
    return pasta


def montar_tabelas(col: Coleta, registros: dict[str, list[dict]], areas: dict[str, dict]) -> tuple[list[str], list[list], list[dict]]:
    """Aba 'dados' = a tabela original, sem comparações. Cada comparação vira uma aba própria com a mesma estrutura,
    a coluna do grupo e só o que cai em algum grupo (no agregado, uma linha por unidade × período × grupo)."""
    def montar():
        if col.saida.get("modo") == "microdado" and registros:
            fonte = next(iter(registros))
            return montar_microdado(col, fonte, registros[fonte], areas)
        return montar_agregado(col, registros, areas)

    comparacoes, defs = col.comparacoes, col.defs_grupos
    col.comparacoes, col.defs_grupos = [], []
    cab, linhas = ajustar_colunas(col, *montar())
    col.passo("Saída", "Tabela final (aba dados)", None, None, "", len(linhas))
    abas, usados = [], set(ABAS_RESERVADAS)
    try:
        for c, d in zip(comparacoes, defs):
            col.comparacoes, col.defs_grupos = [c], [d]
            nome = nome_aba_comparacao(c, usados)
            antes = len(col.fluxo)
            cab_c, linhas_c = ajustar_colunas(col, *montar())
            # Os passos de leitura e grade já estão na aba dados; da comparação fica só quem saiu por estar fora dos grupos.
            col.fluxo[antes:] = [{**f, "etapa": f"Comparação '{nome}': grupos"} for f in col.fluxo[antes:] if f["etapa"] == "Grupos de comparação"]
            col.passo("Saída", f"Tabela da comparação (aba {nome})", None, None, "", len(linhas_c))
            abas.append({"aba": nome, "coluna": c["coluna"], "csv": f"dados_{c['coluna'].removeprefix('grupo_')}.csv", "cab": cab_c, "linhas": linhas_c})
    finally:
        col.comparacoes, col.defs_grupos = comparacoes, defs
    col.abas_comparacao = [{k: a[k] for k in ("aba", "coluna", "csv")} | {"linhas": len(a["linhas"])} for a in abas]
    return cab, linhas, abas


def montar_mundo(col: Coleta, tabelas_int: dict) -> dict:
    """Aba 'mundo': as variáveis internacionais (país × ano) de uma coleta que também tem dados do Brasil.
    Mesma tabela que montar_internacional grava sozinha na aba dados quando a coleta é só do mundo."""
    cab, linhas = ajustar_colunas(col, *montar_internacional(col, tabelas_int))
    col.passo("Saída", f"Tabela do mundo (aba {ABA_MUNDO})", None, None, "", len(linhas))
    col.aba_mundo = {"aba": ABA_MUNDO, "csv": CSV_MUNDO, "linhas": len(linhas), "unidade": "país × ano"}
    return {"aba": ABA_MUNDO, "csv": CSV_MUNDO, "cab": cab, "linhas": linhas}


def executar(cfg: dict, base_preferida: str | None = None, manter_dbc: bool = False, testar_rede: bool = True) -> Path:
    receita = cfg["receita"]
    if (receita.get("calendario", {}).get("indicadores_binarios")
            and receita["saida"].get("modo") == "agregado"
            and receita["periodo"].get("granularidade") != "dia"
            and any(v["id"] in ("cal_fim_de_semana", "cal_feriado_nacional") for v in cfg["variaveis"])):
        raise ErroColeta("Fim de semana e Feriado nacional como 0/1 exigem granularidade diária ou saída em microdado.")
    assinatura = hashlib.sha256(json.dumps(receita, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    global _PASTA_ATUAL, _BASE_ATUAL
    preferida = base_preferida or os.environ.get("LACIR_PASTA_SAIDA")
    base = escolher_pasta_base(preferida=preferida)
    _BASE_ATUAL = base
    dica_pasta = "" if preferida else dica_pasta_bloqueada(base)
    pasta = pasta_da_coleta(base, assinatura)
    retomando = (pasta / "estado.json").exists()
    separador = ("═" if _suporta("═", sys.stdout) else "=") * 72
    print(separador)
    print(f"LACIR · Coletor de variáveis {SCRIPT_VERSAO}" + (" · retomando a coleta anterior (o que já foi baixado não baixa de novo)" if retomando else ""))
    print(f"Pasta desta coleta (planilha final e tudo o mais ficam aqui):\n  {pasta}")
    with contextlib.suppress(OSError):
        print(f"Espaço livre nesse disco: {_fmt_espaco_mb(shutil.disk_usage(base).free / 1_048_576)}")
    if dica_pasta:
        print(f"! {dica_pasta}")
    print(separador, flush=True)
    # Antes de criar qualquer pasta: se a rede bloqueia o DATASUS (ex.: UFBA-VISITANTE), para aqui com a explicação.
    if testar_rede and not os.environ.get("LACIR_SEM_TESTE_DE_REDE"):
        diagnosticar_rede(cfg)
    verificar_espaco(pasta, float(cfg.get("estimativa_mb") or 50), manter_dbc=manter_dbc)  # antes de criar a pasta
    (pasta / "cache").mkdir(parents=True, exist_ok=True)
    _PASTA_ATUAL = pasta
    (pasta / "estado.json").write_text(json.dumps({"assinatura": assinatura, "status": "em_andamento", "inicio": datetime.now().isoformat()}), encoding="utf-8")
    conectores_reg = sorted({v["coleta"]["conector"] for v in cfg["variaveis"] if v["coleta"]["conector"] in COLETORES_REGISTROS})
    conectores_area = sorted({v["coleta"]["conector"] for v in cfg["variaveis"] if v["coleta"]["conector"] in COLETORES_AREA and COLETORES_AREA[v["coleta"]["conector"]]})
    internacional = any(v["fonte"] == "internacional" for v in cfg["variaveis"])
    nacionais = [v for v in cfg["variaveis"] if v["fonte"] != "internacional"]
    precisa_pop = any(v["agregacao"] == "media-ponderada-pop" for v in nacionais) or "deriv_taxa" in {v["id"] for v in nacionais}
    if precisa_pop and "ibge_populacao" not in conectores_area:
        conectores_area.append("ibge_populacao")
    etapas = len(conectores_reg) + len(conectores_area) + (1 if internacional else 0) + 2
    global _PROGRESSO_ATUAL
    p = Progresso(etapas)
    _PROGRESSO_ATUAL = p
    if "ferramenta_dbc" in globals() and FTP_HOST in hosts_da_coleta(cfg):
        print(f"Leitor .dbc: {ferramenta_dbc()}")
    print("Deixe esta janela aberta (pode minimizar). Se a internet cair, rode o mesmo comando: a coleta continua de onde parou.", flush=True)
    print(f"Para parar ou cancelar a qualquer momento, aperte {TECLA_PARAR}: aparece um menu para retomar, deixar para depois ou cancelar e apagar.", flush=True)
    rede = Rede(pasta / "cache", p)
    col = Coleta(cfg, pasta, rede, p)
    col.manter_dbc = manter_dbc
    col._graos = {}
    col.populacao = {}
    col.assinatura_filtro = hashlib.sha256(json.dumps({"m": col.municipios, "v": sorted(v["id"] for v in cfg["variaveis"]), "r": col.referencia}, sort_keys=True).encode()).hexdigest()[:16]
    registros: dict[str, list[dict]] = {}
    for conector in conectores_reg:
        fonte = FONTE_DO_CONECTOR_REG[conector]
        p.etapa(f"{col.fontes.get(fonte, {}).get('rotulo', fonte)}: baixando e filtrando registros")
        registros[fonte] = globals()[COLETORES_REGISTROS[conector]](col)
        p.info(f"{fmt_int(len(registros[fonte]))} registros na coorte")
    areas: dict[str, dict] = {}
    ordem = sorted(conectores_area, key=lambda c: (c != "ibge_populacao", c))
    for conector in ordem:
        p.etapa(f"Coletando {conector.replace('_', ' ')}")
        resultado = globals()[COLETORES_AREA[conector]](col)
        if conector == "ibge_populacao" and "ibge_populacao" not in col.vars:
            continue
        areas.update({k: v for k, v in resultado.items() if k in col.vars or k.endswith("__sigilo")})
    if "ibge_pessoas_ano" in col.vars and "ibge_pessoas_ano" not in areas:
        areas["ibge_pessoas_ano"] = {(cm, f"{a:04d}"): pessoas_ano(col, [cm], max(col.inicio, date(a, 1, 1)), min(col.fim, date(a, 12, 31)))
                                     for cm in col.municipios for a in range(col.inicio.year, col.fim.year + 1)}
        col.vars["ibge_pessoas_ano"]["coleta"]["agregacao_temporal"] = "soma"
    tabelas_int = {}
    if internacional:
        p.etapa("Coletando fontes internacionais (país × ano)")
        tabelas_int = coletar_internacional(col)
    p.etapa("Montando a tabela final")
    abas: list[dict] = []
    if col.so_internacional:
        cab, linhas = montar_internacional(col, tabelas_int)
        cab, linhas = ajustar_colunas(col, cab, linhas)
        col.passo("Saída", "Tabela final (aba dados)", None, None, "", len(linhas))
    else:
        cab, linhas, abas = montar_tabelas(col, registros, areas)
        if internacional:
            abas.append(montar_mundo(col, tabelas_int))
    p.info(f"{fmt_int(len(linhas))} linhas × {len(cab)} colunas" + "".join(f" · aba {a['aba']}: {fmt_int(len(a['linhas']))} linhas" for a in abas))
    p.etapa("Gravando dados.xlsx, dados.csv, lacir-coleta.json e LEIA-ME.txt")
    gravar_saidas(col, cab, linhas, abas)
    (pasta / "estado.json").write_text(json.dumps({"assinatura": assinatura, "status": "concluida", "fim": datetime.now().isoformat()}), encoding="utf-8")
    p.encerrar()
    # Concluída, esta pasta nunca é reaproveitada (rodar de novo cria outra): os temporários só ocupariam disco.
    liberado = 0.0
    if not manter_dbc and (pasta / "cache").exists():
        liberado = _mb_em_pasta(pasta / "cache")
        shutil.rmtree(pasta / "cache", ignore_errors=True)
    (pasta / "erro.txt").unlink(missing_ok=True)
    print("\n" + separador)
    baixado = f" · {fmt_mb(p.baixado)} baixados nesta execução" if p.baixado else ""
    print(f"Pronto em {fmt_tempo(time.time() - p.inicio)}{baixado}.")
    print("Arquivos salvos neste computador:")
    for arquivo in sorted(pasta.iterdir(), key=lambda a: (a.name != "dados.xlsx", a.name)):
        if arquivo.is_file() and arquivo.name != "estado.json":
            destaque = "  ← abra este no site Bioestatística LACIR" if arquivo.name == "dados.xlsx" else ""
            print(f"  {arquivo}  ({fmt_tamanho(arquivo.stat().st_size)}){destaque}")
    if liberado >= 0.1:
        print(f"Arquivos temporários da coleta apagados: {_fmt_espaco_mb(liberado)} liberados.")
    abrir = {"Darwin": f'open "{pasta}"', "Windows": f'explorer "{pasta}"'}.get(platform.system(), f'xdg-open "{pasta}"')
    print(f"Para abrir a pasta: {abrir}")
    for a in col.avisos:
        print(f"  ! {a}")
    print(separador)
    return pasta


def _registrar_erro(resumo: str, detalhes: str = "") -> Path | None:
    """Grava erro.txt (o que aconteceu + rastro técnico + ambiente) na pasta da coleta, para enviar a quem ajuda."""
    destino = _PASTA_ATUAL if _PASTA_ATUAL is not None and _PASTA_ATUAL.is_dir() else None
    if destino is None:
        return None
    arquivo = destino / "erro.txt"
    with contextlib.suppress(OSError):
        arquivo.write_text(
            f"LACIR · Coletor de variáveis {SCRIPT_VERSAO}\nQuando: {datetime.now().isoformat(timespec='seconds')}\n"
            f"Sistema: {platform.platform()} · Python {sys.version.split()[0]}\nPasta: {destino}\n{f'Pacote: {PACOTE}' if PACOTE else f'Script: {Path(sys.argv[0]).resolve()}'}\n\n"
            f"{resumo}\n\n{detalhes}".rstrip() + "\n", encoding="utf-8")
        return arquivo
    return None


def _parar_tela() -> None:
    if _PROGRESSO_ATUAL is not None:
        with contextlib.suppress(Exception):
            _PROGRESSO_ATUAL.encerrar()


def _onde_ficou(retomar: bool = True) -> str:
    if _PASTA_ATUAL is None or not _PASTA_ATUAL.is_dir():
        return "Nada foi gravado neste computador."
    texto = f"Pasta desta coleta: {_PASTA_ATUAL}"
    if retomar:
        texto += (f"\nO que já foi baixado continua lá. Para continuar, {_como_retomar()}." if COMANDO_PACOTE else
                  f"\nO que já foi baixado continua lá. Para continuar, rode o mesmo comando ({comando_do_script()}) na pasta do script: {Path(sys.argv[0]).resolve().parent}")
    return texto


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Quando a coleta para: guia com opções (retomar, deixar para depois, cancelar e apagar), com confirmação
# ════════════════════════════════════════════════════════════════════════════════════════════════
def _interativo() -> bool:
    """Dá para perguntar? (terminal de verdade; LACIR_SEM_PERGUNTAS=1 desliga, ex.: execução agendada)."""
    try:
        return bool(sys.stdin and sys.stdin.isatty() and sys.stdout.isatty()) and not os.environ.get("LACIR_SEM_PERGUNTAS")
    except (AttributeError, ValueError, OSError):
        return False


def _sem_acento(texto: str) -> str:
    return unicodedata.normalize("NFD", texto).encode("ascii", "ignore").decode().lower().strip()


def perguntar(pergunta: str, opcoes: dict[str, tuple[str, ...]]) -> str:
    """Lê a escolha até casar com uma opção (número ou palavra, sem ligar para acento e maiúscula). Ctrl+C ou fim da
    entrada devolvem "" (quem chamou trata como "deixar para depois")."""
    while True:
        try:
            resposta = _sem_acento(input(pergunta))
        except (EOFError, KeyboardInterrupt):
            print()
            return ""
        if not resposta:
            continue  # Enter sozinho (ou sobra da colagem do comando): pergunta de novo
        for chave, aceitas in opcoes.items():
            if resposta in aceitas:
                return chave
        print("  Não entendi. Digite só o número de uma das opções e aperte Enter.")


def _negrito(texto: str) -> str:
    return f"\x1b[1m{texto}\x1b[0m" if _VT_ATIVO and sys.stdout.isatty() and not os.environ.get("NO_COLOR") else texto


def _pasta_do_script() -> Path:
    return Path(sys.argv[0]).resolve().parent


def _como_retomar() -> str:
    if COMANDO_PACOTE:
        return "rode o mesmo comando de novo (no terminal, seta ↑ e Enter)"
    return f"rode o mesmo comando de novo ({comando_do_script()} na pasta {_pasta_do_script()})"


def menu_de_parada(tipo: str) -> str:
    """Depois da mensagem de erro: o que dá para fazer, em português claro. Devolve 'retomar', 'depois', 'cancelar'
    ou 'limpar' (apagar temporários de coletas antigas e retomar)."""
    pasta = _PASTA_ATUAL if _PASTA_ATUAL is not None and _PASTA_ATUAL.is_dir() else None
    linha = ("─" if _suporta("─", sys.stdout) else "-") * 72
    dica = {
        "rede": "Se a rede bloqueia o DATASUS (ex.: UFBA-VISITANTE), troque AGORA para outra rede (roteador do celular ou internet "
                "de casa) e só depois escolha [1].",
        "espaco": "Libere espaço no disco (esvazie a Lixeira, apague downloads grandes) e depois escolha [1].",
        "interrompido": "Você apertou Ctrl+C. Nada se perdeu.",
        "permissao": "Libere a pasta (veja a dica acima) e depois escolha [1].",
    }.get(tipo, "Se o problema já foi resolvido, escolha [1].")
    temporarios = 0.0
    base = _base_da_coleta(pasta) if pasta is not None else _BASE_ATUAL
    if tipo == "espaco" and base is not None:
        temporarios = sum(c["temporarios_mb"] for c in coletas_anteriores(base, pasta))
    while True:
        print(f"\n{linha}\n{_negrito('A COLETA PAROU. O que você quer fazer?')}\n{dica}\n")
        opcoes: dict[str, tuple[str, ...]] = {"retomar": ("1", "retomar", "r", "continuar", "tentar")}
        if pasta is not None:
            print("  [1] Retomar agora: continua de onde parou (o que já foi baixado não baixa de novo)")
        else:
            print("  [1] Tentar de novo agora")
        if temporarios >= 1:
            print(f"  [4] Apagar os temporários de coletas antigas (libera {_fmt_espaco_mb(temporarios)}) e retomar")
            opcoes["limpar"] = ("4", "limpar")
        if pasta is not None:
            print(f"  [2] Deixar para depois: guarda tudo; para continuar, {_como_retomar()}")
        else:
            print(f"  [2] Sair: para tentar mais tarde, {_como_retomar()}")
        opcoes["depois"] = ("2", "depois", "sair", "d")
        if pasta is not None:
            mb = _mb_em_pasta(pasta)
            print(f"  [3] Cancelar e apagar esta coleta: apaga a pasta {pasta} ({_fmt_espaco_mb(mb)} já baixados)")
            opcoes["cancelar"] = ("3", "cancelar", "apagar", "c")
        numeros = "/".join(sorted(a[0] for a in opcoes.values()))
        escolha = perguntar(f"\nDigite {numeros} (ou a palavra) e aperte Enter: ", opcoes) or "depois"
        if escolha != "cancelar":
            return escolha
        confirmacao = perguntar(f"\nTem certeza? Isso apaga {pasta} e tudo o que já foi baixado ({_fmt_espaco_mb(_mb_em_pasta(pasta))}). "
                                "Não dá para desfazer.\n  [1] Sim, apagar a coleta\n  [2] Não, voltar\nDigite 1 ou 2: ",
                                {"sim": ("1", "sim", "s"), "nao": ("2", "nao", "n", "voltar")})
        if confirmacao == "sim":
            return "cancelar"


def apagar_coleta(pasta: Path) -> float:
    mb = _mb_em_pasta(pasta)
    shutil.rmtree(pasta, ignore_errors=True)
    return mb


def _aguardar_downloads_parados(limite_s: float = CONECTAR_S + 10) -> None:
    """Antes de retomar: espera os downloads em segundo plano da tentativa anterior pararem (eles foram cancelados),
    para não gravarem no mesmo arquivo que a nova tentativa."""
    fim = time.time() + limite_s
    while time.time() < fim and any(t.name.startswith("lacir-baixa") and t.is_alive() for t in threading.enumerate()):
        time.sleep(0.2)


# ════════════════════════════════════════════════════════════════════════════════════════════════
# Armadilha do download duplicado: baixar de novo sem apagar o anterior faz o navegador salvar
# "lacir_coleta (1).py" ou "lacir_coleta-2.py", e o comando pode rodar a coleta ANTIGA.
# ════════════════════════════════════════════════════════════════════════════════════════════════
def _gerado_em(caminho: Path) -> str:
    try:
        texto = caminho.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    m = re.search(r'"gerado_em":\s*"([^"]+)"', texto)
    return m.group(1) if m else ""


def _data_legivel(iso: str) -> str:
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone().strftime("%d/%m/%Y às %H:%M")
    except ValueError:
        return iso


def scripts_mais_novos(proprio: Path | None = None) -> list[tuple[Path, str]]:
    """Outros lacir_coleta*.py na mesma pasta gerados no site DEPOIS deste (pela data gravada no script, não pela do
    arquivo, que muda ao copiar)."""
    proprio = (proprio or Path(sys.argv[0])).resolve()
    meu = str(CONFIG.get("gerado_em") or "")
    if not meu:
        return []
    out = []
    for outro in proprio.parent.glob("lacir_coleta*.py"):
        if outro.resolve() == proprio:
            continue
        data = _gerado_em(outro)
        if data and data > meu:
            out.append((outro, data))
    return sorted(out, key=lambda x: x[1], reverse=True)


def conferir_script_mais_novo() -> int | None:
    """Se houver um script mais novo ao lado, avisa e (no terminal) oferece rodar ele. Devolve o código de saída se
    rodou o outro; None para seguir com este."""
    novos = scripts_mais_novos()
    if not novos:
        return None
    novo, data = novos[0]
    este = Path(sys.argv[0]).resolve()
    print(f"! ATENÇÃO: nesta pasta há uma coleta gerada no site DEPOIS desta:\n"
          f"    mais nova: {novo.name}  (gerada em {_data_legivel(data)})\n"
          f"    esta:      {este.name}  (gerada em {_data_legivel(str(CONFIG.get('gerado_em')))})\n"
          "  Ao baixar de novo sem apagar o anterior, o navegador renomeia o arquivo novo (ex.: \"lacir_coleta (1).py\"), e o "
          "comando pode ter pegado o antigo.", flush=True)
    if not _interativo():
        print(f"  Seguindo com {este.name}. Para rodar a mais nova: {comando_do_script(arquivo=novo.name)}")
        return None
    escolha = perguntar(f"  [1] Rodar a mais nova ({novo.name})\n  [2] Continuar com esta ({este.name})\nDigite 1 ou 2: ",
                        {"novo": ("1", "nova", "mais nova"), "este": ("2", "esta", "continuar")})
    if escolha != "novo":
        return None
    cmd = (["uv", "run", str(novo)] if shutil.which("uv") else [sys.executable, str(novo)]) + sys.argv[1:]
    print(f"Rodando {novo}…\n", flush=True)
    return subprocess.call(cmd, cwd=str(novo.parent))


def _pasta_inacabada(base: Path) -> Path | None:
    assinatura = hashlib.sha256(json.dumps(CONFIG["receita"], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    pasta = pasta_da_coleta(base, assinatura)
    return pasta if pasta.exists() else None


def _rodar_uma_vez(args) -> tuple[int, str]:
    """Roda a coleta uma vez. Devolve (código de saída, tipo da parada): '' = terminou; 'fixo' = erro que tentar de
    novo não resolve (ex.: receita inválida); senão rede, espaco, interrompido, permissao ou outro."""
    global _PASTA_ATUAL, _BASE_ATUAL, _PROGRESSO_ATUAL
    _PASTA_ATUAL, _BASE_ATUAL, _PROGRESSO_ATUAL = None, None, None
    try:
        executar(CONFIG, args.saida, manter_dbc=args.manter_dbc, testar_rede=not args.sem_teste_de_rede)
        return 0, ""
    except ErroColeta as erro:
        _parar_tela()
        registro = _registrar_erro(f"ERRO: {erro}")
        print(f"\nERRO: {erro}\n{_onde_ficou(retomar=False)}" + (f"\nDetalhes gravados em: {registro}" if registro else ""))
        if isinstance(erro, ErroEspaco):
            return 1, "espaco"
        if isinstance(erro, ErroRede) or _PASTA_ATUAL is not None:
            return 1, "rede" if isinstance(erro, ErroRede) or "acessar" in str(erro) else "outro"
        return 1, "fixo"
    except KeyboardInterrupt:
        _parar_tela()
        print(f"\nInterrompido por você.\n{_onde_ficou(retomar=False)}")
        return 130, "interrompido"
    except PermissionError as erro:
        _parar_tela()
        registro = _registrar_erro(f"Sem permissão para gravar: {erro}", traceback.format_exc())
        print(f"\nERRO: sem permissão para gravar em {getattr(erro, 'filename', '') or 'uma pasta'} ({descrever_erro(erro)}).\n{dica_permissao()}\n"
              f"Ou escolha outra pasta: {comando_do_script('--saida CAMINHO')}  (ex.: uma pasta nova dentro da sua pasta pessoal)."
              + (f"\nDetalhes gravados em: {registro}" if registro else ""))
        return 1, "permissao"
    except OSError as erro:
        _parar_tela()
        if erro.errno == errno.ENOSPC:
            base = _base_da_coleta(_PASTA_ATUAL) if _PASTA_ATUAL else None
            livre = ""
            with contextlib.suppress(OSError):
                livre = f" (agora há {_fmt_espaco_mb(shutil.disk_usage(_PASTA_ATUAL or Path.home()).free / 1_048_576)} livres)"
            registro = _registrar_erro(f"Disco cheio{livre}: {erro}", traceback.format_exc())
            print(f"\nERRO: o disco encheu durante a coleta{livre}, ao gravar {getattr(erro, 'filename', '') or 'um arquivo'}.\n{_onde_ficou(retomar=False)}"
                  + (f"\n{sugestoes_de_espaco(base, _PASTA_ATUAL)}" if base else "")
                  + (f"\nDetalhes gravados em: {registro}" if registro else ""))
            return 1, "espaco"
        registro = _registrar_erro(f"Erro do sistema: {descrever_erro(erro)}", traceback.format_exc())
        print(f"\nERRO do sistema: {descrever_erro(erro)} ({getattr(erro, 'filename', '') or type(erro).__name__}).\n{_onde_ficou(retomar=False)}"
              + (f"\nDetalhes técnicos em: {registro}" if registro else ""))
        return 1, "outro"
    except Exception as erro:  # noqa: BLE001 (erro inesperado: mensagem curta na tela, rastro completo no erro.txt)
        _parar_tela()
        registro = _registrar_erro(f"Erro inesperado: {type(erro).__name__}: {erro}", traceback.format_exc())
        print(f"\nERRO inesperado no script: {type(erro).__name__}: {erro}\n{_onde_ficou(retomar=False)}"
              + (f"\nO rastro técnico completo está em: {registro}\nEnvie esse arquivo para quem te passou o script." if registro else
                 f"\nRastro técnico:\n{traceback.format_exc()}"))
        return 1, "outro"


def _guia_sem_terminal(tipo: str) -> None:
    """Sem como perguntar (saída redirecionada, execução agendada): as mesmas opções, como comandos."""
    print("\nO que fazer agora:")
    print(f"  Para continuar de onde parou: {_como_retomar()}.")
    if _PASTA_ATUAL is not None and _PASTA_ATUAL.is_dir():
        print(f"  Para desistir e apagar esta coleta ({_PASTA_ATUAL}): {comando_do_script('--cancelar')}")
    if tipo == "espaco":
        print(f"  Para apagar os temporários de coletas antigas: {comando_do_script('--limpar')}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="lacir-coletor" if PACOTE else "lacir_coleta.py", description="LACIR: coleta local das variáveis escolhidas no site.", add_help=False)
    parser.add_argument("--saida", help="pasta onde criar LACIR-coleta-… (padrão: Downloads → Área de Trabalho → ~/LACIR-dados)")
    parser.add_argument("--leitor-dbc", choices=["auto", "python"], default="auto", help="'python' força o descompressor embutido")
    parser.add_argument("--manter-dbc", action="store_true", help="mantém os .dbc brutos em cache/ após filtrar (usa bem mais disco)")
    parser.add_argument("--testar-rede", action="store_true", help="só testa se esta rede alcança os servidores da coleta (ex.: se bloqueia o FTP do DATASUS) e sai")
    parser.add_argument("--limpar", action="store_true", help="apaga os arquivos temporários (cache/) das coletas anteriores e sai; as planilhas ficam")
    parser.add_argument("--cancelar", action="store_true", help="desiste da coleta inacabada desta receita: apaga a pasta dela (pede confirmação)")
    parser.add_argument("--sim", action="store_true", help="com --cancelar: confirma sem perguntar")
    parser.add_argument("--sem-teste-de-rede", action="store_true", help="pula o teste de rede do início")
    parser.add_argument("--ajuda", "-h", "--help", action="help", help="mostra esta ajuda")
    args = parser.parse_args(argv)
    if args.leitor_dbc == "python":
        os.environ["LACIR_LEITOR_DBC"] = "python"
    if sys.version_info < (3, 10):
        print("Este script precisa do Python 3.10 ou mais novo. Rode com: " + ("uvx --python 3.12 lacir-coletor" if PACOTE else "uv run lacir_coleta.py"))
        return 2
    if "_modelo" in CONFIG:
        print("Este é o modelo do coletor: gere o script com a sua seleção no site Bioestatística LACIR (/variaveis).")
        return 2
    preparar_terminal()
    if args.limpar:
        base = escolher_pasta_base(preferida=args.saida or os.environ.get("LACIR_PASTA_SAIDA"))
        print(f"Limpando os arquivos temporários das coletas em {base}…")
        liberado = limpar_coletas(base)
        print(f"Pronto: {_fmt_espaco_mb(liberado)} liberados. Espaço livre agora: {_fmt_espaco_mb(shutil.disk_usage(base).free / 1_048_576)}.")
        return 0
    if args.cancelar:
        base = escolher_pasta_base(preferida=args.saida or os.environ.get("LACIR_PASTA_SAIDA"))
        pasta = _pasta_inacabada(base)
        if pasta is None:
            print(f"Não há coleta inacabada desta receita em {base}. Nada foi apagado.")
            return 0
        if not args.sim:
            if not _interativo():
                print(f"Para apagar {pasta} sem perguntar, rode: {comando_do_script('--cancelar --sim')}")
                return 1
            if perguntar(f"Apagar {pasta} ({_fmt_espaco_mb(_mb_em_pasta(pasta))})? Não dá para desfazer.\n  [1] Sim, apagar\n  [2] Não\nDigite 1 ou 2: ",
                         {"sim": ("1", "sim", "s"), "nao": ("2", "nao", "n")}) != "sim":
                print("Nada foi apagado.")
                return 0
        print(f"Coleta cancelada: {pasta} apagada ({_fmt_espaco_mb(apagar_coleta(pasta))} liberados).")
        return 0
    if args.testar_rede:
        resultado = diagnosticar_rede(CONFIG, so_relatorio=True)
        if resultado and not any(resultado.values()):
            print("Tudo certo: esta rede alcança todos os servidores desta coleta.")
        elif not resultado:
            print("Esta coleta não baixa nada da internet (só calendário ou colunas calculadas).")
        return 0
    # Pelo pacote não há arquivo .py baixado: a armadilha do "lacir_coleta (1).py" não existe.
    outro = None if PACOTE else conferir_script_mais_novo()
    if outro is not None:
        return outro
    while True:
        codigo, tipo = _rodar_uma_vez(args)
        if not tipo:
            return codigo
        if tipo == "fixo":
            return codigo
        if not _interativo():
            _guia_sem_terminal(tipo)
            return codigo
        escolha = menu_de_parada(tipo)
        if escolha in ("retomar", "limpar"):
            base = _base_da_coleta(_PASTA_ATUAL) if _PASTA_ATUAL is not None else _BASE_ATUAL
            if escolha == "limpar" and base is not None:
                print(f"Liberados {_fmt_espaco_mb(limpar_coletas(base, _PASTA_ATUAL))}.")
            _aguardar_downloads_parados()
            print("\nRetomando…\n", flush=True)
            continue
        if escolha == "cancelar" and _PASTA_ATUAL is not None:
            _aguardar_downloads_parados()
            print(f"\nColeta cancelada: {_PASTA_ATUAL} apagada ({_fmt_espaco_mb(apagar_coleta(_PASTA_ATUAL))} liberados). "
                  "Para começar de novo, rode o mesmo comando.")
            return 1
        if _PASTA_ATUAL is not None and _PASTA_ATUAL.is_dir():
            print(f"\nTudo guardado em {_PASTA_ATUAL}. Quando quiser continuar, {_como_retomar()}.")
        else:
            print(f"\nNada foi gravado. Quando quiser tentar de novo, {_como_retomar()}.")
        return codigo


if __name__ == "__main__":
    sys.exit(main())
