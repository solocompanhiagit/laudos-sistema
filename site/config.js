/**
 * ============================================================================
 * CONFIGURAÇÃO GLOBAL — SOLO & COMPANHIA (HUB DE LAUDOS)
 * ============================================================================
 * Projeto Supabase: Laudos (ewfpzuvadtclwsxajnms) • Região: sa-east-1
 *
 * NOTA DE SEGURANÇA:
 * A "publishable key" (sb_publishable_...) é segura para ficar no frontend
 * porque todas as tabelas usam Row Level Security (RLS) exigindo usuário
 * autenticado e o cadastro público fica DESATIVADO no Supabase Auth.
 * NUNCA coloque a "service_role" ou "secret key" neste arquivo!
 * ============================================================================
 */
window.SOLO_CONFIG = {
  SUPABASE_URL: 'https://ewfpzuvadtclwsxajnms.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_6HCQ2hqBN-L2qiPFT8Yakw_jnnhWjei',
  LAB_NAME: 'Laboratório Solo & Companhia',
  LAB_SUBTITLE: 'Análises para Agropecuária',
  PDF_BUCKET: 'laudos-pdf',
  RT_PADRAO: {
    nome: 'Laercia L. Moura Ferreira',
    cargo: 'Eng. Agrônoma',
    crea: 'CREA-GO 8903/D'
  }
};
