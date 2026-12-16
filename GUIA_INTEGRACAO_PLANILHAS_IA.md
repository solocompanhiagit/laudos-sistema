# Guia de Especificação de Planilhas de Cálculo (Claude / ChatGPT → Sistema de Laudos)

**Laboratório Solo & Companhia**  
Este guia define o padrão técnico obrigatório para criar ou atualizar planilhas de cálculo (Excel e Google Planilhas) usando IAs como **Claude** ou **ChatGPT**, garantindo que qualquer planilha se conecte perfeitamente aos **10 modelos de laudo** e ao **banco de dados Supabase** sem retrabalho.

---

## 1. Como a Planilha se Conecta ao Sistema e ao Banco de Dados

O sistema separa claramente **quem é dono de qual informação**:

| Origem | Responsabilidade | Exemplos de dados |
| :--- | :--- | :--- |
| **ERP → Banco Supabase** | **Cadastro** (clientes, propriedades, pedidos, amostras) | `Nº LABOR`, `PEDIDO`, `INTERESSADO`, `PROPRIEDADE`, `MUNICÍPIO`, `UF`, `TALHÃO`, `CULTURA`, `DT. ENTRADA` |
| **Planilhas de Cálculo (Bancada)** | **Leituras e Cálculos Analíticos** | Leituras brutas, curvas de calibração, diluições, fatores de correção e **resultados finais (`VAL. TEORES`)** |
| **Sistema Web de Laudos** | **Cruzamento + Emissão + Arquivo Imutável** | Cruza Supabase + Planilha pelo **`Nº LABOR`**, gera o laudo A4, exporta Excel consolidado e arquiva o PDF + hash SHA-256 |

> **Ponto fundamental para explicar à IA:**  
> A planilha de cálculo **NÃO precisa se conectar diretamente ao Supabase** (nem usar senha, token ou API do banco).  
> O sistema web já faz esse cruzamento automaticamente quando a planilha é **importada (.xlsx)** ou **sincronizada via link do Google Planilhas**.

### A Chave Única de Integração: `Nº LABOR`
- É o identificador que liga a amostra no Supabase à linha de resultados na planilha.
- O sistema normaliza automaticamente prefixos de ano (`2026/4501` e `4501` casam entre si) e remove `.0` no final.
- **Regra obrigatória:** na aba de saída, o `Nº LABOR` deve ser único (1 linha por amostra) e ficar na **Coluna A** (exceto em `Analise_Graos`, onde fica na Coluna B logo após `PEDIDO`).

---

## 2. Arquitetura Obrigatória de Toda Planilha de Cálculo

Sempre instrua o Claude/ChatGPT a separar a planilha em **3 camadas (abas)**:

1. **Abas de Entrada / Leituras Brutas** *(ex.: `LEITURAS`, `EQUIPAMENTO`, `CURVA`)*  
   - Onde a equipe cola ou digita os dados brutos (balança, pHmetro, espectrofotômetro, ICP, titulação).
2. **Abas de Cálculo Intermediário** *(ex.: `CALCULOS`, `FATORES`, `CONTROLE_QUALIDADE`)*  
   - Onde ficam médias de replicatas, descontos de branco, curvas de calibração, massas, fatores de diluição e checagens de QA/QC.
3. **Aba(s) de Saída para o Sistema** *(ex.: `VAL. TEORES` e opcionalmente `DADOS DO PEDIDO`)*  
   - **Tabela 100% limpa e plana (Flat Table)** que apenas puxa os valores finais já calculados da camada 2.
   - É esta aba que o Sistema de Laudos lê!

---

## 3. Regras de Ouro de Formato e Normalização

Estas são as regras que **evitam 95% dos erros** que o Claude e o ChatGPT cometem ao montar planilhas:

### A. Estrutura da Aba de Saída (Tabela Plana)
- **Linha 1 = Cabeçalho exato:** nunca colocar logotipo, título da planilha, nome do laboratório ou linhas em branco acima do cabeçalho na aba de saída.
- **Zero células mescladas (`merge cells`)** na aba de saída.
- **1 linha = 1 amostra:** nunca colocar subtotais, linhas de média geral, legendas ou observações soltas abaixo da tabela na aba de saída.
- **Não alterar nomes das abas nem a ordem das colunas** definidas no template oficial do laudo (`templates_xlsx/`).

### B. Fórmulas, Erros e Células Vazias (`NS`)
- **Nunca deixar erro de fórmula aparecer na saída** (`#DIV/0!`, `#VALOR!`, `#N/D`, `#REF!`, `#NOME?`).
- Toda fórmula da aba de saída deve ser protegida com `SEERRO` / `IFERROR`:
  - Se o parâmetro **não foi analisado / entrada em branco** → retornar **`"NS"`** (Não Solicitado) ou vazio `""` (preferir **`"NS"`**).
  - Exemplo (PT-BR): `=SE(LEITURAS!B2=""; "NS"; SEERRO(ARRED(CALCULOS!D2; 2); "NS"))`
  - Exemplo (EN / openpyxl): `=IF(LEITURAS!B2="", "NS", IFERROR(ROUND(CALCULOS!D2, 2), "NS"))`
