"""Auxiliar de teste: importa um script gerado e imprime os cabeçalhos que o script gravaria na aba dados e em cada
aba de comparação ou do mundo (sem rede: registros vazios e áreas vazias). Usado por preview.test.ts para conferir a prévia do site."""
import importlib.util
import json
import sys
import tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("coleta_gerada", sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
cfg = m.CONFIG
with tempfile.TemporaryDirectory() as tmp:
    pasta = Path(tmp)
    (pasta / "cache").mkdir()
    p = m.Progresso(1)
    col = m.Coleta(cfg, pasta, m.Rede(pasta / "cache", p), p)
    col._graos, col.populacao = {}, {}
    conectores = sorted({v["coleta"]["conector"] for v in cfg["variaveis"] if v["coleta"]["conector"] in m.COLETORES_REGISTROS})
    registros = {m.FONTE_DO_CONECTOR_REG[c]: [] for c in conectores}
    areas = {v["id"]: {} for v in cfg["variaveis"] if v["coleta"]["conector"] in m.COLETORES_AREA}
    # Mesma ordem de executar(): só mundo = país × ano na aba dados (sem comparações); Brasil e mundo = aba mundo no fim.
    tabelas_int = {v["id"]: {} for v in cfg["variaveis"] if v["fonte"] == "internacional"}
    if col.so_internacional:
        cab, _ = m.ajustar_colunas(col, *m.montar_internacional(col, tabelas_int))
        abas = []
    else:
        cab, _, abas = m.montar_tabelas(col, registros, areas)
        if tabelas_int:
            abas.append(m.montar_mundo(col, tabelas_int))
print(json.dumps({"dados": cab, "abas": [[a["aba"], a["cab"]] for a in abas]}, ensure_ascii=False))
