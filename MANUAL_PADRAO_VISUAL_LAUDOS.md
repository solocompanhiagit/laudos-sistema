# Manual de Identidade Visual e Padrão de Diagramação de Laudos
## Laboratório Solo & Companhia — Análises para Agropecuária

---

## 1. Definição do Estilo Visual

O estilo visual dos laudos do **Laboratório Solo & Companhia** é conceituado como:

> **"Técnico-Científico Moderno com Hierarquia Agronômica Funcional" (Modern Agronomic Technical Report)**

### Pilares do Estilo:
1. **Clareza e Legibilidade Máxima (Data-Dense, Low Noise):**
   - Grande densidade de dados agronômicos organizados em um layout compacto de alta precisão milimétrica (padrão A4 vertical).
   - Uso de bordas sutis, contraste tipográfico equilibrado e eliminação de poluição gráfica desnecessária.
2. **Semântica Visual Agronômica:**
   - O uso de cores não é meramente decorativo; ele cumpre papel diagnóstico imediato (verde para níveis adequados/ótimos, vermelho/laranja para carências ou excessos, azul para comparações históricas).
3. **Autoridade e Credibilidade Institucional:**
   - Presença contínua da marca oficial, chancelas técnicas (CREA, título da responsável técnica), selos de qualidade e certificação (IAC, Embrapa BioAS, MAPA) e autenticação digital (QR Code e código de rastreabilidade).
4. **Modularidade e Consistência Estrutural:**
   - Não importa se o laudo é de **Tecido Vegetal (Foliar)**, **Solo**, **BioAS**, **Fertilizantes/Adubo**, **Bromatológico** ou **Sugestão Agrícola**: o cliente identifica imediatamente que se trata de um documento oficial da Solo & Companhia pela distribuição invariável de cabeçalho, bloco do produtor, tabela de teores e rodapé legal.

---

## 2. Elementos Padrão e Anatomia do Laudo (Grid A4)

Todos os modelos de laudo seguem uma estrutura vertical rígida dividida em **6 zonas principais**, dimensionadas estritamente para folha **A4 Retrato (210mm x 297mm)**:

```
+-----------------------------------------------------------------------+
| [Barra Decorativa Superior - Verde Institucional (4mm a 6mm)]         |
+-----------------------------------------------------------------------+
| 1. CABEÇALHO INSTITUCIONAL                                            |
|    [Logo Solo & Cia]  |  [Título do Laudo + Cultura]  | [Card RT/Crea] |
+-----------------------------------------------------------------------+
| 2. CARD MODULAR DE METADADOS (Produtor, Propriedade, Data, Amostra)  |
+-----------------------------------------------------------------------+
| 3. SEÇÃO PRINCIPAL DE RESULTADOS (Pill numerada "1")                  |
|    - Tabelas Técnicas (Nutrientes, Teores, Faixas de Referência)      |
|    - Gráficos de Suficiência / Sliders de Interpretação               |
+-----------------------------------------------------------------------+
| 4. SEÇÃO SECUNDÁRIA / COMPLEMENTAR (Pill numerada "2" ou Bloco Aux.)   |
|    - Determinações Especiais / Bromatologia / Textura / CTC           |
+-----------------------------------------------------------------------+
| 5. PARECER TÉCNICO / OBSERVAÇÕES ESPECÍFICAS                          |
+-----------------------------------------------------------------------+
| 6. RODAPÉ DE VALIDADE LEGAL & RASTREABILIDADE                         |
|    [Ícone 'i'] [Texto Legal/Disclaimer] [QR Code] [Assinatura/Fonte]  |
+-----------------------------------------------------------------------+
```

---

### Detalhamento dos 6 Módulos Estruturais

### 2.1. Barra Decorativa Superior
- **Função:** Âncora cromática no topo do papel.
- **Padrão Oficial:**
  - Altura: `4mm` a `6mm`.
  - Cor: Verde Institucional (`#008744` ou gradiente sutil).
  - Posição: Colada às margens superiores do A4. Em alguns modelos, estende-se em 78% da largura com canto inferior direito arredondado (`border-bottom-right-radius: 12px`), conferindo aspecto moderno.

