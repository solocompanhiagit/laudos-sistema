/**
 * ============================================================================
 * CONECTOR SUPABASE — PILOTO LAUDO FOLIAR DRIS & CND
 * ============================================================================
 * Mantém 100% dos cálculos DRIS/CND e do layout A4 intactos dentro de
 * foliar_dris.html, adicionando:
 *  1. Proteção por login (Supabase Auth) quando configurado
 *  2. Carregamento e cruzamento de amostras do ERP (Supabase) com Google Sheets
 *  3. Sincronização da URL do Google Sheets entre a equipe do laboratório
 *  4. Emissão e arquivamento imutável (Snapshot JSON + PDF no Storage + SHA-256)
 *  5. Visualização de laudos já arquivados (?laudo_id=UUID)
 */
(function () {
  'use strict';

  const TIPO_LAUDO = 'foliar_dris';
  const supabaseMetaCache = {}; // numero_lab -> row de vw_amostras_completas
  let activeSession = null;
  let archivedViewMeta = null;

  function setDbStatus(text, tone = 'slate') {
    const el = document.getElementById('supabase-sync-status');
    if (!el) return;
    const colors = {
      emerald: 'text-emerald-400',
      amber: 'text-amber-300',
      rose: 'text-rose-400',
      slate: 'text-slate-400'
    };
    el.className = 'text-[9.5px] font-semibold ' + (colors[tone] || colors.slate);
    el.textContent = text;
  }

  function normLabKey(val) {
    return (typeof SoloHub !== 'undefined' && SoloHub.normLabKey)
      ? SoloHub.normLabKey(val)
      : String(val || '').trim().replace(/\.0+$/, '').replace(/^\d{4}\//, '').trim();
  }

  function cacheMeta(meta, rawLab) {
    if (!meta) return;
    if (meta.laborId) supabaseMetaCache[meta.laborId] = meta;
    const raw = String(rawLab || '').trim();
    if (raw) supabaseMetaCache[raw] = meta;
  }

  function lookupMeta(labId) {
    if (!labId) return null;
    const raw = String(labId).trim();
    return supabaseMetaCache[normLabKey(raw)] || supabaseMetaCache[raw] || null;
  }

  function mapDbRowToSampleMeta(row) {
    const extras = row.metadados_extras_json || {};
    const cleanLab = normLabKey(row.numero_lab);
    return {
      laborId: cleanLab || String(row.numero_lab).trim(),
      pedido: String(row.numero_pedido || 'SEM-PEDIDO').trim(),
      cliente: row.cliente_nome || '***',
      propriedade: row.propriedade_nome || '***',
      municipio: row.municipio || '***',
      estado: row.uf || '',
      remetente: row.consultor || '***',
      talhao: row.talhao || 'AM. 1',
      cultura: (row.cultura || 'SOJA').toUpperCase(),
      produtividade: extras.produtividade || '—',
      variedade: row.variedade || '—',
      estadioTecido: row.estadio_ou_profundidade || '',
      dtEntrada: SoloHub.isoToBrDate(row.data_entrada),
      dtColeta: SoloHub.isoToBrDate(row.data_coleta),
      obsTecnica: extras.obs_campo || '',
      _supabaseAmostraId: row.amostra_id,
      _supabaseStatus: row.amostra_status,
      _ultimaVersaoLaudo: row.ultima_versao_laudo || 0,
      _statusPortal: extras.status_portal || '',
      _situacaoPortal: extras.situacao_portal || ''
    };
  }

  function applyErpMetadataToSample(sample, meta, overwriteNonEmpty = true) {
    if (!sample || !meta) return;
    const setField = (key, val) => {
      if (!val || val === '***' || val === '—') return;
      if (overwriteNonEmpty || !sample[key] || sample[key] === '***' || sample[key] === '—') {
        sample[key] = val;
      }
    };
    setField('pedido', meta.pedido);
    setField('cliente', meta.cliente);
    setField('propriedade', meta.propriedade);
    setField('municipio', meta.municipio);
    setField('estado', meta.estado);
    setField('remetente', meta.remetente);
    setField('talhao', meta.talhao);
    setField('cultura', meta.cultura);
    setField('variedade', meta.variedade);
    setField('estadioTecido', meta.estadioTecido);
    setField('produtividade', meta.produtividade);
    setField('dtEntrada', meta.dtEntrada);
    setField('dtColeta', meta.dtColeta);
    sample._supabaseAmostraId = meta._supabaseAmostraId;
    sample._supabaseStatus = meta._supabaseStatus;
    sample._ultimaVersaoLaudo = meta._ultimaVersaoLaudo;
    sample._statusPortal = meta._statusPortal || sample._statusPortal || '';
    sample._situacaoPortal = meta._situacaoPortal || sample._situacaoPortal || '';
  }

  function decorateReleasedOrders() {
    if (typeof SoloHub.decorateReleasedOrdersInSidebar !== 'function') return;
    const stats = {};
    Object.entries(appData.orders || {}).forEach(([orderId, ids]) => {
      const list = Array.isArray(ids) ? ids : [];
      let releasedCount = 0;
      const reasons = [];
      list.forEach(id => {
        const s = appData.samples[id];
        const chk = SoloHub.isSampleReleased(s);
        if (chk.released) {
          releasedCount++;
          if (chk.reason && !reasons.includes(chk.reason)) reasons.push(chk.reason);
        }
      });
      stats[orderId] = { totalCount: list.length, releasedCount, tooltip: reasons.join(' • ') };
    });
    SoloHub.decorateReleasedOrdersInSidebar(stats);
  }

  function crossMatchLoadedSamples({ rerender = true } = {}) {
    let crossed = 0;
    const prioritizeErp = document.getElementById('chk-prioritize-erp');
    const overwrite = prioritizeErp ? prioritizeErp.checked : true;
    Object.values(appData.samples || {}).forEach(s => {
      const meta = lookupMeta(s.laborId);
      if (meta) {
        applyErpMetadataToSample(s, meta, overwrite);
        crossed++;
      }
    });
    if (crossed > 0 && rerender) {
      rebuildOrdersIndexFromSamples();
      renderOrdersList();
      renderActiveSample();
      updateSelectedSummary();
      setDbStatus(`${crossed} cruzadas com ERP/Bot`, 'emerald');
    } else if (rerender) {
      decorateReleasedOrders();
    }
    return crossed;
  }

  async function preloadErpCache() {
    const rows = await SoloHub.fetchAmostras({ limit: 1000 });
    let ownCount = 0;
    rows.forEach(r => {
      const meta = mapDbRowToSampleMeta(r);
      cacheMeta(meta, r.numero_lab);
      if (r.tipo_laudo === TIPO_LAUDO || r.tipo_laudo === 'foliar') ownCount++;
    });
    const crossed = crossMatchLoadedSamples({ rerender: true });
    if (!crossed && rows.length) {
      setDbStatus(`${ownCount || rows.length} amostras no banco`, 'emerald');
    }
    return rows.length;
  }

  function rebuildOrdersIndexFromSamples() {
    const orders = {};
    Object.values(appData.samples).forEach(s => {
      const ped = s.pedido || 'SEM-PEDIDO';
      if (!orders[ped]) orders[ped] = [];
      orders[ped].push(s.laborId);
    });
    appData.orders = orders;
  }

  async function loadSamplesFromSupabase({ selectLab = null, silent = false } = {}) {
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
      const rows = await SoloHub.fetchAmostras({ tipoLaudo: TIPO_LAUDO, limit: 300 });
      if (!rows.length) {
        setDbStatus('0 amostras no banco', 'slate');
        if (!silent) {
          alert('Nenhuma amostra do tipo "foliar_dris" encontrada no banco ainda.\nImporte uma planilha do ERP pelo Hub primeiro.');
        }
        return 0;
      }

      // Verifica se os samples atuais são apenas os 3 exemplos iniciais de demonstração
      const currentIds = Object.keys(appData.samples);
      const isOnlyInitialDemo =
        currentIds.length === 3 &&
        currentIds.every(id => ['13532', '13537', '13533'].includes(id));

      if (isOnlyInitialDemo) {
        appData.samples = {};
        appData.selectedSamples = {};
      }

      const todayBr = new Date().toLocaleDateString('pt-BR');
      let mergedCount = 0;
      let addedCount = 0;

      rows.forEach(row => {
        const meta = mapDbRowToSampleMeta(row);
        cacheMeta(meta, row.numero_lab);

        const existingKey = Object.keys(appData.samples).find(k => normLabKey(k) === meta.laborId);
        if (existingKey) {
          // Cruza preservando teores/DRIS/CND já vindos do Sheets ou Excel!
          applyErpMetadataToSample(appData.samples[existingKey], meta, true);
          mergedCount++;
        } else {
          appData.samples[meta.laborId] = {
            laborId: meta.laborId,
            pedido: meta.pedido,
            cliente: meta.cliente,
            propriedade: meta.propriedade,
            municipio: meta.municipio,
            estado: meta.estado,
            remetente: meta.remetente,
            talhao: meta.talhao,
            cultura: meta.cultura,
            produtividade: meta.produtividade,
            variedade: meta.variedade,
            estadioTecido: meta.estadioTecido,
            refCompativel: true,
            dtEntrada: meta.dtEntrada,
            dtColeta: meta.dtColeta,
            dtEmissao: todayBr,
            sinteseCustom: '',
            obsTecnica: meta.obsTecnica,
            teores: {},
            dris: null,
            ibnOverride: null,
            ibnmOverride: null,
            cnd: null,
            ibnCndOverride: null,
            ibnmCndOverride: null,
            drisEstimated: false,
            cndAvailable: false,
            _supabaseAmostraId: meta._supabaseAmostraId,
            _supabaseStatus: meta._supabaseStatus,
            _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
            _statusPortal: meta._statusPortal || '',
            _situacaoPortal: meta._situacaoPortal || ''
          };
          appData.selectedSamples[meta.laborId] = false;
          addedCount++;
        }
      });

      rebuildOrdersIndexFromSamples();

      const targetId =
        (selectLab && appData.samples[selectLab])
          ? selectLab
          : (appData.samples[appData.activeSampleId] ? appData.activeSampleId : Object.keys(appData.samples)[0]);

      if (targetId) {
        appData.activeSampleId = targetId;
        appData.activeOrderId = appData.samples[targetId].pedido;
      }

      renderOrdersList();
      renderActiveSample();
      updateSelectedSummary();

      setDbStatus(`${rows.length} no banco (${mergedCount} cruzadas)`, 'emerald');
      return rows.length;
    } catch (err) {
      console.error('Erro ao carregar amostras do Supabase:', err);
      setDbStatus('Erro na consulta', 'rose');
      if (!silent) alert('Erro ao carregar do Supabase: ' + err.message);
      return 0;
    } finally {
      if (icon) icon.classList.remove('fa-spin');
    }
  }

  // Gera Blob PDF de 1 amostra usando exatamente a mesma regra A4 de foliar_dris.html
  async function generateSingleSamplePDFBlob(sample) {
    if (typeof html2pdf === 'undefined') {
      throw new Error('Biblioteca html2pdf não carregada.');
    }

    const tempDiv = document.createElement('div');
    tempDiv.style.position = 'fixed';
    tempDiv.style.left = '0';
    tempDiv.style.top = '0';
    tempDiv.style.width = '210mm';
    tempDiv.style.margin = '0';
    tempDiv.style.padding = '0';
    tempDiv.style.background = '#ffffff';
    tempDiv.style.zIndex = '-9999';
    tempDiv.style.pointerEvents = 'none';
    document.body.appendChild(tempDiv);

    const opt = {
      margin: 0,
      enableLinks: false,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        onclone: (clonedDoc) => {
          clonedDoc.querySelectorAll('.html2pdf__overlay, .html2pdf__container').forEach(el => {
            el.style.left = '0';
            el.style.top = '0';
            el.style.right = 'auto';
            el.style.margin = '0';
            el.style.width = '210mm';
          });
        }
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: [] }
    };

    try {
      tempDiv.innerHTML = renderReportHTML(sample);
      const pages = Array.from(tempDiv.querySelectorAll('.a4-container'));
      let pdf = null;

      for (let i = 0; i < pages.length; i++) {
        const pageEl = pages[i];
        pageEl.classList.remove('mx-auto');
        pageEl.style.width = '210mm';
        pageEl.style.height = '296.5mm';
        pageEl.style.minHeight = '296.5mm';
        pageEl.style.maxHeight = '296.5mm';
        pageEl.style.margin = '0';
        pageEl.style.boxShadow = 'none';
        pageEl.style.pageBreakAfter = 'auto';
        pageEl.style.breakAfter = 'auto';

        const pageOpt = {
          ...opt,
          html2canvas: {
            ...opt.html2canvas,
            width: pageEl.offsetWidth,
            height: pageEl.offsetHeight
          }
        };

        const worker = html2pdf().set(pageOpt).from(pageEl);
        const canvas = await worker.toCanvas().get('canvas');
        const imgData = canvas.toDataURL('image/jpeg', 0.98);

        if (!pdf) {
          pdf = await html2pdf().set(pageOpt).from(document.createElement('div')).toPdf().get('pdf');
          while (pdf.internal.getNumberOfPages() > 1) {
            pdf.deletePage(pdf.internal.getNumberOfPages());
          }
          pdf.setPage(1);
        } else {
          pdf.addPage('a4', 'portrait');
        }
        pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }

      if (!pdf) throw new Error('Nenhuma página A4 gerada.');
      return pdf.output('blob');
    } finally {
      if (tempDiv.parentNode) document.body.removeChild(tempDiv);
    }
  }

  async function archiveCurrentDrisLaudo(btn) {
    const cfg = SoloHub.getEffectiveConfig();
    if (!cfg.isConfigured || !activeSession) {
      alert('Para emitir e arquivar no banco online, configure o Supabase e faça login pelo Hub (index.html).');
      return;
    }

    const sample = appData.samples[appData.activeSampleId];
    if (!sample) {
      alert('Nenhuma amostra selecionada.');
      return;
    }

    const confirma = confirm(
      `Emitir e arquivar oficialmente o Laudo Foliar DRIS & CND?\n\n` +
      `• Nº LAB: ${sample.laborId}\n` +
      `• Pedido: ${sample.pedido}\n` +
      `• Cliente: ${sample.cliente}\n` +
      `• Cultura: ${sample.cultura}\n\n` +
      `Será salvo o snapshot dos cálculos, o PDF imutável no Storage e o hash SHA-256.`
    );
    if (!confirma) return;

    const triggerBtn = btn || document.getElementById('btn-archive-supabase');
    const prevHtml = triggerBtn ? triggerBtn.innerHTML : null;
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Arquivando...</span>';
    }

    try {
      // 1. Congela análise completa (teores + DRIS + CND + síntese)
      const fullAnalysis = analyzeSampleFull(sample);
      const dadosSnapshot = {
        ...JSON.parse(JSON.stringify(sample)),
        signature: JSON.parse(JSON.stringify(appData.signature || {}))
      };

      // 2. Gera PDF imutável A4
      const pdfBlob = await generateSingleSamplePDFBlob(sample);

      // 3. Salva no Supabase (amostra + laudos_emitidos + Storage bucket privado)
      const row = await SoloHub.emitirEArquivarLaudo({
        amostraRecord: {
          numero_lab: sample.laborId,
          numero_pedido: sample.pedido || `PED-${sample.laborId}`,
          cliente_nome: sample.cliente || 'CLIENTE NÃO INFORMADO',
          propriedade_nome: sample.propriedade && sample.propriedade !== '***' ? sample.propriedade : null,
          municipio: sample.municipio && sample.municipio !== '***' ? sample.municipio : null,
          uf: sample.estado || null,
          consultor: sample.remetente && sample.remetente !== '***' ? sample.remetente : null,
          talhao: sample.talhao || 'AM. 1',
          cultura: sample.cultura || 'SOJA',
          variedade: sample.variedade && sample.variedade !== '—' ? sample.variedade : null,
          estadio_ou_profundidade: sample.estadioTecido || null,
          data_entrada: SoloHub.toIsoDate(sample.dtEntrada),
          data_coleta: SoloHub.toIsoDate(sample.dtColeta),
          origem_dados: 'emissao_foliar_dris',
          metadados_extras_json: {
            produtividade: sample.produtividade || null,
            obs_campo: sample.obsTecnica || null
          }
        },
        tipoLaudo: TIPO_LAUDO,
        dadosSnapshot,
        calculosSnapshot: {
          dris: fullAnalysis.dris,
          cnd: fullAnalysis.cnd,
          synthesis: fullAnalysis.synthesis
        },
        parecerTecnico: sample.sinteseCustom || (fullAnalysis.synthesis && fullAnalysis.synthesis.summaryText) || '',
        pdfBlob
      });

      sample._supabaseStatus = 'emitida';
      sample._ultimaVersaoLaudo = row.versao;
      decorateReleasedOrders();
      setDbStatus(`Arquivado v${row.versao} (#${sample.laborId})`, 'emerald');

      const abrirPdf = confirm(
        `Laudo arquivado com sucesso!\n\n` +
        `• Nº LAB: #${row.numero_lab} (Versão v${row.versao})\n` +
        `• Hash SHA-256: ${row.hash_sha256.slice(0, 24)}…\n` +
        `• Status da amostra atualizado para: EMITIDA\n\n` +
        `Deseja abrir o PDF original arquivado agora?`
      );
      if (abrirPdf && row.pdf_path) {
        const signedUrl = await SoloHub.getSignedPdfUrl(row.pdf_path, 600);
        if (signedUrl) window.open(signedUrl, '_blank', 'noopener');
      }
    } catch (err) {
      console.error('Erro ao arquivar laudo:', err);
      alert('Erro ao arquivar laudo no Supabase:\n' + (err.message || err));
    } finally {
      if (triggerBtn && prevHtml !== null) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = prevHtml;
      }
    }
  }

  async function openArchivedLaudoById(laudoId) {
    try {
      const row = await SoloHub.fetchLaudoById(laudoId);
      if (!row || !row.dados_snapshot_json) return;

      archivedViewMeta = row;
      const snap = row.dados_snapshot_json;
      if (snap.signature) {
        Object.assign(appData.signature, snap.signature);
      }

      const labId = String(snap.laborId || row.numero_lab);
      appData.samples = { [labId]: snap };
      appData.orders = { [snap.pedido || row.numero_pedido || 'ARQUIVADO']: [labId] };
      appData.selectedSamples = {};
      appData.activeSampleId = labId;
      appData.activeOrderId = snap.pedido || row.numero_pedido || 'ARQUIVADO';

      renderOrdersList();
      renderActiveSample();
      updateSelectedSummary();

      const banner = document.getElementById('archived-laudo-banner');
      if (banner) {
        const dt = row.emitido_em ? new Date(row.emitido_em).toLocaleString('pt-BR') : '—';
        document.getElementById('archived-banner-info').textContent =
          `Lab #${row.numero_lab} • Versão v${row.versao} • Emitido em ${dt} por ${row.emitido_por_email || 'equipe'} • SHA-256: ${(row.hash_sha256 || '').slice(0, 16)}…`;
        banner.classList.remove('hidden');
      }
    } catch (err) {
      alert('Não foi possível carregar o laudo arquivado: ' + err.message);
    }
  }

  async function openArchivedOriginalPdf() {
    if (!archivedViewMeta || !archivedViewMeta.pdf_path) {
      alert('Este registro não possui PDF anexado no Storage.');
      return;
    }
    try {
      const url = await SoloHub.getSignedPdfUrl(archivedViewMeta.pdf_path, 600);
      if (url) window.open(url, '_blank', 'noopener');
    } catch (err) {
      alert('Erro ao gerar link do PDF arquivado: ' + err.message);
    }
  }

  // ==========================================================================
  // HOOKS NÃO-INVASIVOS EM processSpreadsheetData E syncWithGoogleSheets
  // ==========================================================================
  function installNonInvasiveHooks() {
    if (typeof window.renderOrdersList === 'function') {
      const origRenderList = window.renderOrdersList;
      window.renderOrdersList = function (...args) {
        const res = origRenderList.apply(this, args);
        decorateReleasedOrders();
        return res;
      };
    }

    if (typeof window.processSpreadsheetData === 'function') {
      const origProcess = window.processSpreadsheetData;
      window.processSpreadsheetData = function (rowsDados, rowsTeores, ...rest) {
        let dados = Array.isArray(rowsDados) ? rowsDados.slice() : [];
        if (Array.isArray(rowsTeores) && rowsTeores.length >= 2 && Object.keys(supabaseMetaCache).length > 0) {
          if (dados.length < 1) {
            dados = [['Nº LABOR', 'INTERESSADO', 'PROPRIEDADE', 'MUNICÍPIO', 'ESTADO', 'REMETENTE', 'TALHÃO', 'CULTURA', 'PRODUTIVIDADE', 'VARIEDADE', 'DT. ENTRADA', 'DT. COLETA', 'DT. EMISSÃO', 'PEDIDO', 'ESTÁDIO / TECIDO']];
          }
          const existingLabs = new Set(dados.slice(1).map(r => normLabKey(r && r[0])).filter(Boolean));
          const todayBr = new Date().toLocaleDateString('pt-BR');
          rowsTeores.slice(1).forEach(rt => {
            const rawLab = rt && rt[0] !== undefined ? String(rt[0]).trim() : '';
            const k = normLabKey(rawLab);
            if (!k || existingLabs.has(k)) return;
            const meta = lookupMeta(rawLab);
            if (meta) {
              dados.push([
                rawLab, meta.cliente, meta.propriedade, meta.municipio, meta.estado,
                meta.remetente, meta.talhao, meta.cultura, meta.produtividade, meta.variedade,
                meta.dtEntrada, meta.dtColeta, todayBr, meta.pedido, meta.estadioTecido
              ]);
              existingLabs.add(k);
            }
          });
        }
        const res = origProcess.apply(this, [dados, rowsTeores, ...rest]);
        crossMatchLoadedSamples({ rerender: true });
        return res;
      };
    }

    if (typeof window.syncWithGoogleSheets === 'function') {
      const origSync = window.syncWithGoogleSheets;
      window.syncWithGoogleSheets = function (...args) {
        const urlInput = document.getElementById('script-url-input');
        const url = urlInput ? urlInput.value.trim() : '';
        if (url && activeSession && SoloHub.getEffectiveConfig().isConfigured) {
          SoloHub.saveSharedSheetsUrl(TIPO_LAUDO, url).catch(() => {});
        }
        return origSync.apply(this, args);
      };
    }
  }

  // Exposição global dos handlers dos botões injetados no HTML
  window.DrisSupabase = {
    loadSamplesFromSupabase,
    archiveCurrentDrisLaudo,
    openArchivedOriginalPdf
  };

  // Inicialização integrada
  document.addEventListener('DOMContentLoaded', async () => {
    installNonInvasiveHooks();

    const auth = await SoloHub.requireAuthOrRedirect('index.html');
    if (auth.redirected) return;

    if (!auth.configured) {
      setDbStatus('Modo Local (sem banco)', 'amber');
      return;
    }

    activeSession = auth.session;
    const email = activeSession && activeSession.user ? activeSession.user.email : 'Logado';
    setDbStatus(`Online • ${email.split('@')[0]}`, 'emerald');

    if (typeof SoloHub.mountQuickBotTrigger === 'function') {
      SoloHub.mountQuickBotTrigger({
        tipoLaudo: TIPO_LAUDO,
        onCompleted: async () => {
          try { await preloadErpCache(); } catch (_) {}
        }
      });
    }

    // Carrega URL compartilhada do Google Sheets se o input local estiver vazio
    try {
      const sharedUrl = await SoloHub.getSharedSheetsUrl(TIPO_LAUDO);
      const input = document.getElementById('script-url-input');
      if (sharedUrl && input && !input.value.trim()) {
        input.value = sharedUrl;
      }
    } catch (_) {}

    // Verifica parâmetros da URL vindos do Hub (?laudo_id=... ou ?lab=...)
    const params = new URLSearchParams(window.location.search);
    const laudoId = params.get('laudo_id');
    const labParam = params.get('lab');

    if (laudoId) {
      await openArchivedLaudoById(laudoId);
    } else if (labParam) {
      await preloadErpCache().catch(() => {});
      await loadSamplesFromSupabase({ selectLab: labParam, silent: true });
    } else {
      try {
        await preloadErpCache();
      } catch (_) {}
    }
  });
})();
