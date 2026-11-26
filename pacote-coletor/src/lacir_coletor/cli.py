"""lacir-coletor RECEITA [opções]: roda o coletor com a receita copiada do site (Bioestatística LACIR, /variaveis).

Exemplos:
  uvx --python 3.12 lacir-coletor@1.0.0 L1…                 coleta (se cair, rode o mesmo comando: retoma)
  uvx --python 3.12 lacir-coletor@1.0.0 L1… --testar-rede   só testa se a rede alcança as fontes
  uvx --python 3.12 lacir-coletor@1.0.0 L1… --saida PASTA   grava em outra pasta
"""
from __future__ import annotations

import sys

from . import __version__
from .receita import ReceitaInvalida, montar_config, parece_receita, precisa_pyarrow

PYARROW = "pyarrow==26.0.1"


def _comando(receita: str, pyarrow: bool) -> str:
    return f"uvx --python 3.12{f' --with {PYARROW}' if pyarrow else ''} lacir-coletor@{__version__} {receita}"


def main(argv: list[str] | None = None) -> int:
    argumentos = list(sys.argv[1:] if argv is None else argv)
    if any(a in ("--versao", "--version", "-V") for a in argumentos):
        print(f"lacir-coletor {__version__}")
        return 0
    receitas = [a for a in argumentos if parece_receita(a)]
    resto = [a for a in argumentos if a not in receitas]
    if not receitas:
        if any(a in ("--ajuda", "-h", "--help") for a in resto):
            print(__doc__)
            return 0
        print("Falta a receita. Monte a coleta no site Bioestatística LACIR (/variaveis), clique em \"Gerar comando\" e cole "
              "o comando inteiro no terminal (ele termina com um texto que começa com L1).")
        return 2
    if len(receitas) > 1:
        print("Há duas receitas no comando. Copie de novo no site e cole só uma vez.")
        return 2
    try:
        config = montar_config(receitas[0])
    except ReceitaInvalida as erro:
        print(f"ERRO: {erro}")
        return 2
    pyarrow = precisa_pyarrow(config)
    if pyarrow:
        try:
            import pyarrow  # noqa: F401
        except ImportError:
            print("Esta coleta tem PM2,5 e precisa do pyarrow. Rode o comando completo do site, que já o inclui:\n  "
                  + _comando(receitas[0], True))
            return 2
    from . import motor

    motor.CONFIG = config
    motor.PACOTE = f"lacir-coletor {__version__}"
    motor.COMANDO_PACOTE = _comando(receitas[0], pyarrow)
    return motor.main(resto)


if __name__ == "__main__":
    sys.exit(main())
