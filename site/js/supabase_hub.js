/**
 * ============================================================================
 * SOLO & COMPANHIA — MÓDULO COMPARTILHADO SUPABASE (AUTH + BANCO + STORAGE)
 * ============================================================================
 * Usado pelo Hub Central (index.html) e pelos módulos de laudo (piloto: foliar_dris.html).
 */
(function (global) {
  'use strict';

  const LS_URL_KEY = 'solo_supabase_url_override';
  const LS_KEY_KEY = 'solo_supabase_anon_override';

  const LAUDOS_CATALOG = [
    {
      id: 'foliar_dris',
      nome: 'Foliar DRIS & CND',
      categoria: 'Tecido Vegetal',
      arquivo: 'foliar_dris.html',
      icone: 'fa-leaf',
      cor: 'emerald',
      integrado: true,
      piloto: true,
      usaSheets: true,
      descricao: 'Diagnóstico nutricional avançado (Teores + DRIS + CND) em 2 páginas A4.'
    },
    {
      id: 'solo',
      nome: 'Fertilidade do Solo',
      categoria: 'Solo',
      arquivo: 'solo.html',
      icone: 'fa-mountain',
      cor: 'amber',
      integrado: true,
      usaSheets: true,
      descricao: 'Análise química, comparativo anual, CTC, saturação e triângulo textural.'
    },
    {
      id: 'foliar',
      nome: 'Foliar (Sem DRIS)',
      categoria: 'Tecido Vegetal',
      arquivo: 'foliar.html',
      icone: 'fa-seedling',
      cor: 'green',
      integrado: true,
      usaSheets: true,
      descricao: 'Teores de macronutrientes, micronutrientes e bloco opcional bromatológico.'
    },
    {
      id: 'bioas',
      nome: 'BioAS Embrapa',
      categoria: 'Biologia do Solo',
      arquivo: 'bioas.html',
      icone: 'fa-bacteria',
      cor: 'teal',
      integrado: true,
      usaSheets: false,
      descricao: 'Enzimas Arilsulfatase e Betaglicosidase, IQS Fertbio e selo Embrapa.'
    },
    {
      id: 'peciolo',
      nome: 'Seiva de Pecíolo',
      categoria: 'Tecido Vegetal',
      arquivo: 'peciolo.html',
      icone: 'fa-droplet',
      cor: 'lime',
      integrado: true,
      usaSheets: true,
      descricao: 'Monitoramento nutricional por fase fenológica (DAE) e linha do tempo.'
    },
    {
      id: 'corrosao',
      nome: 'Corrosão do Solo',
      categoria: 'Engenharia / Solo',
      arquivo: 'corrosao.html',
      icone: 'fa-bolt',
      cor: 'orange',
      integrado: true,
      usaSheets: true,
      descricao: 'Análise físico-química de corrosividade (pH, sulfatos, resistividade, textura).'
    },
    {
      id: 'graos',
      nome: 'Análise de Grãos',
      categoria: 'Grãos',
      arquivo: 'graos.html',
      icone: 'fa-wheat-awn',
      cor: 'yellow',
      integrado: true,
      usaSheets: true,
      descricao: 'Teores nutricionais em grãos e simulador de exportação / produtividade.'
    },
    {
      id: 'adubo',
      nome: 'Fertilizantes & Corretivos',
      categoria: 'Insumos',
      arquivo: 'adubo.html',
      icone: 'fa-flask',
      cor: 'cyan',
      integrado: true,
      usaSheets: true,
      descricao: 'Garantias declaradas vs. teores encontrados e conformidade MAPA.'
    },
    {
      id: 'bromatologia',
      nome: 'Bromatologia',
      categoria: 'Nutrição Animal',
      arquivo: 'bromatologia.html',
      icone: 'fa-cow',
      cor: 'sky',
      integrado: true,
      usaSheets: false,
      descricao: 'Proteína Bruta, NDT, FDN, FDA, Matéria Seca, Extrato Etéreo e cinzas.'
    },
    {
      id: 'sugestao',
      nome: 'Sugestão Agrícola',
      categoria: 'Recomendação',
      arquivo: 'sugestao.html',
      icone: 'fa-clipboard-list',
      cor: 'indigo',
      integrado: true,
      usaSheets: true,
      descricao: 'Recomendação de calagem e adubação para hortaliças com edição inline.'
    }
  ];

  let _client = null;

  function getEffectiveConfig() {
    const cfg = global.SOLO_CONFIG || {};
    const url = (cfg.SUPABASE_URL || localStorage.getItem(LS_URL_KEY) || '').trim();
    const anonKey = (cfg.SUPABASE_ANON_KEY || localStorage.getItem(LS_KEY_KEY) || '').trim();
    return {
      url,
      anonKey,
      pdfBucket: cfg.PDF_BUCKET || 'laudos-pdf',
      isConfigured: Boolean(url && anonKey && url.startsWith('http'))
    };
  }

  function saveLocalConfigOverride(url, anonKey) {
    if (url) localStorage.setItem(LS_URL_KEY, url.trim());
    else localStorage.removeItem(LS_URL_KEY);
    if (anonKey) localStorage.setItem(LS_KEY_KEY, anonKey.trim());
    else localStorage.removeItem(LS_KEY_KEY);
    _client = null;
  }

  function getClient() {
    const { url, anonKey, isConfigured } = getEffectiveConfig();
    if (!isConfigured) return null;
    if (!global.supabase || typeof global.supabase.createClient !== 'function') {
      throw new Error('SDK do Supabase não carregado. Verifique sua conexão com a internet.');
    }
    if (!_client) {
      _client = global.supabase.createClient(url, anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    }
    return _client;
  }

  // ==========================================================================
  // AUTENTICAÇÃO
  // ==========================================================================
  async function getSession() {
    const client = getClient();
    if (!client) return null;
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    return data.session;
  }

  async function signIn(email, password) {
    const client = getClient();
    if (!client) throw new Error('Supabase não configurado.');
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }

  async function signOut() {
    const client = getClient();
    if (!client) return;
    await client.auth.signOut();
  }

  async function requireAuthOrRedirect(loginUrl = 'index.html') {
    const cfg = getEffectiveConfig();
    if (!cfg.isConfigured) {
      return { configured: false, session: null };
    }
    const session = await getSession();
    if (!session) {
      const next = encodeURIComponent(window.location.pathname.split('/').pop() + window.location.search);
      window.location.href = `${loginUrl}?next=${next}`;
      return { configured: true, session: null, redirected: true };
    }
    return { configured: true, session };
  }

  // ==========================================================================
  // CONSULTAS E DASHBOARD
  // ==========================================================================
  async function fetchDashboardStats() {
    const client = getClient();
    if (!client) return null;

    const [clientes, pedidos, amostras, emitidas, laudos] = await Promise.all([
      client.from('clientes').select('id', { count: 'exact', head: true }),
      client.from('pedidos').select('id', { count: 'exact', head: true }),
      client.from('amostras').select('id', { count: 'exact', head: true }),
      client.from('amostras').select('id', { count: 'exact', head: true }).eq('status', 'emitida'),
      client.from('laudos_emitidos').select('id', { count: 'exact', head: true })
    ]);

    return {
      clientes: clientes.count || 0,
      pedidos: pedidos.count || 0,
      amostras: amostras.count || 0,
      amostrasEmitidas: emitidas.count || 0,
      amostrasPendentes: Math.max(0, (amostras.count || 0) - (emitidas.count || 0)),
      laudosEmitidos: laudos.count || 0
    };
  }

  async function fetchAmostras({ tipoLaudo = '', status = '', busca = '', limit = 200 } = {}) {
    const client = getClient();
    if (!client) return [];

    let q = client
      .from('vw_amostras_completas')
      .select('*')
      .order('amostra_criado_em', { ascending: false })
      .limit(limit);

    if (tipoLaudo) q = q.eq('tipo_laudo', tipoLaudo);
    if (status) q = q.eq('amostra_status', status);
    if (busca && busca.trim()) {
      const term = busca.trim().replace(/[,%()]/g, '');
      q = q.or(
        `numero_lab.ilike.%${term}%,numero_pedido.ilike.%${term}%,cliente_nome.ilike.%${term}%,propriedade_nome.ilike.%${term}%,talhao.ilike.%${term}%,cultura.ilike.%${term}%`
      );
    }

    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  async function fetchLaudosEmitidos({ tipoLaudo = '', busca = '', limit = 100 } = {}) {
    const client = getClient();
    if (!client) return [];

    let q = client
      .from('laudos_emitidos')
      .select('id, amostra_id, numero_lab, numero_pedido, tipo_laudo, versao, status, pdf_path, hash_sha256, parecer_tecnico, emitido_por_email, emitido_em, dados_snapshot_json')
      .order('emitido_em', { ascending: false })
      .limit(limit);

    if (tipoLaudo) q = q.eq('tipo_laudo', tipoLaudo);
    if (busca && busca.trim()) {
      const term = busca.trim().replace(/[,%()]/g, '');
      q = q.or(`numero_lab.ilike.%${term}%,numero_pedido.ilike.%${term}%,emitido_por_email.ilike.%${term}%`);
    }

    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  async function fetchLaudoById(id) {
    const client = getClient();
    if (!client) throw new Error('Supabase não configurado.');
    const { data, error } = await client
      .from('laudos_emitidos')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  }

  async function getSignedPdfUrl(pdfPath, expiresSec = 600) {
    const client = getClient();
    if (!client || !pdfPath) return null;
    const { pdfBucket } = getEffectiveConfig();
    const { data, error } = await client.storage
      .from(pdfBucket)
      .createSignedUrl(pdfPath, expiresSec);
    if (error) throw error;
    return data.signedUrl;
  }

  // ==========================================================================
  // GOOGLE SHEETS URL COMPARTILHADA PELA EQUIPE
  // ==========================================================================
  async function getSharedSheetsUrl(tipoLaudo) {
    const client = getClient();
    if (!client) return null;
    const { data, error } = await client
      .from('integracoes_sheets')
      .select('sheets_webapp_url')
      .eq('tipo_laudo', tipoLaudo)
      .maybeSingle();
    if (error) return null;
    return data ? data.sheets_webapp_url : null;
  }

  async function saveSharedSheetsUrl(tipoLaudo, url) {
    const client = getClient();
    if (!client || !tipoLaudo) return;
    const { error } = await client
      .from('integracoes_sheets')
      .upsert({ tipo_laudo: tipoLaudo, sheets_webapp_url: url || '' }, { onConflict: 'tipo_laudo' });
    if (error) throw error;
  }

  // ==========================================================================
  // NORMALIZAÇÃO E UPSERT IDEMPOTENTE (ERP / MANUAL / LAUDO)
  // ==========================================================================
  function normalizeHeader(str) {
    return (str || '')
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .toUpperCase();
  }

  function toIsoDate(val) {
    if (val === null || val === undefined || val === '') return null;
    if (val instanceof Date && !isNaN(val.getTime())) {
      return val.toISOString().slice(0, 10);
    }
    if (typeof val === 'number' && val > 20000 && val < 90000) {
      const utc = new Date(Math.round((val - 25569) * 86400 * 1000));
      if (!isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
    }
    const s = val.toString().trim();
    if (!s || s === '***' || s === '-' || s === '—') return null;
    const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (isoMatch) {
      return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    }
    const brMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (brMatch) {
      const year = brMatch[3].length === 2 ? '20' + brMatch[3] : brMatch[3];
      return `${year}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
    }
    return null;
  }

  function isoToBrDate(iso) {
    if (!iso) return '***';
    const m = iso.toString().match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
  }

  function mapTipoLaudoValue(raw, fallback = 'foliar_dris') {
    const n = normalizeHeader(raw);
    if (!n) return fallback;
    if (n.includes('DRIS') || n.includes('CND')) return 'foliar_dris';
    if (n.includes('PECIOLO')) return 'peciolo';
    if (n.includes('FOLIAR') || n.includes('TECIDO')) return 'foliar';
    if (n.includes('CORROSAO') || n.includes('CORROSIV')) return 'corrosao';
    if (n.includes('BIOAS') || n.includes('ENZIM')) return 'bioas';
    if (n.includes('SOLO') || n.includes('FERTILIDADE')) return 'solo';
    if (n.includes('GRAO')) return 'graos';
    if (n.includes('ADUBO') || n.includes('FERTILIZ') || n.includes('CORRETIV')) return 'adubo';
    if (n.includes('BROMAT')) return 'bromatologia';
    if (n.includes('SUGEST') || n.includes('RECOMEND')) return 'sugestao';
    return fallback;
  }

  function findCol(headers, candidates) {
    const norm = headers.map(normalizeHeader);
    for (const c of candidates) {
      const nc = normalizeHeader(c);
      const exact = norm.indexOf(nc);
      if (exact !== -1) return exact;
    }
    for (const c of candidates) {
      const nc = normalizeHeader(c);
      const idx = norm.findIndex(h => h.includes(nc));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  async function parseErpSpreadsheetFile(file, tipoLaudoPadrao = 'foliar_dris') {
    if (typeof global.XLSX === 'undefined') {
      throw new Error('Biblioteca XLSX não carregada.');
    }
    const buf = await file.arrayBuffer();
    const wb = global.XLSX.read(buf, { type: 'array', cellDates: true });
    const sheetNames = wb.SheetNames || [];
    const targetSheet =
      sheetNames.find(n => normalizeHeader(n).includes('DADOS')) ||
      sheetNames.find(n => normalizeHeader(n).includes('PEDIDO')) ||
      sheetNames.find(n => normalizeHeader(n).includes('AMOSTRA')) ||
      sheetNames[0];

    const rows = global.XLSX.utils.sheet_to_json(wb.Sheets[targetSheet], { header: 1, defval: '' });
    if (!rows || rows.length < 2) {
      throw new Error('Planilha sem linhas de dados válidas.');
    }

    // Detecta linha de cabeçalho (primeira linha com >= 3 células preenchidas que contenha LAB ou CLIENTE/INTERESSADO)
    let headerIdx = 0;
    for (let i = 0; i < Math.min(rows.length, 6); i++) {
      const joined = (rows[i] || []).map(normalizeHeader).join(' | ');
      if (joined.includes('LAB') || joined.includes('INTERESSADO') || joined.includes('CLIENTE') || joined.includes('PEDIDO')) {
        headerIdx = i;
        break;
      }
    }

    const headers = (rows[headerIdx] || []).map(x => (x || '').toString().trim());
    const col = {
      numero_lab: findCol(headers, ['Nº LABOR', 'N LABOR', 'NUMERO LAB', 'LABOR', 'LAB', 'COD AMOSTRA', 'CODIGO AMOSTRA']),
      numero_pedido: findCol(headers, ['PEDIDO', 'Nº PEDIDO', 'N PEDIDO', 'NUMERO PEDIDO', 'OS', 'LOTE']),
      codigo_erp: findCol(headers, ['COD CLIENTE', 'CODIGO CLIENTE', 'ID CLIENTE', 'CODIGO ERP']),
      cliente_nome: findCol(headers, ['INTERESSADO', 'CLIENTE', 'PRODUTOR', 'RAZAO SOCIAL', 'SOLICITANTE']),
      cpf_cnpj: findCol(headers, ['CPF', 'CNPJ', 'CPF CNPJ', 'DOCUMENTO']),
      consultor: findCol(headers, ['REMETENTE', 'CONSULTOR', 'TECNICO', 'AGRONOMO']),
      telefone: findCol(headers, ['TELEFONE', 'CELULAR', 'WHATSAPP', 'FONE']),
      email: findCol(headers, ['EMAIL', 'E MAIL']),
      propriedade_nome: findCol(headers, ['PROPRIEDADE', 'FAZENDA', 'LOCAL', 'SITIO']),
      municipio: findCol(headers, ['MUNICIPIO', 'CIDADE']),
      uf: findCol(headers, ['ESTADO', 'UF']),
      talhao: findCol(headers, ['TALHAO', 'IDENTIFICACAO', 'GLEBA', 'PIVO', 'AMOSTRA']),
      cultura: findCol(headers, ['CULTURA', 'ESPECIE']),
      variedade: findCol(headers, ['VARIEDADE', 'CULTIVAR', 'HIBRIDO']),
      estadio: findCol(headers, ['ESTADIO TECIDO', 'ESTADIO', 'PROFUNDIDADE', 'FENOLOGIA', 'TECIDO', 'MATERIAL']),
      produtividade: findCol(headers, ['PRODUTIVIDADE']),
      data_entrada: findCol(headers, ['DT ENTRADA', 'DATA ENTRADA', 'ENTRADA', 'RECEBIMENTO']),
      data_coleta: findCol(headers, ['DT COLETA', 'DATA COLETA', 'COLETA']),
      tipo_laudo: findCol(headers, ['TIPO LAUDO', 'TIPO ANALISE', 'ANALISE', 'ENSAIO', 'LAUDO']),
      obs: findCol(headers, ['OBS CAMPO', 'OBSERVACAO', 'OBS'])
    };

    if (col.numero_lab === -1) {
      throw new Error('Não encontrei a coluna de Nº LABOR / LAB na planilha. Verifique o cabeçalho.');
    }

    const records = [];
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || !r.length) continue;
      const getVal = (idx) => (idx !== -1 && idx < r.length && r[idx] !== null && r[idx] !== undefined) ? r[idx].toString().trim() : '';

      const numeroLab = getVal(col.numero_lab);
      if (!numeroLab) continue;

      const clienteNome = getVal(col.cliente_nome) || 'CLIENTE NÃO INFORMADO';
      const numeroPedido = getVal(col.numero_pedido) || `PED-${numeroLab}`;
      const tipoLaudo = mapTipoLaudoValue(getVal(col.tipo_laudo), tipoLaudoPadrao);

      records.push({
        numero_lab: numeroLab,
        numero_pedido: numeroPedido,
        codigo_erp: getVal(col.codigo_erp) || null,
        cliente_nome: clienteNome,
        cpf_cnpj: getVal(col.cpf_cnpj) || null,
        consultor: getVal(col.consultor) || null,
        telefone: getVal(col.telefone) || null,
        email: getVal(col.email) || null,
        propriedade_nome: getVal(col.propriedade_nome) || null,
        municipio: getVal(col.municipio) || null,
        uf: getVal(col.uf).toUpperCase().slice(0, 2) || null,
        talhao: getVal(col.talhao) || 'AM. 1',
        cultura: getVal(col.cultura).toUpperCase() || null,
        variedade: getVal(col.variedade) || null,
        estadio_ou_profundidade: getVal(col.estadio) || null,
        data_entrada: toIsoDate(col.data_entrada !== -1 ? r[col.data_entrada] : null),
        data_coleta: toIsoDate(col.data_coleta !== -1 ? r[col.data_coleta] : null),
        tipo_laudo: tipoLaudo,
        origem_dados: 'planilha_erp',
        metadados_extras_json: {
          produtividade: getVal(col.produtividade) || null,
          obs_campo: getVal(col.obs) || null,
          arquivo_origem: file.name
        }
      });
    }

    return { sheetName: targetSheet, headers, records };
  }

  async function upsertSingleRecord(rec, cache = { clientes: {}, propriedades: {}, pedidos: {} }) {
    const client = getClient();
    if (!client) throw new Error('Supabase não configurado.');

    // 1. Cliente (dedupe por codigo_erp ou nome normalizado)
    const cliKey = rec.codigo_erp ? `erp:${rec.codigo_erp}` : `nome:${rec.cliente_nome.trim().toLowerCase()}`;
    let clienteId = cache.clientes[cliKey];

    if (!clienteId) {
      let existing = null;
      if (rec.codigo_erp) {
        const res = await client.from('clientes').select('id').eq('codigo_erp', rec.codigo_erp).maybeSingle();
        if (res.error) throw res.error;
        existing = res.data;
      }
      if (!existing) {
        const res = await client
          .from('clientes')
          .select('id')
          .ilike('nome', rec.cliente_nome.trim())
          .limit(1)
          .maybeSingle();
        if (res.error) throw res.error;
        existing = res.data;
      }

      if (existing) {
        clienteId = existing.id;
        const patch = {};
        if (rec.consultor) patch.consultor = rec.consultor;
        if (rec.cpf_cnpj) patch.cpf_cnpj = rec.cpf_cnpj;
        if (rec.telefone) patch.telefone = rec.telefone;
        if (rec.email) patch.email = rec.email;
        if (Object.keys(patch).length) {
          await client.from('clientes').update(patch).eq('id', clienteId);
        }
      } else {
        const { data, error } = await client
          .from('clientes')
          .insert({
            codigo_erp: rec.codigo_erp || null,
            nome: rec.cliente_nome.trim(),
            cpf_cnpj: rec.cpf_cnpj || null,
            consultor: rec.consultor || null,
            telefone: rec.telefone || null,
            email: rec.email || null
          })
          .select('id')
          .single();
        if (error) throw error;
        clienteId = data.id;
      }
      cache.clientes[cliKey] = clienteId;
    }

    // 2. Propriedade (opcional, dedupe por cliente_id + nome)
    let propriedadeId = null;
    if (rec.propriedade_nome && rec.propriedade_nome !== '***') {
      const propKey = `${clienteId}::${rec.propriedade_nome.trim().toLowerCase()}`;
      propriedadeId = cache.propriedades[propKey];

      if (!propriedadeId) {
        const res = await client
          .from('propriedades')
          .select('id')
          .eq('cliente_id', clienteId)
          .ilike('nome', rec.propriedade_nome.trim())
          .limit(1)
          .maybeSingle();
        if (res.error) throw res.error;

        if (res.data) {
          propriedadeId = res.data.id;
          const patch = {};
          if (rec.municipio) patch.municipio = rec.municipio;
          if (rec.uf) patch.uf = rec.uf;
          if (Object.keys(patch).length) {
            await client.from('propriedades').update(patch).eq('id', propriedadeId);
          }
        } else {
          const { data, error } = await client
            .from('propriedades')
            .insert({
              cliente_id: clienteId,
              nome: rec.propriedade_nome.trim(),
              municipio: rec.municipio || null,
              uf: rec.uf || null
            })
            .select('id')
            .single();
          if (error) throw error;
          propriedadeId = data.id;
        }
        cache.propriedades[propKey] = propriedadeId;
      }
    }

    // 3. Pedido (dedupe por numero_pedido)
    const pedKey = rec.numero_pedido.trim();
    let pedidoId = cache.pedidos[pedKey];
    if (!pedidoId) {
      const { data, error } = await client
        .from('pedidos')
        .upsert(
          {
            numero_pedido: pedKey,
            cliente_id: clienteId,
            propriedade_id: propriedadeId,
            data_entrada: rec.data_entrada || null
          },
          { onConflict: 'numero_pedido' }
        )
        .select('id')
        .single();
      if (error) throw error;
      pedidoId = data.id;
      cache.pedidos[pedKey] = pedidoId;
    }

    // 4. Amostra (dedupe por numero_lab, preservando status 'emitida' se já emitida)
    const existingSample = await client
      .from('amostras')
      .select('id, status')
      .eq('numero_lab', rec.numero_lab.trim())
      .maybeSingle();
    if (existingSample.error) throw existingSample.error;

    const payload = {
      pedido_id: pedidoId,
      numero_lab: rec.numero_lab.trim(),
      tipo_laudo: rec.tipo_laudo || 'foliar_dris',
      talhao: rec.talhao || null,
      cultura: rec.cultura || null,
      variedade: rec.variedade || null,
      estadio_ou_profundidade: rec.estadio_ou_profundidade || null,
      data_coleta: rec.data_coleta || null,
      origem_dados: rec.origem_dados || 'planilha_erp',
      metadados_extras_json: rec.metadados_extras_json || {}
    };

    if (existingSample.data) {
      const { data, error } = await client
        .from('amostras')
        .update(payload)
        .eq('id', existingSample.data.id)
        .select('id')
        .single();
      if (error) throw error;
      return { action: 'updated', amostraId: data.id };
    } else {
      const { data, error } = await client
        .from('amostras')
        .insert({ ...payload, status: 'recebida' })
        .select('id')
        .single();
      if (error) throw error;
      return { action: 'inserted', amostraId: data.id };
    }
  }

  async function importErpBatch(records, onProgress = null) {
    const cache = { clientes: {}, propriedades: {}, pedidos: {} };
    const summary = { total: records.length, inserted: 0, updated: 0, errors: [] };

    for (let i = 0; i < records.length; i++) {
      try {
        const res = await upsertSingleRecord(records[i], cache);
        if (res.action === 'inserted') summary.inserted++;
        else summary.updated++;
      } catch (err) {
        summary.errors.push({ numero_lab: records[i].numero_lab, message: err.message || String(err) });
      }
      if (typeof onProgress === 'function') {
        onProgress(i + 1, records.length, summary);
      }
    }
    return summary;
  }

  // ==========================================================================
  // EMISSÃO IMUTÁVEL DE LAUDO (SNAPSHOT + PDF STORAGE + HASH SHA-256)
  // ==========================================================================
  async function computeSha256Hex(arrayBufferOrString) {
    let buffer;
    if (typeof arrayBufferOrString === 'string') {
      buffer = new TextEncoder().encode(arrayBufferOrString);
    } else {
      buffer = arrayBufferOrString;
    }
    const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuf))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function emitirEArquivarLaudo({
    amostraRecord,
    tipoLaudo,
    dadosSnapshot,
    calculosSnapshot,
    parecerTecnico = '',
    pdfBlob = null
  }) {
    const client = getClient();
    if (!client) throw new Error('Supabase não configurado.');

    const session = await getSession();
    if (!session) throw new Error('Sessão expirada. Faça login novamente.');

    // 1. Garante que a amostra existe no banco
    const upserted = await upsertSingleRecord({
      ...amostraRecord,
      tipo_laudo: tipoLaudo,
      origem_dados: amostraRecord.origem_dados || 'emissao_laudo'
    });
    const amostraId = upserted.amostraId;
    const numeroLab = amostraRecord.numero_lab.trim();

    // 2. Determina próxima versão (v1, v2...)
    const { data: prevVersions, error: vErr } = await client
      .from('laudos_emitidos')
      .select('versao')
      .eq('numero_lab', numeroLab)
      .eq('tipo_laudo', tipoLaudo)
      .order('versao', { ascending: false })
      .limit(1);
    if (vErr) throw vErr;

    const versao = prevVersions && prevVersions.length ? (prevVersions[0].versao + 1) : 1;

    // 3. Calcula hash SHA-256 e sobe PDF imutável (se fornecido)
    let pdfPath = null;
    let hashSha256 = '';
    if (pdfBlob) {
      const pdfBuf = await pdfBlob.arrayBuffer();
      hashSha256 = await computeSha256Hex(pdfBuf);
      const { pdfBucket } = getEffectiveConfig();
      const safeLab = numeroLab.replace(/[^a-zA-Z0-9_-]/g, '_');
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      pdfPath = `${tipoLaudo}/${safeLab}_v${versao}_${ts}.pdf`;

      const { error: upErr } = await client.storage
        .from(pdfBucket)
        .upload(pdfPath, pdfBlob, {
          contentType: 'application/pdf',
          upsert: false
        });
      if (upErr) throw new Error('Falha ao arquivar PDF no Storage: ' + upErr.message);
    } else {
      hashSha256 = await computeSha256Hex(JSON.stringify({ dadosSnapshot, calculosSnapshot }));
    }

    // 4. Insere registro imutável em laudos_emitidos
    const { data: laudoRow, error: insErr } = await client
      .from('laudos_emitidos')
      .insert({
        amostra_id: amostraId,
        numero_lab: numeroLab,
        numero_pedido: amostraRecord.numero_pedido || null,
        tipo_laudo: tipoLaudo,
        versao,
        status: 'emitido',
        dados_snapshot_json: dadosSnapshot,
        calculos_snapshot_json: calculosSnapshot || {},
        parecer_tecnico: parecerTecnico || null,
        pdf_path: pdfPath,
        hash_sha256: hashSha256,
        emitido_por_email: session.user.email,
        emitido_por_uid: session.user.id
      })
      .select('*')
      .single();
    if (insErr) throw insErr;

    // 5. Marca amostra como emitida
    await client.from('amostras').update({ status: 'emitida' }).eq('id', amostraId);

    return laudoRow;
  }

  // ==========================================================================
  // ATIVAÇÃO DO BOT DE ATUALIZAÇÃO DO ERP (PEDIDOS E AMOSTRAS NO BANCO)
  // ==========================================================================
  async function solicitarAtualizacaoBot({
    tipoLaudo = 'todos',
    filtroPedido = '',
    filtroLab = '',
    periodoDias = 7
  } = {}) {
    const client = getClient();
    if (!client) throw new Error('Supabase não configurado.');

    const session = await getSession();
    if (!session) throw new Error('Sessão expirada. Faça login novamente.');

    const dias = Number.isFinite(Number(periodoDias)) ? Math.max(1, Math.min(365, parseInt(periodoDias, 10))) : 7;

    const { data, error } = await client
      .from('bot_solicitacoes')
      .insert({
        tipo_laudo: tipoLaudo || 'todos',
        filtro_pedido: filtroPedido && filtroPedido.trim() ? filtroPedido.trim() : null,
        filtro_lab: filtroLab && filtroLab.trim() ? filtroLab.trim() : null,
        periodo_dias: dias,
        status: 'pendente',
        mensagem_status: 'Aguardando agente do laboratório iniciar...',
        solicitado_por_email: session.user.email,
        solicitado_por_uid: session.user.id
      })
      .select('*')
      .single();
    if (error) throw error;
    return data;
  }

  async function fetchSolicitacoesBot({ tipoLaudo = '', limit = 20 } = {}) {
    const client = getClient();
    if (!client) return [];

    let q = client
      .from('bot_solicitacoes')
      .select('*')
      .order('solicitado_em', { ascending: false })
      .limit(limit);

    if (tipoLaudo && tipoLaudo !== 'todos') {
      q = q.in('tipo_laudo', [tipoLaudo, 'todos']);
    }

    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  async function fetchSolicitacaoBotById(id) {
    const client = getClient();
    if (!client || !id) return null;
    const { data, error } = await client
      .from('bot_solicitacoes')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  }

  async function cancelarSolicitacaoBot(id) {
    const client = getClient();
    if (!client || !id) return null;
    const { data, error } = await client
      .from('bot_solicitacoes')
      .update({
        status: 'cancelado',
        mensagem_status: 'Cancelado manualmente pelo usuário.',
        finalizado_em: new Date().toISOString()
      })
      .eq('id', id)
      .eq('status', 'pendente')
      .select('*')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function fetchBotAgentesStatus() {
    const client = getClient();
    if (!client) return { online: false, agents: [] };

    const { data, error } = await client
      .from('bot_agentes')
      .select('*')
      .order('ultimo_ping', { ascending: false });
    if (error) throw error;

    const nowMs = Date.now();
    const agents = (data || []).map(a => {
      const pingMs = a.ultimo_ping ? new Date(a.ultimo_ping).getTime() : 0;
      const ageSec = Math.max(0, Math.round((nowMs - pingMs) / 1000));
      const isOnline = ageSec <= 75 && a.status !== 'offline';
      return {
        ...a,
        ageSec,
        isOnline,
        effectiveStatus: isOnline ? a.status : 'offline'
      };
    });

    return {
      online: agents.some(a => a.isOnline),
      busy: agents.some(a => a.isOnline && a.effectiveStatus === 'executando'),
      agents
    };
  }

  // ==========================================================================
  // BOTÃO RÁPIDO + MINI-MODAL DE ATIVAÇÃO DO BOT DENTRO DOS 10 LAUDOS
  // (Injetado via conectores JS — não altera HTML nem dados do laudo)
  // ==========================================================================
  function mountQuickBotTrigger({ tipoLaudo, onCompleted = null } = {}) {
    if (!tipoLaudo || typeof document === 'undefined') return;
    if (document.getElementById('solo-quick-bot-btn')) return;

    const statusEl = document.getElementById('supabase-sync-status');
    const dbIcon = document.getElementById('db-sync-icon');
    const anchorBtn = dbIcon ? dbIcon.closest('button') : null;
    const container = (anchorBtn && anchorBtn.parentElement) || (statusEl && statusEl.parentElement && statusEl.parentElement.parentElement);
    if (!container) return;

    const laudoMeta = LAUDOS_CATALOG.find(l => l.id === tipoLaudo) || { nome: tipoLaudo };

    // Botão compacto injetado logo após o botão de carregar do banco
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'solo-quick-bot-btn';
    btn.className = 'no-print';
    btn.style.cssText =
      'width:100%;margin-top:4px;background:rgba(14,116,144,0.28);color:#67e8f9;' +
      'border:1px solid rgba(34,211,238,0.35);border-radius:7px;padding:6px 10px;' +
      'font-size:10.5px;font-weight:700;cursor:pointer;display:flex;align-items:center;' +
      'justify-content:center;gap:6px;transition:background 0.15s;';
    btn.innerHTML =
      '<span id="solo-quick-bot-dot" style="width:7px;height:7px;border-radius:999px;background:#94a3b8;display:inline-block;"></span>' +
      '<i class="fa-solid fa-robot"></i>' +
      '<span>Atualizar Pedidos (Bot ERP)</span>';
    btn.onmouseenter = () => { btn.style.background = 'rgba(14,116,144,0.45)'; };
    btn.onmouseleave = () => { btn.style.background = 'rgba(14,116,144,0.28)'; };

    if (anchorBtn && anchorBtn.nextSibling) {
      container.insertBefore(btn, anchorBtn.nextSibling);
    } else {
      container.appendChild(btn);
    }

    // Mini-modal autocontido (funciona em páginas com e sem Tailwind)
    let pollTimer = null;
    let activeJobId = null;

    function ensureModal() {
      let modal = document.getElementById('solo-quick-bot-modal');
      if (modal) return modal;

      modal = document.createElement('div');
      modal.id = 'solo-quick-bot-modal';
      modal.className = 'no-print';
      modal.style.cssText =
        'display:none;position:fixed;inset:0;z-index:10000;background:rgba(2,6,23,0.78);' +
        'backdrop-filter:blur(3px);align-items:center;justify-content:center;padding:16px;' +
        'font-family:Inter,system-ui,sans-serif;';
      modal.innerHTML =
        '<div style="width:100%;max-width:440px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:14px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.5);">' +
          '<div style="padding:14px 18px;background:#0b1220;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;">' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<i class="fa-solid fa-robot" style="color:#22d3ee;"></i>' +
              '<strong style="font-size:13px;color:#ffffff;">Atualizar Pedidos via Bot ERP</strong>' +
            '</div>' +
            '<button type="button" id="qbot-close" style="background:none;border:none;color:#94a3b8;font-size:16px;cursor:pointer;">&times;</button>' +
          '</div>' +
          '<div style="padding:16px 18px;display:flex;flex-direction:column;gap:12px;font-size:12px;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;background:#020617;border:1px solid #1e293b;border-radius:10px;padding:9px 12px;">' +
              '<span style="color:#94a3b8;">Laudo selecionado: <strong style="color:#34d399;">' + laudoMeta.nome + '</strong></span>' +
              '<span id="qbot-agent-badge" style="font-size:10.5px;font-weight:700;color:#94a3b8;">Verificando bot...</span>' +
            '</div>' +
            '<p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.45;">Aciona o bot no computador do laboratório para atualizar apenas os dados de <strong style="color:#e2e8f0;">pedidos e identificação das amostras</strong> no banco de dados (não altera os resultados nem o laudo aberto).</p>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
              '<div>' +
                '<label style="display:block;font-size:10.5px;color:#94a3b8;margin-bottom:4px;">Nº Pedido (opcional)</label>' +
                '<input id="qbot-pedido" type="text" placeholder="Ex: 6064" style="width:100%;box-sizing:border-box;background:#020617;border:1px solid #334155;border-radius:8px;padding:7px 10px;color:#ffffff;font-size:12px;">' +
              '</div>' +
              '<div>' +
                '<label style="display:block;font-size:10.5px;color:#94a3b8;margin-bottom:4px;">Nº Lab (opcional)</label>' +
                '<input id="qbot-lab" type="text" placeholder="Ex: 13899" style="width:100%;box-sizing:border-box;background:#020617;border:1px solid #334155;border-radius:8px;padding:7px 10px;color:#ffffff;font-size:12px;">' +
              '</div>' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:10.5px;color:#94a3b8;margin-bottom:4px;">Período de busca quando sem filtro (dias)</label>' +
              '<input id="qbot-dias" type="number" min="1" max="365" value="7" style="width:100%;box-sizing:border-box;background:#020617;border:1px solid #334155;border-radius:8px;padding:7px 10px;color:#ffffff;font-size:12px;">' +
            '</div>' +
            '<div id="qbot-live-box" style="display:none;background:#020617;border:1px solid #1e293b;border-radius:10px;padding:10px 12px;font-size:11.5px;line-height:1.45;"></div>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">' +
              '<button type="button" id="qbot-cancel-close" style="background:#1e293b;color:#cbd5e1;border:none;border-radius:8px;padding:8px 14px;font-size:11.5px;font-weight:600;cursor:pointer;">Fechar</button>' +
              '<button type="button" id="qbot-run" style="background:#0891b2;color:#ffffff;border:none;border-radius:8px;padding:8px 16px;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">' +
                '<i class="fa-solid fa-play"></i> <span>Ativar Bot</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      document.body.appendChild(modal);

      const closeModal = () => {
        modal.style.display = 'none';
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      };
      modal.querySelector('#qbot-close').onclick = closeModal;
      modal.querySelector('#qbot-cancel-close').onclick = closeModal;
      modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

      modal.querySelector('#qbot-run').onclick = async () => {
        const runBtn = modal.querySelector('#qbot-run');
        const liveBox = modal.querySelector('#qbot-live-box');
        runBtn.disabled = true;
        runBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Enviando...</span>';
        liveBox.style.display = 'block';
        liveBox.style.borderColor = '#0891b2';
        liveBox.style.color = '#67e8f9';
        liveBox.textContent = 'Registrando solicitação na fila do banco...';

        try {
          const job = await solicitarAtualizacaoBot({
            tipoLaudo,
            filtroPedido: modal.querySelector('#qbot-pedido').value,
            filtroLab: modal.querySelector('#qbot-lab').value,
            periodoDias: modal.querySelector('#qbot-dias').value || 7
          });
          activeJobId = job.id;
          liveBox.textContent = `Solicitação #${job.id.slice(0, 8)} enviada! Aguardando o bot do laboratório executar...`;

          if (pollTimer) clearInterval(pollTimer);
          pollTimer = setInterval(async () => {
            try {
              const cur = await fetchSolicitacaoBotById(activeJobId);
              if (!cur) return;
              if (cur.status === 'pendente') {
                liveBox.style.color = '#fcd34d';
                liveBox.textContent = `Na fila (#${cur.id.slice(0, 8)}): ${cur.mensagem_status || 'Aguardando agente do laboratório...'}`;
              } else if (cur.status === 'em_execucao') {
                liveBox.style.color = '#38bdf8';
                liveBox.textContent = `Bot em execução: ${cur.mensagem_status || 'Atualizando pedidos e amostras no banco...'}`;
              } else if (cur.status === 'concluido') {
                clearInterval(pollTimer);
                pollTimer = null;
                runBtn.disabled = false;
                runBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Ativar Bot</span>';
                liveBox.style.borderColor = '#10b981';
                liveBox.style.color = '#6ee7b7';
                liveBox.textContent = `Concluído! ${cur.total_inseridas || 0} novas, ${cur.total_atualizadas || 0} atualizadas${cur.total_erros ? ` (${cur.total_erros} erros)` : ''}. ${cur.mensagem_status || ''}`;
                if (typeof onCompleted === 'function') {
                  try { await onCompleted(cur); } catch (_) {}
                }
              } else {
                clearInterval(pollTimer);
                pollTimer = null;
                runBtn.disabled = false;
                runBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Ativar Bot</span>';
                liveBox.style.borderColor = '#f43f5e';
                liveBox.style.color = '#fda4af';
                liveBox.textContent = `Status (${cur.status}): ${cur.mensagem_status || 'Verifique o log do agente no PC do laboratório.'}`;
              }
            } catch (_) {}
          }, 2500);
        } catch (err) {
          runBtn.disabled = false;
          runBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Ativar Bot</span>';
          liveBox.style.borderColor = '#f43f5e';
          liveBox.style.color = '#fda4af';
          liveBox.textContent = 'Erro ao acionar bot: ' + (err.message || err);
        }
      };

      return modal;
    }

    async function refreshAgentIndicator() {
      try {
        const st = await fetchBotAgentesStatus();
        const dot = document.getElementById('solo-quick-bot-dot');
        const badge = document.getElementById('qbot-agent-badge');
        if (st.busy) {
          if (dot) dot.style.background = '#facc15';
          if (badge) { badge.style.color = '#fde047'; badge.textContent = '● Bot Executando'; }
        } else if (st.online) {
          if (dot) dot.style.background = '#34d399';
          if (badge) { badge.style.color = '#34d399'; badge.textContent = '● Bot Online'; }
        } else {
          if (dot) dot.style.background = '#f87171';
          if (badge) { badge.style.color = '#fda4af'; badge.textContent = '● Bot Offline (PC Lab)'; }
        }
      } catch (_) {}
    }

    btn.onclick = () => {
      const cfg = getEffectiveConfig();
      if (!cfg.isConfigured) {
        alert('Configure e faça login no Supabase pelo Hub (index.html) para ativar o bot.');
        return;
      }
      const modal = ensureModal();
      modal.style.display = 'flex';
      refreshAgentIndicator();
    };

    refreshAgentIndicator();
  }

  // ==========================================================================
  // UTILITÁRIOS DE NORMALIZAÇÃO E MARCADOR DE PEDIDOS LIBERADOS NA SIDEBAR
  // ==========================================================================
  function normLabKey(val) {
    return String(val || '').trim().replace(/\.0+$/, '').replace(/^\d{4}\//, '').trim();
  }

  function isSampleReleased(rec) {
    if (!rec) return { released: false, reason: '' };
    if (rec._supabaseStatus === 'emitida' || Number(rec._ultimaVersaoLaudo || 0) > 0) {
      const v = Number(rec._ultimaVersaoLaudo || 0);
      return {
        released: true,
        reason: v > 0 ? `Laudo emitido e arquivado (v${v})` : 'Laudo emitido no sistema'
      };
    }
    const stPortal = String(rec._statusPortal || '').trim().toUpperCase();
    const sitPortal = String(rec._situacaoPortal || '').trim().toUpperCase();
    if (stPortal.includes('FINALIZ') || stPortal.includes('LIBERAD') || sitPortal.includes('FINALIZ') || sitPortal.includes('LIBERAD')) {
      return {
        released: true,
        reason: `Liberado no portal (${rec._statusPortal || rec._situacaoPortal})`
      };
    }
    return { released: false, reason: '' };
  }

  function decorateReleasedOrdersInSidebar(orderStatsMap) {
    if (typeof document === 'undefined' || !orderStatsMap) return;
    const listEl = document.getElementById('orders-list');
    if (!listEl) return;

    // Mapa auxiliar normalizado (sem espaços extras)
    const lookup = {};
    Object.keys(orderStatsMap).forEach(k => {
      lookup[String(k).trim()] = orderStatsMap[k];
      lookup[normLabKey(k)] = orderStatsMap[k];
    });

    const cards = Array.from(listEl.children);
    cards.forEach(card => {
      if (!card || card.nodeType !== 1) return;
      let orderKey = card.getAttribute('data-order-id');
      if (!orderKey) {
        const clickable = card.querySelector('[onclick*="toggleOrder"], [onclick*="setActiveOrder"]');
        if (clickable) {
          const oc = clickable.getAttribute('onclick') || '';
          const m = oc.match(/['"]([^'"]+)['"]/);
          if (m) orderKey = m[1];
        }
      }
      if (!orderKey) return;

      const stats = lookup[String(orderKey).trim()] || lookup[normLabKey(orderKey)];
      card.querySelectorAll('.solo-released-badge').forEach(el => el.remove());

      if (!stats || !stats.releasedCount) {
        if (card.dataset.soloReleasedDecorated) {
          card.style.borderLeft = '';
          delete card.dataset.soloReleasedDecorated;
        }
        return;
      }

      const allReleased = stats.releasedCount >= stats.totalCount;
      card.dataset.soloReleasedDecorated = '1';
      card.style.borderLeft = allReleased ? '3px solid #10b981' : '3px solid #f59e0b';

      const badge = document.createElement('span');
      badge.className = 'solo-released-badge';
      badge.title = stats.tooltip || (allReleased ? 'Pedido liberado' : `${stats.releasedCount} de ${stats.totalCount} amostras liberadas`);
      badge.style.cssText =
        'display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;' +
        'font-size:9px;font-weight:800;letter-spacing:0.02em;text-transform:uppercase;white-space:nowrap;' +
        'margin-left:6px;vertical-align:middle;' +
        (allReleased
          ? 'background:rgba(16,185,129,0.22);color:#6ee7b7;border:1px solid rgba(16,185,129,0.5);'
          : 'background:rgba(245,158,11,0.2);color:#fcd34d;border:1px solid rgba(245,158,11,0.45);');
      badge.innerHTML = allReleased
        ? '<i class="fa-solid fa-circle-check" style="font-size:8.5px;"></i> Liberado'
        : `<i class="fa-solid fa-clock" style="font-size:8.5px;"></i> ${stats.releasedCount}/${stats.totalCount} lib.`;

      // Insere no cabeçalho do card (tenta .order-title, .font-bold ou primeiro bloco de cabeçalho)
      const target =
        card.querySelector('.order-title') ||
        card.querySelector('.font-bold') ||
        card.querySelector('span') ||
        card.firstElementChild;
      if (target) {
        target.appendChild(badge);
      }
    });
  }

  global.SoloHub = {
    LAUDOS_CATALOG,
    getEffectiveConfig,
    saveLocalConfigOverride,
    getClient,
    getSession,
    signIn,
    signOut,
    requireAuthOrRedirect,
    fetchDashboardStats,
    fetchAmostras,
    fetchLaudosEmitidos,
    fetchLaudoById,
    getSignedPdfUrl,
    getSharedSheetsUrl,
    saveSharedSheetsUrl,
    parseErpSpreadsheetFile,
    upsertSingleRecord,
    importErpBatch,
    emitirEArquivarLaudo,
    solicitarAtualizacaoBot,
    fetchSolicitacoesBot,
    fetchSolicitacaoBotById,
    cancelarSolicitacaoBot,
    fetchBotAgentesStatus,
    mountQuickBotTrigger,
    normLabKey,
    isSampleReleased,
    decorateReleasedOrdersInSidebar,
    isoToBrDate,
    toIsoDate
  };
})(window);
