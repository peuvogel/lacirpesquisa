# Publicar uma versão do lacir-coletor

O site só passa a dar o comando curto (`uvx … lacir-coletor@X.Y.Z L1…`) depois que a versão está no PyPI **e**
registrada em `src/features/variables/data/pacoteColetor.json`. Enquanto isso, ele continua com o script colado.

Quando publicar de novo:

- o motor (`src/features/variables/collector/lacir_coleta.py`) mudou: o site volta ao script colado até a próxima
  versão sair (ele nunca roda um motor diferente do seu);
- geografia, sedes, países ou a receita padrão mudaram: `collectorPackage.test.ts` falha até publicar;
- só o catálogo mudou: não precisa; as variáveis novas ou alteradas vão inteiras na receita (o comando fica um pouco
  maior). Publique quando juntar bastante coisa.

Passos (na raiz do repositório):

1. Suba a versão em `pacote-coletor/pyproject.toml` e em `pacote-coletor/src/lacir_coletor/__init__.py` (o PyPI
   não aceita publicar a mesma versão duas vezes).
2. `npm run coletor:pacote`: copia o motor e as tabelas fixas do site para o pacote e gera `pacote-coletor/dist/`.
3. Teste o wheel antes de publicar:
   `uvx --python 3.12 --from pacote-coletor/dist/lacir_coletor-X.Y.Z-py3-none-any.whl lacir-coletor --versao`
4. Publique: `cd pacote-coletor && uv publish` (pede o token do PyPI; crie em pypi.org › Account settings › API tokens).
   Para um ensaio, `uv publish --publish-url https://test.pypi.org/legacy/` com um token do TestPyPI.
5. `npm run coletor:registrar`: grava a versão publicada e as impressões digitais do catálogo no site.
6. Faça o commit e publique o site.