### 2.2. Cabeçalho Institucional
Composto invariavelmente por 3 elementos dispostos horizontalmente:
1. **Lado Esquerdo (Identidade):**
   - Logo oficial da Solo & Companhia (frasco com folha estilizada).
   - Subtítulo obrigatório logo abaixo: `ANÁLISES PARA AGROPECUÁRIA` (caixa alta, tracking largo `tracking-widest`, tamanho `6.5px` a `7.5px`, cor cinza médio `#6b7280`).
2. **Centro (Identificação do Ensaio):**
   - Título do Ensaio em destaque: ex. `TECIDO VEGETAL`, `RELATÓRIO ANALÍTICO DE SOLO`, `BIOAS EMBRAPA`, `ANÁLISE BROMATOLÓGICA`.
   - Subtítulo/Cultura: Nome da cultura acompanhado de ícone foliar/agro (ex: `Soja 🌿`, `Algodão`, `Milho`).
3. **Lado Direito (Chancela Técnica ou Selo):**
   - Box da Responsável Técnica: Borda tracejada verde (`border-dashed border-brand-500`), fundo verde claríssimo (`#f4faf7`).
   - Contém: Nome do profissional (`Laercia L. Moura Ferreira`), cargo (`Eng. Agrônoma`), registro (`CREA-GO 8903/D`) e imagem da assinatura digitalizada.
   - Em laudos BioAS / Adubo: inclusão do selo correspondente (ex. Selo Oficial Embrapa BioAS ou Registro MAPA).

### 2.3. Card de Metadados (Dados do Cliente e da Amostra)
- **Aparência:** Caixa retangular com cantos arredondados (`rounded-xl`), fundo verde bem suave (`#f4faf7` ou `#f4f8f5`), borda fina verde pastel (`#d1ebd9` ou `rgba(0,135,68,0.15)`).
- **Diagramação:** Grid de **3 colunas x 3 linhas** (ou 4 colunas em laudos com muitas datas).
- **Padronização dos Campos:**
  - Cada campo possui um ícone pequeno (FontAwesome em verde `#008744`).
  - **Rótulo Superior:** Caixa alta, negrito extra, tamanho reduzido (`7.5px`), cor verde corporativo escuro (`#15803d` / `#005c2e`).
  - **Valor Inferior:** Fonte regular/bold, tamanho legível (`9.5px` a `10px`), cor cinza grafite (`#1f2937`), truncado com reticências se exceder a coluna.
  - **Campos Canônicos Obrigatórios:**
    1. Interessado / Cliente
    2. Município - UF
    3. Data da Coleta / Entrada
    4. Propriedade / Fazenda
    5. Cultura / Variedade
    6. Data de Emissão
    7. Talhão / Identificação de Campo
    8. Número do Pedido
    9. Registro do Laboratório (`Lab #...`)

### 2.4. Seções Numeradas com Barras de Título (Section Pills)
Para guiar os olhos do leitor técnico/agrônomo:
- **Barra de Seção:** Faixa verde com altura de aproximadamente `20px` a `24px` (`bg-brand-600` / `#008744`), cantos levemente arredondados (`rounded`).
- **Badge Numérico Circular:** Círculo branco com número verde em negrito (`1`, `2`, `3`) no canto esquerdo da faixa.
- **Texto da Seção:** Caixa alta, negrito (`font-bold text-[10px] uppercase tracking-wide`), cor branca.
- **Exemplos de Nomenclatura Padrão:**
  - `(1) ANÁLISE DE TECIDO VEGETAL` / `(1) FERTILIDADE E ATRIBUTOS QUÍMICOS`
  - `(2) ANÁLISE BROMATOLÓGICA` / `(2) DETERMINAÇÕES ESPECIAIS`