- **Sem VBA/Macros `.xlsm` para cálculos de rotina:** usar sempre fórmulas nativas compatíveis com **Excel E Google Planilhas** (evitar funções exclusivas do Excel 365 que quebram no Google Sheets, como `PROCX` sem fallback ou funções dinâmicas incompatíveis).

### C. Tipos de Dados e Unidades
- **Números puros:** nunca concatenar unidade no resultado numérico (ex.: gravar `14.5`, **nunca** `"14,5 mg/dm³"` ou `"14,5%"`). A unidade já é fixa no cabeçalho/template do laudo.
- **Casas decimais padronizadas:** aplicar `ARRED` (`ROUND`) na aba de saída conforme a precisão analítica do método (ex.: 2 casas para pH/teores, 1 casa para %, inteiro para mg/dm³ quando aplicável) para não vazar `12.34999999998`.
- **Datas:** usar formato `DD/MM/AAAA` (ou data real de planilha) — nunca texto livre como `"16 dez 26"`.
- **`Nº LABOR` limpo:** sem espaços nas pontas, sem textos extras tipo `"Lab 4501"` ou `"Amostra 4501"` — apenas o código (`4501` ou `2026/4501`).
- **Abaixo do limite de detecção (LD):** somente usar `<0,05` se o módulo de laudo aceitar texto naquela coluna; caso contrário, confirmar no template oficial antes.

### D. Integração com Google Planilhas (Sincronização Online)
Quando a planilha ficar no Google Drive para sincronização direta nos laudos (`Solo`, `Foliar DRIS`, `Foliar`, `Pecíolo`, `Corrosão`, `Grãos`, `Adubo`, `Sugestão`):
- Compartilhar a planilha como **"Qualquer pessoa com o link pode ver"** (ou usar Web App do Apps Script quando configurado).
- Colar o link **uma única vez** dentro do módulo de laudo e clicar em **Sincronizar**: o sistema salva automaticamente essa URL no Supabase (`integracoes_sheets`) para toda a equipe do laboratório.

---

## 4. Mapa de Abas e Colunas Esperadas por Modelo

Sempre entregue à IA o arquivo correspondente da pasta **`templates_xlsx/`** como modelo obrigatório de saída:

| Módulo (`tipo_laudo`) | Template Oficial (`templates_xlsx/`) | Abas lidas pelo sistema | Coluna-chave |
| :--- | :--- | :--- | :--- |
| **Foliar DRIS & CND** (`foliar_dris`) | `Template_Laudo_Foliar_DRIS.xlsx` | `DADOS DO PEDIDO`, `VAL. TEORES`, `INDICES DRIS`, `REFER.` | `Nº LABOR` (Col A) |
| **Fertilidade do Solo** (`solo`) | `Template_Laudos_Solo.xlsx` | `DADOS DO PEDIDO`, `VAL. TEORES`, `REFER.`, `HISTORICO` | `Nº LABOR` / `LAB` (Col A) |
| **Foliar (Sem DRIS)** (`foliar`) | `Template_Laudos_Foliares.xlsx` | `DADOS DO PEDIDO`, `VAL. TEORES`, `REFER.` | `N° LABOR` (Col A) |
| **BioAS Embrapa** (`bioas`) | `Template_Laudos_BioAS.xlsx` | `DADOS DO PEDIDO`, `VAL. TEORES`, `REFER.` | `Nº LABOR` (Col A) |
| **Seiva de Pecíolo** (`peciolo`) | `Template_Laudo_Peciolo.xlsx` | `DADOS DO PEDIDO`, `VAL. TEORES`, `REFER.` | `Nº LABOR` (Col A) |
| **Corrosão do Solo** (`corrosao`) | `Template_Laudo_Corrosao_Solo.xlsx` *(ou `Planilha_Unica_Corrosao_Solo.xlsx`)* | `DADOS DO PEDIDO`, `VAL. TEORES` | `Nº LABOR` (Col A) |
| **Análise de Grãos** (`graos`) | `Template_Laudo_Graos.xlsx` | `Analise_Graos` *(aba única)* | `N° LAB.` (Col B) |
| **Fertilizantes & Corretivos** (`adubo`) | `Template_Laudos_Fertilizantes.xlsx` | `Dados` *(aba única)* | `N LABOR` (Col A) |
| **Bromatologia** (`bromatologia`) | `Template_Laudos_Bromatologia.xlsx` | `DADOS DO PEDIDO`, `VAL. TEORES` | `Nº LABOR` (Col A) |
| **Sugestão Agrícola** (`sugestao`) | `Template_Sugestoes_Agricolas.xlsx` | `Sugestões` *(aba única)* | `N LABOR` (Col A) / `PEDIDO` (Col B) |

