"""Testes do script do coletor. Rodar com:
    uv run --no-project --python 3.12 --with pytest --with openpyxl==3.1.5 --with python-dateutil pytest -q src/features/variables/collector
"""
from __future__ import annotations

import importlib.util
import errno
import csv
import io
import json
import os
import re
import stat
import sys
import threading
import time
import zipfile
from datetime import date
from pathlib import Path
from types import SimpleNamespace

import pytest

AQUI = Path(__file__).parent
spec = importlib.util.spec_from_file_location("lacir_coleta", AQUI / "lacir_coleta.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


# ───────────── pasta de saída ─────────────
def test_downloads_primeiro(tmp_path):
    (tmp_path / "Downloads").mkdir()
    (tmp_path / "Desktop").mkdir()
    assert m.escolher_pasta_base(home=tmp_path, sistema="Darwin") == tmp_path / "Downloads"


@pytest.mark.skipif(os.name == "nt" or (hasattr(os, "geteuid") and os.geteuid() == 0), reason="permissões POSIX")
def test_downloads_sem_permissao_cai_para_area_de_trabalho(tmp_path):
    dl = tmp_path / "Downloads"
    dl.mkdir()
    (tmp_path / "Área de Trabalho").mkdir()
    dl.chmod(stat.S_IRUSR | stat.S_IXUSR)
    try:
        assert m.escolher_pasta_base(home=tmp_path, sistema="Darwin") == tmp_path / "Área de Trabalho"
    finally:
        dl.chmod(stat.S_IRWXU)


def test_mesa_e_onedrive(tmp_path):
    (tmp_path / "Mesa").mkdir()
    assert m.escolher_pasta_base(home=tmp_path, sistema="Darwin") == tmp_path / "Mesa"
    (tmp_path / "Mesa").rmdir()
    (tmp_path / "OneDrive" / "Desktop").mkdir(parents=True)
    assert m.escolher_pasta_base(home=tmp_path, sistema="Windows") == tmp_path / "OneDrive" / "Desktop"


def test_sem_downloads_nem_desktop_cria_lacir_dados(tmp_path):
    alvo = m.escolher_pasta_base(home=tmp_path, sistema="Darwin")
    assert alvo == tmp_path / "LACIR-dados" and alvo.is_dir()


def test_linux_user_dirs_localizado(tmp_path, monkeypatch):
    (tmp_path / ".config").mkdir()
    (tmp_path / "Transferências").mkdir()
    (tmp_path / ".config" / "user-dirs.dirs").write_text('XDG_DOWNLOAD_DIR="$HOME/Transferências"\n', encoding="utf-8")
    monkeypatch.setattr(m.subprocess, "run", lambda *a, **k: (_ for _ in ()).throw(OSError("sem xdg-user-dir")))
    assert m.escolher_pasta_base(home=tmp_path, sistema="Linux") == tmp_path / "Transferências"


def test_pasta_preferida_e_espaco(tmp_path, monkeypatch):
    alvo = m.escolher_pasta_base(home=tmp_path, preferida=str(tmp_path / "minha"))
    assert alvo.is_dir()
    monkeypatch.setattr(m.shutil, "disk_usage", lambda _: SimpleNamespace(free=1000 * 1_048_576))
    assert m.verificar_espaco(alvo, 1) > 0
    with pytest.raises(m.ErroColeta, match="Espaço insuficiente"):
        m.verificar_espaco(alvo, 10 ** 9)


def test_retoma_coleta_inacabada_com_a_mesma_receita(tmp_path):
    antiga = tmp_path / "LACIR-coleta-20261124-1000"
    antiga.mkdir()
    (antiga / "estado.json").write_text(json.dumps({"assinatura": "abc", "status": "em_andamento"}), encoding="utf-8")
    assert m.pasta_da_coleta(tmp_path, "abc") == antiga
    assert m.pasta_da_coleta(tmp_path, "outra") != antiga


# ───────────── calendário ─────────────
def test_pascoa_confere_com_dateutil_1990_2035():
    from dateutil.easter import easter
    for ano in range(1990, 2036):
        assert m.pascoa(ano) == easter(ano)


def test_carnaval_e_corpus_christi_2010_2030():
    from dateutil.easter import easter
    for ano in range(2010, 2031):
        p = easter(ano)
        assert m.carnaval(ano)[-1] == p.fromordinal(p.toordinal() - 47)  # terça de Carnaval
        assert m.carnaval(ano)[0].isoweekday() == 6 and m.carnaval(ano)[-1].isoweekday() == 2
        assert m.corpus_christi(ano) == p.fromordinal(p.toordinal() + 60)
        assert m.corpus_christi(ano).isoweekday() == 4
    # Datas conhecidas
    assert m.carnaval(2024)[-1] == date(2024, 2, 13)
    assert m.carnaval(2025)[-1] == date(2025, 3, 4)
    assert m.corpus_christi(2024) == date(2024, 5, 30)


def test_sao_joao_natal_ano_novo_e_janelas():
    cal = {"janela_feriados": 1}
    sj = m.calendario_dia(date(2024, 6, 24), cal, nordeste=True)
    assert sj["sao_joao"] == 1 and sj["sao_joao_nordeste"] == 1
    assert m.calendario_dia(date(2024, 6, 24), cal, nordeste=False)["sao_joao_nordeste"] == 0
    assert m.calendario_dia(date(2024, 12, 25), cal)["natal"] == 1
    assert m.calendario_dia(date(2025, 1, 1), cal)["ano_novo"] == 1 and m.calendario_dia(date(2024, 12, 31), cal)["ano_novo"] == 1
    assert m.calendario_dia(date(2024, 12, 26), cal)["dia_seguinte_feriado"] == 1
    assert m.calendario_dia(date(2024, 12, 26), cal)["janela_feriado"] == 1
    assert m.calendario_dia(date(2024, 11, 20), cal)["feriado_nacional"] == 1
    assert m.calendario_dia(date(2023, 11, 20), cal)["feriado_nacional"] == 0
    assert m.calendario_dia(date(2024, 3, 29), cal)["sexta_santa"] == 1


def test_periodos_covid_e_zika_editaveis():
    cal = {"covid": {"pandemia_inicio": "2020-03", "pos_inicio": "2022-01"}, "zika": {"epidemia_inicio": 2015, "pos_inicio": 2017}}
    assert m.calendario_dia(date(2020, 2, 29), cal)["periodo_covid"] == "pre_pandemia"
    assert m.calendario_dia(date(2020, 3, 1), cal)["periodo_covid"] == "pandemia"
    assert m.calendario_dia(date(2022, 1, 1), cal)["periodo_covid"] == "pos_pandemia"
    assert m.calendario_dia(date(2016, 7, 1), cal)["periodo_zika"] == "epidemia_zika"
    assert m.calendario_dia(date(2017, 1, 1), cal)["periodo_zika"] == "pos_zika"


# ───────────── normalizações ─────────────
def test_expandir_cids_e_idade():
    assert m.expandir_cids(["S20-S29"])[:2] == ["S20", "S21"] and len(m.expandir_cids(["S20-S29"])) == 10
    assert m.expandir_cids(["J86.0", "A15.6"]) == ["A156", "J860"]
    assert len(m.expandir_cids(["X85-Y09"])) == 15 + 10
    assert m.idade_anos("45", "4") == 45 and m.idade_anos("2", "5") == 102 and m.idade_anos("6", "3") == 0.5
    assert m.idade_anos("445", None) == 45 and m.idade_anos("501", None) == 101 and m.idade_anos("999", None) is None
    assert m.data_iso("20240131") == "2024-01-31" and m.data_iso("31012024") == "2024-01-31" and m.data_iso("31/01/2024") == "2024-01-31"


# ───────────── coleta montada (sem rede) ─────────────
def cfg_minimo(grao="mes", lags=None, mm=0, variaveis=None, saida_extra=None):
    catalogo = json.loads((AQUI.parent / "catalog.json").read_text(encoding="utf-8"))
    por_id = {v["id"]: v for v in catalogo["variaveis"]}
    ids = variaveis or ["sih_recorte_j86", "met_temperatura_media_c", "ibge_populacao", "deriv_taxa", "deriv_lags", "cal_carnaval"]
    saida = {"modo": "agregado", "nivel": "municipio", "estratos": [], "faixas_etarias": [0, 60], "cid_digitos": 3, "taxa_por": 100000,
             "lags": lags or [], "media_movel": mm, "harmonicos": 1, "denominador": "pessoas_ano", **(saida_extra or {})}
    receita = {"versao_receita": 1, "variaveis": ids, "territorio": {"selecoes": [{"tipo": "municipio", "codigo": "280030", "rotulo": "Aracaju (SE)"}],
               "municipios": ["280030", "280010"], "referencia": "residencia", "ufs_busca": ["SE"], "busca_completa": False},
               "periodo": {"inicio": "2024-01", "fim": "2024-03", "granularidade": grao, "base_sih": "competencia", "margem_competencias": 0},
               "saida": saida, "calendario": {"janela_feriados": 1, "covid": {"pandemia_inicio": "2020-03", "pos_inicio": "2022-01"}, "zika": {"epidemia_inicio": 2015, "pos_inicio": 2017}}}
    return {"receita": receita, "variaveis": [por_id[i] for i in ids], "fontes": {f["id"]: f for f in catalogo["fontes"]}, "catalogo_versao": catalogo["versao"],
            "geo": {"municipios": {"280030": ["Aracaju", "28001", "2800308"], "280010": ["Amparo de São Francisco", "28002", "2800100"]},
                    "regioes": {"28001": ["Grande Aracaju", "2801"], "28002": ["Propriá", "2801"]}, "macros": {"2801": "Macro SE"}},
            "sedes": {"280030": [-10.91, -37.07], "280010": [-10.13, -36.93]}}


def coleta_falsa(tmp_path, cfg):
    p = m.Progresso(1)
    rede = m.Rede(tmp_path / "cache", p)
    (tmp_path / "cache").mkdir(exist_ok=True)
    col = m.Coleta(cfg, tmp_path, rede, p)
    col._graos, col.populacao = {}, {("280030", "2024"): 602757, ("280010", "2024"): 2300}
    return col


def test_oms_mortalidade_sozinha_converte_codigos_de_paises(tmp_path):
    cfg = cfg_minimo(grao="ano", variaveis=["who_obitos_c45"])
    cfg.update(paises=["BRA", "GBR", "MDA"], nomes_paises={
        "BRA": ["Brasil", "Brazil"], "GBR": ["Reino Unido", "United Kingdom"],
        "MDA": ["Moldávia", "Republic of Moldova"],
    })
    col = coleta_falsa(tmp_path, cfg)
    col.nomes_pais = {"WLD": "Mundo (total mundial)"}
    col.who_nomes = {
        "2070": "Brazil", "4260": "Republic of Moldova", "4308": "United Kingdom",
        "4310": "United Kingdom, England and Wales", "4320": "United Kingdom, Northern Ireland",
    }
    dados = {"who_obitos_c45": {(codigo, "2024"): i for i, codigo in enumerate(col.who_nomes, 1)}}

    _, linhas = m.montar_internacional(col, dados)

    # Com dados da OMS, cada linha diz se o país reportou no ano (situacao_oms).
    assert linhas == [["BRA", "Brasil", 2024, "reportou", 1], ["GBR", "Reino Unido", 2024, "reportou", 3], ["MDA", "Moldávia", 2024, "reportou", 2]]


def _arquivo_oms(cache, nome, campos, linhas):
    arq = cache / "who" / nome
    arq.parent.mkdir(exist_ok=True)
    texto = io.StringIO()
    writer = csv.DictWriter(texto, fieldnames=campos)
    writer.writeheader()
    writer.writerows(linhas)
    with zipfile.ZipFile(arq, "w") as zipado:
        zipado.writestr(arq.stem, texto.getvalue())
    return arq


def test_oms_mortalidade_le_causas_em_lote_e_preserva_granularidade(tmp_path, monkeypatch):
    cfg = cfg_minimo(grao="ano", variaveis=["who_obitos_c45"])
    original = cfg["variaveis"][0]
    for id_, codigos in [("detalhe", ["C45.0"]), ("intervalo", ["C45-C46"]), ("zero", ["C45.2"]), ("ausente", ["C45.8"]), ("total", ["AAA"])]:
        cfg["variaveis"].append({**original, "id": id_, "coluna": id_,
                                 "coleta": {**original["coleta"], "causa": codigos}})
    cfg["receita"]["periodo"].update(inicio="2022-01", fim="2024-12")
    col = coleta_falsa(tmp_path, cfg)
    _arquivo_oms(col.cache, "mort_country_codes.zip", ["country", "name"], [{"country": "2070", "name": "Brazil"}])
    linhas = [
        {"Country": "2070", "Year": ano, "List": lista, "Cause": causa, "Sex": sexo, "Deaths1": valor}
        for ano, lista, causa, sexo, valor in [
            ("2024", "104", "C45", "1", 6), ("2024", "104", "C450", "1", 2),
            ("2024", "104", "C459", "1", 4), ("2024", "104", "C450", "2", 3),
            ("2024", "104", "C453", "9", 1), ("2024", "104", "C460", "1", 8),
            ("2024", "104", "C452", "2", 0), ("2023", "103", "C45", "1", 5),
            ("2022", "104", "C45", "1", 2), ("2022", "104", "C450", "1", 2), ("2022", "104", "AAA", "1", 4),
        ]
    ]
    _arquivo_oms(col.cache, "morticd10_part6.zip", list(linhas[0]), linhas)
    requisicoes = []

    def baixar(url, relativo, fonte):
        requisicoes.append(relativo)
        caminho = col.cache / relativo
        if not caminho.exists():
            raise FileNotFoundError(url)
        return caminho

    monkeypatch.setattr(col.rede, "baixar", baixar)
    tabelas = m.coletar_internacional(col)
    assert requisicoes == ["who/mort_country_codes.zip", "who/morticd10_part6.zip"]
    assert tabelas["who_obitos_c45"] == {("2070", "2024"): 10, ("2070", "2023"): 5, ("2070", "2022"): 4}
    assert tabelas["detalhe"] == {("2070", "2024"): 5, ("2070", "2023"): None, ("2070", "2022"): 2}
    assert tabelas["intervalo"] == {("2070", "2024"): 18, ("2070", "2023"): 5, ("2070", "2022"): 4}
    assert tabelas["zero"][("2070", "2024")] == 0
    assert tabelas["ausente"] == {("2070", ano): None for ano in ("2022", "2023", "2024")}
    assert tabelas["total"][("2070", "2022")] == 4
    assert "morticd10_part6.zip" in col.resumo_acessos("detalhe")["versao_competencia"]


def test_oms_populacao_e_taxa_padronizada_reutilizam_arquivo_oficial(tmp_path, monkeypatch):
    cfg = cfg_minimo(grao="ano", variaveis=["who_obitos_c33_c34", "who_taxa_padronizada_c33_c34", "who_populacao"])
    col = coleta_falsa(tmp_path, cfg)
    _arquivo_oms(col.cache, "mort_country_codes.zip", ["country", "name"], [{"country": "2070", "name": "Brazil"}])
    campos = {"Country": "2070", "Year": "2024", "Sex": "1", "Frmat": "00"}
    idades = {2, *range(7, 24)}
    pop = {**campos, "Pop1": 1800, **{f"Pop{i}": 100 if i in idades else 0 for i in range(2, 27)}}
    obitos = {**campos, "List": "104", "Cause": "C340", "Deaths1": 18,
              **{f"Deaths{i}": int(i in idades) for i in range(2, 27)}}
    _arquivo_oms(col.cache, "mort_pop.zip", list(pop), [pop])
    _arquivo_oms(col.cache, "morticd10_part6.zip", list(obitos), [obitos])
    requisicoes = []

    def baixar(url, relativo, fonte):
        requisicoes.append(relativo)
        caminho = col.cache / relativo
        if not caminho.exists():
            raise FileNotFoundError(url)
        return caminho

    monkeypatch.setattr(col.rede, "baixar", baixar)
    tabelas = m.coletar_internacional(col)
    assert requisicoes == ["who/mort_country_codes.zip", "who/mort_pop.zip", "who/morticd10_part6.zip"]
    assert tabelas["who_populacao"] == {("2070", "2024"): 1800}
    assert tabelas["who_obitos_c33_c34"] == {("2070", "2024"): 18}
    assert tabelas["who_taxa_padronizada_c33_c34"] == {("2070", "2024"): 1000.0}


def test_oms_aba_mundo_com_continente_mundo_sexo_faixa_e_pais_sem_dado(tmp_path, monkeypatch):
    """Opções de "Óbitos no mundo": quem não reportou entra como linha "sem dado"; continente e mundo somam só quem
    reportou (com a contagem); sexo e faixa etária viram colunas; a taxa da soma usa óbitos e população somados."""
    cfg = cfg_minimo(grao="ano", variaveis=["who_obitos_c33_c34", "who_taxa_padronizada_c33_c34", "who_populacao"])
    cfg["receita"]["mundo"] = {"linhas": ["pais", "continente", "mundo"], "sexo": True, "faixa_etaria": True}
    cfg.update(paises=["BRA", "ARG", "NGA"], continentes={"BRA": "América do Sul", "ARG": "América do Sul", "NGA": "África"},
               nomes_paises={"BRA": ["Brasil", "Brazil"], "ARG": ["Argentina"], "NGA": ["Nigéria", "Nigeria"]})
    col = coleta_falsa(tmp_path, cfg)
    _arquivo_oms(col.cache, "mort_country_codes.zip", ["country", "name"], [{"country": "2070", "name": "Brazil"}, {"country": "2020", "name": "Argentina"}])
    idades = {2, *range(7, 24)}  # uma coluna por faixa: 0–4 (Deaths2), 5–9 … 80–84 e 85+ (Deaths23)

    def linha(pais, sexo, campo, por_faixa, extra):
        return {"Country": pais, "Year": "2024", "Sex": sexo, "Frmat": "00", **extra,
                **{f"{campo}{i}": por_faixa if i in idades else 0 for i in range(2, 27)}}
    pops = [linha("2070", "1", "Pop", 100, {"Pop1": 1800}), linha("2070", "2", "Pop", 100, {"Pop1": 1800}), linha("2020", "1", "Pop", 50, {"Pop1": 900})]
    obitos = [linha("2070", "1", "Deaths", 1, {"List": "104", "Cause": "C340", "Deaths1": 18}),
              linha("2070", "2", "Deaths", 2, {"List": "104", "Cause": "C340", "Deaths1": 36}),
              linha("2020", "1", "Deaths", 1, {"List": "104", "Cause": "C340", "Deaths1": 18})]
    _arquivo_oms(col.cache, "mort_pop.zip", list(pops[0]), pops)
    _arquivo_oms(col.cache, "morticd10_part6.zip", list(obitos[0]), obitos)
    monkeypatch.setattr(col.rede, "baixar", lambda _url, relativo, _fonte: col.cache / relativo)
    col.nomes_pais = {"WLD": "Mundo (total mundial)"}

    cab, linhas = m.montar_internacional(col, m.coletar_internacional(col))

    assert cab[:7] == ["iso3", "pais", "ano", "nivel", "situacao_oms", "paises_com_dado_oms", "paises_sem_dado_oms"]
    ob, tx, po = (next(v["coluna"] for v in cfg["variaveis"] if v["id"] == i) for i in ("who_obitos_c33_c34", "who_taxa_padronizada_c33_c34", "who_populacao"))
    assert cab[7:7 + 21] == [ob, f"{ob}_masc", f"{ob}_fem", *[f"{ob}_{f}" for f in m.WHO_MORT_FAIXAS]]
    tabela = {(r[0], r[1]): dict(zip(cab, r)) for r in linhas}
    bra, arg, nga = tabela[("BRA", "Brasil")], tabela[("ARG", "Argentina")], tabela[("NGA", "Nigéria")]
    assert (bra["situacao_oms"], bra[ob], bra[f"{ob}_masc"], bra[f"{ob}_fem"], bra[f"{ob}_0a4"], bra[f"{ob}_85mais"]) == ("reportou", 54, 18, 36, 3, 3)
    assert (bra[tx], bra[f"{tx}_masc"], bra[f"{tx}_fem"], bra[f"{tx}_0a4"]) == (1500.0, 1000.0, 2000.0, 1500.0)
    assert (bra[po], bra[f"{po}_fem"], bra[f"{po}_5a9"]) == (3600, 1800, 200)
    # Argentina: só homens publicados; mulheres com óbito 0 e taxa vazia (sem população).
    assert (arg[ob], arg[f"{ob}_fem"], arg[tx], arg[f"{tx}_fem"]) == (18, 0, 2000.0, None)
    assert nga["situacao_oms"] == "sem dado (não reportou à OMS)" and nga[ob] is None and nga[tx] is None and nga["nivel"] == "pais"
    sul, africa = tabela[("", "América do Sul")], tabela[("", "África")]
    assert (sul["nivel"], sul["paises_com_dado_oms"], sul["paises_sem_dado_oms"], sul[ob], sul[po], sul[tx]) == ("continente", 2, 0, 72, 4500, 1600.0)
    assert sul["situacao_oms"] == "soma de 2 de 2 países que reportaram"
    assert (africa["paises_com_dado_oms"], africa["paises_sem_dado_oms"], africa[ob]) == (0, 1, None)
    mundo = tabela[("WLD", m.ROTULO_SOMA_MUNDO)]
    assert (mundo["nivel"], mundo["paises_com_dado_oms"], mundo["paises_sem_dado_oms"], mundo[ob], mundo[f"{ob}_fem"]) == ("mundo", 2, 1, 72, 36)


def test_oms_distingue_lista_mista_e_total_externo_de_causa_especifica(tmp_path, monkeypatch):
    cfg = cfg_minimo(grao="ano", variaveis=["who_obitos_c45"])
    original = cfg["variaveis"][0]
    for id_, codigos in [("externa", ["V00-Y89"]), ("indeterminada", ["Y34"]), ("transportes", ["V00-V99"])]:
        cfg["variaveis"].append({**original, "id": id_, "coluna": id_,
                                 "coleta": {**original["coleta"], "causa": codigos}})
    cfg["receita"]["periodo"].update(inicio="2001-01", fim="2002-12")
    col = coleta_falsa(tmp_path, cfg)
    _arquivo_oms(col.cache, "mort_country_codes.zip", ["country", "name"], [{"country": "2070", "name": "Brazil"}])
    linhas = [
        {"Country": "2070", "Year": ano, "List": lista, "Cause": causa, "Sex": sexo, "Deaths1": valor}
        for ano, lista, causa, sexo, valor in [
            ("2001", "10M", "C45", "1", 2), ("2001", "10M", "C450", "1", 2),
            ("2002", "103", "Y34", "1", 5), ("2002", "103", "Y34", "2", 1),
            ("2002", "103", "V03", "2", 2),
        ]
    ]
    _arquivo_oms(col.cache, "morticd10_part1.zip", list(linhas[0]), linhas)
    monkeypatch.setattr(col.rede, "baixar", lambda _url, relativo, _fonte: col.cache / relativo)
    tabelas = m.coletar_internacional(col)
    assert tabelas["who_obitos_c45"][("2070", "2001")] == 4
    assert tabelas["externa"][("2070", "2002")] == 8
    assert tabelas["indeterminada"][("2070", "2002")] is None
    assert tabelas["transportes"][("2070", "2002")] is None


def test_ibas_sozinho_usa_paises_da_receita_e_preserva_anos_desconhecidos(tmp_path):
    cfg = cfg_minimo(grao="ano", variaveis=["ibas_banimento_amianto"])
    cfg.update(paises=["BRA", "CAN", "WLD"], nomes_paises={"BRA": ["Brasil", "Brazil"], "CAN": ["Canadá", "Canada"]})
    col = coleta_falsa(tmp_path, cfg)
    col.nomes_pais = {"WLD": "Mundo (total mundial)"}
    col.ibas = {"BRAZIL": 2017}

    _, linhas = m.montar_internacional(col, {"ibas_banimento_amianto": {}})

    assert linhas == [["BRA", "Brasil", 2024, 2017], ["CAN", "Canadá", 2024, None]]


def test_calendario_diario_sozinho_exporta_uma_linha_por_data(tmp_path):
    cfg = cfg_minimo(grao="dia", variaveis=["cal_fim_de_semana", "cal_feriado_nacional"])
    cfg["receita"]["calendario"]["indicadores_binarios"] = True
    cfg["receita"]["territorio"]["municipios"] = []
    col = coleta_falsa(tmp_path, cfg)
    cab, linhas = m.montar_agregado(col, {}, {})
    assert cab == ["data", "ano", "mes", "fim_de_semana", "feriado_nacional"]
    assert len(linhas) == 91
    assert linhas[0] == ["2024-01-01", 2024, 1, 0, 1]
    assert linhas[5] == ["2024-01-06", 2024, 1, 1, 0]


def test_calendario_binario_novo_rejeita_agregacao_mensal(tmp_path):
    cfg = cfg_minimo(variaveis=["cal_fim_de_semana"])
    cfg["receita"]["calendario"]["indicadores_binarios"] = True
    with pytest.raises(m.ErroColeta, match="granularidade diária"):
        m.executar(cfg, str(tmp_path))
    assert list(tmp_path.iterdir()) == []


def test_cobertura_sih_residencia_inclui_todas_ufs_e_competencias_posteriores(tmp_path):
    cfg = cfg_minimo(variaveis=["sih_recorte_j86"])
    cfg["receita"]["territorio"]["busca_completa"] = True
    cfg["receita"]["periodo"].update(base_sih="data-internacao", margem_competencias=1)
    col = coleta_falsa(tmp_path, cfg)
    arquivos = {f"RD{uf}24{mes:02d}.DBC" for uf in col.ufs_busca for mes in range(1, 5)}
    args = (col, "sih", None, ["280030"], date(2024, 1, 1), date(2024, 1, 31))
    assert m.cobertura_registros_taxa(*args, arquivos)
    assert not m.cobertura_registros_taxa(*args, arquivos - {"RDRJ2404.DBC"})
    col.ufs_busca.remove("RJ")
    assert not m.cobertura_registros_taxa(*args, arquivos)


def test_cobertura_sim_e_sinasc_por_residencia_considera_ufs_da_celula(tmp_path):
    col = coleta_falsa(tmp_path, cfg_minimo(variaveis=["sim_c33_c34_cb", "sinasc_nascidos_vivos"]))
    inicio, fim = date(2024, 1, 1), date(2024, 1, 31)
    assert m.cobertura_registros_taxa(col, "sim", None, ["280030"], inicio, fim, {"DOSE2024.DBC"})
    assert not m.cobertura_registros_taxa(col, "sim", None, ["280030", "292740"], inicio, fim, {"DOSE2024.DBC"})
    assert m.cobertura_registros_taxa(col, "sinasc", None, ["280030"], inicio, fim, {"DNSE2024.DBC"})
    assert not m.cobertura_registros_taxa(col, "sinasc", None, ["280030"], inicio, fim, set())


def test_cobertura_sinan_exige_arquivo_do_agravo_em_cada_ano(tmp_path):
    cfg = cfg_minimo(variaveis=["sinan_pneu_asbestose"])
    cfg["receita"]["periodo"].update(inicio="2023-12", fim="2024-01")
    col = coleta_falsa(tmp_path, cfg)
    inicio, fim = date(2023, 12, 1), date(2023, 12, 31)
    arquivos = {"PNEUBR24.DBC", "TUBEBR23.DBC"}
    assert not m.cobertura_registros_taxa(col, "sinan", "PNEU", ["280030"], inicio, fim, arquivos)
    assert not m.cobertura_registros_taxa(col, "sinan", "PNEU", ["280030"], inicio, fim, {"PNEUBR23.DBC"})
    assert m.cobertura_registros_taxa(col, "sinan", "PNEU", ["280030"], inicio, fim, arquivos | {"PNEUBR23.DBC"})


def test_exporta_comparacao_no_contexto_da_planilha(tmp_path):
    from openpyxl import load_workbook

    cfg = cfg_minimo(variaveis=["cal_fim_de_semana"])
    cfg["receita"]["comparacoes"] = [{
        "coluna": "grupo_estacao", "tipo": "periodo",
        "grupos": [{"nome": "=Janeiro"}, {"nome": "Março"}],
    }]
    col = coleta_falsa(tmp_path, cfg)
    col.registrar_coluna("grupo_estacao", None)
    m.gravar_saidas(col, ["grupo_estacao"], [["=Janeiro"], ["Março"]])

    with (tmp_path / "dados.xlsx").open("rb") as source:
        wb = load_workbook(source, read_only=True)
        comparacoes = next(row for row in wb["contexto"].values if row[0] == "comparacoes")
        assert comparacoes[1] == "aba grupo_estacao: =Janeiro vs Março"
        assert json.loads(comparacoes[2])[0]["grupos"][0]["nome"] == "=Janeiro"
        cell = wb["dados"]["A2"]
        assert (cell.value, cell.data_type) == ("=Janeiro", "s")
        wb.close()


def test_taxa_de_mortalidade_exige_obitos_e_populacao_completos(tmp_path):
    cfg = cfg_minimo(variaveis=["sim_c450_cb", "ibge_populacao"], saida_extra={"nivel": "uf"})
    numerador = "obitos_c450_mesotelioma_pleural_cb"
    cfg["taxas_epidemiologicas"] = [{
        "coluna": "taxa_mortalidade_pleural", "rotulo": "Taxa de mortalidade",
        "numerador": numerador, "denominador": "pessoas_ano_taxas", "fator": 100000,
        "unidade": "por 100.000 pessoas-ano", "fonte": "sim",
    }]
    col = coleta_falsa(tmp_path, cfg)
    registros = {"sim": [{"_ref": "280030", "_periodo_data": "2024-01-05", "_recortes": ["sim_c450_cb"]}]}
    cab, linhas = m.montar_agregado(col, registros, {})
    assert dict(zip(cab, linhas[0]))["taxa_mortalidade_pleural"] is None
    col.acesso("sim", {"arquivo": "DOSE2024.dbc", "timestamp": "2026-11-25", "url": "https://example.test/DOSE2024.dbc"})
    cab, linhas = m.montar_agregado(col, registros, {})
    saida = dict(zip(cab, linhas[0]))
    assert saida[numerador] == 1
    assert saida["pessoas_ano_taxas"] == round((602757 + 2300) * 31 / 366, 3)
    assert saida["taxa_mortalidade_pleural"] == round(100000 / saida["pessoas_ano_taxas"], 4)
    assert dict(zip(cab, linhas[1]))["taxa_mortalidade_pleural"] == 0
    del col.populacao[("280010", "2024")]
    cab, linhas = m.montar_agregado(col, registros, {})
    assert linhas[0][-2:] == [None, None]


def test_numero_aih_de_receita_antiga_so_e_usado_para_deduplicar(tmp_path):
    cfg = cfg_minimo(variaveis=["sih_idade_anos"], saida_extra={"modo": "microdado", "nivel": "registro"})
    cfg["variaveis"].append({**cfg["variaveis"][0], "id": "sih_n_aih", "coluna": "n_aih"})
    col = coleta_falsa(tmp_path, cfg)
    registro = m.derivar_sih({"N_AIH": "1234567891234", "MUNIC_RES": "280030", "IDADE": "45", "COD_IDADE": "4"}, col)
    assert "N_AIH" in m.CAMPOS_SIH
    assert "n_aih" not in registro
    registro["_ref"] = "280030"
    cab, linhas = m.montar_microdado(col, "sih", [registro], {})
    assert cab == ["idade_anos"]
    assert linhas == [[45]]


def test_sinan_distingue_ausencia_de_exposicao_de_codigo_ignorado(tmp_path, monkeypatch):
    cfg = cfg_minimo(variaveis=["sinan_pneu_exposicao_asbesto"], saida_extra={"modo": "microdado", "nivel": "registro"})
    col = coleta_falsa(tmp_path, cfg)
    dados = [
        {"ID_MN_RESI": "280030", "DT_DIAG": "20240104", "ASBESTO": cod}
        for cod in ("1", "2", "9", "")
    ]
    monkeypatch.setattr(m, "ler_dbc", lambda *a, **k: (dados, len(dados), {}))
    registros = m.coletar_sinan(col)
    cab, linhas = m.montar_microdado(col, "sinan", registros, {})
    assert cab == ["exposicao_asbesto_referida"]
    assert linhas == [[1], [0], [None], [None]]


def test_sinan_no_microdado_usa_data_real_e_respeita_meses_selecionados(tmp_path, monkeypatch):
    cfg = cfg_minimo(grao="ano", variaveis=["sinan_pneu_exposicao_asbesto", "cal_fim_de_semana"],
                    saida_extra={"modo": "microdado", "nivel": "registro"})
    cfg["receita"]["periodo"]["fim"] = "2024-01"
    col = coleta_falsa(tmp_path, cfg)
    dados = [
        {"ID_MN_RESI": "280030", "DT_DIAG": dt, "ASBESTO": "1"}
        for dt in ("20240106", "20240203", "")
    ]
    monkeypatch.setattr(m, "ler_dbc", lambda *a, **k: (dados, len(dados), {}))
    registros = m.coletar_sinan(col)
    cab, linhas = m.montar_microdado(col, "sinan", registros, {})
    assert cab == ["exposicao_asbesto_referida", "fim_de_semana"]
    assert linhas == [[1, 1]]


def test_cfem_inclui_crisotila_e_converte_quilos_sem_somar_volume(tmp_path, monkeypatch):
    cfg = cfg_minimo(variaveis=["cfem_amianto_valor", "cfem_amianto_quantidade"])
    col = coleta_falsa(tmp_path, cfg)
    csv = col.cache / "cfem.csv"
    csv.write_text(
        'Ano,Mês,CodigoMunicipio,Substância,QuantidadeComercializada,UnidadeDeMedida,ValorRecolhido\n'
        '2024,1,2800308,AMIANTO,"1,25",t,"7,00"\n'
        '2024,1,2800308,CRISOTILA,400,"kg ","10,00"\n'
        '2024,1,2800308,AMIANTO,10,m3,"2,00"\n'
        '2024,1,2800308,AREIA,100,t,"5,00"\n',
        encoding="latin-1",
    )
    monkeypatch.setattr(col.rede, "baixar", lambda *a, **k: csv)
    assert m.coletar_cfem(col) == {
        "cfem_amianto_valor": {("280030", "2024-01"): 19.0},
        "cfem_amianto_quantidade": {("280030", "2024-01"): 1.65},
    }
    assert any("unidade de massa" in aviso for aviso in col.avisos)


def test_download_http_truncado_retem_parte_sem_marcar_final(tmp_path, monkeypatch):
    rede = m.Rede(tmp_path, m.Progresso(1, io.StringIO()))
    class Resposta(io.BytesIO):
        status = 200
        headers = {"Content-Length": "10"}
    monkeypatch.setattr(m.urllib.request, "urlopen", lambda *a, **k: Resposta(b"abc"))
    with pytest.raises(m.ErroColeta, match="incompleto"):
        rede.baixar("https://example.org/dado", "dados.csv", "teste", tentativas=1)
    assert not (tmp_path / "dados.csv").exists()
    assert (tmp_path / "dados.csv.part").read_bytes() == b"abc"


def test_download_reporta_disco_cheio_ao_terminal_sem_novas_tentativas(tmp_path, monkeypatch):
    rede = m.Rede(tmp_path, m.Progresso(1, io.StringIO()))
    def sem_espaco(*args):
        raise OSError(errno.ENOSPC, "disco cheio")
    monkeypatch.setattr(rede, "_baixar_http", sem_espaco)
    monkeypatch.setattr(m.time, "sleep", lambda *_: pytest.fail("tentaria novamente após disco cheio"))
    with pytest.raises(OSError) as erro:
        rede.baixar("https://example.org/dado", "dados.csv", "teste")
    assert erro.value.errno == errno.ENOSPC


def test_agregado_com_lags_taxa_calendario_e_seis_abas(tmp_path):
    from openpyxl import load_workbook
    cfg = cfg_minimo(lags=[1])
    col = coleta_falsa(tmp_path, cfg)
    regs = {"sih": [
        {"_ref": "280030", "_periodo_data": "2024-01-01", "_data": "2024-01-15", "_recortes": ["sih_recorte_j86"], "sexo": "M", "idade_anos": 70},
        {"_ref": "280030", "_periodo_data": "2024-03-01", "_data": "2024-03-02", "_recortes": ["sih_recorte_j86"], "sexo": "F", "idade_anos": 40},
    ]}
    temp = {}
    for d in m.dias_entre(date(2023, 12, 1), date(2024, 3, 31)):
        temp[("280030", d.isoformat())] = 20.0 + d.month if d.year == 2024 else 10.0
    areas = {"met_temperatura_media_c": temp, "ibge_populacao": {(k, a): v for (k, a), v in col.populacao.items()}}
    cab, linhas = m.montar_agregado(col, regs, areas)
    assert cab[:6] == ["codmun6", "municipio", "uf", "data_mes", "ano", "mes"]
    tab = {(l[0], l[5]): dict(zip(cab, l)) for l in linhas}
    assert len(linhas) == 2 * 3  # 2 municípios × 3 meses, zeros completados
    assert tab[("280030", 1)]["aih_j86_empiema"] == 1 and tab[("280010", 1)]["aih_j86_empiema"] == 0
    assert tab[("280030", 2)]["temperatura_media_c"] == 22.0
    # lag pelo calendário civil: jan/2024 recebe dez/2023
    assert tab[("280030", 1)]["temperatura_media_c_lag1"] == 10.0 and tab[("280030", 3)]["temperatura_media_c_lag1"] == 22.0
    assert tab[("280030", 2)]["dias_carnaval"] == 4  # 10–13/02/2024
    assert tab[("280030", 1)]["pessoas_ano"] == pytest.approx(602757 * 31 / 366, rel=1e-6)
    assert tab[("280030", 1)]["taxa_aih_j86_empiema"] == pytest.approx(1 / (602757 * 31 / 366) * 1e5, rel=1e-3)
    col.rede.proveniencia.append({"url": "ftp://x/RDSE2401.dbc", "arquivo": "RDSE2401.dbc", "fonte": "sih", "timestamp": "2026-11-24T10:00:00", "bytes": 10, "sha256": "a" * 64, "linhas_lidas": 5, "status": "baixado"})
    col.passo("SIH/SUS", "teste", 10, 2, "motivo", 8)
    m.gravar_saidas(col, cab, linhas)
    wb = load_workbook(tmp_path / "dados.xlsx", read_only=True)
    assert wb.sheetnames == ["dados", "metadados", "proveniencia", "fluxo", "contexto", "parametros"]
    meta = list(wb["metadados"].iter_rows(values_only=True))
    assert list(meta[0]) == m.ABAS_METADADOS["metadados"]
    origem = {r[0]: r for r in meta[1:]}
    for coluna in cab:  # origem registrada para TODAS as colunas
        assert coluna in origem, coluna
        assert origem[coluna][2] and origem[coluna][3], coluna  # fonte_primaria e ferramenta_extracao
    contexto = {r[0]: r for r in wb["contexto"].iter_rows(values_only=True)}
    assert contexto["formato"][1] == "lacir-coleta"
    assert json.loads(contexto["cids"][2]) == [{"codigo": "J86", "rotulo": "Empiema pleural (J86)"}]
    receita = "".join(r[1] for r in list(wb["parametros"].iter_rows(values_only=True))[1:])
    assert json.loads(receita)["periodo"]["inicio"] == "2024-01"
    doc = json.loads((tmp_path / "lacir-coleta.json").read_text(encoding="utf-8"))
    assert doc["formato"] == "lacir-coleta" and len(doc["metadados"]) == len(cab)
    assert "COMO CITAR" in (tmp_path / "LEIA-ME.txt").read_text(encoding="utf-8")
    assert (tmp_path / "dados.csv").read_text(encoding="utf-8-sig").splitlines()[0] == ",".join(cab)


def test_lag_diario_microdado_usa_data_e_nao_posicao(tmp_path):
    cfg = cfg_minimo(grao="dia", lags=[2], variaveis=["sih_recorte_j86", "sih_data_internacao", "met_temperatura_media_c", "deriv_lags"], saida_extra={"modo": "microdado", "nivel": "registro"})
    col = coleta_falsa(tmp_path, cfg)
    temp = {("280030", "2024-02-28"): 30.0, ("280030", "2024-03-01"): 25.0}  # 29/02 ausente
    col._graos["met_temperatura_media_c"] = "dia"
    regs = [{"_ref": "280030", "_data": "2024-03-01", "_periodo_data": "2024-03-01", "_recortes": ["sih_recorte_j86"], "data_internacao": "2024-03-01"},
            {"_ref": "280030", "_data": "2024-03-02", "_periodo_data": "2024-03-02", "_recortes": ["sih_recorte_j86"], "data_internacao": "2024-03-02"}]
    cab, linhas = m.montar_microdado(col, "sih", regs, {"met_temperatura_media_c": temp})
    tab = [dict(zip(cab, l)) for l in linhas]
    assert tab[0]["temperatura_media_c_lag2"] == 30.0  # 01/03 − 2 dias = 28/02 (ano bissexto)
    assert tab[1]["temperatura_media_c_lag2"] is None  # 29/02 sem dado → vazio, não "linha anterior"
    assert all(c in col.meta for c in cab)


def test_microdado_sih_derivacoes():
    class C:
        sedes = {"280030": (-10.91, -37.07), "280400": (-10.68, -37.42)}
        def uf(self, cm): return m.UF_POR_CODIGO.get(cm[:2], "")
    r = {"N_AIH": "1", "IDENT": "1", "MUNIC_RES": "280400", "MUNIC_MOV": "280030", "IDADE": "70", "COD_IDADE": "4", "SEXO": "3", "RACA_COR": "03",
         "CAR_INT": "02", "PROC_REA": "0412030012", "DIAG_PRINC": "J869", "DIAGSEC1": "W010", "DT_INTER": "20240106", "MORTE": "1", "UTI_INT_TO": "0", "UTI_MES_TO": "3",
         "MARCA_UTI": "00", "VAL_TOT": "1500.5", "NAT_JUR": "3069", "CNES": "2534"}
    d = m.derivar_sih(r, C())
    assert d["sexo_masculino"] == 0 and d["urgencia"] == 1 and d["diarias_uti"] == 3 and d["uso_uti"] == 1
    assert d["fim_de_semana_internacao"] == 1 and d["natureza_juridica_grupo"] == "filantropico" and d["cnes"] == "0002534"
    assert d["internacao_fora_municipio"] == 1 and 30 < d["distancia_res_int_km"] < 60 and d["causa_externa_grupo"] == "queda"


def test_dbc_real_python_igual_ao_rust(tmp_path):
    caminho = os.environ.get("LACIR_DBC_TESTE")
    if not caminho:
        pytest.skip("defina LACIR_DBC_TESTE=<arquivo .dbc> para comparar os dois leitores")
    datasus_dbc = pytest.importorskip("datasus_dbc")
    datasus_dbc.decompress(caminho, str(tmp_path / "a.dbf"))
    os.environ["LACIR_LEITOR_DBC"] = "python"
    try:
        m.dbc_para_dbf(Path(caminho), tmp_path / "b.dbf")
    finally:
        del os.environ["LACIR_LEITOR_DBC"]
    assert (tmp_path / "a.dbf").read_bytes() == (tmp_path / "b.dbf").read_bytes()


# ───────────── grupos de comparação ─────────────
def test_agregado_com_grupos_de_doenca_periodo_e_territorio(tmp_path):
    cfg = cfg_minimo(variaveis=["sih_recorte_j86", "sih_recorte_s20_s29", "ibge_populacao"])
    cfg["receita"]["comparacoes"] = [
        {"id": "c1", "tipo": "doencas", "coluna": "grupo_doencas", "grupos": [
            {"id": "a", "nome": "Empiema", "recortes": ["sih_recorte_j86"]}, {"id": "b", "nome": "Trauma", "recortes": ["sih_recorte_s20_s29"]}]},
        {"id": "c2", "tipo": "periodo", "coluna": "grupo_periodo", "grupos": [
            {"id": "p1", "nome": "Jan", "inicio": "2024-01", "fim": "2024-01"}, {"id": "p2", "nome": "Fev-Mar", "inicio": "2024-02", "fim": "2024-03"}]},
        {"id": "c3", "tipo": "territorio", "coluna": "grupo_territorio", "grupos": [
            {"id": "t1", "nome": "Capital", "municipios": ["280030"]}, {"id": "t2", "nome": "Interior", "municipios": ["280010"]}]},
    ]
    cfg["receita"]["saida"]["nivel"] = "brasil"
    col = coleta_falsa(tmp_path, cfg)
    regs = {"sih": [
        {"_ref": "280030", "_periodo_data": "2024-01-01", "_data": "2024-01-15", "_recortes": ["sih_recorte_j86"]},
        {"_ref": "280030", "_periodo_data": "2024-02-01", "_data": "2024-02-02", "_recortes": ["sih_recorte_j86", "sih_recorte_s20_s29"]},
        {"_ref": "280010", "_periodo_data": "2024-03-01", "_data": "2024-03-03", "_recortes": ["sih_recorte_s20_s29"]},
    ]}
    cab, linhas = m.montar_agregado(col, regs, {"ibge_populacao": {(k, a): v for (k, a), v in col.populacao.items()}})
    assert cab[:6] == ["territorio", "data_mes", "ano", "mes", "grupo_doencas", "grupo_periodo"] and cab[6] == "grupo_territorio"
    rows = [dict(zip(cab, l)) for l in linhas]
    # Brasil × 3 meses × 2 doenças × (1 período válido por mês) × 2 territórios = 12 linhas
    assert len(rows) == 12
    assert {r["grupo_periodo"] for r in rows if r["mes"] == 1} == {"Jan"} and {r["grupo_periodo"] for r in rows if r["mes"] == 3} == {"Fev-Mar"}
    get = lambda mes, doenca, terr: next(r for r in rows if r["mes"] == mes and r["grupo_doencas"] == doenca and r["grupo_territorio"] == terr)
    assert get(1, "Empiema", "Capital")["n_registros_grupo"] == 1 and get(1, "Empiema", "Capital")["aih_j86_empiema"] == 1
    assert get(2, "Empiema", "Capital")["n_registros_grupo"] == 1 and get(2, "Trauma", "Capital")["n_registros_grupo"] == 1  # registro nos dois grupos
    assert get(2, "Trauma", "Capital")["aih_j86_empiema"] == 0  # linha do grupo conta só os recortes do grupo
    assert get(3, "Trauma", "Interior")["aih_trauma_toracico"] == 1 and get(3, "Trauma", "Capital")["aih_trauma_toracico"] == 0
    # População da linha = só os municípios do grupo de território
    assert get(1, "Empiema", "Capital")["populacao"] == 602757 and get(1, "Empiema", "Interior")["populacao"] == 2300
    for c in ("grupo_doencas", "grupo_periodo", "grupo_territorio", "n_registros_grupo"):
        assert c in col.meta
    assert "Empiema" in col.meta["grupo_doencas"]["tabela_codigo_filtro"]


def test_microdado_rotula_os_grupos(tmp_path):
    cfg = cfg_minimo(variaveis=["sih_recorte_j86", "sih_recorte_s20_s29", "sih_data_internacao"], saida_extra={"modo": "microdado", "nivel": "registro"})
    cfg["receita"]["comparacoes"] = [{"id": "c1", "tipo": "doencas", "coluna": "grupo_doencas", "grupos": [
        {"id": "a", "nome": "Empiema", "recortes": ["sih_recorte_j86"]}, {"id": "b", "nome": "Trauma", "recortes": ["sih_recorte_s20_s29"]}]}]
    col = coleta_falsa(tmp_path, cfg)
    regs = [{"_ref": "280030", "_data": "2024-01-02", "_periodo_data": "2024-01-01", "_recortes": ["sih_recorte_s20_s29", "sih_recorte_j86"], "data_internacao": "2024-01-02"},
            {"_ref": "280030", "_data": "2024-01-03", "_periodo_data": "2024-01-01", "_recortes": ["sih_recorte_s20_s29"], "data_internacao": "2024-01-03"}]
    cab, linhas = m.montar_microdado(col, "sih", regs, {})
    rows = [dict(zip(cab, l)) for l in linhas]
    assert [r["grupo_doencas"] for r in rows] == ["Empiema + Trauma", "Trauma"]


def test_grupos_compostos_combinam_doenca_periodo_e_territorio(tmp_path):
    """Grupo composto (montado no construtor visual): cada grupo pode juntar doença, meses e municípios."""
    cfg = cfg_minimo(variaveis=["sih_recorte_j86", "sih_recorte_s20_s29", "ibge_populacao"])
    cfg["receita"]["comparacoes"] = [{"id": "c1", "nome": "Empiema capital × trauma interior", "tipo": "composto", "coluna": "grupo_empiema_capital", "grupos": [
        {"id": "a", "nome": "Empiema · Capital · Jan-Fev", "recortes": ["sih_recorte_j86"], "municipios": ["280030"], "inicio": "2024-01", "fim": "2024-02"},
        {"id": "b", "nome": "Trauma · Interior", "recortes": ["sih_recorte_s20_s29"], "municipios": ["280010"]},
    ]}]
    cfg["receita"]["saida"]["nivel"] = "brasil"
    col = coleta_falsa(tmp_path, cfg)
    regs = {"sih": [
        {"_ref": "280030", "_periodo_data": "2024-01-01", "_data": "2024-01-15", "_recortes": ["sih_recorte_j86"]},   # A
        {"_ref": "280030", "_periodo_data": "2024-03-01", "_data": "2024-03-02", "_recortes": ["sih_recorte_j86"]},   # fora (mês)
        {"_ref": "280010", "_periodo_data": "2024-02-01", "_data": "2024-02-03", "_recortes": ["sih_recorte_j86"]},   # fora (município)
        {"_ref": "280010", "_periodo_data": "2024-03-01", "_data": "2024-03-03", "_recortes": ["sih_recorte_s20_s29"]},  # B
    ]}
    cab, linhas = m.montar_agregado(col, regs, {"ibge_populacao": {(k, a): v for (k, a), v in col.populacao.items()}})
    rows = [dict(zip(cab, l)) for l in linhas]
    # A só existe em jan e fev; B nos 3 meses
    assert sorted((r["mes"], r["grupo_empiema_capital"]) for r in rows) == [
        (1, "Empiema · Capital · Jan-Fev"), (1, "Trauma · Interior"), (2, "Empiema · Capital · Jan-Fev"), (2, "Trauma · Interior"), (3, "Trauma · Interior")]
    get = lambda mes, g: next(r for r in rows if r["mes"] == mes and r["grupo_empiema_capital"] == g)
    assert get(1, "Empiema · Capital · Jan-Fev")["aih_j86_empiema"] == 1 and get(2, "Empiema · Capital · Jan-Fev")["aih_j86_empiema"] == 0
    assert get(3, "Trauma · Interior")["aih_trauma_toracico"] == 1 and get(3, "Trauma · Interior")["aih_j86_empiema"] == 0
    assert get(1, "Empiema · Capital · Jan-Fev")["populacao"] == 602757 and get(1, "Trauma · Interior")["populacao"] == 2300
    passos = [p for p in col.fluxo if p["etapa"] == "Grupos de comparação"]
    assert passos and passos[0]["excluidos"] == 2
    assert "grupo cujas condições" in col.meta["grupo_empiema_capital"]["transformacao"]
    # Microdado da comparação: rótulo do grupo em cada registro; quem está fora dos grupos não entra na aba
    cfg_micro = cfg_minimo(variaveis=["sih_recorte_j86", "sih_recorte_s20_s29", "sih_data_internacao"], saida_extra={"modo": "microdado", "nivel": "registro"})
    cfg_micro["receita"]["comparacoes"] = cfg["receita"]["comparacoes"]
    (tmp_path / "micro").mkdir()
    col2 = coleta_falsa(tmp_path / "micro", cfg_micro)
    cab2, linhas2 = m.montar_microdado(col2, "sih", [dict(r, data_internacao=r["_data"]) for r in regs["sih"]], {})
    assert [dict(zip(cab2, l))["grupo_empiema_capital"] for l in linhas2] == ["Empiema · Capital · Jan-Fev", "Trauma · Interior"]
    assert [p["excluidos"] for p in col2.fluxo if p["etapa"] == "Grupos de comparação"] == [2]


def test_nome_da_aba_de_comparacao_segue_o_excel():
    usados = set(m.ABAS_RESERVADAS)
    assert m.nome_aba_comparacao({"nome": "Empiema vs Trauma", "coluna": "grupo_x"}, usados) == "Empiema vs Trauma"
    assert m.nome_aba_comparacao({"nome": "empiema VS trauma", "coluna": "grupo_y"}, usados) == "empiema VS trauma (2)"
    assert m.nome_aba_comparacao({"nome": "Jan/Fev: [capital]?", "coluna": "grupo_z"}, usados) == "Jan Fev capital"
    assert m.nome_aba_comparacao({"coluna": "grupo_comparacao_1"}, usados) == "comparacao 1"
    assert m.nome_aba_comparacao({"nome": "Dados", "coluna": "grupo_d"}, usados) == "Dados (2)"
    longo = m.nome_aba_comparacao({"nome": "Comparação com um nome muito comprido demais", "coluna": "grupo_l"}, usados)
    assert len(longo) <= 31 and longo == "Comparação com um nome muito co"


def test_cada_comparacao_vira_uma_aba_da_mesma_planilha(tmp_path):
    """A aba dados fica sem grupos; cada comparação ganha aba e CSV próprios, logo depois de 'dados'."""
    from openpyxl import load_workbook

    cfg = cfg_minimo(variaveis=["sih_recorte_j86", "sih_recorte_s20_s29"])
    cfg["receita"]["saida"]["nivel"] = "brasil"
    cfg["receita"]["comparacoes"] = [
        {"id": "c1", "nome": "Empiema vs Trauma", "tipo": "doencas", "coluna": "grupo_empiema_vs_trauma", "grupos": [
            {"id": "a", "nome": "Empiema", "recortes": ["sih_recorte_j86"]}, {"id": "b", "nome": "Trauma", "recortes": ["sih_recorte_s20_s29"]}]},
        {"id": "c2", "nome": "Capital vs interior", "tipo": "territorio", "coluna": "grupo_capital_vs_interior", "grupos": [
            {"id": "c", "nome": "Capital", "municipios": ["280030"]}, {"id": "d", "nome": "Interior", "municipios": ["280010"]}]},
    ]
    col = coleta_falsa(tmp_path, cfg)
    regs = {"sih": [
        {"_ref": "280030", "_periodo_data": "2024-01-01", "_data": "2024-01-15", "_recortes": ["sih_recorte_j86"]},
        {"_ref": "280010", "_periodo_data": "2024-01-01", "_data": "2024-01-20", "_recortes": ["sih_recorte_s20_s29"]},
    ]}
    cab, linhas, abas = m.montar_tabelas(col, regs, {})
    assert not any(c.startswith("grupo_") for c in cab) and "n_registros_grupo" not in cab
    jan = dict(zip(cab, linhas[0]))
    assert (jan["aih_j86_empiema"], jan["aih_trauma_toracico"]) == (1, 1)
    assert [a["aba"] for a in abas] == ["Empiema vs Trauma", "Capital vs interior"]
    doencas = [dict(zip(abas[0]["cab"], l)) for l in abas[0]["linhas"] if l[abas[0]["cab"].index("mes")] == 1]
    assert {(r["grupo_empiema_vs_trauma"], r["n_registros_grupo"]) for r in doencas} == {("Empiema", 1), ("Trauma", 1)}
    assert "grupo_empiema_vs_trauma" not in abas[1]["cab"] and "grupo_capital_vs_interior" in abas[1]["cab"]
    assert col.comparacoes and len(col.defs_grupos) == 2  # estado restaurado
    m.gravar_saidas(col, cab, linhas, abas)
    wb = load_workbook(tmp_path / "dados.xlsx", read_only=True)
    assert wb.sheetnames == ["dados", "Empiema vs Trauma", "Capital vs interior", "metadados", "proveniencia", "fluxo", "contexto", "parametros"]
    metadados = {r[0] for r in wb["metadados"].values}
    assert {"grupo_empiema_vs_trauma", "grupo_capital_vs_interior", "n_registros_grupo"} <= metadados
    contexto = json.loads(next(r for r in wb["contexto"].values if r[0] == "comparacoes")[2])
    assert [(c["aba"], c["csv"]) for c in contexto] == [("Empiema vs Trauma", "dados_empiema_vs_trauma.csv"), ("Capital vs interior", "dados_capital_vs_interior.csv")]
    wb.close()
    assert (tmp_path / "dados_empiema_vs_trauma.csv").read_text(encoding="utf-8-sig").splitlines()[0].startswith("territorio,")
    assert "aba 'Empiema vs Trauma' e dados_empiema_vs_trauma.csv" in (tmp_path / "LEIA-ME.txt").read_text(encoding="utf-8")


class _TTY(io.StringIO):
    encoding = "utf-8"

    def isatty(self):
        return True


def test_dica_quando_downloads_recusa_gravacao(tmp_path, monkeypatch):
    (tmp_path / "Downloads").mkdir()
    (tmp_path / "Desktop").mkdir()
    dica = m.dica_pasta_bloqueada(tmp_path / "Desktop", "Darwin", tmp_path)
    assert "Privacidade e Segurança" in dica and str(tmp_path / "Downloads") in dica
    assert m.dica_pasta_bloqueada(tmp_path / "Downloads", "Darwin", tmp_path) == ""
    assert "Acesso controlado a pastas" in m.dica_permissao("Windows")
    erro = m._mensagem_rede("https://apisidra.ibge.gov.br/x", m.urllib.error.URLError(m.ssl.SSLCertVerificationError(1, "CERTIFICATE_VERIFY_FAILED")))
    assert "certificado" in erro and "SSL_CERT_FILE" in erro


def test_colunas_tiradas_e_renomeadas_na_previa(tmp_path):
    """O que o usuário apaga ou renomeia na prévia do site sai do dados.xlsx, e os metadados acompanham o nome novo."""
    cfg = cfg_minimo(variaveis=["sih_recorte_j86", "ibge_populacao", "deriv_taxa"])
    cfg["receita"]["saida"]["colunas_excluidas"] = ["ano", "mes", "pessoas_ano"]
    cfg["receita"]["saida"]["colunas_renomeadas"] = {"aih_j86_empiema": "empiema", "taxa_aih_j86_empiema": "taxa_empiema"}
    col = coleta_falsa(tmp_path, cfg)
    regs = {"sih": [{"_ref": "280030", "_periodo_data": "2024-01-01", "_data": "2024-01-15", "_recortes": ["sih_recorte_j86"]}]}
    cab, linhas = m.montar_agregado(col, regs, {"ibge_populacao": {(k, a): v for (k, a), v in col.populacao.items()}})
    assert "pessoas_ano" in cab and "taxa_aih_j86_empiema" in cab  # a taxa é calculada antes de tirar o denominador
    cab2, linhas2 = m.ajustar_colunas(col, cab, linhas)
    assert "ano" not in cab2 and "mes" not in cab2 and "pessoas_ano" not in cab2
    assert "empiema" in cab2 and "taxa_empiema" in cab2 and "aih_j86_empiema" not in cab2
    assert all(len(l) == len(cab2) for l in linhas2)
    linha = dict(zip(cab2, linhas2[[l[0] for l in linhas2].index("280030")]))
    assert linha["empiema"] == 1 and linha["taxa_empiema"] > 0
    assert col.meta["empiema"]["variavel"] == "empiema" and "nome original: aih_j86_empiema" in col.meta["empiema"]["transformacao"]
    assert "pessoas_ano" not in col.meta and any("ano, mes, pessoas_ano" in a for a in col.avisos)
    pasta = m.gravar_saidas(col, cab2, linhas2)
    from openpyxl import load_workbook
    wb = load_workbook(tmp_path / "dados.xlsx")
    assert [c.value for c in wb["dados"][1]] == cab2
    assert "empiema" in [r[0].value for r in wb["metadados"].iter_rows(min_row=2)]


def test_linha_total_do_territorio_usa_o_nome_do_territorio(tmp_path):
    cfg = cfg_minimo(variaveis=["sih_recorte_j86"])
    cfg["receita"]["saida"]["nivel"] = "brasil"
    cfg["receita"]["territorio"]["selecoes"] = [{"tipo": "uf", "codigo": "SE", "rotulo": "Sergipe"}, {"tipo": "municipio", "codigo": "280030", "rotulo": "Aracaju (SE)", "excluir": True}]
    col = coleta_falsa(tmp_path, cfg)
    cab, linhas = m.montar_agregado(col, {"sih": []}, {})
    assert cab[0] == "territorio" and {l[0] for l in linhas} == {"Sergipe, exceto Aracaju (SE)"}


def test_sexta_pode_contar_como_fim_de_semana():
    sexta, sabado = date(2024, 1, 5), date(2024, 1, 6)
    assert m.calendario_dia(sexta, {})["fim_de_semana"] == 0 and m.calendario_dia(sabado, {})["fim_de_semana"] == 1
    assert m.calendario_dia(sexta, {"sexta_fim_de_semana": True})["fim_de_semana"] == 1


def test_brasil_e_mundo_na_mesma_planilha_com_aba_mundo(tmp_path):
    """Variáveis do mundo (país × ano) vão para a aba 'mundo' e o mundo.csv; a aba dados fica com o Brasil."""
    from openpyxl import load_workbook

    cfg = cfg_minimo(grao="ano", variaveis=["sih_recorte_j86", "who_obitos_c45"])
    cfg.update(paises=["BRA"], nomes_paises={"BRA": ["Brasil", "Brazil"]})
    oms = next(v["coluna"] for v in cfg["variaveis"] if v["id"] == "who_obitos_c45")
    col = coleta_falsa(tmp_path, cfg)
    assert not col.so_internacional and not col.so_calendario_sem_territorio
    col.nomes_pais = {"WLD": "Mundo (total mundial)"}
    col.who_nomes = {"2070": "Brazil"}
    regs = {"sih": [{"_ref": "280030", "_periodo_data": "2024-01-01", "_data": "2024-01-15", "_recortes": ["sih_recorte_j86"]}]}
    cab, linhas, abas = m.montar_tabelas(col, regs, {})
    assert oms not in cab and "aih_j86_empiema" in cab
    abas.append(m.montar_mundo(col, {"who_obitos_c45": {("2070", "2024"): 12}}))
    assert abas[-1]["cab"] == ["iso3", "pais", "ano", "situacao_oms", oms]
    assert abas[-1]["linhas"] == [["BRA", "Brasil", 2024, "reportou", 12]]
    ctx = m.gravar_saidas(col, cab, linhas, abas)
    assert ctx["unidade_analise"] == "municipio × ano"
    assert ctx["mundo"] == [{"aba": "mundo", "csv": "mundo.csv", "linhas": 1, "unidade": "país × ano"}]
    wb = load_workbook(tmp_path / "dados.xlsx", read_only=True)
    assert wb.sheetnames == ["dados", "mundo", "metadados", "proveniencia", "fluxo", "contexto", "parametros"]
    assert [list(r) for r in wb["mundo"].values] == [["iso3", "pais", "ano", "situacao_oms", oms], ["BRA", "Brasil", 2024, "reportou", 12]]
    assert oms in {r[0] for r in wb["metadados"].values}
    contexto = {r[0]: r for r in wb["contexto"].values}
    assert json.loads(contexto["mundo"][2])[0]["csv"] == "mundo.csv" and "aba mundo (mundo.csv): 1 linhas" in contexto["mundo"][1]
    wb.close()
    assert (tmp_path / "mundo.csv").read_text(encoding="utf-8-sig").splitlines() == [f"iso3,pais,ano,situacao_oms,{oms}", "BRA,Brasil,2024,reportou,12"]
    assert "aba 'mundo' e mundo.csv" in (tmp_path / "LEIA-ME.txt").read_text(encoding="utf-8")
    # Uma comparação chamada "mundo" não pode tomar o nome da aba do mundo.
    assert m.nome_aba_comparacao({"nome": "Mundo", "coluna": "grupo_mundo"}, set(m.ABAS_RESERVADAS)) == "Mundo (2)"


def test_so_mundo_continua_na_aba_dados():
    cfg = cfg_minimo(grao="ano", variaveis=["who_obitos_c45", "cal_carnaval"])
    nacionais = [v for v in cfg["variaveis"] if v["fonte"] != "internacional"]
    assert nacionais  # calendário vai para a aba dados; o mundo para a aba mundo
    cfg_so = cfg_minimo(grao="ano", variaveis=["who_obitos_c45"])
    col = m.Coleta(cfg_so, Path("."), SimpleNamespace(cache=Path(".")), None)
    assert col.so_internacional


def test_microdado_com_colunas_da_regiao_de_saude_do_registro(tmp_path):
    cfg = cfg_minimo(variaveis=["sih_recorte_j86", "sih_idade_anos"], saida_extra={"modo": "microdado", "nivel": "regiao-saude"})
    col = coleta_falsa(tmp_path, cfg)
    regs = [{"_ref": "280010", "_data": "2024-01-15", "idade_anos": 40, "_recortes": ["sih_recorte_j86"]}]
    cab, linhas = m.montar_microdado(col, "sih", regs, {})
    assert cab[:4] == ["idade_anos", "cod_regiao_saude", "nome_regiao_saude", "uf"]
    assert linhas[0][:4] == [40, "28002", "Propriá", "SE"]
    assert col.meta["cod_regiao_saude"]["sistema"] == "estrutura"
    # Município (padrão) não acrescenta colunas: o registro já traz o município nos campos.
    (tmp_path / "b").mkdir()
    col2 = coleta_falsa(tmp_path / "b", cfg_minimo(variaveis=["sih_recorte_j86", "sih_idade_anos"], saida_extra={"modo": "microdado", "nivel": "municipio"}))
    assert m.montar_microdado(col2, "sih", regs, {})[0][:2] == ["idade_anos", "recorte_aih_j86_empiema"]


def _variavel_derivada(base_id: str, **mudancas) -> dict:
    """Variável gerada no site (datasus.ts) a partir de um molde do catálogo: mesmo formato que vai no CONFIG."""
    catalogo = json.loads((AQUI.parent / "catalog.json").read_text(encoding="utf-8"))
    base = next(v for v in catalogo["variaveis"] if v["id"] == base_id)
    coleta = {**base["coleta"], **mudancas.pop("coleta", {})}
    return {**base, **mudancas, "coleta": coleta}


def test_sinan_qualquer_agravo_e_ficha_sem_residencia_usa_municipio_de_notificacao(tmp_path, monkeypatch):
    cfg = cfg_minimo(grao="ano", variaveis=["sih_recorte_j86"])
    sdta = _variavel_derivada("sinan_tb_casos", id="sinan_sdta_notificacoes", coluna="notificacoes_sdta", coleta={"agravo": "SDTA"})
    cfg["variaveis"] = [sdta]
    cfg["receita"]["variaveis"] = [sdta["id"]]
    col = coleta_falsa(tmp_path, cfg)
    brutos = [{"ID_MUNICIP": "280030", "DT_NOTIFIC": "20240110"}, {"ID_MUNICIP": "350000", "DT_NOTIFIC": "20240110"}]
    usados = []

    def falso(_col, url, rel, fonte, campos, filtro, extra=None):
        usados.append(campos)
        mantidos = [r for r in (dict(b) for b in brutos) if not filtro(r)]
        return mantidos, len(brutos), {}

    monkeypatch.setattr(m, "ler_dbc", falso)
    registros = m.coletar_sinan(col)
    assert usados[0] == m.CAMPOS_SINAN_PADRAO
    assert [r["_ref"] for r in registros] == ["280030"]
    assert any("SDTA" in a and "notificação" in a for a in col.avisos)


def test_cnes_habilitacao_conta_so_as_vigentes_na_competencia(tmp_path, monkeypatch):
    hb = _variavel_derivada("cnes_servico_108", id="cnes_hb_0616", coluna="estabelecimentos_habilitacao_0616",
                            coleta={"arquivo": "HB", "medida": "cnes_distintos", "filtro": {"SGRUPHAB": ["0616"]}})
    cfg = cfg_minimo(variaveis=["sih_recorte_j86"])
    cfg["variaveis"] = [hb]
    cfg["receita"]["variaveis"] = [hb["id"]]
    col = coleta_falsa(tmp_path, cfg)
    brutos = [
        {"CNES": "0000001", "CODUFMUN": "280030", "SGRUPHAB": "0616", "CMPT_INI": "200407", "CMPT_FIM": "999999"},
        {"CNES": "0000002", "CODUFMUN": "280030", "SGRUPHAB": "0616", "CMPT_INI": "200407", "CMPT_FIM": "202312"},  # encerrada
        {"CNES": "0000003", "CODUFMUN": "280030", "SGRUPHAB": "0616", "CMPT_INI": "202501", "CMPT_FIM": ""},  # ainda não vale
        {"CNES": "0000004", "CODUFMUN": "280030", "SGRUPHAB": "2902", "CMPT_INI": "200407", "CMPT_FIM": "999999"},  # outra
    ]

    def falso(_col, titulo, tarefas, fonte):
        assert all(t[0].endswith("2403.dbc") and "/HB/" in t[0] for t in tarefas)
        return [([r for r in (dict(b) for b in brutos) if not t[3](r)], len(brutos), {}, t[4]) for t in tarefas]

    monkeypatch.setattr(m, "lote_arquivos", falso)
    resultado = m.coletar_cnes(col)
    assert resultado["cnes_hb_0616"][("280030", "2024")] == 1


def test_ler_dbc_apaga_dbc_bruto_e_retoma_do_processado_preservando_proveniencia(tmp_path, monkeypatch):
    col = coleta_falsa(tmp_path, cfg_minimo(variaveis=["sih_recorte_j86"]))
    col.assinatura_filtro = "sig-teste"
    dbc_rel = "sih/RDSE2401.dbc"
    dbc_path = col.cache / dbc_rel
    dbc_bytes = b"conteudo-dbc-falso"
    sha_esperado = m.hashlib.sha256(dbc_bytes).hexdigest()
    chamadas_baixar = []

    def baixar_falso(url, relativo, fonte):
        chamadas_baixar.append(relativo)
        dbc_path.parent.mkdir(parents=True, exist_ok=True)
        dbc_path.write_bytes(dbc_bytes)
        col.rede.manifesto[relativo] = {"url": url, "bytes": len(dbc_bytes), "sha256": sha_esperado}
        return dbc_path

    class LeitorFalso:
        n_registros = 2

        def __init__(self, _caminho):
            pass

        def registros(self, _campos, ao_avancar=None):
            if ao_avancar:
                ao_avancar(2)
            yield {"MUNIC_RES": "280030", "DIAG_PRINC": "J869"}
            yield {"MUNIC_RES": "355030", "DIAG_PRINC": "J869"}

    monkeypatch.setattr(col.rede, "baixar", baixar_falso)
    monkeypatch.setattr(m, "dbc_para_dbf", lambda src, dst, _cb=None: dst.write_bytes(b"dbf"))
    monkeypatch.setattr(m, "LeitorDBF", LeitorFalso)

    filtro = lambda r: None if r["MUNIC_RES"] == "280030" else "fora_territorio"
    linhas1, lidos1, cont1 = m.ler_dbc(col, "ftp://x/RDSE2401.dbc", dbc_rel, "sih", ["MUNIC_RES", "DIAG_PRINC"], filtro)
    assert len(linhas1) == 1 and lidos1 == 2 and cont1["fora_territorio"] == 1
    assert not dbc_path.exists()  # .dbc bruto foi removido após salvar o processado (comprimido)
    processado = col.cache / "processado" / "sih_RDSE2401.dbc.json.gz"
    assert processado.exists() and json.loads(m.gzip.decompress(processado.read_bytes()))["lidos"] == 2
    assert col.rede.proveniencia[-1]["sha256"] == sha_esperado
    assert col.rede.proveniencia[-1]["bytes"] == len(dbc_bytes)

    # Na retomada, lê direto do processado.json sem baixar o .dbc de novo e mantém SHA-256 + bytes.
    linhas2, lidos2, cont2 = m.ler_dbc(col, "ftp://x/RDSE2401.dbc", dbc_rel, "sih", ["MUNIC_RES", "DIAG_PRINC"], filtro)
    assert chamadas_baixar == [dbc_rel]
    assert linhas2 == linhas1 and lidos2 == 2 and cont2["fora_territorio"] == 1
    assert col.rede.proveniencia[-1]["status"] == "cache (já processado)"
    assert col.rede.proveniencia[-1]["sha256"] == sha_esperado
    assert col.rede.proveniencia[-1]["bytes"] == len(dbc_bytes)


def test_verificar_espaco_pico_real_e_formatacao_ptbr(tmp_path, monkeypatch):
    (tmp_path / "cache").mkdir()
    # Com 4 GB livres e coleta SIH estimada em 19.380 MB (~19 GB de .dbc acumulados):
    # no modo padrão (apagando .dbc após processar) deve passar (~3 GB de pico); com --manter-dbc falha.
    monkeypatch.setattr(m.shutil, "disk_usage", lambda _: SimpleNamespace(free=4000 * 1_048_576))
    assert m.verificar_espaco(tmp_path, 19_380, manter_dbc=False) > 0
    with pytest.raises(m.ErroColeta) as exc:
        m.verificar_espaco(tmp_path, 19_380, manter_dbc=True)
    msg = str(exc.value)
    assert "4.000 MB (~3,9 GB)" in msg and "29.270 MB (~28,6 GB)" in msg


def _cfg_sih():
    return cfg_minimo(variaveis=["sih_recorte_j86"])


def test_diagnostico_reconhece_rede_que_bloqueia_ftp_como_a_ufba_visitante(monkeypatch):
    """FTP do DATASUS e outros FTPs não respondem, a web sim: é a rede. Na UFBA (DNS *.ufba.br), o aviso é específico."""
    def porta(host, porta, timeout=7):
        return "" if porta == 443 else f"sem resposta em {timeout:.0f} s"
    monkeypatch.setattr(m, "testar_porta", porta)
    monkeypatch.setattr(m, "servidores_dns", lambda *_: ["200.128.56.33", "200.128.0.21"])
    monkeypatch.setattr(m, "_nome_reverso", lambda ip, timeout=3: {"200.128.56.33": "200-128-56-33.rev4.ufba.br", "200.128.0.21": "server1.pop-ba.rnp.br"}[ip])
    monkeypatch.setattr(m, "nome_wifi", lambda *_: "")
    saida = io.StringIO()
    with pytest.raises(m.ErroRede) as erro:
        m.diagnosticar_rede(_cfg_sih(), saida)
    msg = str(erro.value)
    assert "ESTA REDE BLOQUEIA O DATASUS" in msg and "porta 21" in msg and "ftp.gnu.org" in msg
    assert "rede da UFBA" in msg and "UFBA-VISITANTE" in msg and "200-128-56-33.rev4.ufba.br" in msg
    assert "roteador do celular" in msg and "continua de onde parou" in msg
    assert "ftp.datasus.gov.br:21" in saida.getvalue() and "sem resposta em 7 s" in saida.getvalue()
    # Com o nome do Wi-Fi legível (Windows, Linux, macOS antigo), cita a rede pelo nome.
    monkeypatch.setattr(m, "nome_wifi", lambda *_: "UFBA-VISITANTE")
    with pytest.raises(m.ErroRede, match='rede Wi-Fi "UFBA-VISITANTE", da UFBA'):
        m.diagnosticar_rede(_cfg_sih(), io.StringIO())


def test_diagnostico_separa_datasus_fora_do_ar_e_sem_internet(monkeypatch):
    monkeypatch.setattr(m, "testar_porta", lambda host, porta, timeout=7: "sem resposta em 7 s" if host == m.FTP_HOST else "")
    with pytest.raises(m.ErroRede, match="o problema está no DATASUS"):
        m.diagnosticar_rede(_cfg_sih(), io.StringIO())
    monkeypatch.setattr(m, "testar_porta", lambda host, porta, timeout=7: "endereço não encontrado (DNS)")
    with pytest.raises(m.ErroRede, match="SEM INTERNET"):
        m.diagnosticar_rede(_cfg_sih(), io.StringIO())
    # Tudo respondendo: segue sem erro; coleta só de calendário nem testa.
    monkeypatch.setattr(m, "testar_porta", lambda *a, **k: "")
    assert m.diagnosticar_rede(_cfg_sih(), io.StringIO()) == {m.FTP_HOST: ""}
    assert m.diagnosticar_rede(cfg_minimo(variaveis=["cal_carnaval"]), io.StringIO()) == {}


def test_coleta_com_rede_bloqueada_para_antes_de_criar_pasta(tmp_path, monkeypatch):
    monkeypatch.setattr(m, "diagnosticar_rede", lambda cfg: (_ for _ in ()).throw(m.ErroRede("ESTA REDE BLOQUEIA O DATASUS")))
    monkeypatch.setattr(m, "CONFIG", _cfg_sih())
    monkeypatch.setattr(m, "preparar_terminal", lambda: None)
    monkeypatch.setattr(m, "_PASTA_ATUAL", None)
    saida = io.StringIO()
    monkeypatch.setattr(sys, "stdout", saida)
    assert m.main(["--saida", str(tmp_path)]) == 1
    texto = saida.getvalue()
    assert "ERRO: ESTA REDE BLOQUEIA O DATASUS" in texto and "Nada foi gravado neste computador." in texto
    assert str(tmp_path / "LACIR-coleta-") in texto  # o cabeçalho já disse onde a coleta ficaria
    assert not list(tmp_path.glob("LACIR-coleta-*"))


def test_ftp_que_nao_conecta_vira_falha_de_conexao_clara_e_confere_bloqueio(tmp_path, monkeypatch):
    rede = m.Rede(tmp_path, m.Progresso(1, io.StringIO()))

    class FTPMudo:
        def __init__(self, *a, **k):
            self.sock = None
        def connect(self, host):
            raise TimeoutError("timed out")
        def close(self):
            pass
    monkeypatch.setattr(m.ftplib, "FTP", FTPMudo)
    monkeypatch.setattr(rede.cancelar, "wait", lambda *_: False)  # sem esperar entre tentativas
    conferidas = []
    monkeypatch.setattr(m, "testar_porta", lambda host, porta, timeout=7: conferidas.append(host) or ("" if porta == 443 else "sem resposta"))
    monkeypatch.setattr(m, "identificar_rede", lambda: {"wifi": "UFBA-VISITANTE", "dns": [], "dominio": "ufba.br"})
    with pytest.raises(m.ErroRede, match="ESTA REDE BLOQUEIA O DATASUS"):
        rede.baixar(f"ftp://{m.FTP_HOST}/dissemin/publicos/SIHSUS/200801_/Dados/RDSE2401.dbc", "sih/RDSE2401.dbc", "sih")
    assert m.FTP_HOST in conferidas and "ftp.gnu.org" in conferidas
    # O diagnóstico vale para os próximos downloads (inclusive os que estavam em segundo plano): falham na hora.
    conferidas.clear()
    with pytest.raises(m.ErroRede, match="ESTA REDE BLOQUEIA O DATASUS"):
        rede.baixar(f"ftp://{m.FTP_HOST}/dissemin/publicos/SIHSUS/200801_/Dados/RDSE2402.dbc", "sih/RDSE2402.dbc", "sih")
    assert conferidas == []
    erro = m.FalhaConexao(m.errno.ETIMEDOUT, m._sem_conexao("ftp.datasus.gov.br", TimeoutError()))
    assert m.descrever_erro(erro) == "ftp.datasus.gov.br não respondeu em 20 s"
    assert "DNS" in m.descrever_erro(m.socket.gaierror(8, "nodename"))


def test_conectando_mostra_os_segundos_passando_sem_terminal_parado(monkeypatch):
    monkeypatch.setattr(m.shutil, "get_terminal_size", lambda *_: os.terminal_size((120, 30)))
    monkeypatch.setenv("TERM", "xterm")
    monkeypatch.setenv("NO_COLOR", "1")
    tty = _TTY()
    p = m.Progresso(1, tty)
    p.conectando("RDSE2401.dbc", "ftp.datasus.gov.br", "conectando…")
    p._conexoes["RDSE2401.dbc"][1] -= 12  # começou há 12 s
    time.sleep(0.6)  # o pulso redesenha sozinho
    p.encerrar()
    texto = tty.getvalue()
    assert "conectando… (ftp.datasus.gov.br, 12 s)" in texto and "o servidor está demorando para responder" in texto
    # Sem terminal: uma linha aos 15 s, para quem lê o registro saber que não travou.
    arq = io.StringIO()
    q = m.Progresso(1, arq)
    q.conectando("RDSE2401.dbc", "ftp.datasus.gov.br", "conectando…")
    q._conexoes["RDSE2401.dbc"][1] -= 16
    time.sleep(0.6)
    q.encerrar()
    assert "RDSE2401.dbc: conectando… ftp.datasus.gov.br há 16 s" in arq.getvalue()


def test_falta_de_espaco_avisa_antes_de_gravar_e_lista_o_que_apagar(tmp_path, monkeypatch):
    antiga = tmp_path / "LACIR-coleta-20261120-1000"
    (antiga / "cache" / "sih").mkdir(parents=True)
    (antiga / "cache" / "sih" / "RDSE2401.dbc").write_bytes(b"x" * 3 * 1_048_576)
    (antiga / "dados.xlsx").write_bytes(b"planilha")
    (antiga / "estado.json").write_text('{"status": "concluida"}', encoding="utf-8")
    vazia = tmp_path / "LACIR-coleta-20261125-1941"
    (vazia / "cache" / "sih").mkdir(parents=True)
    (vazia / "estado.json").write_text('{"status": "em_andamento"}', encoding="utf-8")
    atual = tmp_path / "LACIR-coleta-20261125-2000" / "cache" / "sih"
    atual.mkdir(parents=True)
    monkeypatch.setattr(m.shutil, "disk_usage", lambda _: SimpleNamespace(free=100 * 1_048_576))
    with pytest.raises(m.ErroEspaco) as erro:
        m.exigir_espaco(atual, 300 * 1_048_576, "descomprimir RDSP2401.dbc (300,0 MB temporários)")
    msg = str(erro.value)
    assert "descomprimir RDSP2401.dbc" in msg and "100 MB livres" in msg and "450 MB" in msg
    assert str(antiga) in msg and "3 MB temporários, coleta concluída" in msg and "--limpar" in msg and "--saida" in msg
    # --limpar: some o cache; a planilha fica; pasta que nunca gerou planilha some inteira.
    saida = io.StringIO()
    assert m.limpar_coletas(tmp_path, saida=saida) >= 3
    assert (antiga / "dados.xlsx").exists() and not (antiga / "cache").exists() and not vazia.exists()
    # O tamanho do .dbf vem do cabeçalho do .dbc (registros × tamanho do registro).
    dbc = tmp_path / "X.dbc"
    dbc.write_bytes(b"\x03\x00\x00\x00" + (1000).to_bytes(4, "little") + (97).to_bytes(2, "little") + (50).to_bytes(2, "little") + b"\x00" * 20)
    assert m.tamanho_dbf_do_dbc(dbc) == 97 + 1000 * 50 + 1


def test_lote_baixa_os_proximos_enquanto_le_o_atual(tmp_path, monkeypatch):
    col = coleta_falsa(tmp_path, _cfg_sih())
    col.assinatura_filtro = "sig"
    eventos, lock = [], threading.Lock()

    def baixar(url, relativo, fonte):
        with lock:
            eventos.append(("baixou", relativo, threading.current_thread() is threading.main_thread()))
        return col.cache / relativo

    def ler(col_, url, relativo, fonte, campos, filtro, extra=None):
        time.sleep(0.05)
        with lock:
            eventos.append(("leu", relativo, True))
        return [], 1, {}
    monkeypatch.setattr(col.rede, "baixar", baixar)
    monkeypatch.setattr(m, "ler_dbc", ler)
    tarefas = [(f"ftp://x/RD{i}.dbc", f"sih/RD{i}.dbc", [], None, None) for i in range(4)]
    m.lote_arquivos(col, "SIH", tarefas, "sih")
    baixados = [r for e, r, _ in eventos if e == "baixou"]
    assert sorted(baixados) == [f"sih/RD{i}.dbc" for i in range(4)]
    assert all(not principal for e, _, principal in eventos if e == "baixou")  # downloads em segundo plano
    # O 2º e o 3º arquivos já estavam baixados antes de o 1º terminar de ser lido.
    primeira_leitura = next(i for i, ev in enumerate(eventos) if ev[0] == "leu")
    assert {"sih/RD1.dbc", "sih/RD2.dbc"} <= {r for e, r, _ in eventos[:primeira_leitura] if e == "baixou"}


# ── Parada no meio: menu (retomar / depois / cancelar com confirmação), download duplicado e barra verde ──

def _main_com_respostas(monkeypatch, tmp_path, respostas, executar_falso):
    entradas = iter(respostas)
    perguntas = []
    def entrada(pergunta=""):
        perguntas.append(pergunta)
        return next(entradas)
    monkeypatch.setattr("builtins.input", entrada)
    monkeypatch.setattr(m, "_interativo", lambda: True)
    monkeypatch.setattr(m, "preparar_terminal", lambda: None)
    monkeypatch.setattr(m, "CONFIG", _cfg_sih())
    monkeypatch.setattr(m, "executar", executar_falso)
    monkeypatch.setattr(m, "_aguardar_downloads_parados", lambda *a: None)
    saida = io.StringIO()
    monkeypatch.setattr(sys, "stdout", saida)
    codigo = m.main(["--saida", str(tmp_path)])
    return codigo, saida.getvalue(), perguntas


def test_menu_de_parada_retoma_depois_de_trocar_de_rede(tmp_path, monkeypatch):
    chamadas = []
    def executar(cfg, saida, **k):
        chamadas.append(1)
        if len(chamadas) == 1:
            raise m.ErroRede("ESTA REDE BLOQUEIA O DATASUS")
        return tmp_path
    codigo, texto, _ = _main_com_respostas(monkeypatch, tmp_path, ["", "Retomar"], executar)  # Enter vazio é ignorado
    assert codigo == 0 and len(chamadas) == 2
    assert "A COLETA PAROU" in texto and "troque AGORA para outra rede" in texto and "[1] Tentar de novo agora" in texto
    assert "[3] Cancelar" not in texto  # sem pasta criada, não há o que apagar
    assert "Retomando" in texto


def test_menu_cancelar_pede_confirmacao_e_apaga_a_coleta(tmp_path, monkeypatch):
    pasta = tmp_path / "LACIR-coleta-20261125-2100"
    def executar(cfg, saida, **k):
        (pasta / "cache" / "sih").mkdir(parents=True, exist_ok=True)
        (pasta / "cache" / "sih" / "RDSE2401.dbc").write_bytes(b"x" * 2048)
        m._PASTA_ATUAL = pasta
        raise m.ErroColeta("Não consegui acessar ftp.datasus.gov.br depois de várias tentativas")
    # 3 = cancelar, 2 = "não, voltar" (volta ao menu), 3 de novo, "sim" confirma.
    codigo, texto, perguntas = _main_com_respostas(monkeypatch, tmp_path, ["3", "2", "cancelar", "sim"], executar)
    assert codigo == 1 and not pasta.exists()
    assert sum("Tem certeza?" in p for p in perguntas) == 2 and "Não dá para desfazer" in perguntas[1]
    assert f"[3] Cancelar e apagar esta coleta: apaga a pasta {pasta}" in texto
    assert "Coleta cancelada" in texto and str(pasta) in texto


def test_menu_deixar_para_depois_e_guia_sem_terminal(tmp_path, monkeypatch):
    pasta = tmp_path / "LACIR-coleta-20261125-2200"
    def executar(cfg, saida, **k):
        pasta.mkdir(parents=True, exist_ok=True)
        m._PASTA_ATUAL = pasta
        raise KeyboardInterrupt
    codigo, texto, _ = _main_com_respostas(monkeypatch, tmp_path, ["2"], executar)
    assert codigo == 130 and pasta.exists() and "Você apertou Ctrl+C" in texto and "Tudo guardado em" in texto and "rode o mesmo comando" in texto
    # Sem terminal (não dá para perguntar): as mesmas opções, como comandos.
    monkeypatch.setattr(m, "_interativo", lambda: False)
    saida = io.StringIO()
    monkeypatch.setattr(sys, "stdout", saida)
    assert m.main(["--saida", str(tmp_path)]) == 130
    assert "O que fazer agora" in saida.getvalue() and "--cancelar" in saida.getvalue()


def test_erro_de_receita_nao_oferece_retomar(tmp_path, monkeypatch):
    def executar(cfg, saida, **k):
        raise m.ErroColeta("Fim de semana e Feriado nacional como 0/1 exigem granularidade diária ou saída em microdado.")
    codigo, texto, perguntas = _main_com_respostas(monkeypatch, tmp_path, [], executar)
    assert codigo == 1 and perguntas == [] and "A COLETA PAROU" not in texto


def test_cancelar_pela_linha_de_comando(tmp_path, monkeypatch):
    cfg = _cfg_sih()
    monkeypatch.setattr(m, "CONFIG", cfg)
    monkeypatch.setattr(m, "preparar_terminal", lambda: None)
    assinatura = m.hashlib.sha256(json.dumps(cfg["receita"], sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    pasta = tmp_path / "LACIR-coleta-20261125-2300"
    (pasta / "cache").mkdir(parents=True)
    (pasta / "estado.json").write_text(json.dumps({"assinatura": assinatura, "status": "em_andamento"}), encoding="utf-8")
    saida = io.StringIO()
    monkeypatch.setattr(sys, "stdout", saida)
    monkeypatch.setattr(m, "_interativo", lambda: False)
    assert m.main(["--saida", str(tmp_path), "--cancelar"]) == 1 and pasta.exists()  # sem terminal, exige --sim
    assert m.main(["--saida", str(tmp_path), "--cancelar", "--sim"]) == 0 and not pasta.exists()
    assert "Coleta cancelada" in saida.getvalue()


def test_download_duplicado_avisa_e_oferece_rodar_o_script_mais_novo(tmp_path, monkeypatch):
    antigo, novo = tmp_path / "lacir_coleta.py", tmp_path / "lacir_coleta (1).py"
    antigo.write_text('CONFIG = {"gerado_em": "2026-11-24T21:39:00.000Z"}', encoding="utf-8")
    novo.write_text('CONFIG = {"gerado_em": "2026-11-25T23:15:00.000Z"}', encoding="utf-8")
    (tmp_path / "lacir_coleta-2.py").write_text('CONFIG = {"gerado_em": "2026-11-20T10:00:00.000Z"}', encoding="utf-8")  # mais velho: ignora
    monkeypatch.setattr(sys, "argv", [str(antigo)])
    monkeypatch.setattr(m, "CONFIG", {"gerado_em": "2026-11-24T21:39:00.000Z"})
    assert [p.name for p, _ in m.scripts_mais_novos()] == ["lacir_coleta (1).py"]
    rodados = []
    monkeypatch.setattr(m.subprocess, "call", lambda cmd, cwd=None: rodados.append(cmd) or 0)
    monkeypatch.setattr(m, "_interativo", lambda: True)
    monkeypatch.setattr("builtins.input", lambda *_: "1")
    saida = io.StringIO()
    monkeypatch.setattr(sys, "stdout", saida)
    assert m.conferir_script_mais_novo() == 0
    assert rodados and rodados[0][-1] == str(novo) and "ATENÇÃO" in saida.getvalue() and "lacir_coleta (1).py" in saida.getvalue()
    # Escolher "continuar com esta" segue normalmente; sem terminal, só avisa com o comando certo (entre aspas).
    monkeypatch.setattr("builtins.input", lambda *_: "2")
    assert m.conferir_script_mais_novo() is None
    monkeypatch.setattr(m, "_interativo", lambda: False)
    assert m.conferir_script_mais_novo() is None
    assert 'uv run "lacir_coleta (1).py"' in saida.getvalue()


def test_barra_verde_em_degrade_e_resolucao_de_oitavos():
    assert m.desenhar_barra(0.37, 16) == "█████▉░░░░░░░░░░"
    cor = m.barra_colorida(m.desenhar_barra(0.37, 16))
    assert m.re.sub(r"\x1b\[[0-9;]*m", "", cor) == "━━━━━╸━━━━━━━━━━"
    assert "38;5;28m" in cor and "38;5;237m" in cor and cor.endswith("\x1b[0m")
    cheia = m.barra_colorida(m.desenhar_barra(1, 16))
    assert "38;5;28m" in cheia and "38;5;120m" in cheia  # do verde escuro ao claro
    assert "38;2;5;150;105m" in m.barra_colorida(m.desenhar_barra(1, 4), cor24=True)
    # Console antigo sem os caracteres finos: mantém os blocos, só com cor.
    assert "█" in m.re.sub(r"\x1b\[[0-9;]*m", "", m.barra_colorida("██░░", finas=False))



def _tela(bruto: str) -> list[str]:
    """Mini-emulador de terminal: aplica \r, \n, subir 1 linha (ESC[1A) e apagar linha (ESC[2K); devolve as linhas visíveis."""
    texto = re.sub(r"\x1b\[(?!1A|2K)[0-9;]*m", "", bruto)
    linhas, y, x = [""], 0, 0
    i = 0
    while i < len(texto):
        if texto.startswith("\x1b[1A", i):
            y = max(0, y - 1); i += 4; continue
        if texto.startswith("\x1b[2K", i):
            linhas[y] = ""; i += 4; continue
        ch = texto[i]
        if ch == "\r":
            x = 0
        elif ch == "\n":
            y += 1; x = 0
            if y == len(linhas):
                linhas.append("")
        else:
            linha = linhas[y].ljust(x)
            linhas[y] = linha[:x] + ch + linha[x + 1:]
            x += 1
        i += 1
    return [l for l in linhas if l.strip()]


def _terminal(monkeypatch, cor: bool):
    monkeypatch.setattr(m.shutil, "get_terminal_size", lambda *_: os.terminal_size((120, 30)))
    monkeypatch.setenv("TERM", "xterm")
    monkeypatch.setattr(m, "_VT_ATIVO", True)
    if cor:
        monkeypatch.delenv("NO_COLOR", raising=False)
    else:
        monkeypatch.setenv("NO_COLOR", "1")
    tty = _TTY()
    p = m.Progresso(2, tty)
    p.INTERVALO = 0
    return tty, p


def test_tela_limpa_so_barra_geral_e_uma_linha_de_atividade(monkeypatch):
    """No terminal: nada rola. Só a barra geral (etapa, arquivos, tempo), embaixo uma linha que muda e, fixa, como parar."""
    assert m.desenhar_barra(0.5, 10) == "█████░░░░░" and m.desenhar_barra(0.55, 10) == "█████▌░░░░"
    assert m.desenhar_barra(1, 4, unicode=False) == "####" and m.desenhar_barra(0, 4) == "░░░░"
    tty, p = _terminal(monkeypatch, cor=False)
    p.etapa("SIH/SUS: baixando e filtrando registros")
    p.iniciar_lote(9)
    p.avancar_lote(1)
    p.posicao = "2/9"
    inicio = time.time() - 2
    p.baixando("RDSE2401.dbc", 6 * 1_048_576, 12 * 1_048_576, inicio)
    tela = _tela(tty.getvalue())
    assert len(tela) == 3
    assert tela[2].strip() == m.DICA_PARAR and ("Ctrl+C" in tela[2] or "control+C" in tela[2])
    assert "Etapa 1 de 2: SIH/SUS" in tela[0] and "1 de 9 arquivos" in tela[0] and "%" in tela[0]
    assert "↓ 2/9 RDSE2401.dbc   50%  6,0 MB de 12,0 MB" in tela[1] and "MB/s" in tela[1]
    p.lendo("RDSE2401.dbc", 4_096, 9_829, 2)
    assert "lendo  42%  4.096 de 9.829 registros · 2 mantidos" in _tela(tty.getvalue())[1]
    p.info("12 registros na coorte")
    p.aviso("RDSE2402.dbc: ftp.datasus.gov.br não respondeu em 20 s (tentativa 1 de 4). Tento de novo em 3 s.")
    p.arquivo(2, 9, "RDSE2401.dbc", 731_000, "9.829 registros, 2 mantidos", inicio)
    tela = _tela(tty.getvalue())
    assert len(tela) == 3  # avisos, contagens e arquivos concluídos não acumulam linhas
    assert tela[2].strip() == m.DICA_PARAR
    assert "2 de 9 arquivos" in tela[0] and "restante ~" in tela[0]
    assert "✓ RDSE2401.dbc · 714 KB · 9.829 registros, 2 mantidos" in tela[1]
    p.etapa("Montando a tabela final")
    assert "Etapa 2 de 2: Montando a tabela final" in _tela(tty.getvalue())[0]
    assert all(len(l) <= 119 for l in _tela(tty.getvalue()))  # nunca quebra a linha do terminal
    p.encerrar()
    assert _tela(tty.getvalue()) == []  # ao terminar, a área viva some (o resumo final entra no lugar)
    # Sem terminal (saída redirecionada): registro em linhas, sem \r, com marcos 25/50/75%.
    arq = io.StringIO()
    q = m.Progresso(1, arq)
    q.etapa("OMS")
    for k in range(1, 21):
        q.baixando("TAB_CNES.zip", k * 1_048_576, 20 * 1_048_576, time.time() - 1)
    texto = arq.getvalue()
    assert "\r" not in texto and "[1/1] OMS" in texto and texto.count("TAB_CNES.zip:") == 3 and "50% (10,0 MB de 20,0 MB)" in texto


def test_tela_colorida_redesenha_as_linhas_no_lugar(monkeypatch):
    tty, p = _terminal(monkeypatch, cor=True)
    p.etapa("SIH/SUS")
    p.iniciar_lote(10)
    p.avancar_lote(3)
    p.posicao = "4/10"
    p.conectando("RDSE2404.dbc", "ftp.datasus.gov.br", "conectando…")
    p.descomprimindo("RDSE2404.dbc", 0, 0)
    p.encerrar()
    bruto = tty.getvalue()
    assert "\x1b[1A\x1b[1A" in bruto and "\x1b[2K" in bruto   # sobe e reescreve as 3 linhas, em vez de rolar
    assert m.DICA_PARAR in bruto                                 # a linha fixa de como parar
    assert "38;5;237m" in bruto and "\x1b[1;38;5;120m" in bruto  # trilho cinza e percentual em verde-claro
    assert "conectando… (ftp.datasus.gov.br)" in bruto and "descomprimindo .dbc…" in bruto
    assert _tela(bruto) == []


def test_dica_de_parar_usa_a_tecla_do_sistema(monkeypatch):
    """No Mac, ⌘C só copia: a dica diz control+C. Nos outros, Ctrl+C. E a espera do download não segura o Ctrl+C."""
    assert m.TECLA_PARAR == ("control+C" if m.platform.system() == "Darwin" else "Ctrl+C")
    assert m.DICA_PARAR.startswith(m.TECLA_PARAR) and "cancelar" in m.DICA_PARAR
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(1) as pool:
        assert m._esperar(pool.submit(lambda: 42)) == 42
        falha = pool.submit(lambda: (_ for _ in ()).throw(TimeoutError("servidor")))
        with pytest.raises(TimeoutError, match="servidor"):  # erro do próprio download não vira espera infinita
            m._esperar(falha)


def test_periodo_por_dia_respeita_dia_inicio_e_fim(tmp_path):
    """Granularidade Dia com dia_inicio/dia_fim: o período começa e termina no dia escolhido (linhas e filtros)."""
    cfg = {"receita": {"territorio": {"municipios": ["280030"]}, "periodo": {"inicio": "2024-01", "fim": "2024-02", "granularidade": "dia", "dia_inicio": 15, "dia_fim": 10},
                       "saida": {"modo": "agregado", "nivel": "municipio"}}, "variaveis": [], "fontes": {}, "geo": {"municipios": {"280030": ["Aracaju", "28001", "2800308"]}}}
    p = m.Progresso(1, io.StringIO())
    col = m.Coleta(cfg, tmp_path, m.Rede(tmp_path / "cache", p), p)
    assert (col.inicio, col.fim) == (date(2024, 1, 15), date(2024, 2, 10))
    dias = col.periodos()
    assert dias[0] == ("2024-01-15",) and dias[-1] == ("2024-02-10",) and len(dias) == 27
    # Fora do modo Dia, o mês inteiro (dias ignorados); dia além do fim do mês encosta no último.
    cfg["receita"]["periodo"].update(granularidade="mes")
    col = m.Coleta(cfg, tmp_path, m.Rede(tmp_path / "cache", p), p)
    assert (col.inicio, col.fim) == (date(2024, 1, 1), date(2024, 2, 29))
    cfg["receita"]["periodo"].update(granularidade="dia", dia_fim=31)
    assert m.Coleta(cfg, tmp_path, m.Rede(tmp_path / "cache", p), p).fim == date(2024, 2, 29)


def test_faixa_etaria_rotulos_e_idade_abaixo_do_primeiro_corte():
    assert [m.faixa_etaria(i, [0, 15, 30]) for i in (0, 14, 15, 29.9, 30, 99)] == ["0-14", "0-14", "15-29", "15-29", "30+", "30+"]
    assert m.faixa_etaria(10, [15, 60]) == "<15" and m.faixa_etaria(None, [0, 15]) is None
