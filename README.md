# Sistema Unificado de Laudos — Laboratório Solo & Companhia

Hub web online (acesso restrito à equipe do laboratório) + banco de dados PostgreSQL no **Supabase** + convivência com **Google Sheets** + bot Python para sincronização de planilhas do ERP.

---

## Estrutura do Projeto

- **`site/`** *(pasta publicável no Cloudflare Pages / Vercel)*
  - `index.html` — Hub Central (login da equipe, painel dos 10 laudos, busca de amostras/pedidos, importador ERP e arquivo imutável de laudos)
  - `config.js` — URL e Anon Key do Supabase (1 único lugar)
  - `js/supabase_hub.js` — Autenticação, banco, importação ERP e arquivamento de PDFs
  - `js/foliar_dris_supabase.js` — Conector do piloto **Foliar DRIS & CND**
  - `foliar_dris.html` *(★ Piloto integrado)*, `solo.html`, `foliar.html`, `bioas.html`, `peciolo.html`, `corrosao.html`, `graos.html`, `adubo.html`, `bromatologia.html`, `sugestao.html`
- **`supabase/schema.sql`** — Criação das 5 tabelas + tabela de URLs do Google Sheets + view consolidada + segurança RLS (bloqueado para anônimos) + bucket privado `laudos-pdf`
- **`bot_integracao/`** — Script Python (`sync_erp_supabase.py`) para importar automaticamente `.xlsx`/`.csv` do ERP para o Supabase
- **`templates_xlsx/`** — Os 10 templates Excel padronizados
- **`arquivo_legado/`** — Backups e cópias anteriores preservados para histórico

---

## Passo a Passo para Colocar no Ar (15 minutos)

### 1. Configurar o Supabase (Banco + Login Restrito + Storage)
1. Crie um projeto gratuito em https://supabase.com.
2. Em **Authentication → Providers → Email**, **DESATIVE** a opção *"Allow new users to sign up"* (garante que pessoas externas nunca consigam criar conta).
3. Em **SQL Editor → New Query**, cole todo o conteúdo de `supabase/schema.sql` e clique em **Run**.
4. Em **Authentication → Users → Add user**, crie o e-mail e senha de cada pessoa autorizada do laboratório.
5. Em **Project Settings → API**, copie a **Project URL** e a chave **`anon` `public`**.
6. Cole esses dois valores em `site/config.js` (nunca coloque a `service_role` em `site/config.js`!).

### 2. Publicar Online (Gratuito e Sem Servidor para Manter)
- **Cloudflare Pages (Recomendado):**
  1. Conecte este repositório no Cloudflare Pages.
  2. Configure **Build command:** *(vazio)* e **Build output directory:** `site`.
  3. *(Opcional — camada dupla de segurança):* Ative o **Cloudflare Zero Trust / Access** no domínio, liberando apenas os e-mails do laboratório.

### 3. Testar no Próprio Computador Agora
Na pasta raiz do projeto, rode:
```powershell
python -m http.server 8000 --directory site
```
E abra `http://localhost:8000` no navegador.

### 4. Usar o Fluxo do Piloto (`Foliar DRIS & CND`)
1. No Hub (`index.html`), importe a planilha `.xlsx`/`.csv` do ERP na aba **Importar Planilha ERP** (ou use o script Python abaixo).
2. Abra **Foliar DRIS & CND** (pelo painel ou clicando em **Abrir** numa amostra).
3. Sincronize os resultados analíticos pelo **Google Planilhas** (ou suba o Excel da bancada) — o sistema cruza automaticamente pelo `Nº LAB` com os dados oficiais do ERP no Supabase.
4. Confira o laudo A4 e clique em **Emitir & Arquivar**: o sistema salva o snapshot dos cálculos, o PDF original no Storage privado e o hash SHA-256, marcando a amostra como **Emitida**.

### 5. Rodar o Bot Python no PC do Laboratório (Opcional / Automático)
```powershell
cd bot_integracao
pip install -r requirements.txt
copy .env.example .env
# Preencha SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e PASTA_EXPORTACAO_ERP no .env

# Importação avulsa:
python sync_erp_supabase.py "..\templates_xlsx\Template_Laudo_Foliar_DRIS.xlsx" --tipo foliar_dris

# Ou modo automático vigiando a pasta do ERP:
python sync_erp_supabase.py --watch
```