### 2.5. Tabelas Técnicas e Gráficos de Suficiência
- **Estrutura de Linhas:**
  - Borda colapsada simples (`border-collapse: collapse`, cor `#d1d5db` ou `#e2e8f0`).
  - Cabeçalho das colunas: Fundo cinza bem claro (`#f3f4f6`) com texto em cinza escuro, caixa alta, `8px` a `8.5px`.
- **Círculos de Elementos Químicos (`.nut-circle`):**
  - Diâmetro padronizado: `24px` a `28px`.
  - Círculo com borda fina cinza/verde, texto centralizado em negrito com o símbolo químico (`N`, `P`, `K`, `Ca`, `Mg`, `S`, `B`, `Cu`, `Fe`, `Mn`, `Zn`, `Mo`).
- **Sliders de Faixa de Suficiência (Interpretação Visual):**
  - Barra horizontal dividida em 3 segmentos proporcionais:
    * **Baixo:** Vermelho gradiente (`#ef4444` a `#dc2626`)
    * **Adequado / Médio:** Verde gradiente (`#22c55e` a `#16a34a`)
    * **Alto / Tóxico:** Laranja/Âmbar gradiente (`#f97316` a `#ea580c`)
  - **Marcador de Posição:** Cursor geométrico (`fas fa-caret-down` ou pino vertical) posicionado dinamicamente de `0%` a `100%` calculando a relação entre o teor analisado e a faixa crítica tabelada.
- **Padrão para Valores Ausentes:**
  - Não detectado: `NS` (Não Solicitado / Não Detectado).
  - Sem referência bibliográfica: `***`.
  - Nunca deixar campo em branco ou exibir `NaN` ou `undefined`.

### 2.6. Rodapé Legal, Disclaimer e Autenticação
- **Caixa de Observações Importantes:**
  - Fundo cinza suave (`#f9fafb`), borda cinza clara (`#d1d5db`), cantos arredondados (`rounded-lg`).
  - Ícone lateral circular verde com a letra `i` (`#008744`).
  - Texto técnico em tamanho `7.5px` justificando a isenção de responsabilidade pela coleta em campo e o período de guarda da contraprova analítica (30 dias).
- **Código QR de Verificação:**
  - Quadrado de `48px` a `52px` com borda fina branca/cinza.
  - Link direto para a validação digital do lote/amostra.
- **Rodapé Bibliográfico:**
  - Linha inferior centralizada com nota de rodapé:
    `*Fonte das referências: Manual de análises químicas de solos, plantas e fertilizantes - EMBRAPA (2017)` ou IAC / MAPA.

---

## 3. Paleta de Cores Oficial (Design Tokens)

Para unificar todos os laudos, adota-se a seguinte especificação cromática:

### 3.1. Cores Institucionais Primárias (Brand)
| Token | Cor Hex | Tailwind Equiv. | Aplicação Principal |
| :--- | :--- | :--- | :--- |
| `brand-900` | `#042815` | `emerald-950` | Textos de alto contraste institucional |
| `brand-800` | `#0a4225` | `green-900` | Cabeçalhos de destaque, badges solenes |
| `brand-700` | `#005c2e` | `green-800` | Títulos de seções, rótulos de dados |
| **`brand-600`** | **`#008744`** | **Cor Principal Solo & Cia** | Barras de tabelas, botões primários, ícones |
| `brand-500` | `#10b981` | `emerald-500` | Detalhes de acentuação e realce |
| `brand-100` | `#d1ebd9` | `green-100` | Bordas suaves de caixas de metadados |
| `brand-50` | `#f4faf7` | `emerald-50/40` | Fundo de cards de metadados e blocos RT |

### 3.2. Cores Semânticas de Interpretação Agronômica
| Diagnóstico | Hex Inicial | Hex Final | Significado Técnico |
| :--- | :--- | :--- | :--- |
| **Baixo / Crítico** | `#ef4444` | `#dc2626` | Abaixo do nível crítico de suficiência |
| **Adequado / Equilibrado** | `#22c55e` | `#16a34a` | Dentro da faixa de produtividade ideal |
| **Alto / Excessivo** | `#f97316` | `#ea580c` | Acima da faixa ótima / risco de antagonismo |
| **Histórico Comparativo** | `#2563eb` | `#1d4ed8` | Amostra do ano anterior (laudos de solo) |

