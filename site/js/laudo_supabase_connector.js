/**
 * ============================================================================
 * SOLO & COMPANHIA — CONECTOR UNIVERSAL SUPABASE PARA MÓDULOS DE LAUDO
 * ============================================================================
 * Conecta de forma padronizada e não-invasiva os módulos:
 *   solo | foliar | bioas | peciolo | graos | adubo | bromatologia | sugestao
 *
 * Funcionalidades:
 *   1. Proteção de acesso via Supabase Auth (redireciona para index.html)
 *   2. Carga e cruzamento automático de metadados do ERP (Supabase) com bancada
 *      (Google Sheets / Excel), mantendo todas as caixas de seleção desmarcadas
 *   3. URL compartilhada do Google Sheets entre toda a equipe (integracoes_sheets)
 *   4. Emissão e arquivamento imutável (Snapshot JSON + PDF no Storage + SHA-256)
 *   5. Visualização imutável de laudos arquivados via ?laudo_id=UUID
 */
(function (global) {
  'use strict';

  let currentTipo = null;
  let activeSession = null;
  let archivedViewMeta = null;
  let isCrossMatching = false;
  const supabaseMetaCache = {}; // normLabKey -> meta
  const supabasePedidoCache = {}; // normPedidoKey -> [meta, ...]

  const LABELS = {
    solo: 'Fertilidade do Solo',
    foliar: 'Foliar (Sem DRIS)',
    bioas: 'BioAS Embrapa',
    peciolo: 'Seiva de Pecíolo',
    graos: 'Análise de Grãos',
    adubo: 'Fertilizantes & Corretivos',
    bromatologia: 'Bromatologia',
    sugestao: 'Sugestão Agrícola'
  };

  function normLabKey(val) {
    return String(val || '').trim().replace(/\.0+$/, '').replace(/^\d{4}\//, '').trim();
  }

  function normPedidoKey(val) {
    return String(val || '').trim().replace(/\.0+$/, '');
  }

  function isBlankVal(v) {
    if (v === null || v === undefined) return true;
    const s = String(v).trim();
    return !s || s === '***' || s === '-' || s === '—' || s === 'FAZENDA' || s === 'NOVO CLIENTE' || s === 'CLIENTE EXEMPLO' || s === 'Novo Cliente';
  }

  function setDbStatus(text, tone) {
    const el = document.getElementById('supabase-sync-status');
    if (!el) return;
    const palette = {
      emerald: '#34d399',
      amber: '#fcd34d',
      rose: '#fb7185',
      slate: '#94a3b8'
    };
    el.style.color = palette[tone] || palette.slate;
    el.textContent = text;
  }

  function cacheMeta(meta) {
    if (!meta) return;
    if (meta.laborId) supabaseMetaCache[meta.laborId] = meta;
    if (meta.rawLab) supabaseMetaCache[meta.rawLab] = meta;
    const pKey = normPedidoKey(meta.pedido);
    if (pKey) {
      if (!supabasePedidoCache[pKey]) supabasePedidoCache[pKey] = [];
      if (!supabasePedidoCache[pKey].some(x => x.laborId === meta.laborId)) {
        supabasePedidoCache[pKey].push(meta);
      }
    }
  }

  function lookupMeta(labId) {
    if (!labId) return null;
    const raw = String(labId).trim();
    return supabaseMetaCache[normLabKey(raw)] || supabaseMetaCache[raw] || null;
  }

  function mapDbRowToCommonMeta(row) {
    const extras = row.metadados_extras_json || {};
    const rawLab = String(row.numero_lab || '').trim();
    const cleanLab = normLabKey(rawLab) || rawLab;
    return {
      rawLab,
      laborId: cleanLab,
      pedido: String(row.numero_pedido || ('PED-' + cleanLab)).trim(),
      cliente: row.cliente_nome || '***',
      cpfCnpj: extras.cpf_cnpj || '***',
      propriedade: row.propriedade_nome || '***',
      municipio: row.municipio || '***',
      estado: row.uf || '',
      remetente: row.consultor || row.propriedade_nome || '***',
      talhao: row.talhao || ('AM. ' + cleanLab),
      cultura: row.cultura || '',
      variedade: row.variedade || '***',
      estadio: row.estadio_ou_profundidade || '',
      dtEntrada: SoloHub.isoToBrDate(row.data_entrada),
      dtColeta: SoloHub.isoToBrDate(row.data_coleta || row.data_entrada),
      produtividade: extras.produtividade || '',
      obsCampo: extras.obs_campo || '',
      cep: extras.cep || '***',
      material: extras.material || row.estadio_ou_profundidade || '',
      _supabaseAmostraId: row.amostra_id,
      _supabaseStatus: row.amostra_status,
      _ultimaVersaoLaudo: row.ultima_versao_laudo || 0,
      _statusPortal: extras.status_portal || '',
      _situacaoPortal: extras.situacao_portal || ''
    };
  }

  function applyField(obj, key, val, overwrite) {
    if (isBlankVal(val)) return;
    if (overwrite || isBlankVal(obj[key])) {
      obj[key] = val;
    }
  }

  function showListAndPreviewContainers() {
    const listEmpty = document.getElementById('list-empty-state');
    const ordersList = document.getElementById('orders-list');
    if (listEmpty) listEmpty.classList.add('hidden');
    if (ordersList) ordersList.classList.remove('hidden');
  }

  function safeCall(fnName, ...args) {
    try {
      if (typeof global[fnName] === 'function') {
        return global[fnName](...args);
      }
    } catch (err) {
      console.warn(`[LaudoSupabase] Erro ao chamar ${fnName}:`, err);
    }
    return undefined;
  }

  // ==========================================================================
  // ADAPTADORES POR MODELO
  // ==========================================================================
  function createEmptyRecordForType(tipo, meta) {
    const todayBr = new Date().toLocaleDateString('pt-BR');
    switch (tipo) {
      case 'solo':
        return {
          laborId: meta.laborId,
          pedidoId: meta.pedido,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          estado: meta.estado,
          talhao: meta.talhao,
          cultura: meta.cultura || 'SOJA',
          profundidade: meta.estadio || '0-20 cm',
          dtColeta: meta.dtColeta !== '***' ? meta.dtColeta : todayBr,
          dtEmissao: todayBr,
          parecer: meta.obsCampo || '',
          teores: {},
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };

      case 'foliar':
        return {
          laborId: meta.laborId,
          pedidoId: meta.pedido,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          estado: meta.estado,
          talhao: meta.talhao,
          cultura: meta.cultura || 'SOJA',
          variedade: meta.variedade || '***',
          dtColeta: meta.dtColeta,
          dtEntrada: meta.dtEntrada,
          dtEmissao: todayBr,
          showBromatologia: false,
          teores: {},
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };

      case 'bioas':
        return {
          laborId: meta.laborId,
          pedidoId: meta.pedido,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          estado: meta.estado,
          cep: meta.cep || '***',
          remetente: meta.remetente,
          talhao: meta.talhao,
          cultura: meta.cultura || 'SOJA',
          dtEntrada: meta.dtEntrada,
          dtColeta: meta.dtColeta,
          dtEmissao: todayBr,
          sampleKey: typeof global.extractSampleKey === 'function'
            ? global.extractSampleKey(meta.talhao || meta.laborId)
            : meta.laborId,
          teores: {},
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };

      case 'peciolo': {
        const teores = {};
        if (typeof ALL_NUTRIENT_KEYS !== 'undefined' && Array.isArray(ALL_NUTRIENT_KEYS)) {
          ALL_NUTRIENT_KEYS.forEach(k => { teores[k] = 'NS'; });
        }
        return {
          laborId: meta.laborId,
          pedido: meta.pedido,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          estado: meta.estado,
          remetente: meta.remetente,
          amostra: meta.talhao || 'NORMAL',
          cultura: meta.cultura || 'Soja',
          variedade: meta.variedade || '***',
          estadio: meta.estadio || 'R3',
          dtPlantio: '***',
          dtEntrada: meta.dtEntrada,
          dtEmergencia: '***',
          dtEmissao: todayBr,
          obsTecnica: meta.obsCampo || '',
          teores,
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };
      }

      case 'graos':
        return {
          id: meta.laborId,
          laborId: meta.laborId,
          pedido: meta.pedido,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          remetente: meta.remetente,
          dtEntrada: meta.dtEntrada,
          dtEmissao: todayBr,
          identificacao: meta.cultura ? `${meta.cultura} (GRÃO)` : 'SOJA (GRÃO)',
          talhao: meta.talhao,
          produtividade: parseFloat(meta.produtividade) || 65,
          teores: {
            N: 'NS', P: 'NS', K: 'NS', Ca: 'NS', Mg: 'NS', S: 'NS',
            B: 'NS', Cu: 'NS', Fe: 'NS', Mn: 'NS', Zn: 'NS'
          },
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };

      case 'adubo': {
        const base = typeof DEFAULT_REPORT !== 'undefined'
          ? JSON.parse(JSON.stringify(DEFAULT_REPORT))
          : { teores: {}, fisica: {}, extratos: {} };
        if (base.teores) {
          Object.keys(base.teores).forEach(k => { base.teores[k] = '***'; });
        }
        base.laborId = meta.laborId;
        base.pedido = meta.pedido;
        base.cliente = meta.cliente;
        base.propriedade = meta.propriedade;
        base.municipio = meta.municipio;
        base.estado = meta.estado;
        base.remetente = meta.remetente;
        base.material = meta.material || meta.cultura || 'ADUBO MINERAL';
        base.dtEntrada = meta.dtEntrada;
        base.dtEmissao = todayBr;
        base._supabaseAmostraId = meta._supabaseAmostraId;
        base._supabaseStatus = meta._supabaseStatus;
        base._ultimaVersaoLaudo = meta._ultimaVersaoLaudo;
        base._statusPortal = meta._statusPortal || '';
        base._situacaoPortal = meta._situacaoPortal || '';
        return base;
      }

      case 'bromatologia':
        return {
          laborId: meta.laborId,
          pedidoId: meta.pedido,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          estado: meta.estado,
          remetente: meta.remetente,
          identificacao: meta.talhao || meta.cultura || ('Amostra ' + meta.laborId),
          dtEntrada: meta.dtEntrada,
          dtEmissao: todayBr,
          teores: {
            PB: 'NS', UM: 'NS', MS: 'NS', FB: 'NS', EE: 'NS', MM: 'NS',
            Ca: 'NS', P: 'NS', NDT: 'NS', ENN: 'NS', FDN: 'NS', FDA: 'NS',
            solubilidade: 'NS', NNP: 'NS', K: 'NS', Na: 'NS', S: 'NS', Mg: 'NS',
            pH: 'NS', B: 'NS', Cu: 'NS', Fe: 'NS', Mn: 'NS', Zn: 'NS', Co: 'NS'
          },
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };

      case 'sugestao': {
        const hasPresets = typeof PRESETS !== 'undefined' && PRESETS;
        return {
          pedidoId: meta.pedido,
          laborId: meta.laborId,
          cliente: meta.cliente,
          propriedade: meta.propriedade,
          municipio: meta.municipio,
          estado: meta.estado,
          talhoes: [meta.talhao || 'Talhão 1'],
          cultura: meta.cultura || 'Hortaliças',
          variedade: meta.variedade || '***',
          'dtAnálise': meta.dtEntrada !== '***' ? meta.dtEntrada : todayBr,
          dtEmissao: todayBr,
          sugestoes: {
            meta: '***',
            cal: {
              desc: 'Elevar a saturação por bases para aprox. 75%.',
              produto: 'Calcário dolomítico (PRNT ≥ 80%)',
              dose: '1,0 a 1,5 t/ha',
              text: 'Aplicar e incorporar na camada de 0–20 cm, cerca de 30 dias antes do plantio.'
            },
            plantio: {
              desc: 'Aplicar no sulco ou canteiro e incorporar antes do plantio.',
              table: hasPresets ? JSON.parse(JSON.stringify(PRESETS.plantio || [])) : []
            },
            cobertura: {
              desc: 'Parcelar durante o ciclo da cultura conforme desenvolvimento.',
              table: hasPresets ? JSON.parse(JSON.stringify(PRESETS.cobertura || [])) : [],
              sources: 'Ureia, Sulfato de Amônio, Nitrato de Cálcio e Cloreto de Potássio.'
            },
            observacoes: hasPresets ? [...(PRESETS.observacoes || [])] : []
          },
          _supabaseAmostraId: meta._supabaseAmostraId,
          _supabaseStatus: meta._supabaseStatus,
          _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
          _statusPortal: meta._statusPortal || '',
          _situacaoPortal: meta._situacaoPortal || ''
        };
      }
    }
    return null;
  }

  function applyErpMetadataToRecord(tipo, rec, meta, overwrite) {
    if (!rec || !meta) return;
    applyField(rec, 'cliente', meta.cliente, overwrite);
    applyField(rec, 'propriedade', meta.propriedade, overwrite);
    applyField(rec, 'municipio', meta.municipio, overwrite);
    applyField(rec, 'estado', meta.estado, overwrite);

    if (tipo === 'solo' || tipo === 'foliar' || tipo === 'bioas' || tipo === 'bromatologia') {
      applyField(rec, 'pedidoId', meta.pedido, overwrite);
    } else if (tipo === 'peciolo' || tipo === 'graos' || tipo === 'adubo') {
      applyField(rec, 'pedido', meta.pedido, overwrite);
    } else if (tipo === 'sugestao') {
      applyField(rec, 'pedidoId', meta.pedido, overwrite);
      if (!rec.laborId) rec.laborId = meta.laborId;
    }

    if (tipo === 'solo') {
      applyField(rec, 'talhao', meta.talhao, overwrite);
      applyField(rec, 'cultura', meta.cultura, overwrite);
      applyField(rec, 'profundidade', meta.estadio, overwrite);
      applyField(rec, 'dtColeta', meta.dtColeta, overwrite);
    } else if (tipo === 'foliar') {
      applyField(rec, 'talhao', meta.talhao, overwrite);
      applyField(rec, 'cultura', meta.cultura, overwrite);
      applyField(rec, 'variedade', meta.variedade, overwrite);
      applyField(rec, 'dtColeta', meta.dtColeta, overwrite);
      applyField(rec, 'dtEntrada', meta.dtEntrada, overwrite);
    } else if (tipo === 'bioas') {
      applyField(rec, 'remetente', meta.remetente, overwrite);
      applyField(rec, 'talhao', meta.talhao, overwrite);
      applyField(rec, 'cultura', meta.cultura, overwrite);
      applyField(rec, 'dtEntrada', meta.dtEntrada, overwrite);
      applyField(rec, 'dtColeta', meta.dtColeta, overwrite);
      applyField(rec, 'cep', meta.cep, overwrite);
    } else if (tipo === 'peciolo') {
      applyField(rec, 'remetente', meta.remetente, overwrite);
      applyField(rec, 'amostra', meta.talhao, overwrite);
      applyField(rec, 'cultura', meta.cultura, overwrite);
      applyField(rec, 'variedade', meta.variedade, overwrite);
      applyField(rec, 'estadio', meta.estadio, overwrite);
      applyField(rec, 'dtEntrada', meta.dtEntrada, overwrite);
    } else if (tipo === 'graos') {
      applyField(rec, 'remetente', meta.remetente, overwrite);
      applyField(rec, 'talhao', meta.talhao, overwrite);
      applyField(rec, 'dtEntrada', meta.dtEntrada, overwrite);
      if (meta.cultura) applyField(rec, 'identificacao', `${meta.cultura} (GRÃO)`, overwrite);
    } else if (tipo === 'adubo') {
      applyField(rec, 'remetente', meta.remetente, overwrite);
      applyField(rec, 'material', meta.material || meta.cultura, overwrite);
      applyField(rec, 'dtEntrada', meta.dtEntrada, overwrite);
    } else if (tipo === 'bromatologia') {
      applyField(rec, 'remetente', meta.remetente, overwrite);
      applyField(rec, 'identificacao', meta.talhao || meta.cultura, overwrite);
      applyField(rec, 'dtEntrada', meta.dtEntrada, overwrite);
    } else if (tipo === 'sugestao') {
      applyField(rec, 'cultura', meta.cultura, overwrite);
      applyField(rec, 'variedade', meta.variedade, overwrite);
      applyField(rec, 'dtAnálise', meta.dtEntrada, overwrite);
      if (meta.talhao && Array.isArray(rec.talhoes) && !rec.talhoes.includes(meta.talhao)) {
        if (rec.talhoes.length === 1 && rec.talhoes[0] === 'Talhão 1') {
          rec.talhoes = [meta.talhao];
        } else {
          rec.talhoes.push(meta.talhao);
        }
      }
    }

    rec._supabaseAmostraId = meta._supabaseAmostraId;
    rec._supabaseStatus = meta._supabaseStatus;
    rec._ultimaVersaoLaudo = meta._ultimaVersaoLaudo;
    rec._statusPortal = meta._statusPortal || rec._statusPortal || '';
    rec._situacaoPortal = meta._situacaoPortal || rec._situacaoPortal || '';
  }

  function rebuildOrdersStructure(tipo) {
    if (typeof appData === 'undefined') return;
    if (tipo === 'solo' || tipo === 'foliar' || tipo === 'bioas' || tipo === 'bromatologia') {
      const orders = {};
      Object.values(appData.samples || {}).forEach(s => {
        const ped = String(s.pedidoId || s.pedido || 'SEM-PEDIDO').trim();
        s.pedidoId = ped;
        if (!orders[ped]) orders[ped] = [];
        orders[ped].push(s);
      });
      appData.orders = orders;
    } else if (tipo === 'peciolo') {
      const orders = {};
      Object.values(appData.samples || {}).forEach(s => {
        const ped = String(s.pedido || 'SEM-PEDIDO').trim();
        s.pedido = ped;
        if (!orders[ped]) orders[ped] = [];
        orders[ped].push(s.laborId);
      });
      appData.orders = orders;
    } else if (tipo === 'graos') {
      const ids = Object.keys(appData.samples || {});
      appData.sampleOrder = ids;
    }
  }

  function refreshUI(tipo, targetId) {
    showListAndPreviewContainers();
    safeCall('renderOrdersList');

    if (tipo === 'bioas' || tipo === 'adubo' || tipo === 'sugestao') {
      const orderId = targetId || appData.activeOrderId || Object.keys(appData.orders || {})[0];
      if (orderId && appData.orders && appData.orders[orderId]) {
        safeCall('setActiveOrder', orderId);
      }
      safeCall('updateActionBar');
    } else if (tipo === 'peciolo') {
      const sampleId = targetId || appData.activeSampleId || Object.keys(appData.samples || {})[0];
      if (sampleId && appData.samples && appData.samples[sampleId]) {
        appData.activeSampleId = sampleId;
        safeCall('setActiveSample', sampleId);
      }
      safeCall('updateSelectedSummary');
    } else if (tipo === 'graos') {
      const sampleId = targetId || appData.activeSampleId || (appData.sampleOrder && appData.sampleOrder[0]);
      if (sampleId && appData.samples && appData.samples[sampleId]) {
        safeCall('setActiveSample', sampleId);
      }
    } else {
      // solo, foliar, bromatologia
      const sampleId = targetId || appData.activeSampleId || Object.keys(appData.samples || {})[0];
      if (sampleId && appData.samples && appData.samples[sampleId]) {
        safeCall('setActiveSample', sampleId);
      }
      safeCall('updateActionBar');
    }
  }

  // ==========================================================================
  // CARREGAMENTO DO BANCO (ERP -> LAUDO)
  // ==========================================================================
  async function loadFromDb({ selectLab = null, silent = false } = {}) {
    const tipo = currentTipo;
    const cfg = SoloHub.getEffectiveConfig();
    if (!cfg.isConfigured || !activeSession) {
      if (!silent) {
        alert('Conecte e faça login no Supabase pelo Hub (index.html) para carregar amostras do banco.');
      }
      return 0;
    }

    const icon = document.getElementById('db-sync-icon');
    if (icon) icon.classList.add('fa-spin');
    setDbStatus('Carregando...', 'amber');

    try {
      const rows = await SoloHub.fetchAmostras({ tipoLaudo: tipo, limit: 300 });
      if (!rows.length) {
        setDbStatus('0 amostras no banco', 'slate');
        if (!silent) {
          alert(`Nenhuma amostra do tipo "${LABELS[tipo] || tipo}" encontrada no banco ainda.\nImporte uma planilha do ERP pelo Hub (index.html).`);
        }
        return 0;
      }

      let mergedCount = 0;
      const cleanSelect = selectLab ? normLabKey(selectLab) : null;
      let targetKey = null;

      rows.forEach(row => {
        const meta = mapDbRowToCommonMeta(row);
        supabaseMetaCache[meta.laborId] = meta;
        const pKey = normPedidoKey(meta.pedido);
        if (!supabasePedidoCache[pKey]) supabasePedidoCache[pKey] = [];
        if (!supabasePedidoCache[pKey].some(x => x.laborId === meta.laborId)) {
          supabasePedidoCache[pKey].push(meta);
        }

        if (tipo === 'adubo') {
          if (!appData.orders) appData.orders = {};
          if (!appData.selectedOrders) appData.selectedOrders = {};
          const existingKey = Object.keys(appData.orders).find(k => normLabKey(k) === meta.laborId);
          if (existingKey) {
            applyErpMetadataToRecord(tipo, appData.orders[existingKey], meta, true);
            mergedCount++;
            if (cleanSelect && meta.laborId === cleanSelect) targetKey = existingKey;
          } else {
            appData.orders[meta.laborId] = createEmptyRecordForType(tipo, meta);
            appData.selectedOrders[meta.laborId] = false;
            if (cleanSelect && meta.laborId === cleanSelect) targetKey = meta.laborId;
          }
        } else if (tipo === 'sugestao') {
          if (!appData.orders) appData.orders = {};
          if (!appData.selectedOrders) appData.selectedOrders = {};
          const existingKey = Object.keys(appData.orders).find(k => normPedidoKey(k) === pKey);
          if (existingKey) {
            applyErpMetadataToRecord(tipo, appData.orders[existingKey], meta, true);
            mergedCount++;
            if (cleanSelect && (meta.laborId === cleanSelect || pKey === cleanSelect)) targetKey = existingKey;
          } else {
            appData.orders[meta.pedido] = createEmptyRecordForType(tipo, meta);
            appData.selectedOrders[meta.pedido] = false;
            if (cleanSelect && (meta.laborId === cleanSelect || pKey === cleanSelect)) targetKey = meta.pedido;
          }
        } else {
          // Modelos baseados em appData.samples (solo, foliar, bioas, peciolo, graos, bromatologia)
          if (!appData.samples) appData.samples = {};
          if (!appData.selectedSamples) appData.selectedSamples = {};
          const existingKey = Object.keys(appData.samples).find(k => normLabKey(k) === meta.laborId);
          if (existingKey) {
            applyErpMetadataToRecord(tipo, appData.samples[existingKey], meta, true);
            mergedCount++;
            if (cleanSelect && meta.laborId === cleanSelect) {
              targetKey = tipo === 'bioas' ? appData.samples[existingKey].pedidoId : existingKey;
            }
          } else {
            appData.samples[meta.laborId] = createEmptyRecordForType(tipo, meta);
            appData.selectedSamples[meta.laborId] = false;
            if (tipo === 'bioas') {
              if (!appData.selectedOrders) appData.selectedOrders = {};
              if (appData.selectedOrders[meta.pedido] === undefined) {
                appData.selectedOrders[meta.pedido] = false;
              }
            }
            if (cleanSelect && meta.laborId === cleanSelect) {
              targetKey = tipo === 'bioas' ? meta.pedido : meta.laborId;
            }
          }
        }
      });

      rebuildOrdersStructure(tipo);
      refreshUI(tipo, targetKey);
      setDbStatus(`${rows.length} no banco (${mergedCount} cruzadas)`, 'emerald');
      return rows.length;
    } catch (err) {
      console.error(`[LaudoSupabase:${tipo}] Erro ao carregar do Supabase:`, err);
      setDbStatus('Erro na consulta', 'rose');
      if (!silent) alert('Erro ao carregar do Supabase: ' + (err.message || err));
      return 0;
    } finally {
      if (icon) icon.classList.remove('fa-spin');
    }
  }

  // ==========================================================================
  // GERAÇÃO DE PDF BLOB (1 OU MÚLTIPLAS PÁGINAS .a4-container)
  // ==========================================================================
  async function renderHtmlToPdfBlob(htmlString) {
    if (typeof global.html2pdf === 'undefined') {
      throw new Error('Biblioteca html2pdf não carregada neste módulo.');
    }

    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
    } catch (_) {}

    const staging = document.createElement('div');
    staging.innerHTML = htmlString;
    let pages = Array.from(staging.querySelectorAll('.a4-container'));
    if (!pages.length && staging.firstElementChild) {
      pages = [staging.firstElementChild];
    }
    if (!pages.length) {
      throw new Error('Conteúdo A4 vazio ao gerar PDF para arquivamento.');
    }

    const tempHost = document.createElement('div');
    tempHost.style.cssText = 'position:fixed;left:0;top:0;width:210mm;margin:0;padding:0;background:#ffffff;z-index:-9999;opacity:0;pointer-events:none;';
    document.body.appendChild(tempHost);

    const opt = {
      margin: 0,
      image: { type: 'jpeg', quality: 0.96 },
      html2canvas: { scale: 2, useCORS: true, logging: false, scrollX: 0, scrollY: 0, backgroundColor: '#ffffff' },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    try {
      if (pages.length === 1) {
        const el = pages[0].cloneNode(true);
        el.classList.remove('shadow-2xl', 'border', 'border-gray-200');
        el.style.margin = '0';
        tempHost.innerHTML = '';
        tempHost.appendChild(el);

        const pdf = await global.html2pdf().set(opt).from(el).toPdf().get('pdf');
        while (pdf.internal.getNumberOfPages() > 1) {
          pdf.deletePage(pdf.internal.getNumberOfPages());
        }
        return pdf.output('blob');
      }

      // Múltiplas páginas A4 (ex.: BioAS multi-amostra) — captura página a página sem quebra fantasma
      let combinedPdf = null;
      for (let i = 0; i < pages.length; i++) {
        const el = pages[i].cloneNode(true);
        el.classList.remove('shadow-2xl', 'border', 'border-gray-200');
        el.style.margin = '0';
        tempHost.innerHTML = '';
        tempHost.appendChild(el);

        const worker = global.html2pdf().set(opt).from(el);
        const canvas = await worker.toCanvas().get('canvas');
        const imgData = canvas.toDataURL('image/jpeg', 0.96);

        if (!combinedPdf) {
          combinedPdf = await worker.toPdf().get('pdf');
          while (combinedPdf.internal.getNumberOfPages() > 1) {
            combinedPdf.deletePage(combinedPdf.internal.getNumberOfPages());
          }
        } else {
          combinedPdf.addPage('a4', 'portrait');
          combinedPdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
        }
      }
      return combinedPdf.output('blob');
    } finally {
      if (tempHost.parentNode) document.body.removeChild(tempHost);
    }
  }

  function buildArchivePayloadForActive(tipo) {
    if (tipo === 'bioas') {
      const orderId = appData.activeOrderId;
      if (!orderId || !appData.orders || !appData.orders[orderId]) return null;
      const samples = typeof global.getSamplesToRenderForOrder === 'function'
        ? global.getSamplesToRenderForOrder(orderId)
        : appData.orders[orderId];
      if (!samples || !samples.length) return null;
      const first = samples[0];
      return {
        labelTitle: `Pedido ${orderId} (${samples.length} amostra${samples.length > 1 ? 's' : ''})`,
        numeroLab: String(first.laborId || orderId).trim(),
        numeroPedido: String(orderId).trim(),
        cliente: first.cliente || 'CLIENTE NÃO INFORMADO',
        propriedade: first.propriedade,
        municipio: first.municipio,
        estado: first.estado,
        talhao: samples.map(s => s.talhao || s.laborId).join(', ').slice(0, 120),
        cultura: first.cultura || 'BIOAS',
        estadio: 'BioAS Embrapa',
        dtEntrada: first.dtEntrada,
        parecer: '',
        html: global.renderReportHTML(samples),
        dadosSnapshot: {
          _mode: 'bioas_order',
          orderId,
          samples: JSON.parse(JSON.stringify(samples)),
          signature: JSON.parse(JSON.stringify(appData.signature || {}))
        },
        markRecords: samples
      };
    }

    if (tipo === 'adubo') {
      const order = appData.orders && appData.orders[appData.activeOrderId];
      if (!order) return null;
      const lab = String(order.laborId || appData.activeOrderId).trim();
      return {
        labelTitle: `Nº LAB ${lab}`,
        numeroLab: lab,
        numeroPedido: String(order.pedido || ('PED-' + lab)).trim(),
        cliente: order.cliente || 'CLIENTE NÃO INFORMADO',
        propriedade: order.propriedade,
        municipio: order.municipio,
        estado: order.estado,
        talhao: order.lote && order.lote !== '***' ? `Lote ${order.lote}` : (order.material || 'Fertilizante'),
        cultura: order.material || 'FERTILIZANTE',
        estadio: order.registroMapa || '',
        dtEntrada: order.dtEntrada,
        parecer: '',
        html: global.renderReportHTML(order),
        dadosSnapshot: {
          _mode: 'adubo_order',
          order: JSON.parse(JSON.stringify(order)),
          layoutType: appData.layoutType || 'classico',
          signature: JSON.parse(JSON.stringify(appData.signature || {}))
        },
        markRecords: [order]
      };
    }

    if (tipo === 'sugestao') {
      const order = appData.orders && appData.orders[appData.activeOrderId];
      if (!order) return null;
      const ped = String(order.pedidoId || appData.activeOrderId).trim();
      const lab = String(order.laborId || ped).trim();
      return {
        labelTitle: `Pedido ${ped}`,
        numeroLab: lab,
        numeroPedido: ped,
        cliente: order.cliente || 'CLIENTE NÃO INFORMADO',
        propriedade: order.propriedade,
        municipio: order.municipio,
        estado: order.estado,
        talhao: Array.isArray(order.talhoes) ? order.talhoes.join(', ').slice(0, 120) : 'Talhão 1',
        cultura: order.cultura || 'HORTALIÇAS',
        estadio: order.variedade || '',
        dtEntrada: order['dtAnálise'] || order.dtAn || '',
        parecer: (order.sugestoes && order.sugestoes.cal && order.sugestoes.cal.text) || '',
        html: global.renderReportHTML(order),
        dadosSnapshot: {
          _mode: 'sugestao_order',
          order: JSON.parse(JSON.stringify(order)),
          signature: JSON.parse(JSON.stringify(appData.signature || {}))
        },
        markRecords: [order]
      };
    }

    // solo, foliar, peciolo, graos, bromatologia
    const sample = appData.samples && appData.samples[appData.activeSampleId];
    if (!sample) return null;
    const lab = String(sample.laborId || sample.id || appData.activeSampleId).trim();
    const ped = String(sample.pedidoId || sample.pedido || ('PED-' + lab)).trim();
    return {
      labelTitle: `Nº LAB ${lab}`,
      numeroLab: lab,
      numeroPedido: ped,
      cliente: sample.cliente || 'CLIENTE NÃO INFORMADO',
      propriedade: sample.propriedade,
      municipio: sample.municipio,
      estado: sample.estado || '',
      talhao: sample.talhao || sample.identificacao || sample.amostra || ('Amostra ' + lab),
      cultura: sample.cultura || sample.identificacao || LABELS[tipo],
      estadio: sample.profundidade || sample.estadio || sample.variedade || '',
      dtEntrada: sample.dtEntrada || sample.dtColeta || '',
      parecer: sample.parecer || sample.obsTecnica || '',
      html: global.renderReportHTML(sample),
      dadosSnapshot: {
        _mode: 'single_sample',
        sample: JSON.parse(JSON.stringify(sample)),
        signature: JSON.parse(JSON.stringify(appData.signature || {}))
      },
      markRecords: [sample]
    };
  }

  async function archiveCurrent(btn) {
    const tipo = currentTipo;
    const cfg = SoloHub.getEffectiveConfig();
    if (!cfg.isConfigured || !activeSession) {
      alert('Para emitir e arquivar no banco online, faça login pelo Hub (index.html).');
      return;
    }

    const payload = buildArchivePayloadForActive(tipo);
    if (!payload) {
      alert('Nenhum laudo/amostra ativo selecionado para arquivar.');
      return;
    }

    const confirma = confirm(
      `Emitir e arquivar oficialmente o Laudo de ${LABELS[tipo] || tipo}?\n\n` +
      `• Registro: ${payload.labelTitle}\n` +
      `• Pedido: ${payload.numeroPedido}\n` +
      `• Cliente: ${payload.cliente}\n\n` +
      `Será salvo o snapshot dos dados, o PDF imutável no Storage e o hash SHA-256.`
    );
    if (!confirma) return;

    const triggerBtn = btn || document.getElementById('btn-archive-supabase');
    const prevHtml = triggerBtn ? triggerBtn.innerHTML : null;
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Arquivando...</span>';
    }

    try {
      const pdfBlob = await renderHtmlToPdfBlob(payload.html);
      const row = await SoloHub.emitirEArquivarLaudo({
        amostraRecord: {
          numero_lab: payload.numeroLab,
          numero_pedido: payload.numeroPedido,
          cliente_nome: payload.cliente,
          propriedade_nome: !isBlankVal(payload.propriedade) ? payload.propriedade : null,
          municipio: !isBlankVal(payload.municipio) ? payload.municipio : null,
          uf: payload.estado ? String(payload.estado).trim().toUpperCase().slice(0, 2) : null,
          talhao: payload.talhao || null,
          cultura: payload.cultura || null,
          estadio_ou_profundidade: payload.estadio || null,
          data_entrada: SoloHub.toIsoDate(payload.dtEntrada),
          origem_dados: 'emissao_' + tipo,
          metadados_extras_json: { tipo_modulo: tipo }
        },
        tipoLaudo: tipo,
        dadosSnapshot: payload.dadosSnapshot,
        calculosSnapshot: {},
        parecerTecnico: payload.parecer,
        pdfBlob
      });

      payload.markRecords.forEach(r => {
        r._supabaseStatus = 'emitida';
        r._ultimaVersaoLaudo = row.versao;
      });

      decorateReleasedOrders(tipo);
      setDbStatus(`Arquivado v${row.versao} (#${row.numero_lab})`, 'emerald');

      const abrirPdf = confirm(
        `Laudo arquivado com sucesso!\n\n` +
        `• Módulo: ${LABELS[tipo] || tipo}\n` +
        `• Nº LAB: #${row.numero_lab} (Versão v${row.versao})\n` +
        `• Hash SHA-256: ${(row.hash_sha256 || '').slice(0, 24)}…\n` +
        `• Status da amostra atualizado para: EMITIDA\n\n` +
        `Deseja abrir o PDF original arquivado agora?`
      );
      if (abrirPdf && row.pdf_path) {
        const signedUrl = await SoloHub.getSignedPdfUrl(row.pdf_path, 600);
        if (signedUrl) window.open(signedUrl, '_blank', 'noopener');
      }
    } catch (err) {
      console.error(`[LaudoSupabase:${tipo}] Erro ao arquivar:`, err);
      alert('Erro ao arquivar laudo no Supabase:\n' + (err.message || err));
    } finally {
      if (triggerBtn && prevHtml !== null) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = prevHtml;
      }
    }
  }

  // ==========================================================================
  // VISUALIZAÇÃO IMUTÁVEL DE LAUDO ARQUIVADO (?laudo_id=UUID)
  // ==========================================================================
  function showArchivedBanner(row) {
    let banner = document.getElementById('archived-laudo-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'archived-laudo-banner';
      banner.className = 'no-print';
      banner.style.cssText =
        'position:fixed;top:0;left:0;right:0;z-index:9999;background:#064e3b;color:#ecfdf5;' +
        'padding:8px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;' +
        'font-family:Inter,system-ui,sans-serif;font-size:12px;border-bottom:1px solid #10b981;box-shadow:0 4px 12px rgba(0,0,0,0.25);';
      banner.innerHTML =
        '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
          '<span style="background:#10b981;color:#022c22;font-weight:800;font-size:10px;padding:2px 8px;border-radius:4px;text-transform:uppercase;">Snapshot Arquivado</span>' +
          '<span id="archived-banner-info" style="font-weight:500;"></span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;">' +
          '<button type="button" onclick="LaudoSupabase.openArchivedPdf()" style="background:#ffffff;color:#064e3b;border:none;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;">' +
            '<i class="fa-solid fa-file-pdf"></i> Baixar PDF Original' +
          '</button>' +
          '<a href="index.html" style="background:rgba(255,255,255,0.14);color:#ffffff;text-decoration:none;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:600;">Voltar ao Hub</a>' +
        '</div>';
      document.body.appendChild(banner);
    }
    const info = document.getElementById('archived-banner-info');
    if (info) {
      const dt = row.emitido_em ? new Date(row.emitido_em).toLocaleString('pt-BR') : '—';
      info.textContent =
        `Lab #${row.numero_lab} • Versão v${row.versao} • Emitido em ${dt} por ${row.emitido_por_email || 'equipe'} • SHA-256: ${(row.hash_sha256 || '').slice(0, 16)}…`;
    }
    banner.style.display = 'flex';
    banner.classList.remove('hidden');
  }

  async function openArchivedLaudoById(laudoId) {
    const tipo = currentTipo;
    try {
      const row = await SoloHub.fetchLaudoById(laudoId);
      if (!row || !row.dados_snapshot_json) return;

      archivedViewMeta = row;
      const snap = row.dados_snapshot_json;
      if (snap.signature && appData.signature) {
        Object.assign(appData.signature, snap.signature);
      }

      if (tipo === 'bioas' && snap._mode === 'bioas_order' && Array.isArray(snap.samples)) {
        const orderId = snap.orderId || row.numero_pedido || 'ARQUIVADO';
        appData.samples = {};
        appData.selectedSamples = {};
        snap.samples.forEach(s => {
          const id = String(s.laborId || row.numero_lab);
          appData.samples[id] = s;
          appData.selectedSamples[id] = false;
        });
        appData.orders = { [orderId]: snap.samples };
        appData.selectedOrders = { [orderId]: false };
        appData.activeOrderId = orderId;
        refreshUI(tipo, orderId);
      } else if (tipo === 'adubo' && (snap.order || snap.laborId)) {
        const ord = snap.order || snap;
        const id = String(ord.laborId || row.numero_lab);
        if (snap.layoutType) appData.layoutType = snap.layoutType;
        appData.orders = { [id]: ord };
        appData.selectedOrders = { [id]: false };
        appData.activeOrderId = id;
        refreshUI(tipo, id);
      } else if (tipo === 'sugestao' && (snap.order || snap.pedidoId)) {
        const ord = snap.order || snap;
        const id = String(ord.pedidoId || row.numero_pedido || row.numero_lab);
        appData.orders = { [id]: ord };
        appData.selectedOrders = { [id]: false };
        appData.activeOrderId = id;
        refreshUI(tipo, id);
      } else {
        const s = snap.sample || snap;
        const id = String(s.laborId || s.id || row.numero_lab);
        appData.samples = { [id]: s };
        appData.selectedSamples = { [id]: false };
        appData.activeSampleId = id;
        rebuildOrdersStructure(tipo);
        refreshUI(tipo, id);
      }

      showArchivedBanner(row);
    } catch (err) {
      alert('Não foi possível carregar o laudo arquivado: ' + (err.message || err));
    }
  }

  async function openArchivedPdf() {
    if (!archivedViewMeta || !archivedViewMeta.pdf_path) {
      alert('Este registro não possui PDF anexado no Storage.');
      return;
    }
    try {
      const url = await SoloHub.getSignedPdfUrl(archivedViewMeta.pdf_path, 600);
      if (url) window.open(url, '_blank', 'noopener');
    } catch (err) {
      alert('Erro ao gerar link do PDF arquivado: ' + (err.message || err));
    }
  }

  // ==========================================================================
  // MARCADOR VISUAL DE PEDIDOS LIBERADOS NA LISTA LATERAL (#orders-list)
  // ==========================================================================
  function decorateReleasedOrders(tipo) {
    if (typeof SoloHub.decorateReleasedOrdersInSidebar !== 'function' || typeof appData === 'undefined') return;
    const stats = {};

    const addSampleToOrder = (orderKey, sampleObj) => {
      const k = String(orderKey || '').trim();
      if (!k) return;
      if (!stats[k]) stats[k] = { totalCount: 0, releasedCount: 0, reasons: [] };
      stats[k].totalCount++;
      const chk = SoloHub.isSampleReleased(sampleObj);
      if (chk.released) {
        stats[k].releasedCount++;
        if (chk.reason && !stats[k].reasons.includes(chk.reason)) stats[k].reasons.push(chk.reason);
      }
    };

    if (tipo === 'adubo' || tipo === 'sugestao') {
      Object.entries(appData.orders || {}).forEach(([orderKey, ord]) => {
        addSampleToOrder(orderKey, ord);
      });
    } else if (tipo === 'graos') {
      Object.values(appData.samples || {}).forEach(s => {
        const ped = String(s.pedido || '').trim() || 'Sem Pedido';
        addSampleToOrder(ped, s);
      });
    } else if (tipo === 'peciolo') {
      Object.entries(appData.orders || {}).forEach(([orderKey, ids]) => {
        (Array.isArray(ids) ? ids : []).forEach(id => addSampleToOrder(orderKey, appData.samples[id]));
      });
    } else {
      // solo, foliar, bioas, bromatologia (orders[pedidoId] = [sampleObj, ...])
      Object.entries(appData.orders || {}).forEach(([orderKey, samples]) => {
        (Array.isArray(samples) ? samples : []).forEach(s => addSampleToOrder(orderKey, s));
      });
    }

    Object.values(stats).forEach(st => {
      st.tooltip = st.reasons.join(' • ');
    });
    SoloHub.decorateReleasedOrdersInSidebar(stats);
  }

  // ==========================================================================
  // CRUZAMENTO AUTOMÁTICO PÓS-IMPORTAÇÃO (SHEETS / EXCEL)
  // ==========================================================================
  function injectMissingBotHeadersIntoDados(tipo, rowsDados, rowsTeores) {
    let dados = Array.isArray(rowsDados) ? rowsDados.slice() : [];
    if (!Array.isArray(rowsTeores) || rowsTeores.length < 2 || Object.keys(supabaseMetaCache).length === 0) {
      return dados;
    }

    const todayBr = new Date().toLocaleDateString('pt-BR');
    if (dados.length < 1) {
      if (tipo === 'solo') {
        dados = [['Nº LABOR', 'INTERESSADO', 'PROPRIEDADE', 'MUNICÍPIO', 'ESTADO', 'REMETENTE', 'TALHÃO', 'CULTURA', 'DT. ENTRADA', 'DT. COLETA', 'DT. EMISSÃO', 'PEDIDO', 'PROFUNDIDADE']];
      } else if (tipo === 'foliar') {
        dados = [['Nº LABOR', 'INTERESSADO', 'PROPRIEDADE', 'MUNICÍPIO', 'ESTADO', 'REMETENTE', 'TALHÃO', 'CULTURA', 'PRODUTIVIDADE', 'VARIEDADE', 'DT. ENTRADA', 'DT. COLETA', 'DT. EMISSÃO', 'PEDIDO']];
      } else if (tipo === 'peciolo') {
        dados = [['Nº LABOR', 'PEDIDO', 'INTERESSADO', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE', 'AMOSTRA', 'CULTURA', 'VARIEDADE', 'ESTÁDIO', 'PLANTIO', 'ENTRADA', 'EMERGÊNCIA', 'EMISSÃO', 'OBSERVACAO']];
      }
    }

    const existingLabs = new Set(dados.slice(1).map(r => normLabKey(r && r[0])).filter(Boolean));
    rowsTeores.slice(1).forEach(rt => {
      const rawLab = rt && rt[0] !== undefined ? String(rt[0]).trim() : '';
      const k = normLabKey(rawLab);
      if (!k || existingLabs.has(k)) return;
      const meta = lookupMeta(rawLab);
      if (!meta) return;

      if (tipo === 'solo') {
        dados.push([rawLab, meta.cliente, meta.propriedade, meta.municipio, meta.estado, meta.remetente, meta.talhao, meta.cultura || 'SOJA', meta.dtEntrada, meta.dtColeta, todayBr, meta.pedido, meta.estadio || '0-20 cm']);
      } else if (tipo === 'foliar') {
        dados.push([rawLab, meta.cliente, meta.propriedade, meta.municipio, meta.estado, meta.remetente, meta.talhao, meta.cultura || 'SOJA', meta.produtividade || '', meta.variedade || '***', meta.dtEntrada, meta.dtColeta, todayBr, meta.pedido]);
      } else if (tipo === 'peciolo') {
        dados.push([rawLab, meta.pedido, meta.cliente, meta.propriedade, meta.municipio, meta.estado, meta.remetente, meta.talhao || 'NORMAL', meta.cultura || 'Soja', meta.variedade || '***', meta.estadio || 'R3', '***', meta.dtEntrada, '***', todayBr, meta.obsCampo || '']);
      }
      existingLabs.add(k);
    });
    return dados;
  }

  function crossMatchLoadedRecordsWithCache() {
    if (isCrossMatching || typeof appData === 'undefined') return 0;
    const hasMeta = Object.keys(supabaseMetaCache).length > 0;
    if (!hasMeta) return 0;

    isCrossMatching = true;
    let crossed = 0;
    try {
      const tipo = currentTipo;
      const chk = document.getElementById('chk-prioritize-erp');
      const overwrite = chk ? chk.checked : true;

      if (tipo === 'adubo') {
        Object.values(appData.orders || {}).forEach(ord => {
          const meta = lookupMeta(ord.laborId);
          if (meta) {
            applyErpMetadataToRecord(tipo, ord, meta, overwrite);
            crossed++;
          }
        });
      } else if (tipo === 'sugestao') {
        Object.values(appData.orders || {}).forEach(ord => {
          const list = supabasePedidoCache[normPedidoKey(ord.pedidoId)];
          if (list && list.length) {
            list.forEach(meta => applyErpMetadataToRecord(tipo, ord, meta, overwrite));
            crossed++;
          }
        });
      } else {
        Object.values(appData.samples || {}).forEach(s => {
          const meta = lookupMeta(s.laborId || s.id);
          if (meta) {
            applyErpMetadataToRecord(tipo, s, meta, overwrite);
            crossed++;
          }
        });
        if (crossed > 0) rebuildOrdersStructure(tipo);
      }

      if (crossed > 0) {
        setDbStatus(`${crossed} cruzadas com ERP/Bot`, 'emerald');
      }
    } finally {
      isCrossMatching = false;
    }
    return crossed;
  }

  async function preloadGlobalErpCache(tipoLaudo) {
    const rows = await SoloHub.fetchAmostras({ limit: 1000 });
    let ownCount = 0;
    rows.forEach(r => {
      const meta = mapDbRowToCommonMeta(r);
      cacheMeta(meta);
      if (r.tipo_laudo === tipoLaudo) ownCount++;
    });

    // Crucial: se auto-sync do Google Sheets já terminou antes do Supabase, aplica os cabeçalhos do Bot agora!
    const crossed = crossMatchLoadedRecordsWithCache();
    if (crossed > 0) {
      refreshUI(tipoLaudo);
    } else {
      decorateReleasedOrders(tipoLaudo);
      if (rows.length) {
        setDbStatus(`${ownCount || rows.length} amostras no banco`, 'emerald');
      }
    }
    return rows.length;
  }

  function installHooks(tipo) {
    // Decora sempre os pedidos liberados após renderOrdersList em TODOS os modelos
    if (typeof global.renderOrdersList === 'function') {
      const origRenderList = global.renderOrdersList;
      global.renderOrdersList = function (...args) {
        if (tipo === 'bromatologia') {
          crossMatchLoadedRecordsWithCache();
        }
        const res = origRenderList.apply(this, args);
        decorateReleasedOrders(tipo);
        return res;
      };
    }

    const hookCandidates = {
      solo: ['processSpreadsheetData'],
      foliar: ['processSpreadsheetData'],
      bioas: ['mergeSampleData'],
      peciolo: ['processSpreadsheetData'],
      graos: ['applyImportedSamples'],
      adubo: ['processSpreadsheetData'],
      bromatologia: [],
      sugestao: ['processSpreadsheetData']
    };

    const fns = hookCandidates[tipo] || [];
    fns.forEach(fnName => {
      if (typeof global[fnName] !== 'function') return;
      const orig = global[fnName];
      global[fnName] = function (...args) {
        let callArgs = args;
        // Injeta cabeçalhos do Bot/Supabase para Nº LABs presentes em VAL. TEORES mas ausentes em DADOS DO PEDIDO
        if (fnName === 'processSpreadsheetData') {
          if ((tipo === 'solo' || tipo === 'foliar') && args.length >= 3) {
            callArgs = args.slice();
            callArgs[1] = injectMissingBotHeadersIntoDados(tipo, args[1], args[2]);
          } else if (tipo === 'peciolo' && args.length >= 2) {
            callArgs = args.slice();
            callArgs[0] = injectMissingBotHeadersIntoDados(tipo, args[0], args[1]);
          }
        }
        const res = orig.apply(this, callArgs);
        const crossed = crossMatchLoadedRecordsWithCache();
        if (crossed > 0) {
          refreshUI(tipo);
        } else {
          decorateReleasedOrders(tipo);
        }
        return res;
      };
    });

    // Compartilha URL do Google Sheets pela equipe no Supabase
    if (typeof global.syncWithGoogleSheets === 'function') {
      const origSync = global.syncWithGoogleSheets;
      global.syncWithGoogleSheets = function (...args) {
        const input = document.getElementById('script-url-input');
        const url = input ? input.value.trim() : '';
        if (url && activeSession && SoloHub.getEffectiveConfig().isConfigured) {
          SoloHub.saveSharedSheetsUrl(tipo, url).catch(() => {});
        }
        return origSync.apply(this, args);
      };
    }
  }

  // ==========================================================================
  // INICIALIZAÇÃO
  // ==========================================================================
  function init(tipoLaudo) {
    currentTipo = tipoLaudo;

    const boot = async () => {
      installHooks(tipoLaudo);

      const auth = await SoloHub.requireAuthOrRedirect('index.html');
      if (auth.redirected) return;

      if (!auth.configured) {
        setDbStatus('Modo Local (sem banco)', 'amber');
        return;
      }

      activeSession = auth.session;
      const email = activeSession && activeSession.user ? activeSession.user.email : 'Logado';
      setDbStatus(`Online • ${email.split('@')[0]}`, 'emerald');

      // Monta botão rápido de ativação do Bot ERP (atualiza apenas o banco, sem alterar o laudo)
      if (typeof SoloHub.mountQuickBotTrigger === 'function') {
        SoloHub.mountQuickBotTrigger({
          tipoLaudo,
          onCompleted: async () => {
            try { await preloadGlobalErpCache(tipoLaudo); } catch (_) {}
          }
        });
      }

      // Carrega URL compartilhada do Google Sheets se o módulo tiver #script-url-input
      try {
        const input = document.getElementById('script-url-input');
        if (input) {
          const sharedUrl = await SoloHub.getSharedSheetsUrl(tipoLaudo);
          if (sharedUrl) input.value = sharedUrl;
        }
      } catch (_) {}

      const params = new URLSearchParams(window.location.search);
      const laudoId = params.get('laudo_id');
      const labParam = params.get('lab');

      if (laudoId) {
        await openArchivedLaudoById(laudoId);
      } else if (labParam) {
        await preloadGlobalErpCache(tipoLaudo).catch(() => {});
        await loadFromDb({ selectLab: labParam, silent: true });
      } else {
        try {
          await preloadGlobalErpCache(tipoLaudo);
        } catch (_) {}
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  global.LaudoSupabase = {
    init,
    loadFromDb,
    archiveCurrent,
    openArchivedPdf,
    _internal: {
      normLabKey,
      mapDbRowToCommonMeta,
      createEmptyRecordForType,
      applyErpMetadataToRecord
    }
  };
})(window);
