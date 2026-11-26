"""Gera a cobertura do WHO Mortality Database por país usada pelo coletor de variáveis (/variaveis): para cada país, os
anos em que ele enviou à OMS óbitos nacionais por causa (CID-10). O site usa a tabela para dizer, nas opções de "Óbitos
no mundo", quantos países ficam sem dado no período (eles entram na aba mundo como linha marcada "sem dado").

Saída: src/features/variables/data/whoMortalityCoverage.json (compacto, com URL e SHA-256 de cada arquivo). Rodar de
novo quando a OMS publicar uma atualização (a data aparece em whoMortalityCauses.json):

    python3 -I scripts/catalog/oms_cobertura.py --pasta /caminho/para/uma/pasta/vazia

A pasta guarda os ZIPs baixados (~60 MB); se eles já estiverem lá, não baixa de novo.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
SAIDA = RAIZ / "src" / "features" / "variables" / "data" / "whoMortalityCoverage.json"
BASE = "https://cdn.who.int/media/docs/default-source/world-health-data-platform/mortality-raw-data/"
PARTES = [f"morticd10_part{i}.zip" for i in range(1, 7)]
CODIGOS = "mort_country_codes.zip"
LISTAS_CID10 = {"101", "103", "104", "10M"}
UA = {"User-Agent": "LACIR-tabelas/1.0 (+Bioestatistica LACIR)"}


def baixar(nome: str, pasta: Path) -> Path:
    caminho = pasta / nome
    if not caminho.exists():
        print(f"baixando {nome}…", flush=True)
        with urllib.request.urlopen(urllib.request.Request(BASE + nome, headers=UA), timeout=600) as r:
            caminho.write_bytes(r.read())
    return caminho


def sha256(caminho: Path) -> str:
    h = hashlib.sha256()
    with caminho.open("rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def linhas(caminho: Path):
    with zipfile.ZipFile(caminho) as z, z.open(z.namelist()[0]) as f, io.TextIOWrapper(f, encoding="latin-1") as texto:
        yield from csv.DictReader(texto)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--pasta", required=True, type=Path, help="pasta para os ZIPs da OMS")
    args = parser.parse_args()
    args.pasta.mkdir(parents=True, exist_ok=True)

    nomes = {r["country"]: r["name"].strip() for r in linhas(baixar(CODIGOS, args.pasta))}
    anos: dict[str, set[int]] = defaultdict(set)
    arquivos = []
    for nome in PARTES:
        caminho = baixar(nome, args.pasta)
        arquivos.append([BASE + nome, sha256(caminho)])
        for r in linhas(caminho):
            # Registro nacional (sem recorte de estado ou subdivisão), numa lista da CID-10.
            if r.get("Admin1") or r.get("SubDiv") or r.get("List") not in LISTAS_CID10:
                continue
            ano = r.get("Year", "")
            if ano.isdigit():
                anos[r["Country"]].add(int(ano))
        print(f"{nome}: {len(anos)} países até aqui", flush=True)

    paises = sorted([codigo, nomes.get(codigo, codigo), sorted(lista)] for codigo, lista in anos.items())
    dados = {
        "fonte": {"rotulo": "WHO Mortality Database (dados brutos, CID-10)", "url": BASE, "documentacao": "https://www.who.int/data/data-collection-tools/who-mortality-database",
                  "arquivos": arquivos + [[BASE + CODIGOS, sha256(args.pasta / CODIGOS)]]},
        # [código da OMS, nome em inglês, anos com óbitos nacionais por causa]
        "paises": paises,
    }
    SAIDA.write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{SAIDA.relative_to(RAIZ)}: {len(paises)} países, {SAIDA.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