### 3.3. Cores Neutras de Apoio (Texto e Fundo)
| Função | Hex | Descrição |
| :--- | :--- | :--- |
| **Superfície do Papel** | `#ffffff` | Branco puro (obrigatório para impressão A4 fiel) |
| **Texto Principal** | `#1f2937` | Grafite escuro (`gray-800`), evita o preto 100% agressivo |
| **Texto Secundário / Unidades** | `#4b5563` | Cinza neutro (`gray-600`) |
| **Rótulos e Metadados Auxiliares** | `#6b7280` | Cinza suave (`gray-500`) |
| **Linhas de Tabela / Divisores** | `#e5e7eb` | Cinza claro neutro (`gray-200`) |

---

## 4. Tipografia e Escala de Fontes

### 4.1. Famílias Tipográficas
- **Fonte Principal (100% dos textos técnicos):** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
  - Motivo: Alta legibilidade em corpos pequenos (`7px` a `10px`), números tabulares alinhados e clareza nos expoentes/subscritos químicos ($P$, $K$, $cmol_c/dm^3$, $mg/kg$).
- **Fonte de Assinatura:** Imagem digitalizada original ou, quando em texto, fonte cursiva discreta.

### 4.2. Escala Modular de Tamanhos de Fonte (Tabela de Estilos)
| Nível Hierárquico | Tamanho | Peso (Font-Weight) | Transformação | Cor Padrão |
| :--- | :--- | :--- | :--- | :--- |
| **Título do Tipo de Laudo** | `13px - 14px` (`text-sm`) | `800` (ExtraBold) | Caixa Alta | `brand-700` (`#005c2e`) |
| **Títulos de Seção (Pills)** | `10px - 11px` | `700` (Bold) | Caixa Alta | Branco (`#ffffff`) |
| **Subtítulos de Tabelas** | `8.5px - 9px` | `700` (Bold) | Caixa Alta / Mista | Branco ou `gray-700` |
| **Rótulos de Metadados (Labels)** | `7.5px - 8px` | `800` (ExtraBold) | Caixa Alta | `brand-700` (`#005c2e`) |
| **Valores de Metadados** | `9.5px - 10px` | `600` (SemiBold) | Caixa Alta / Mista | `gray-800` (`#1f2937`) |
| **Valores Numéricos de Resultados**| `10px - 11px` | `700` (Bold) | Numérico Tabular | `gray-900` (`#111827`) |
| **Unidades de Medida** | `7px - 7.5px` | `400` (Regular) | Caixa Baixa | `gray-400` (`#9ca3af`) |
| **Texto Legal / Disclaimers** | `7px - 7.5px` | `400` / `500` | Justificado | `gray-500` (`#6b7280`) |
| **Subtítulo Institucional ("Análises...")** | `6.5px` | `800` (ExtraBold) | Caixa Alta / Tracking Largo | `gray-500` (`#6b7280`) |

---

## 5. Diretrizes para Formatação e Impressão A4 (Zero-Spill Rule)

Um dos problemas mais graves em laudos analíticos digitais é a "quebra fantasma" de página (quando um laudo de 1 página gera uma 2ª folha quase em branco). Todos os laudos devem seguir as seguintes regras técnicas:

1. **Dimensão Rígida da Folha:**
   ```css
   .a4-container {
       width: 210mm;
       max-width: 210mm;
       min-height: 296mm;
       max-height: 297mm;
       padding: 8mm 10mm 6mm 10mm;
       box-sizing: border-box;
       background: #ffffff;
       position: relative;
       overflow: hidden;
       page-break-after: always;
       break-after: page;
       page-break-inside: avoid;
       -webkit-print-color-adjust: exact !important;
       print-color-adjust: exact !important;
   }
   ```