---

## 5. Prompt Padrão (Copiar e Colar no Claude ou ChatGPT)

> **Como usar:** A cada nova planilha de cálculo que ela for criar ou corrigir, basta **anexar o template correspondente da pasta `templates_xlsx/`** + a planilha de leituras da bancada e colar o texto abaixo no início da conversa:

```text
Você vai construir uma planilha de cálculos laboratoriais (compatível com Excel .xlsx e Google Planilhas) para o Laboratório Solo & Companhia, que será integrada diretamente ao nosso Sistema Web de Laudos + Banco de Dados Supabase.

SIGA OBRIGATORIAMENTE ESTE CONTRATO DE DADOS:

1. ARQUITETURA EM 3 CAMADAS:
   - Aba(s) de Entrada/Leituras: onde a equipe lança os dados brutos de bancada/equipamento.
   - Aba(s) de Cálculos/Curvas: onde ficam todos os cálculos intermediários, fatores, diluições e validações.
   - Aba(s) de Saída para o Sistema: devem seguir EXATAMENTE o mesmo nome de aba, nomes de colunas e ordem de colunas do arquivo template em anexo (ex.: "VAL. TEORES" e, se aplicável, "DADOS DO PEDIDO").

2. REGRAS ESTRITAS DA ABA DE SAÍDA (INTEGRAÇÃO):
   - Linha 1 = cabeçalho exato do template (NÃO coloque título, logo ou linhas em branco acima da linha 1).
   - Formato estritamente tabular (1 linha = 1 amostra), SEM células mescladas, SEM linhas em branco intercaladas e SEM linhas de total/média no final.
   - A chave de integração com o banco de dados Supabase é o "Nº LABOR" (texto limpo, ex.: "4501" ou "2026/4501", sem duplicatas, sem espaços extras e sem prefixos como "Lab").
   - Os dados cadastrais do cliente (interessado, fazenda, município, talhão, cultura) serão cruzados automaticamente pelo sistema a partir do Supabase usando o Nº LABOR; mantenha as colunas cadastrais no formato do template (podendo ficar em branco ou preenchidas conforme o fluxo).

3. NORMALIZAÇÃO DE VALORES E FÓRMULAS:
   - TODA fórmula da aba de saída deve estar protegida com IFERROR/SEERRO para NUNCA exibir #DIV/0!, #VALUE!, #N/A ou #REF!.
   - Se a entrada/leitura estiver vazia (parâmetro não solicitado), a célula da aba de saída deve retornar exatamente "NS".
   - Valores numéricos devem ser números puros arredondados (ROUND/ARRED) na precisão do método — NUNCA concatene unidades de medida no número (ex.: use 14.5, nunca "14,5 mg/dm³").
   - Datas devem estar no formato DD/MM/AAAA (ou data nativa de planilha).
   - Use apenas fórmulas nativas compatíveis com Excel e Google Planilhas (NÃO use macros VBA .xlsm).

4. ENTREGA E CONFERÊNCIA:
   - Liste todas as fórmulas utilizadas com suas unidades de entrada e saída para minha conferência técnica antes ou junto da entrega do arquivo .xlsx.
   - Inclua 2 a 3 linhas de exemplo fictício já calculadas para validação, sem alterar o cabeçalho oficial.

Módulo de laudo alvo: [COLOCAR AQUI: ex. Fertilidade do Solo / Foliar / BioAS / Bromatologia / etc.]
Template oficial anexado: [NOME DO ARQUIVO DA PASTA templates_xlsx]
```

---

## 6. Checklist Rápido de Validação (Antes de Colocar em Produção)

Antes de liberar uma planilha gerada pelo Claude/ChatGPT para a equipe usar na rotina:

- [ ] A aba de saída tem **exatamente o mesmo nome** da tabela da Seção 4?
- [ ] A **Linha 1** contém os cabeçalhos na mesma ordem do template, sem células mescladas?
- [ ] Existe algum `#DIV/0!`, `#VALOR!`, `#N/D` ou `#REF!` quando uma linha de leitura fica vazia? *(Deve aparecer `NS`)*
- [ ] Os números são números puros (sem unidade digitada junto) e na **unidade exata** esperada pelo laudo (ex.: `g/kg` vs `%`, `mg/dm³` vs `mg/kg`, `cmolc/dm³`)?
- [ ] Ao subir a planilha de teste no módulo correspondente do sistema web, o laudo A4 renderizou todos os campos e o cruzamento pelo `Nº LABOR` funcionou?
