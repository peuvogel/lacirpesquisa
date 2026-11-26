"""Receita compacta do site → CONFIG do motor.

O site (Bioestatística LACIR, /variaveis) manda só o que não está no pacote: a receita como diferença de um padrão
(JSON Merge Patch, RFC 7386), as variáveis e fontes que mudaram desde a publicação desta versão e alguns números.
Tudo em JSON → deflate (sem cabeçalho) → base64url, com o prefixo "L1". Aqui o caminho inverso, com as tabelas fixas
do pacote (catálogo, municípios, sedes, países), remonta exatamente o CONFIG que o script colado teria; os testes do
site comparam os dois (src/features/variables/collectorPackage.test.ts).
"""
from __future__ import annotations

import base64
import binascii
import copy
import json
import zlib
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from importlib import resources

PREFIXO = "L1"
SITE = "Bioestatística LACIR · Coletor de variáveis"
VARIAVEL_DISTANCIA = "sih_distancia_res_int_km"


class ReceitaInvalida(ValueError):
    """A receita colada não é uma receita do site (cortada, de outra versão ou digitada errado)."""


@lru_cache(maxsize=None)
def dados(nome: str) -> dict:
    return json.loads(resources.files("lacir_coletor").joinpath("dados", nome).read_text(encoding="utf-8"))


def parece_receita(texto: str) -> bool:
    return texto.startswith(PREFIXO) and len(texto) > 8 and all(c.isalnum() or c in "-_" for c in texto)


def decodificar(texto: str) -> dict:
    texto = texto.strip()
    if not parece_receita(texto):
        raise ReceitaInvalida("isto não parece uma receita do site (ela começa com L1 e só tem letras, números, - e _).")
    corpo = texto[len(PREFIXO):]
    try:
        bruto = base64.urlsafe_b64decode(corpo + "=" * (-len(corpo) % 4))
        objeto = json.loads(zlib.decompress(bruto, wbits=-15).decode("utf-8"))
    except (binascii.Error, zlib.error, UnicodeDecodeError, ValueError) as erro:
        raise ReceitaInvalida("a receita está incompleta ou foi alterada. Copie o comando de novo no site.") from erro
    if not isinstance(objeto, dict):
        raise ReceitaInvalida("a receita não tem o formato esperado.")
    return objeto


def aplicar_patch(base, patch):
    """JSON Merge Patch (RFC 7386): objeto mescla chave a chave, null apaga, o resto substitui."""
    if not isinstance(patch, dict):
        return copy.deepcopy(patch)
    saida = copy.deepcopy(base) if isinstance(base, dict) else {}
    for chave, valor in patch.items():
        if valor is None:
            saida.pop(chave, None)
        else:
            saida[chave] = aplicar_patch(saida.get(chave), valor)
    return saida


def _iso_ms(ms: int) -> str:
    """Igual a Date.prototype.toISOString(): UTC com milissegundos e Z."""
    instante = datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(milliseconds=int(ms))
    return instante.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def municipios_da_escolha(escolha: dict, geo: dict) -> list[str]:
    """Mesma regra de municipiosDaEscolha (territorySelection.ts)."""
    tipo, codigo = escolha.get("tipo"), escolha.get("codigo")
    todos = geo["municipios"]
    if tipo == "brasil":
        return list(todos)
    if tipo == "macrorregiao":
        ufs = set(geo["macrorregioes"].get(codigo, []))
        return [c for c, m in todos.items() if m[1] in ufs]
    if tipo == "uf":
        return [c for c, m in todos.items() if m[1] == codigo]
    if tipo == "macro-saude":
        return [c for c, m in todos.items() if m[3] == codigo]
    if tipo == "regiao-saude":
        return [c for c, m in todos.items() if m[2] == codigo]
    if tipo == "municipio":
        return [codigo] if codigo in todos else []
    return []


def resolver_territorio(selecoes: list[dict], geo: dict) -> list[str]:
    """União das escolhas menos as exclusões, em ordem (resolveTerritory)."""
    conjunto: set[str] = set()
    for escolha in selecoes:
        if not escolha.get("excluir"):
            conjunto.update(municipios_da_escolha(escolha, geo))
    for escolha in selecoes:
        if escolha.get("excluir"):
            conjunto.difference_update(municipios_da_escolha(escolha, geo))
    return sorted(conjunto)


def _completar_territorio(receita: dict, geo: dict) -> None:
    """Municípios que o site tirou da receita por serem dedutíveis: os de cada grupo (das escolhas do grupo) e os do
    território (escolhas + grupos), como em applyComparisons."""
    territorio = receita.setdefault("territorio", {})
    comparacoes = receita.get("comparacoes") or []
    for comparacao in comparacoes:
        for grupo in comparacao.get("grupos") or []:
            if "municipios" not in grupo and (grupo.get("selecoes") or comparacao.get("tipo") == "territorio"):
                grupo["municipios"] = resolver_territorio(grupo.get("selecoes") or [], geo)
    if "municipios" not in territorio:
        uniao = set(resolver_territorio(territorio.get("selecoes") or [], geo))
        for comparacao in comparacoes:
            for grupo in comparacao.get("grupos") or []:
                uniao.update(grupo.get("municipios") or [])
        territorio["municipios"] = sorted(uniao)


