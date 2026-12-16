/**
 * ============================================================================
 * SOLO & COMPANHIA — EXPORTAÇÃO EXCEL (.XLSX) DE RESULTADOS POR PEDIDO/LOTE
 * ============================================================================
 * Módulo unificado padronizado em todos os modelos:
 *  - Exporta as amostras/pedidos marcados nas caixinhas (ou o ativo se nenhum marcado)
 *  - Gera uma planilha limpa com aba única: "AMOSTRAS CONSOLIDADAS"
 *  - Ajusta larguras automáticas de coluna e nomeia o arquivo pelo pedido ou lote
 * ============================================================================
 */
(function (global) {
  'use strict';

  function cleanVal(v) {
    if (v === undefined || v === null) return 'NS';
    if (typeof v === 'number') return isNaN(v) ? 'NS' : v;
    const s = String(v).trim();
    if (!s || s === '***' || s.toUpperCase() === 'NS' || s === '—' || s === '-') return 'NS';
    return v;
  }

  function cleanText(v) {
    if (v === undefined || v === null) return '';
    const s = String(v).trim();
    if (!s || s === '***' || s === '—') return '';
    return s;
  }

  function safeSlug(v) {
    return String(v || 'pedido')
      .trim()
      .replace(/[\/\\?%*:|"<>\s]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'pedido';
  }

  function calcColWidths(rows) {
    const widths = [];
    rows.forEach(r => {
      (r || []).forEach((val, idx) => {
        const len = val !== null && val !== undefined ? String(val).length : 0;
        widths[idx] = Math.max(widths[idx] || 10, Math.min(len + 3, 48));
      });
    });
    return widths.map(w => ({ wch: w }));
  }

  function saveSingleSheet(rows, filename) {
    const wb = global.XLSX.utils.book_new();
    const ws = global.XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = calcColWidths(rows);
    global.XLSX.utils.book_append_sheet(wb, ws, 'AMOSTRAS CONSOLIDADAS');
    global.XLSX.writeFile(wb, filename);
  }

  function buildFilename(tipoSlug, items, getOrderId) {
    const uniqueOrders = [...new Set(items.map(getOrderId).filter(Boolean).map(String))];
    if (uniqueOrders.length === 1) {
      return `laudo_${tipoSlug}_pedido_${safeSlug(uniqueOrders[0])}.xlsx`;
    }
    return `laudos_${tipoSlug}_lote_${Math.max(1, uniqueOrders.length)}_pedidos_${items.length}_amostras.xlsx`;
  }

  function getSelectedSampleList(data) {
    const selectedIds = Object.keys(data.selectedSamples || {}).filter(id => data.selectedSamples[id] && data.samples[id]);
    if (selectedIds.length > 0) {
      return selectedIds.map(id => data.samples[id]);
    }
    if (data.activeOrderId && data.orders && data.orders[data.activeOrderId]) {
      const ordList = data.orders[data.activeOrderId];
      if (Array.isArray(ordList) && ordList.length > 0) {
        return ordList.map(item => (typeof item === 'string' ? data.samples[item] : item)).filter(Boolean);
      }
    }
    if (data.activeSampleId && data.samples && data.samples[data.activeSampleId]) {
      return [data.samples[data.activeSampleId]];
    }
    return [];
  }

  function getSelectedOrderList(data) {
    const selectedIds = Object.keys(data.selectedOrders || {}).filter(id => data.selectedOrders[id] && data.orders[id]);
    if (selectedIds.length > 0) {
      return selectedIds.map(id => data.orders[id]);
    }
    if (data.activeOrderId && data.orders && data.orders[data.activeOrderId]) {
      return [data.orders[data.activeOrderId]];
    }
    return [];
  }

  function numOrNull(v) {
    if (v === undefined || v === null || v === '' || v === 'NS' || v === '***') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return isNaN(n) ? null : n;
  }

  // ==========================================================================
  // 1. FOLIAR DRIS & CND
  // ==========================================================================
  function exportFoliarDris(data) {
    const samples = getSelectedSampleList(data);
    if (!samples.length) return alert('Selecione pelo menos uma amostra (ou carregue um pedido) para baixar o Excel.');

    const DRIS_NUTS = ['N', 'P', 'K', 'Ca', 'Mg', 'S', 'B', 'Cu', 'Fe', 'Mn', 'Zn'];

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE',
      'TALHÃO', 'CULTURA', 'VARIEDADE', 'ESTÁDIO / TECIDO', 'PRODUTIVIDADE',
      'DT. ENTRADA', 'DT. COLETA', 'DT. EMISSÃO',
      'N (g/kg)', 'P (g/kg)', 'K (g/kg)', 'Ca (g/kg)', 'Mg (g/kg)', 'S (g/kg)',
      'B (mg/kg)', 'Cu (mg/kg)', 'Fe (mg/kg)', 'Mn (mg/kg)', 'Zn (mg/kg)', 'Mo (mg/kg)',
      'Ni', 'Nitrato', 'Cl', 'Al', 'Co', 'Se', 'Si', 'Na', 'V', 'Cd', 'Pb', 'Cr', 'IN NATURA', 'SECO',
      'DRIS N', 'DRIS P', 'DRIS K', 'DRIS Ca', 'DRIS Mg', 'DRIS S', 'DRIS B', 'DRIS Cu', 'DRIS Fe', 'DRIS Mn', 'DRIS Zn',
      'IEN DRIS', 'IENm DRIS',
      'CND N', 'CND P', 'CND K', 'CND Ca', 'CND Mg', 'CND S', 'CND B', 'CND Cu', 'CND Fe', 'CND Mn', 'CND Zn',
      'IEN CND', 'IENm CND', 'ORDEM DE LIMITAÇÃO (DRIS)', 'OBS. / SÍNTESE'
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      const analysis = typeof global.analyzeSampleFull === 'function' ? global.analyzeSampleFull(s) : null;
      const drisMap = (analysis && analysis.dris && analysis.dris.indices) || s.dris || {};
      const cndMap = (analysis && analysis.cnd && analysis.cnd.indices) || s.cnd || {};
      const ibnDris = analysis && analysis.dris ? cleanVal(analysis.dris.ibn) : cleanVal(s.ibnOverride);
      const ibnmDris = analysis && analysis.dris ? cleanVal(analysis.dris.ibnm) : cleanVal(s.ibnmOverride);
      const ibnCnd = analysis && analysis.cnd && analysis.cnd.available ? cleanVal(analysis.cnd.ibn) : cleanVal(s.ibnCndOverride);
      const ibnmCnd = analysis && analysis.cnd && analysis.cnd.available ? cleanVal(analysis.cnd.ibnm) : cleanVal(s.ibnmCndOverride);

      let ordemLim = '';
      if (analysis && analysis.dris && Array.isArray(analysis.dris.orderedRows)) {
        ordemLim = analysis.dris.orderedRows.map(r => r.key).join(' < ');
      }
      const sintese = cleanText(s.sinteseCustom) || cleanText(s.obsTecnica);

      consRows.push([
        s.laborId || '', s.pedido || '', cleanText(s.cliente), cleanText(s.propriedade),
        cleanText(s.municipio), cleanText(s.estado), cleanText(s.remetente),
        cleanText(s.talhao), cleanText(s.cultura), cleanText(s.variedade),
        cleanText(s.estadioTecido), cleanText(s.produtividade),
        cleanText(s.dtEntrada), cleanText(s.dtColeta), cleanText(s.dtEmissao),
        cleanVal(t.N), cleanVal(t.P), cleanVal(t.K), cleanVal(t.Ca), cleanVal(t.Mg), cleanVal(t.S),
        cleanVal(t.B), cleanVal(t.Cu), cleanVal(t.Fe), cleanVal(t.Mn), cleanVal(t.Zn), cleanVal(t.Mo),
        cleanVal(t.Ni), cleanVal(t.Nitrato), cleanVal(t.Cl), cleanVal(t.Al), cleanVal(t.Co),
        cleanVal(t.Se), cleanVal(t.Si), cleanVal(t.Na), cleanVal(t.V), cleanVal(t.Cd),
        cleanVal(t.Pb), cleanVal(t.Cr), cleanVal(t.pesoInNatura), cleanVal(t.pesoSeco),
        ...DRIS_NUTS.map(k => cleanVal(drisMap[k])), ibnDris, ibnmDris,
        ...DRIS_NUTS.map(k => cleanVal(cndMap[k])), ibnCnd, ibnmCnd,
        ordemLim, sintese
      ]);
    });

    saveSingleSheet(consRows, buildFilename('foliar_dris', samples, s => s.pedido));
  }

  // ==========================================================================
  // 2. CORROSÃO DO SOLO
  // ==========================================================================
  function exportCorrosao(data) {
    const samples = getSelectedSampleList(data);
    if (!samples.length) return alert('Selecione pelo menos uma amostra (ou carregue um pedido) para baixar o Excel.');

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'CPF / CNPJ', 'MUNICÍPIO', 'UF',
      'REMETENTE / PROPRIEDADE', 'MATERIAL', 'IDENTIFICAÇÃO DA AMOSTRA',
      'DT. ENTRADA', 'DT. EMISSÃO',
      'pH 1:1', 'RISCO pH', 'C.E. (mS/cm)', 'RISCO C.E.', 'ACIDEZ TOTAL H+Al (meq/100g)', 'RISCO ACIDEZ',
      'POTENCIAL CORROSÃO GLOBAL (NSSH)',
      'POROSIDADE (%)', 'SULFATOS SO4 (mg/kg)', 'PERMEABILIDADE (cm/min)', 'UMIDADE (%)',
      'DENSIDADE', 'CARBONO ORGÂNICO (g/kg)', 'CTC (cmolc/dm³)', 'ALUMÍNIO Al (cmolc/dm³)',
      'AREIA TOTAL (%)', 'AREIA GROSSA (%)', 'AREIA FINA (%)', 'SILTE (%)', 'ARGILA (%)',
      'CLASSIFICAÇÃO TEXTURAL', 'DRENAGEM / AERAÇÃO', 'PARECER'
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      const tex = typeof global.calculateSoilTexture === 'function'
        ? global.calculateSoilTexture(t.argila, t.silte, t.areiaTotal, t.areiaGrossa, t.areiaFina)
        : null;
      const conc = typeof global.generateTechnicalConclusion === 'function'
        ? global.generateTechnicalConclusion(s)
        : null;

      const txtTex = cleanText(t.classificacaoTextural) || (tex && tex.hasData ? tex.classification : '');
      const txtDren = cleanText(t.aeracaoDrenagem) || (tex && tex.hasData ? tex.drainage : '');

      consRows.push([
        s.laborId || '', s.pedido || '', cleanText(s.cliente), cleanText(s.cpfCnpj),
        cleanText(s.municipio), cleanText(s.estado), cleanText(s.remetente),
        cleanText(s.material), cleanText(s.identificacao),
        cleanText(s.dtEntrada), cleanText(s.dtEmissao),
        cleanVal(t.ph), conc ? conc.phStatus : '',
        cleanVal(t.ce), conc ? conc.ceStatus : '',
        cleanVal(t.acidezTotal), conc ? conc.acStatus : '',
        conc ? conc.globalRisk : '',
        cleanVal(t.porosidade), cleanVal(t.sulfatos), cleanVal(t.permeabilidade),
        cleanVal(t.umidade), cleanVal(t.densidade), cleanVal(t.carbonoOrganico),
        cleanVal(t.ctc), cleanVal(t.aluminio),
        cleanVal(t.areiaTotal), cleanVal(t.areiaGrossa), cleanVal(t.areiaFina),
        cleanVal(t.silte), cleanVal(t.argila),
        txtTex, txtDren, cleanText(s.parecer)
      ]);
    });

    saveSingleSheet(consRows, buildFilename('corrosao', samples, s => s.pedido));
  }

  // ==========================================================================
  // 3. FERTILIDADE DO SOLO
  // ==========================================================================
  function exportSolo(data) {
    const samples = getSelectedSampleList(data);
    if (!samples.length) return alert('Selecione pelo menos uma amostra (ou carregue um pedido) para baixar o Excel.');

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE',
      'TALHÃO', 'PROFUNDIDADE', 'CULTURA', 'DT. COLETA', 'DT. ENTRADA', 'DT. EMISSÃO',
      'pH CaCl2', 'pH H2O', 'Ca (cmolc/dm³)', 'Mg (cmolc/dm³)', 'Ca+Mg', 'Al3+ (cmolc/dm³)', 'H+Al (cmolc/dm³)',
      'K (mg/dm³)', 'K (cmolc/dm³)', 'P Mehlich (mg/dm³)', 'P Resina (mg/dm³)', 'P Remanescente', 'P Relativo (%)',
      'S-SO4 (mg/dm³)', 'M.O. (%)', 'M.O. (g/kg)', 'C.O. (%)',
      'B (mg/dm³)', 'Cu (mg/dm³)', 'Fe (mg/dm³)', 'Mn (mg/dm³)', 'Zn (mg/dm³)', 'Na (mg/dm³)',
      'SB (cmolc/dm³)', 'CTC Efetiva (t)', 'CTC Potencial (T)', 'V (%)', 'm (%)',
      '% Ca na CTC', '% Mg na CTC', '% K na CTC', '% H+Al na CTC', '% Al na CTC',
      'Rel. Ca/Mg', 'Rel. Ca/K', 'Rel. Mg/K',
      'Argila (%)', 'Silte (%)', 'Areia (%)', 'TEXTURA', 'PARECER'
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      const ped = s.pedidoId || s.pedido || '';
      const parecer = cleanText(s.parecer) || cleanText(t.parecer);

      consRows.push([
        s.laborId || '', ped, cleanText(s.cliente), cleanText(s.propriedade),
        cleanText(s.municipio), cleanText(s.estado), cleanText(s.remetente),
        cleanText(s.talhao), cleanText(s.profundidade), cleanText(s.cultura),
        cleanText(s.dtColeta), cleanText(s.dtEntrada), cleanText(s.dtEmissao),
        cleanVal(t.ph_cacl2), cleanVal(t.ph_h2o), cleanVal(t.ca), cleanVal(t.mg), cleanVal(t.soma_ca_mg),
        cleanVal(t.al3), cleanVal(t.h_al), cleanVal(t.k_mg), cleanVal(t.k_cmolc),
        cleanVal(t.p_mehlich), cleanVal(t.p_resina), cleanVal(t.p_remanescente), cleanVal(t.p_relativo),
        cleanVal(t.s_so4), cleanVal(t.mo), cleanVal(t.mo_gkg), cleanVal(t.co),
        cleanVal(t.boro), cleanVal(t.cobre), cleanVal(t.ferro), cleanVal(t.manganese), cleanVal(t.zinco), cleanVal(t.na),
        cleanVal(t.sb), cleanVal(t.ctc_efetiva), cleanVal(t.valor_t), cleanVal(t.v_percent), cleanVal(t.m_percent),
        cleanVal(t.particip_ca), cleanVal(t.particip_mg), cleanVal(t.particip_k), cleanVal(t.particip_hal), cleanVal(t.particip_al),
        cleanVal(t.rel_ca_mg), cleanVal(t.rel_ca_k), cleanVal(t.rel_mg_k),
        cleanVal(t.argila), cleanVal(t.silte), cleanVal(t.areia), cleanText(t.textura), parecer
      ]);
    });

    saveSingleSheet(consRows, buildFilename('solo', samples, s => s.pedidoId || s.pedido));
  }

  // ==========================================================================
  // 4. FOLIAR (SEM DRIS)
  // ==========================================================================
  function exportFoliar(data) {
    const samples = getSelectedSampleList(data);
    if (!samples.length) return alert('Selecione pelo menos uma amostra (ou carregue um pedido) para baixar o Excel.');

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE',
      'TALHÃO', 'CULTURA', 'VARIEDADE', 'PRODUTIVIDADE', 'DT. ENTRADA', 'DT. COLETA', 'DT. EMISSÃO',
      'N (g/kg)', 'P (g/kg)', 'K (g/kg)', 'Ca (g/kg)', 'Mg (g/kg)', 'S (g/kg)',
      'B (mg/kg)', 'Cu (mg/kg)', 'Fe (mg/kg)', 'Mn (mg/kg)', 'Zn (mg/kg)', 'Mo (mg/kg)',
      'Ni', 'Nitrato', 'Cl', 'Al', 'Co', 'Se', 'Si', 'Na', 'V', 'Cd', 'Pb', 'Cr',
      'PESO IN NATURA', 'PESO SECO', 'PB (%)', 'UMIDADE (%)', 'MAT. SECA (%)', 'FIBRA (%)',
      'EXT. ETÉREO (%)', 'CINZAS (%)', 'Ca BROM.', 'P BROM.', 'NDT (%)', 'ENN (%)', 'FDN (%)', 'FDA (%)'
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      const ped = s.pedidoId || s.pedido || '';

      consRows.push([
        s.laborId || '', ped, cleanText(s.cliente), cleanText(s.propriedade),
        cleanText(s.municipio), cleanText(s.estado), cleanText(s.remetente),
        cleanText(s.talhao), cleanText(s.cultura), cleanText(s.variedade), cleanText(s.produtividade),
        cleanText(s.dtEntrada), cleanText(s.dtColeta), cleanText(s.dtEmissao),
        cleanVal(t.N), cleanVal(t.P), cleanVal(t.K), cleanVal(t.Ca), cleanVal(t.Mg), cleanVal(t.S),
        cleanVal(t.B), cleanVal(t.Cu), cleanVal(t.Fe), cleanVal(t.Mn), cleanVal(t.Zn), cleanVal(t.Mo),
        cleanVal(t.Ni), cleanVal(t.Nitrato), cleanVal(t.Cl), cleanVal(t.Al), cleanVal(t.Co),
        cleanVal(t.Se), cleanVal(t.Si), cleanVal(t.Na), cleanVal(t.V), cleanVal(t.Cd), cleanVal(t.Pb), cleanVal(t.Cr),
        cleanVal(t.natura), cleanVal(t.seco), cleanVal(t.proteina), cleanVal(t.umid), cleanVal(t.matSeca),
        cleanVal(t.fibra), cleanVal(t.extrato), cleanVal(t.cinzas), cleanVal(t.calcio), cleanVal(t.fosforo),
        cleanVal(t.ndt), cleanVal(t.enn), cleanVal(t.fdn), cleanVal(t.fda)
      ]);
    });

    saveSingleSheet(consRows, buildFilename('foliar', samples, s => s.pedidoId || s.pedido));
  }

  // ==========================================================================
  // 5. SEIVA DE PECÍOLO
  // ==========================================================================
  function exportPeciolo(data) {
    const samples = getSelectedSampleList(data);
    if (!samples.length) return alert('Selecione pelo menos uma amostra (ou carregue um pedido) para baixar o Excel.');

    const KEYS = ['pH', 'NO3', 'NH4', 'P', 'K', 'Ca', 'Mg', 'S', 'B', 'Cu', 'Fe', 'Mn', 'Zn', 'Mo', 'Si', 'Ni', 'Cl'];

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE',
      'AMOSTRA / TALHÃO', 'CULTURA', 'VARIEDADE', 'ESTÁDIO / FASE',
      'DT. PLANTIO', 'DT. EMERGÊNCIA', 'DT. ENTRADA', 'DT. EMISSÃO',
      ...KEYS, 'OBSERVAÇÃO TÉCNICA'
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      consRows.push([
        s.laborId || '', s.pedido || '', cleanText(s.cliente), cleanText(s.propriedade),
        cleanText(s.municipio), cleanText(s.estado), cleanText(s.remetente),
        cleanText(s.amostra), cleanText(s.cultura), cleanText(s.variedade), cleanText(s.estadio),
        cleanText(s.dtPlantio), cleanText(s.dtEmergencia), cleanText(s.dtEntrada), cleanText(s.dtEmissao),
        ...KEYS.map(k => cleanVal(t[k])), cleanText(s.obsTecnica)
      ]);
    });

    saveSingleSheet(consRows, buildFilename('peciolo', samples, s => s.pedido));
  }

  // ==========================================================================
  // 6. ANÁLISE DE GRÃOS
  // ==========================================================================
  function exportGraos(data) {
    const orderList = Array.isArray(data.sampleOrder) ? data.sampleOrder : Object.keys(data.samples || {});
    let selectedIds = orderList.filter(id => data.selectedSamples && data.selectedSamples[id] && data.samples[id]);
    if (!selectedIds.length && data.activeSampleId && data.samples[data.activeSampleId]) {
      selectedIds = [data.activeSampleId];
    }
    const samples = selectedIds.map(id => data.samples[id]).filter(Boolean);
    if (!samples.length) return alert('Selecione pelo menos uma amostra para baixar o Excel.');

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'REMETENTE',
      'IDENTIFICAÇÃO / CULTURA', 'TALHÃO', 'DT. ENTRADA', 'DT. EMISSÃO', 'PRODUTIVIDADE (sc/ha)',
      'N (g/kg)', 'P (g/kg)', 'K (g/kg)', 'Ca (g/kg)', 'Mg (g/kg)', 'S (g/kg)',
      'B (mg/kg)', 'Cu (mg/kg)', 'Fe (mg/kg)', 'Mn (mg/kg)', 'Zn (mg/kg)', 'Mo (mg/kg)', 'Co (mg/kg)',
      'PB (%)', 'EE (%)', 'Si', 'Na',
      'EXP. N (kg/ha)', 'EXP. P2O5 (kg/ha)', 'EXP. K2O (kg/ha)', 'EXP. Ca (kg/ha)', 'EXP. Mg (kg/ha)', 'EXP. S (kg/ha)'
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      const prodSc = numOrNull(s.produtividade);
      const tonHa = prodSc !== null ? (prodSc * 60) / 1000 : null;
      const exp = (valGkg, factor = 1) => {
        const n = numOrNull(valGkg);
        if (tonHa === null || n === null) return 'NS';
        return Math.round(n * tonHa * factor * 100) / 100;
      };

      consRows.push([
        s.laborId || s.id || '', s.pedido || '', cleanText(s.cliente), cleanText(s.propriedade),
        cleanText(s.municipio), cleanText(s.remetente), cleanText(s.identificacao), cleanText(s.talhao),
        cleanText(s.dtEntrada), cleanText(s.dtEmissao), prodSc !== null ? prodSc : '',
        cleanVal(t.N), cleanVal(t.P), cleanVal(t.K), cleanVal(t.Ca), cleanVal(t.Mg), cleanVal(t.S),
        cleanVal(t.B), cleanVal(t.Cu), cleanVal(t.Fe), cleanVal(t.Mn), cleanVal(t.Zn), cleanVal(t.Mo), cleanVal(t.Co),
        cleanVal(t.PB), cleanVal(t.EE), cleanVal(t.Si), cleanVal(t.Na),
        exp(t.N, 1), exp(t.P, 2.2914), exp(t.K, 1.2046), exp(t.Ca, 1), exp(t.Mg, 1), exp(t.S, 1)
      ]);
    });

    saveSingleSheet(consRows, buildFilename('graos', samples, s => s.pedido || s.laborId));
  }

  // ==========================================================================
  // 7. FERTILIZANTES / ADUBO
  // ==========================================================================
  function exportAdubo(data) {
    const orders = getSelectedOrderList(data);
    if (!orders.length) return alert('Selecione pelo menos um laudo de fertilizante para baixar o Excel.');

    const consRows = [[
      'Nº LABOR', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE',
      'MATERIAL / PRODUTO', 'LOTE', 'FAB. / COLETA', 'VALIDADE', 'REGISTRO', 'REGISTRO MAPA',
      'DT. ENTRADA', 'DT. EMISSÃO',
      'N (%)', 'P2O5 TOTAL (%)', 'P2O5 CNA (%)', 'P2O5 CÍTRICO (%)', 'P2O5 ÁGUA (%)',
      'K2O (%)', 'K2O ÁGUA (%)', 'K2O TOTAL (%)',
      'B TOTAL', 'Cu', 'Fe', 'Zn', 'Mn', 'Ca', 'S', 'Mg',
      'CARBONO ORG. (CO)', 'MAT. ORGÂNICA (MO)', 'UMIDADE', 'pH', 'CTC', 'RELAÇÃO C/N', 'Si', 'DENSIDADE',
      'ÁC. HÚMICO (AH)', 'EXT. HÚMICO TOTAL (EHT)', 'ÁC. FÚLVICO (AF)',
      'PENEIRA 4.8 mm', 'PENEIRA 2.0 mm', 'PENEIRA 1.0 mm'
    ]];

    orders.forEach(o => {
      const t = o.teores || {};
      const ex = o.extratos || {};
      const fis = o.fisica || {};
      consRows.push([
        o.laborId || '', cleanText(o.cliente), cleanText(o.propriedade), cleanText(o.municipio),
        cleanText(o.estado), cleanText(o.remetente), cleanText(o.material),
        cleanText(o.lote), cleanText(o.fabColeta), cleanText(o.validade),
        cleanText(o.registro), cleanText(o.registroMapa), cleanText(o.dtEntrada), cleanText(o.dtEmissao),
        cleanVal(t.N), cleanVal(t.P2O5_total), cleanVal(t.P2O5_cna), cleanVal(t.P2O5_citrico), cleanVal(t.P2O5_agua),
        cleanVal(t.K2O), cleanVal(t.K2O_agua), cleanVal(t.K2O_total),
        cleanVal(t.B_total), cleanVal(t.Cu), cleanVal(t.Fe), cleanVal(t.Zn), cleanVal(t.Mn),
        cleanVal(t.Ca), cleanVal(t.S), cleanVal(t.Mg),
        cleanVal(t.CO), cleanVal(t.MO), cleanVal(t.Um), cleanVal(t.pH), cleanVal(t.CTC),
        cleanVal(t.CN), cleanVal(t.Si), cleanVal(t.Densidade),
        cleanVal(ex.AH), cleanVal(ex.EHT), cleanVal(ex.AF),
        cleanVal(fis.peneira48), cleanVal(fis.peneira20), cleanVal(fis.peneira10)
      ]);
    });

    saveSingleSheet(consRows, buildFilename('fertilizantes', orders, o => o.laborId));
  }

  // ==========================================================================
  // 8. BROMATOLOGIA
  // ==========================================================================
  function exportBromatologia(data) {
    const samples = getSelectedSampleList(data);
    if (!samples.length) return alert('Selecione pelo menos uma amostra (ou carregue um pedido) para baixar o Excel.');

    const PARAMS = [
      ['PB', 'PB (%)'], ['UM', 'UMIDADE (%)'], ['MS', 'MAT. SECA (%)'], ['FB', 'FIBRA BRUTA (%)'],
      ['EE', 'EXT. ETÉREO (%)'], ['MM', 'MAT. MINERAL (%)'], ['Ca', 'Ca (%)'], ['P', 'P (%)'],
      ['NDT', 'NDT (%)'], ['ENN', 'ENN (%)'], ['FDN', 'FDN (%)'], ['FDA', 'FDA (%)'],
      ['solubilidade', 'SOLUBILIDADE'], ['NNP', 'NNP'], ['K', 'K'], ['Na', 'Na'],
      ['S', 'S'], ['Mg', 'Mg'], ['pH', 'pH'], ['B', 'B'], ['Cu', 'Cu'],
      ['Fe', 'Fe'], ['Mn', 'Mn'], ['Zn', 'Zn'], ['Co', 'Co']
    ];

    const consRows = [[
      'Nº LABOR', 'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'REMETENTE',
      'IDENTIFICAÇÃO / MATERIAL', 'DT. ENTRADA', 'DT. EMISSÃO',
      ...PARAMS.map(p => p[1])
    ]];

    samples.forEach(s => {
      const t = s.teores || {};
      const ped = s.pedidoId || s.pedido || '';
      consRows.push([
        s.laborId || '', ped, cleanText(s.cliente), cleanText(s.propriedade),
        cleanText(s.municipio), cleanText(s.estado), cleanText(s.remetente),
        cleanText(s.identificacao), cleanText(s.dtEntrada), cleanText(s.dtEmissao),
        ...PARAMS.map(p => cleanVal(t[p[0]]))
      ]);
    });

    saveSingleSheet(consRows, buildFilename('bromatologia', samples, s => s.pedidoId || s.pedido));
  }

  // ==========================================================================
  // 9. SUGESTÃO AGRÍCOLA (HORTALIÇAS)
  // ==========================================================================
  function exportSugestao(data) {
    const orders = getSelectedOrderList(data);
    if (!orders.length) return alert('Selecione pelo menos um pedido de sugestão agrícola para baixar o Excel.');

    const consRows = [[
      'PEDIDO', 'INTERESSADO / CLIENTE', 'PROPRIEDADE', 'MUNICÍPIO', 'UF', 'TALHÕES',
      'CULTURA', 'VARIEDADE', 'META PRODUTIVIDADE', 'DT. ANÁLISE', 'DT. EMISSÃO',
      'CALAGEM PRODUTO', 'CALAGEM DOSE', 'CALAGEM INSTRUÇÕES', 'CALAGEM DESCRIÇÃO',
      'PLANTIO (ADUBAÇÃO)', 'COBERTURA (ADUBAÇÃO)', 'FONTES COBERTURA', 'OBSERVAÇÕES'
    ]];

    orders.forEach(o => {
      const sug = o.sugestoes || {};
      const cal = sug.cal || {};
      const plantioTbl = (sug.plantio && Array.isArray(sug.plantio.table)) ? sug.plantio.table : [];
      const cobTbl = (sug.cobertura && Array.isArray(sug.cobertura.table)) ? sug.cobertura.table : [];
      const obsList = Array.isArray(sug.observacoes) ? sug.observacoes : [];

      const plantioResumo = plantioTbl.map(r => `${r.nutr}: ${r.dose} (${r.fonte || ''})`).join('; ');
      const cobResumo = cobTbl.map(r => `${r.nutr}: ${r.dose} (${r.parcel || ''})`).join('; ');

      consRows.push([
        o.pedidoId || '', cleanText(o.cliente), cleanText(o.propriedade), cleanText(o.municipio),
        cleanText(o.estado), Array.isArray(o.talhoes) ? o.talhoes.join(', ') : '',
        cleanText(o.cultura), cleanText(o.variedade), cleanText(sug.meta),
        cleanText(o['dtAnálise'] || o.dtAnalise), cleanText(o.dtEmissao),
        cleanText(cal.produto), cleanText(cal.dose), cleanText(cal.text), cleanText(cal.desc),
        plantioResumo, cobResumo, cleanText(sug.cobertura && sug.cobertura.sources),
        obsList.join(' | ')
      ]);
    });

    saveSingleSheet(consRows, buildFilename('sugestao_agricola', orders, o => o.pedidoId));
  }

  // ==========================================================================
  // DISPATCHER ÚNICO
  // ==========================================================================
  const EXPORTERS = {
    foliar_dris: exportFoliarDris,
    corrosao: exportCorrosao,
    solo: exportSolo,
    foliar: exportFoliar,
    peciolo: exportPeciolo,
    graos: exportGraos,
    adubo: exportAdubo,
    bromatologia: exportBromatologia,
    sugestao: exportSugestao
  };

  function exportReport(tipo, dataRef) {
    if (typeof global.XLSX === 'undefined') {
      alert('Biblioteca XLSX não carregada. Verifique se js/xlsx.full.min.js está disponível.');
      return;
    }
    const fn = EXPORTERS[tipo];
    if (!fn) {
      alert('Exportador Excel não encontrado para o modelo: ' + tipo);
      return;
    }
    try {
      const data = dataRef || (typeof appData !== 'undefined' ? appData : null);
      if (!data) {
        alert('Dados do laudo ainda não inicializados.');
        return;
      }
      fn(data);
    } catch (err) {
      console.error('Erro ao exportar Excel (' + tipo + '):', err);
      alert('Erro ao gerar planilha Excel: ' + (err && err.message ? err.message : err));
    }
  }

  global.SoloExcelExport = {
    export: exportReport
  };
})(window);
