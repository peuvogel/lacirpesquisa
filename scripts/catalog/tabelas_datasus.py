"""Gera as tabelas oficiais do DATASUS usadas pelo coletor de variáveis (/variaveis) para ir além do catálogo curado:

- CID-10 completa (capítulos, grupos, categorias e subcategorias), da tabela publicada pelo DATASUS (CID10CSV.zip, versão 2008);
- SIGTAP (Tabela Unificada de Procedimentos do SUS): grupos, subgrupos, formas de organização, procedimentos (com a marca
  "principal na AIH"), ocupações (CBO), habilitações e serviços especializados;
- CNES (tabelas de conversão do TabWin, TAB_CNES.zip): especialidades de leito (CODLEITO), equipamentos e tipos de
  equipamento (TIPEQUIP + CODEQUIP) e tipos de estabelecimento (TP_UNID).

Saída: src/features/variables/data/{cid10,sigtap,cnes}.json (compactos, com URL e SHA-256 da fonte). Rodar de novo quando
sair uma competência nova do SIGTAP:

    uv run --no-project python scripts/catalog/tabelas_datasus.py --cnes

Opções: --cid10, --sigtap e --cnes-zip CAMINHO.zip usam arquivos já baixados (o TAB_CNES.zip tem 128 MB; --cnes baixa).
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import re
import urllib.request
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
SAIDA = RAIZ / "src" / "features" / "variables" / "data"
URL_CID10 = "http://www2.datasus.gov.br/cid10/V2008/downloads/CID10CSV.zip"
DIR_SIGTAP = "ftp://ftp2.datasus.gov.br/pub/sistemas/tup/downloads/"
UA = {"User-Agent": "LACIR-tabelas/1.0 (+Bioestatistica LACIR)"}
URL_TAB_CNES = "ftp://ftp.datasus.gov.br/dissemin/publicos/CNES/200508_/Auxiliar/TAB_CNES.zip"


def baixar(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=300) as r:
        return r.read()


def ultimo_sigtap() -> str:
    """URL do pacote mais recente da Tabela Unificada (TabelaUnificada_AAAAMM_vXXXX.zip)."""
    listagem = baixar(DIR_SIGTAP).decode("latin-1")
    nomes = sorted(set(re.findall(r"TabelaUnificada_\d{6}_v\d+\.zip", listagem)))
    if not nomes:
        raise SystemExit("Não encontrei TabelaUnificada_*.zip no FTP do SIGTAP.")
    return DIR_SIGTAP + nomes[-1]


def ler_csv(z: zipfile.ZipFile, nome: str) -> list[dict]:
    texto = z.read(nome).decode("latin-1")
    return list(csv.DictReader(io.StringIO(texto), delimiter=";"))


def cid10(dados: bytes, url: str) -> dict:
    z = zipfile.ZipFile(io.BytesIO(dados))
    capitulos = [[int(r["NUMCAP"]), r["CATINIC"], r["CATFIM"], r["DESCRICAO"].split(" - ", 1)[-1].strip()] for r in ler_csv(z, "CID-10-CAPITULOS.CSV")]
    grupos = [[r["CATINIC"], r["CATFIM"], r["DESCRICAO"].strip()] for r in ler_csv(z, "CID-10-GRUPOS.CSV")]
    # CLASSIF: "*" = categoria de manifestação (asterisco), "+" = etiologia (cruz).
    categorias = [[r["CAT"], r["DESCRICAO"].strip(), (r["CLASSIF"] or "").strip()] for r in ler_csv(z, "CID-10-CATEGORIAS.CSV")]
    subcategorias = [[r["SUBCAT"], r["DESCRICAO"].strip()] for r in ler_csv(z, "CID-10-SUBCATEGORIAS.CSV")]
    return {
        "fonte": {"rotulo": "CID-10, DATASUS (versão 2008)", "url": url, "sha256": hashlib.sha256(dados).hexdigest(),
                  "documentacao": "http://www2.datasus.gov.br/cid10/V2008/cid10.htm"},
        "capitulos": capitulos, "grupos": grupos, "categorias": categorias, "subcategorias": subcategorias,
    }


def fixo(z: zipfile.ZipFile, nome: str, cortes: list[tuple[int, int]]) -> list[list[str]]:
    """Lê um arquivo de largura fixa do SIGTAP (latin-1); `cortes` = (início, fim) 1-indexados, como no layout.txt."""
    linhas = z.read(nome).decode("latin-1").splitlines()
    return [[l[a - 1:b].strip() for a, b in cortes] for l in linhas if l.strip()]


def sigtap(dados: bytes, url: str) -> dict:
    z = zipfile.ZipFile(io.BytesIO(dados))
    competencia = re.search(r"TabelaUnificada_(\d{6})", url).group(1)
    aih = {p for p, reg in fixo(z, "rl_procedimento_registro.txt", [(1, 10), (11, 12)]) if reg == "03"}
    procedimentos = [[c, n, 1 if c in aih else 0] for c, n in fixo(z, "tb_procedimento.txt", [(1, 10), (11, 260)])]
    return {
        "fonte": {"rotulo": f"SIGTAP, Tabela Unificada de Procedimentos do SUS (competência {competencia[4:]}/{competencia[:4]})", "url": url,
                  "sha256": hashlib.sha256(dados).hexdigest(), "competencia": competencia, "documentacao": "http://sigtap.datasus.gov.br/"},
        "grupos": fixo(z, "tb_grupo.txt", [(1, 2), (3, 102)]),
        "subgrupos": [[g + s, n] for g, s, n in fixo(z, "tb_sub_grupo.txt", [(1, 2), (3, 4), (5, 104)])],
        "formas": [[g + s + f, n] for g, s, f, n in fixo(z, "tb_forma_organizacao.txt", [(1, 2), (3, 4), (5, 6), (7, 106)])],
        # [código, nome, 1 se o procedimento pode ser o principal de uma AIH (instrumento de registro 03)]
        "procedimentos": procedimentos,
        "ocupacoes": fixo(z, "tb_ocupacao.txt", [(1, 6), (7, 156)]),
        "habilitacoes": fixo(z, "tb_habilitacao.txt", [(1, 4), (5, 154)]),
        "servicos": fixo(z, "tb_servico.txt", [(1, 3), (4, 123)]),
    }


def cnv(z: zipfile.ZipFile, nome: str) -> list[tuple[str, list[str]]]:
    """Tabela de conversão do TabWin: 1ª linha = quantidade e largura; depois índice, rótulo e código(s)."""
    alvo = next(n for n in z.namelist() if n.lower().endswith("/" + nome.lower()) or n.lower() == nome.lower())
    out = []
    for linha in z.read(alvo).decode("latin-1").splitlines()[1:]:
        # Largura fixa: o rótulo pode encostar no código (um espaço só); o código é sempre o último campo.
        m = re.match(r"^\s*\d+\s+(.+?)\s+(\S+)\s*$", linha)
        if m:
            out.append((m.group(1).strip(), [c for c in m.group(2).split(",") if c]))
    return out


def cnes(dados: bytes, url: str) -> dict:
    z = zipfile.ZipFile(io.BytesIO(dados))
    leitos = [[codigos[0], rotulo] for rotulo, codigos in cnv(z, "Esp_leit.CNV") if re.fullmatch(r"\d{2}", codigos[0])]
    tipos, equipamentos = [], []
    for rotulo, codigos in cnv(z, "equipam2508.cnv"):
        if (t := re.match(r"^(\d{2})-Tipo-(.+)$", rotulo)):
            tipos.append([t.group(1), t.group(2).strip()])
        elif (e := re.match(r"^(\d{4})-(.+)$", rotulo)):
            equipamentos.append([e.group(1), e.group(2).strip()])
    estabelecimentos = [[c, rotulo] for rotulo, codigos in cnv(z, "TP_ESTAB.CNV") for c in codigos if re.fullmatch(r"\d{2}", c)]
    return {
        "fonte": {"rotulo": "CNES, tabelas de conversão do TabWin (TAB_CNES.zip)", "url": url, "sha256": hashlib.sha256(dados).hexdigest(),
                  "arquivos": ["Esp_leit.CNV (CODLEITO)", "equipam2508.cnv (TIPEQUIP + CODEQUIP, a partir de 08/2025)", "TP_ESTAB.CNV (TP_UNID)"],
                  "documentacao": "https://cnes.datasus.gov.br/"},
        "leitos": leitos, "tiposEquipamento": tipos, "equipamentos": equipamentos, "estabelecimentos": estabelecimentos,
    }


def gravar(nome: str, dados: dict) -> None:
    caminho = SAIDA / nome
    caminho.write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{caminho.relative_to(RAIZ)}: {caminho.stat().st_size / 1024:.0f} KB")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--cid10", help="CID10CSV.zip já baixado")
    parser.add_argument("--sigtap", help="TabelaUnificada_AAAAMM_vXXXX.zip já baixado")
    parser.add_argument("--cnes", action="store_true", help="também gera cnes.json (baixa o TAB_CNES.zip, 128 MB)")
    parser.add_argument("--cnes-zip", help="TAB_CNES.zip já baixado (gera cnes.json)")
    parser.add_argument("--so-cnes", action="store_true", help="só o cnes.json")
    args = parser.parse_args()
    if args.cnes or args.cnes_zip or args.so_cnes:
        gravar("cnes.json", cnes(Path(args.cnes_zip).read_bytes() if args.cnes_zip else baixar(URL_TAB_CNES), URL_TAB_CNES))
    if args.so_cnes:
        return
    dados_cid = Path(args.cid10).read_bytes() if args.cid10 else baixar(URL_CID10)
    gravar("cid10.json", cid10(dados_cid, URL_CID10))
    url_sigtap = DIR_SIGTAP + Path(args.sigtap).name if args.sigtap else ultimo_sigtap()
    dados_sigtap = Path(args.sigtap).read_bytes() if args.sigtap else baixar(url_sigtap)
    gravar("sigtap.json", sigtap(dados_sigtap, url_sigtap))


if __name__ == "__main__":
    main()
