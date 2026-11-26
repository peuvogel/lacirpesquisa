# Leitura de Parquet

A leitura local inclui os módulos usados de [Hyparquet v1.33.1](https://github.com/hyparam/hyparquet/tree/v1.33.1) e [fzstd v0.1.1](https://github.com/101arrowz/fzstd/tree/v0.1.1). Ambos usam licença MIT, incluída em cada diretório. Os módulos vêm das respectivas tags e são carregados no worker quando o usuário seleciona um Parquet. O `index.js` do fzstd foi transpilado para ES2022 a partir do `src/index.ts` da tag.