def montar_config(texto: str) -> dict:
    """Receita compacta → CONFIG (mesmas chaves e valores de buildConfig em scriptGenerator.ts)."""
    p = decodificar(texto)
    catalogo, geo, padroes = dados("catalogo.json"), dados("geo.json"), dados("padroes.json")
    t = p.get("t")
    if "R" in p:
        receita = copy.deepcopy(p["R"])
    else:
        base = copy.deepcopy(padroes["receita"])
        base["catalogo_versao"] = catalogo["versao"]
        base["criada_em"] = _iso_ms(t) if t is not None else ""
        receita = aplicar_patch(base, p.get("p") or {})
    _completar_territorio(receita, geo)

    ids = p["v"] if "v" in p else list(receita.get("variaveis") or [])
    extras = p.get("d") or {}
    variaveis = []
    faltando = []
    for vid in ids:
        definicao = extras.get(vid) or catalogo["variaveis"].get(vid)
        if isinstance(definicao, dict) and "@" in definicao:
            # Diferença de uma variável do catálogo deste pacote (o "molde").
            molde = catalogo["variaveis"].get(definicao["@"])
            definicao = None if molde is None else aplicar_patch(molde, {k: v for k, v in definicao.items() if k != "@"})
        if definicao is None:
            faltando.append(vid)
        else:
            variaveis.append(copy.deepcopy(definicao))
    if faltando:
        raise ReceitaInvalida(f"esta versão do pacote não conhece {', '.join(faltando[:5])}. Gere o comando de novo no site.")

    fontes_extras = p.get("f") or {}
    fontes: dict[str, dict] = {}
    for variavel in variaveis:
        fid = variavel["fonte"]
        if fid in fontes:
            continue
        fonte = fontes_extras.get(fid) or catalogo["fontes"].get(fid)
        if fonte is None:
            raise ReceitaInvalida(f"esta versão do pacote não conhece a fonte {fid}. Gere o comando de novo no site.")
        fontes[fid] = copy.deepcopy(fonte)

    municipios: dict[str, list] = {}
    regioes: dict[str, list] = {}
    macros: dict[str, str] = {}
    territorio = receita["territorio"]["municipios"]
    for codigo in territorio:
        m = geo["municipios"].get(codigo)
        if not m:
            continue
        nome, _uf, regiao, macro, cod7 = m
        municipios[codigo] = [nome, regiao, cod7]
        r = geo["regioes"].get(regiao)
        if r:
            regioes[regiao] = [r[0], r[1]]
        if macro in geo["macros"]:
            macros[macro] = geo["macros"][macro]

    config: dict = {
        "site": SITE,
        "catalogo_versao": p.get("c", receita.get("catalogo_versao")),
        "gerado_em": p["G"] if "G" in p else (_iso_ms(t + p.get("g", 0)) if t is not None else ""),
        "receita": receita,
        "variaveis": variaveis,
    }
    if p.get("r"):
        config["taxas_epidemiologicas"] = p["r"]
    config["fontes"] = fontes
    config["geo"] = {"municipios": municipios, "regioes": regioes, "macros": macros}
    if p.get("s"):
        sedes_todas = dados("sedes.json")
        no_territorio = set(territorio)
        com_distancia = any(v["id"] == VARIAVEL_DISTANCIA for v in variaveis)
        ufs_busca = set(receita["territorio"].get("ufs_busca") or [])
        sedes = {}
        for codigo, m in geo["municipios"].items():
            if codigo not in no_territorio and not (com_distancia and m[1] in ufs_busca):
                continue
            sede = sedes_todas.get(codigo)
            if sede:
                sedes[codigo] = [sede[0], sede[1]]
        config["sedes"] = sedes
    config["estimativa_mb"] = p.get("e", 5)
    internacional = "internacional" in fontes
    paises = dados("paises.json")
    config["paises"] = (list(receita.get("paises") or []) or list(paises["iso3"])) if internacional else []
    if internacional:
        config["nomes_paises"] = copy.deepcopy(paises["nomes"])
        mundo = receita.get("mundo") or {}
        linhas = mundo.get("linhas") if mundo.get("linhas") else ["pais"]
        if "continente" in linhas:
            config["continentes"] = copy.deepcopy(paises["continentes"])
    return config


def precisa_pyarrow(config: dict) -> bool:
    return any(v.get("coleta", {}).get("conector") == "pm25" for v in config["variaveis"])
