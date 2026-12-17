/**
 * ============================================================================
 * CONECTOR SUPABASE — LAUDO DE CORROSÃO DO SOLO
 * ============================================================================
 * Mantém 100% dos cálculos físico-químicos, textura, parecer técnico e layout
 * A4 intactos dentro de corrosao.html, adicionando:
 *  1. Proteção por login (Supabase Auth) quando configurado
 *  2. Carregamento e cruzamento de amostras do ERP (Supabase) com Google Sheets
 *  3. Compartilhamento da URL do Google Sheets pela equipe (integracoes_sheets)
 *  4. Emissão e arquivamento imutável individual ou em lote (Snapshot + PDF + SHA-256)
 *  5. Visualização de laudos já arquivados (?laudo_id=UUID)
 */
(function () {
  'use strict';

  const TIPO_LAUDO = 'corrosao';
  const supabaseMetaCache = {}; // numero_lab -> meta mapeada
  let activeSession = null;
  let archivedViewMeta = null;

  const EMPTY_TEORES = {
    ph: 'NS',
    ce: 'NS',
    acidezTotal: 'NS',
    porosidade: 'NS',
    sulfatos: 'NS',
    permeabilidade: 'NS',
    umidade: 'NS',
    densidade: 'NS',
    carbonoOrganico: 'NS',
    ctc: 'NS',
    areiaTotal: 'NS',
    areiaGrossa: 'NS',
    areiaFina: 'NS',
    silte: 'NS',
    argila: 'NS',
    aluminio: 'NS',
    classificacaoTextural: 'Não Determinada',
    aeracaoDrenagem: 'Não Determinada'
  };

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
      cpfCnpj: extras.cpf_cnpj || '***',
      municipio: row.municipio || '***',
      estado: row.uf || '',
      remetente: row.propriedade_nome || row.consultor || '***',
      material: extras.material || row.estadio_ou_profundidade || 'SOLO (Amostra Indeformada)',
      identificacao: row.talhao || ('Amostra ' + row.numero_lab),
      dtEntrada: SoloHub.isoToBrDate(row.data_entrada),
      parecer: extras.obs_campo || '',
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
      if (overwriteNonEmpty || !sample[key] || sample[key] === '***' || sample[key] === '—' || sample[key] === 'FAZENDA') {
        sample[key] = val;
      }
    };
    setField('pedido', meta.pedido);
    setField('cliente', meta.cliente);
    setField('cpfCnpj', meta.cpfCnpj);
    setField('municipio', meta.municipio);
    setField('estado', meta.estado);
    setField('remetente', meta.remetente);
    setField('material', meta.material);
    setField('identificacao', meta.identificacao);
    setField('dtEntrada', meta.dtEntrada);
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
      if (r.tipo_laudo === TIPO_LAUDO) ownCount++;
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

  function isOnlyDemoSamples() {
    const ids = Object.keys(appData.samples);
    if (!ids.length || typeof DEMO_SAMPLES === 'undefined') return false;
    const demoIds = DEMO_SAMPLES.map(d => d.laborId);
    return ids.length === demoIds.length && ids.every(id => demoIds.includes(id));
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
          alert('Nenhuma amostra do tipo "corrosao" encontrada no banco ainda.\nImporte uma planilha do ERP pelo Hub selecionando "Corrosão do Solo".');
        }
        return 0;
      }

      if (isOnlyDemoSamples()) {
        appData.samples = {};
        appData.selectedSamples = {};
      }

      const todayBr = new Date().toLocaleDateString('pt-BR');
      let mergedCount = 0;

      rows.forEach(row => {
        const meta = mapDbRowToSampleMeta(row);
        cacheMeta(meta, row.numero_lab);

        const existingKey = Object.keys(appData.samples).find(k => normLabKey(k) === meta.laborId);
        if (existingKey) {
          // Cruza preservando 100% dos teores da bancada (Sheets/Excel)
          applyErpMetadataToSample(appData.samples[existingKey], meta, true);
          mergedCount++;
        } else {
          appData.samples[meta.laborId] = {
            laborId: meta.laborId,
            pedido: meta.pedido,
            cliente: meta.cliente,
            cpfCnpj: meta.cpfCnpj,
            municipio: meta.municipio,
            estado: meta.estado,
            remetente: meta.remetente,
            material: meta.material,
            identificacao: meta.identificacao,
            dtEntrada: meta.dtEntrada,
            dtEmissao: todayBr,
            parecer: meta.parecer,
            teores: { ...EMPTY_TEORES },
            _supabaseAmostraId: meta._supabaseAmostraId,
            _supabaseStatus: meta._supabaseStatus,
            _ultimaVersaoLaudo: meta._ultimaVersaoLaudo,
            _statusPortal: meta._statusPortal || '',
            _situacaoPortal: meta._situacaoPortal || ''
          };
          appData.selectedSamples[meta.laborId] = false;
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
      console.error('Erro ao carregar amostras de corrosão do Supabase:', err);
      setDbStatus('Erro na consulta', 'rose');
      if (!silent) alert('Erro ao carregar do Supabase: ' + err.message);
      return 0;
    } finally {
      if (icon) icon.classList.remove('fa-spin');
    }
  }

  // Gera Blob PDF de 1 página A4 exata com a mesma configuração de downloadCurrentPDF()
  async function generateSingleSamplePDFBlob(sample) {
    if (typeof html2pdf === 'undefined') {
      throw new Error('Biblioteca html2pdf não carregada.');
    }

    const opt = {
      margin: 0,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, logging: false, scrollX: 0, scrollY: 0 },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
    };

    const tempDiv = document.createElement('div');
    tempDiv.style.cssText = 'position: fixed; top: 0; left: 0; z-index: -9999; opacity: 0; pointer-events: none;';
    tempDiv.innerHTML = renderReportHTML(sample);
    const pageEl = tempDiv.firstElementChild;
    if (pageEl) pageEl.classList.remove('shadow-2xl', 'border', 'border-gray-200');
    document.body.appendChild(tempDiv);

    try {
      const pdf = await html2pdf().set(opt).from(pageEl).toPdf().get('pdf');
      while (pdf.internal.getNumberOfPages() > 1) {
        pdf.deletePage(pdf.internal.getNumberOfPages());
      }
      return pdf.output('blob');
    } finally {
      if (tempDiv.parentNode) document.body.removeChild(tempDiv);
    }
  }

  async function archiveOneSample(sample) {
    const t = sample.teores || {};
    const textureCalc = typeof calculateSoilTexture === 'function'
      ? calculateSoilTexture(t.argila, t.silte, t.areiaTotal, t.areiaGrossa, t.areiaFina)
      : null;
    const conclusionCalc = typeof generateTechnicalConclusion === 'function'
      ? generateTechnicalConclusion(sample)
      : null;

    const dadosSnapshot = {
      ...JSON.parse(JSON.stringify(sample)),
      signature: JSON.parse(JSON.stringify(appData.signature || {}))
    };

    const pdfBlob = await generateSingleSamplePDFBlob(sample);

    const row = await SoloHub.emitirEArquivarLaudo({
      amostraRecord: {
        numero_lab: String(sample.laborId).trim(),
        numero_pedido: String(sample.pedido || `PED-${sample.laborId}`).trim(),
        cliente_nome: sample.cliente || 'CLIENTE NÃO INFORMADO',
        cpf_cnpj: sample.cpfCnpj && sample.cpfCnpj !== '***' ? sample.cpfCnpj : null,
        propriedade_nome: sample.remetente && sample.remetente !== '***' && sample.remetente !== 'FAZENDA' ? sample.remetente : null,
        municipio: sample.municipio && sample.municipio !== '***' ? sample.municipio : null,
        uf: sample.estado ? String(sample.estado).trim().toUpperCase().slice(0, 2) : null,
        talhao: sample.identificacao || ('Amostra ' + sample.laborId),
        cultura: 'SOLO / CORROSÃO',
        estadio_ou_profundidade: sample.material || 'SOLO (Amostra Indeformada)',
        data_entrada: SoloHub.toIsoDate(sample.dtEntrada),
        origem_dados: 'emissao_corrosao',
        metadados_extras_json: {
          cpf_cnpj: sample.cpfCnpj || null,
          material: sample.material || null,
          obs_campo: sample.parecer || null
        }
      },
      tipoLaudo: TIPO_LAUDO,
      dadosSnapshot,
      calculosSnapshot: {
        texture: textureCalc,
        conclusion: conclusionCalc
      },
      parecerTecnico: sample.parecer || (conclusionCalc && conclusionCalc.text) || '',
      pdfBlob
    });

    sample._supabaseStatus = 'emitida';
    sample._ultimaVersaoLaudo = row.versao;
    decorateReleasedOrders();
    return row;
  }

  async function archiveCurrentCorrosaoLaudo(btn) {
    const cfg = SoloHub.getEffectiveConfig();
    if (!cfg.isConfigured || !activeSession) {
      alert('Para emitir e arquivar no banco online, faça login pelo Hub (index.html).');
      return;
    }

    const sample = appData.samples[appData.activeSampleId];
    if (!sample) {
      alert('Nenhuma amostra selecionada.');
      return;
    }

    const confirma = confirm(
      `Emitir e arquivar oficialmente o Laudo de Corrosão do Solo?\n\n` +
      `• Nº LAB: ${sample.laborId}\n` +
      `• Pedido: ${sample.pedido}\n` +
      `• Cliente: ${sample.cliente}\n` +
      `• Identificação: ${sample.identificacao}\n\n` +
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
      const row = await archiveOneSample(sample);
      setDbStatus(`Arquivado v${row.versao} (#${sample.laborId})`, 'emerald');

      const abrirPdf = confirm(
        `Laudo de Corrosão arquivado com sucesso!\n\n` +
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
      console.error('Erro ao arquivar laudo de corrosão:', err);
      alert('Erro ao arquivar laudo no Supabase:\n' + (err.message || err));
    } finally {
      if (triggerBtn && prevHtml !== null) {
        triggerBtn.disabled = false;
        triggerBtn.innerHTML = prevHtml;
      }
    }
  }

  async function archiveSelectedCorrosaoLaudos(btn) {
    const cfg = SoloHub.getEffectiveConfig();
    if (!cfg.isConfigured || !activeSession) {
      alert('Para arquivar no banco online, faça login pelo Hub (index.html).');
      return;
    }

    const selectedIds = Object.keys(appData.selectedSamples).filter(id => appData.selectedSamples[id]);
    if (!selectedIds.length) {
      alert('Marque pelo menos uma amostra nas caixinhas para arquivar em lote.');
      return;
    }

    const confirma = confirm(
      `Emitir e arquivar ${selectedIds.length} ${selectedIds.length === 1 ? 'laudo selecionado' : 'laudos selecionados'} no Supabase?\n\n` +
      `Cada amostra terá seu PDF imutável + snapshot + hash SHA-256 salvos individualmente.`
    );
    if (!confirma) return;

    const triggerBtn = btn || document.getElementById('btn-archive-batch-supabase');
    const prevHtml = triggerBtn ? triggerBtn.innerHTML : null;
    if (triggerBtn) triggerBtn.disabled = true;

    let okCount = 0;
    const errors = [];

    try {
      for (let i = 0; i < selectedIds.length; i++) {
        const id = selectedIds[i];
        const sample = appData.samples[id];
        if (!sample) continue;
        if (triggerBtn) {
          triggerBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Arquivando ${i + 1}/${selectedIds.length}...`;
        }
        try {
          await archiveOneSample(sample);
          okCount++;
        } catch (err) {
          errors.push(`#${id}: ${err.message || err}`);
        }
      }

      setDbStatus(`${okCount}/${selectedIds.length} arquivados`, errors.length ? 'amber' : 'emerald');
      alert(
        `Arquivamento em lote concluído!\n\n` +
        `• Arquivados com sucesso: ${okCount}\n` +
        `• Erros: ${errors.length}` +
        (errors.length ? '\n\nDetalhes:\n' + errors.slice(0, 5).join('\n') : '')
      );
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
      appData.selectedSamples = { [labId]: false };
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
            dados = [['Nº LABOR', 'PEDIDO', 'INTERESSADO', 'CPF_CNPJ', 'MUNICÍPIO', 'ESTADO', 'REMETENTE', 'MATERIAL', 'IDENTIFICACAO', 'DT. ENTRADA', 'DT. EMISSÃO', 'PARECER']];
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
                rawLab, meta.pedido, meta.cliente, meta.cpfCnpj, meta.municipio, meta.estado,
                meta.remetente, meta.material, meta.identificacao, meta.dtEntrada, todayBr, meta.parecer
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

  window.CorrosaoSupabase = {
    loadSamplesFromSupabase,
    archiveCurrentCorrosaoLaudo,
    archiveSelectedCorrosaoLaudos,
    openArchivedOriginalPdf
  };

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

    // Carrega URL compartilhada do Google Sheets salva pela equipe no Supabase
    try {
      const sharedUrl = await SoloHub.getSharedSheetsUrl(TIPO_LAUDO);
      const input = document.getElementById('script-url-input');
      if (sharedUrl && input) {
        input.value = sharedUrl;
      }
    } catch (_) {}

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
