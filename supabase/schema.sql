-- ============================================================================
-- SOLO & COMPANHIA — SISTEMA UNIFICADO DE LAUDOS (SUPABASE / POSTGRESQL)
-- ============================================================================
-- Projeto alvo: Laudos (ewfpzuvadtclwsxajnms)
-- IMPORTANTE no painel do Supabase:
-- 1. Em Authentication -> Providers -> Email, DESATIVE "Allow new users to sign up".
-- 2. Em Authentication -> Users -> Add user, cadastre apenas os e-mails da equipe.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- Função utilitária para atualizar atualizado_em automaticamente
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_atualizado_em()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.atualizado_em = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. CLIENTES (Produtores / Interessados)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.clientes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_erp     text UNIQUE,
  nome           text NOT NULL,
  cpf_cnpj       text,
  consultor      text,
  telefone       text,
  email          text,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clientes_nome ON public.clientes (lower(nome));
CREATE UNIQUE INDEX IF NOT EXISTS idx_clientes_nome_sem_erp
  ON public.clientes (lower(trim(nome)))
  WHERE codigo_erp IS NULL;

DROP TRIGGER IF EXISTS trg_clientes_atualizado ON public.clientes;
CREATE TRIGGER trg_clientes_atualizado
  BEFORE UPDATE ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.set_atualizado_em();

