# lacir-coletor

Motor do **Coletor de variáveis** do Bioestatística LACIR. Baixa dados públicos de saúde (SIH, SIM, SINASC, SINAN e
CNES do DATASUS, IBGE/SIDRA, SISAB, NASA POWER, INPE, OMS, Banco Mundial e outros) e grava uma planilha pronta para
análise (`dados.xlsx`, `dados.csv`, metadados, proveniência e fluxo da extração).

Não se usa sozinho: a seleção (variáveis, território, período e formato) é montada no site, na página **Variáveis**,
que entrega um comando de uma linha:

```
uvx --python 3.12 lacir-coletor@1.0.0 L1…
```

O texto que começa com `L1` é a receita da coleta, compactada. Cole o comando no terminal (Terminal no Mac,
PowerShell no Windows). Se a coleta parar no meio, rode o mesmo comando de novo: ela continua de onde parou.

Opções (depois da receita):

- `--testar-rede`: só testa se a rede alcança as fontes (redes de visitante costumam bloquear o FTP do DATASUS);
- `--saida PASTA`: grava em outra pasta (padrão: Downloads, depois Área de Trabalho, depois `~/LACIR-dados`);
- `--limpar`: apaga os arquivos temporários de coletas anteriores;
- `--cancelar`: desiste da coleta inacabada desta receita;
- `--ajuda`: todas as opções.

## O que roda no seu computador

- Só baixa arquivos de dados das fontes públicas; não envia nada para lugar nenhum.
- Não coleta dados que identifiquem pessoas (nome, CNS, endereço).
- Dependências com versão fixada: `openpyxl==3.1.5` e `datasus-dbc==0.1.3` (e `pyarrow==26.0.1` só para PM2,5).
- O motor é o mesmo `lacir_coleta.py` que o site oferece para baixar; o pacote só traz junto o catálogo de variáveis
  e as tabelas fixas (municípios com Região e Macro de Saúde, sedes municipais, países).