2. **Configuração de Impressão `@media print`:**
   - Margens zeradas na diretiva `@page { size: A4 portrait; margin: 0; }`.
   - Ocultamento absoluto de elementos da interface web (`.no-print { display: none !important; }`).
   - Sombras (`box-shadow`) desativadas na impressão.
3. **Distribuição Vertical das Seções:**
   - O layout deve ser planejado de forma que o conteúdo principal ocupe cerca de 270mm a 280mm de altura útil.
   - Espaçamento vertical entre blocos deve utilizar classes Tailwind ultra-compactas (`mb-1`, `mb-1.5`, `gap-1`, `py-0.5`).

---

## 6. Variações por Categoria de Laudo e Como Mantê-las no Padrão

Embora cada tipo de análise tenha peculiaridades agronômicas, os componentes devem ser mantidos idênticos na apresentação:

| Categoria do Laudo | Elementos Específicos de Destaque | Como Preservar a Identidade Visual Comum |
| :--- | :--- | :--- |
| **Laudo Foliar (Tecido Vegetal)** | Macronutrientes (g/kg), Micronutrientes (mg/kg), Determinações Especiais, Bloco opcional de Bromatologia. | Mesma divisão em duas colunas, círculos com símbolos dos nutrientes, barras tricolores de suficiência. |
| **Laudo de Fertilidade do Solo** | Comparativo temporal (Ano Atual vs Anterior), Dinâmica de Acidez, CTC, Triângulo Textural e Gráfico Ternário Ca-Mg-K. | Mesmas cores do cabeçalho, mesmo card de cliente, gráficos com a mesma estética minimalista e clara. |
| **Laudo BioAS Embrapa** | Enzimas (Arilsulfatase, Betaglicosidase), Índices F1, F2, F3, IQS Fertbio, Selo Embrapa e QR de autenticação oficial. | Uso do selo no cabeçalho mantendo a estrutura institucional, tabela de lotes com as 5 classes oficiais BioAS. |
| **Laudo de Fertilizantes / Corretivos** | Garantias declaradas vs teores encontrados, limites MAPA, umidade, granulometria. | Mesma barra verde superior, tabela com status Conforme/Não Conforme em pills verde/vermelho. |
| **Laudo Bromatológico (Nutrição Animal)** | Proteína Bruta, NDT, FDN, FDA, Matéria Seca, Extrato Etéreo, Cinzas minerais. | Cards ilustrados com ícones minimalistas coloridos mantendo a sobriedade técnica. |
| **Recomendação / Sugestão Agrícola** | Balanço nutricional, doses de corretivos (calcário, gesso) e adubação de plantio/cobertura. | Mesma tipografia Inter, cabeçalho e rodapé idênticos, separação por blocos numerados. |

---

## 7. Checklist de Conformidade Visual para Novos Modelos

Antes de aprovar ou colocar em produção um novo modelo de laudo no sistema, verifique:

- [ ] A barra decorativa superior está presente (`#008744`)?
- [ ] O logotipo Solo & Companhia é a versão oficial em alta resolução com o subtítulo `ANÁLISES PARA AGROPECUÁRIA`?
- [ ] O card de metadados do produtor segue a paleta verde clara (`#f4faf7`) e borda suave?
- [ ] Os títulos de seções utilizam as "pills" verdes numeradas com círculo branco?
- [ ] Os valores ausentes utilizam a convenção padrão (`NS` e `***`) sem campos vazios?
- [ ] As faixas de suficiência utilizam o gradiente padronizado (Vermelho / Verde / Laranja)?
- [ ] O box da Responsável Técnica contém nome, cargo, CREA e assinatura digital legível?
- [ ] O rodapé contém a nota legal de isenção de amostragem e o QR Code de validação?
- [ ] O laudo impresso ou exportado em PDF cabe rigorosamente em **1 única folha A4** (ou páginas pares exatas no caso de laudos multipáginas como BioAS)?

---
*Manual desenvolvido para a padronização das rotinas analíticas e da identidade visual do Laboratório Solo & Companhia.*