-- ============================================================================
-- 2. PROPRIEDADES (Fazendas vinculadas ao cliente)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.propriedades (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id     uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  nome           text NOT NULL,
  municipio      text,
  uf             text,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_propriedades_cliente ON public.propriedades (cliente_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_propriedades_cliente_nome
  ON public.propriedades (cliente_id, lower(trim(nome)));

DROP TRIGGER IF EXISTS trg_propriedades_atualizado ON public.propriedades;
CREATE TRIGGER trg_propriedades_atualizado
  BEFORE UPDATE ON public.propriedades
  FOR EACH ROW EXECUTE FUNCTION public.set_atualizado_em();

-- ============================================================================
-- 3. PEDIDOS (Agrupamento de amostras por entrada/lote)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.pedidos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_pedido  text NOT NULL UNIQUE,
  cliente_id     uuid NOT NULL REFERENCES public.clientes(id) ON DELETE RESTRICT,
  propriedade_id uuid REFERENCES public.propriedades(id) ON DELETE SET NULL,
  data_entrada   date,
  status         text NOT NULL DEFAULT 'aberto'
                 CHECK (status IN ('aberto', 'em_analise', 'concluido', 'cancelado')),
  observacoes    text,
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pedidos_cliente ON public.pedidos (cliente_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_propriedade ON public.pedidos (propriedade_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_data ON public.pedidos (data_entrada DESC);

DROP TRIGGER IF EXISTS trg_pedidos_atualizado ON public.pedidos;
CREATE TRIGGER trg_pedidos_atualizado
  BEFORE UPDATE ON public.pedidos
  FOR EACH ROW EXECUTE FUNCTION public.set_atualizado_em();

-- ============================================================================
-- 4. AMOSTRAS (Chave de cruzamento com Google Sheets via numero_lab)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.amostras (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id               uuid NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  numero_lab              text NOT NULL UNIQUE,
  tipo_laudo              text NOT NULL DEFAULT 'foliar_dris'
                          CHECK (tipo_laudo IN (
                            'foliar_dris', 'solo', 'foliar', 'bioas', 'peciolo',
                            'corrosao', 'graos', 'adubo', 'bromatologia', 'sugestao'
                          )),
  talhao                  text,
  cultura                 text,
  variedade               text,
  estadio_ou_profundidade text,
  data_coleta             date,
  origem_dados            text NOT NULL DEFAULT 'planilha_erp',
  status                  text NOT NULL DEFAULT 'recebida'
                          CHECK (status IN ('recebida', 'em_analise', 'conferida', 'emitida', 'cancelada')),
  metadados_extras_json   jsonb NOT NULL DEFAULT '{}'::jsonb,
  criado_em               timestamptz NOT NULL DEFAULT now(),
  atualizado_em           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_amostras_pedido ON public.amostras (pedido_id);
CREATE INDEX IF NOT EXISTS idx_amostras_tipo_status ON public.amostras (tipo_laudo, status);

DROP TRIGGER IF EXISTS trg_amostras_atualizado ON public.amostras;
CREATE TRIGGER trg_amostras_atualizado
  BEFORE UPDATE ON public.amostras
  FOR EACH ROW EXECUTE FUNCTION public.set_atualizado_em();

-- ============================================================================
-- 5. LAUDOS EMITIDOS (Snapshot imutável + PDF no Storage + Hash SHA-256)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.laudos_emitidos (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  amostra_id              uuid REFERENCES public.amostras(id) ON DELETE SET NULL,
  numero_lab              text NOT NULL,
  numero_pedido           text,
  tipo_laudo              text NOT NULL,
  versao                  int NOT NULL DEFAULT 1,
  status                  text NOT NULL DEFAULT 'emitido'
                          CHECK (status IN ('emitido', 'retificado', 'cancelado')),
  dados_snapshot_json     jsonb NOT NULL,
  calculos_snapshot_json  jsonb NOT NULL DEFAULT '{}'::jsonb,
  parecer_tecnico         text,
  pdf_path                text,
  hash_sha256             text NOT NULL,
  emitido_por_email       text,
  emitido_por_uid         uuid DEFAULT auth.uid(),
  emitido_em              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_laudos_amostra ON public.laudos_emitidos (amostra_id);
CREATE INDEX IF NOT EXISTS idx_laudos_num_lab ON public.laudos_emitidos (numero_lab, tipo_laudo, versao DESC);
CREATE INDEX IF NOT EXISTS idx_laudos_emitido_em ON public.laudos_emitidos (emitido_em DESC);

-- ============================================================================
-- TABELA AUXILIAR: URLs de Google Sheets compartilhadas pela equipe
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.integracoes_sheets (
  tipo_laudo        text PRIMARY KEY,
  sheets_webapp_url text,
  observacao        text,
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_integracoes_atualizado ON public.integracoes_sheets;
CREATE TRIGGER trg_integracoes_atualizado
  BEFORE UPDATE ON public.integracoes_sheets
  FOR EACH ROW EXECUTE FUNCTION public.set_atualizado_em();

-- ============================================================================
-- VIEW CONSOLIDADA (com security_invoker = true para respeitar RLS)
-- ============================================================================
CREATE OR REPLACE VIEW public.vw_amostras_completas
WITH (security_invoker = true) AS
SELECT
  a.id AS amostra_id,
  a.numero_lab,
  a.tipo_laudo,
  a.talhao,
  a.cultura,
  a.variedade,
  a.estadio_ou_profundidade,
  a.data_coleta,
  a.status AS amostra_status,
  a.origem_dados,
  a.metadados_extras_json,
  a.criado_em AS amostra_criado_em,
  p.id AS pedido_id,
  p.numero_pedido,
  p.data_entrada,
  p.status AS pedido_status,
  c.id AS cliente_id,
  c.codigo_erp,
  c.nome AS cliente_nome,
  c.consultor,
  pr.id AS propriedade_id,
  pr.nome AS propriedade_nome,
  pr.municipio,
  pr.uf,
  (
    SELECT max(l.versao)
    FROM public.laudos_emitidos l
    WHERE l.numero_lab = a.numero_lab AND l.tipo_laudo = a.tipo_laudo
  ) AS ultima_versao_laudo,
  (
    SELECT l.emitido_em
    FROM public.laudos_emitidos l
    WHERE l.numero_lab = a.numero_lab AND l.tipo_laudo = a.tipo_laudo
    ORDER BY l.versao DESC
    LIMIT 1
  ) AS ultimo_emitido_em
FROM public.amostras a
JOIN public.pedidos p ON p.id = a.pedido_id
JOIN public.clientes c ON c.id = p.cliente_id
LEFT JOIN public.propriedades pr ON pr.id = p.propriedade_id;

-- ============================================================================
-- PERMISSÕES DE SCHEMA / ROLE (REVOGA ANON, CONCEDE APENAS A AUTHENTICATED)
-- ============================================================================
REVOKE ALL ON public.clientes, public.propriedades, public.pedidos,
  public.amostras, public.laudos_emitidos, public.integracoes_sheets,
  public.vw_amostras_completas FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.clientes, public.propriedades, public.pedidos,
  public.amostras, public.integracoes_sheets TO authenticated;

GRANT SELECT, INSERT, UPDATE ON public.laudos_emitidos TO authenticated;
GRANT SELECT ON public.vw_amostras_completas TO authenticated;

-- ============================================================================
-- SEGURANÇA (RLS) — ACESSO 100% RESTRITO A USUÁRIOS AUTENTICADOS DA EQUIPE
-- ============================================================================
ALTER TABLE public.clientes           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.propriedades       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.amostras           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laudos_emitidos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integracoes_sheets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Equipe autenticada gerencia clientes" ON public.clientes
  FOR ALL TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe autenticada gerencia propriedades" ON public.propriedades
  FOR ALL TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe autenticada gerencia pedidos" ON public.pedidos
  FOR ALL TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe autenticada gerencia amostras" ON public.amostras
  FOR ALL TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe autenticada gerencia sheets" ON public.integracoes_sheets
  FOR ALL TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

-- Laudos emitidos: imutável (sem DELETE) e exige identificação do usuário emissor
CREATE POLICY "Equipe autenticada consulta laudos" ON public.laudos_emitidos
  FOR SELECT TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe autenticada emite laudos" ON public.laudos_emitidos
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) IS NOT NULL AND emitido_por_uid = (select auth.uid()));

CREATE POLICY "Equipe autenticada atualiza status laudos" ON public.laudos_emitidos
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

-- ============================================================================
-- STORAGE BUCKET PRIVADO PARA PDFs IMUTÁVEIS DOS LAUDOS
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'laudos-pdf',
  'laudos-pdf',
  false,
  20971520,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Equipe pode ler PDFs" ON storage.objects;
DROP POLICY IF EXISTS "Equipe pode subir PDFs" ON storage.objects;

CREATE POLICY "Equipe pode ler PDFs"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'laudos-pdf' AND (select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe pode subir PDFs"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'laudos-pdf' AND (select auth.uid()) IS NOT NULL);

-- ============================================================================
-- 6. FILA REMOTA DO BOT ERP (ATIVAÇÃO PELO SITE -> EXECUÇÃO NO PC DO LAB)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bot_solicitacoes (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo_laudo           text NOT NULL
                       CHECK (tipo_laudo IN (
                         'todos', 'foliar_dris', 'solo', 'foliar', 'bioas', 'peciolo',
                         'corrosao', 'graos', 'adubo', 'bromatologia', 'sugestao'
                       )),
  filtro_pedido        text,
  filtro_lab           text,
  periodo_dias         int DEFAULT 7,
  status               text NOT NULL DEFAULT 'pendente'
                       CHECK (status IN ('pendente', 'em_execucao', 'concluido', 'erro', 'cancelado')),
  mensagem_status      text,
  total_inseridas      int NOT NULL DEFAULT 0,
  total_atualizadas    int NOT NULL DEFAULT 0,
  total_erros          int NOT NULL DEFAULT 0,
  log_detalhes         jsonb NOT NULL DEFAULT '[]'::jsonb,
  solicitado_por_email text,
  solicitado_por_uid   uuid DEFAULT auth.uid(),
  solicitado_em        timestamptz NOT NULL DEFAULT now(),
  iniciado_em          timestamptz,
  finalizado_em        timestamptz
);

CREATE INDEX IF NOT EXISTS idx_bot_solicitacoes_status_em
  ON public.bot_solicitacoes (status, solicitado_em DESC);
CREATE INDEX IF NOT EXISTS idx_bot_solicitacoes_tipo_em
  ON public.bot_solicitacoes (tipo_laudo, solicitado_em DESC);

CREATE TABLE IF NOT EXISTS public.bot_agentes (
  agente_id            text PRIMARY KEY,
  hostname             text,
  status               text NOT NULL DEFAULT 'online'
                       CHECK (status IN ('online', 'executando', 'erro', 'offline')),
  versao               text,
  ultimo_ping          timestamptz NOT NULL DEFAULT now(),
  detalhes             jsonb NOT NULL DEFAULT '{}'::jsonb
);

ALTER TABLE public.bot_solicitacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bot_agentes      ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.bot_solicitacoes TO authenticated;
GRANT SELECT ON public.bot_agentes TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.clientes,
  public.propriedades,
  public.pedidos,
  public.amostras,
  public.laudos_emitidos,
  public.integracoes_sheets,
  public.bot_solicitacoes,
  public.bot_agentes
TO service_role;
GRANT SELECT ON public.vw_amostras_completas TO service_role;

CREATE POLICY "Equipe consulta solicitacoes bot" ON public.bot_solicitacoes
  FOR SELECT TO authenticated
  USING ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe cria solicitacoes bot" ON public.bot_solicitacoes
  FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) IS NOT NULL AND solicitado_por_uid = (select auth.uid()));

CREATE POLICY "Equipe atualiza solicitacoes bot" ON public.bot_solicitacoes
  FOR UPDATE TO authenticated
  USING ((select auth.uid()) IS NOT NULL)
  WITH CHECK ((select auth.uid()) IS NOT NULL);

CREATE POLICY "Equipe consulta agentes bot" ON public.bot_agentes
  FOR SELECT TO authenticated
  USING ((select auth.uid()) IS NOT NULL);
