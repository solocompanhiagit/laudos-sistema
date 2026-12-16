/**
 * ============================================================================
 * AUTOMAÇÃO DA PLANILHA ÚNICA DE CORROSÃO v2.0 — SOLO & COMPANHIA
 * ============================================================================
 * Arquitetura: 100% LOCAL na mesma Planilha Google (ZERO openById!).
 * Os cálculos físico-químicos rodam em tempo real por fórmulas nativas na aba
 * "VAL. TEORES" lendo "LEITURAS" e "CALIBRACAO".
 *
 * O que este script faz:
 *  1. Detecta automaticamente as colunas pelo NOME do cabeçalho (não quebra se mover).
 *  2. Atualiza STATUS e PENDÊNCIAS conforme o pacote (CORROSÃO, GRAN + PERM.,
 *     F + PERME., F, Cor/Densi/MO, Cor/Den/CTC/Areias, etc.).
 *  3. Alerta em tempo real erros de digitação comuns:
 *     - pH convertido acidentalmente em DATA pelo Sheets (ex: 6.02 -> 06/02/2026)
 *     - Tempo de permeabilidade em formato irreconhecível
 *     - Nº LABOR duplicado na aba LEITURAS
 *  4. Garante automaticamente que a aba "VAL. TEORES" tenha fórmulas até a última
 *     linha usada da aba "LEITURAS".
 * ============================================================================
 */

const CONFIG_V2 = {
  ABA_LEITURAS: 'LEITURAS',
  ABA_TEORES: 'VAL. TEORES',
  ABA_CALIBRACAO: 'CALIBRACAO',
  ABA_DADOS: 'DADOS DO PEDIDO'
};

/**
 * Menu personalizado ao abrir a planilha
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚙️ Automação Corrosão')
    .addItem('🔄 Validar Status, Pendências e Fórmulas', 'processarLeiturasCompleto')
    .addItem('📐 Estender Fórmulas em VAL. TEORES', 'sincronizarTamanhoValTeores')
    .addToUi();
}

/**
 * Gatilho simples nativo do Google Sheets (não precisa de instalação nem openById!)
 * Executa apenas na linha editada para ser instantâneo e nunca dar timeout.
 */
function onEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== CONFIG_V2.ABA_LEITURAS) return;

  const startRow = e.range.getRow();
  if (startRow < 2) return;

  const colMap = mapearColunasLeituras(sheet);
  if (colMap.STATUS === -1 || colMap.PENDENCIAS === -1) return;

  // Ignora edições nas próprias colunas de saída
  const colEditada = e.range.getColumn() - 1;
  if (colEditada === colMap.STATUS || colEditada === colMap.PENDENCIAS) return;

  const numRows = e.range.getNumRows();
  const lastRow = sheet.getLastRow();

  // Garante fórmulas em VAL. TEORES se novas linhas foram adicionadas além do limite atual
  estenderFormulasValTeoresSeNecessario(lastRow);

  // Recalcula o intervalo editado (ou toda a aba se for colagem grande)
  if (numRows > 15) {
    processarLeituras(sheet, false);
  } else {
    processarIntervaloLinhas(sheet, colMap, startRow, Math.min(startRow + numRows - 1, lastRow));
  }
}

/**
 * Botão do Menu: valida toda a aba LEITURAS e estende fórmulas em VAL. TEORES
 */
function processarLeiturasCompleto() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(CONFIG_V2.ABA_LEITURAS);
  if (!sheet) {
    SpreadsheetApp.getUi().alert('Aba "' + CONFIG_V2.ABA_LEITURAS + '" não encontrada nesta planilha.');
    return;
  }

  estenderFormulasValTeoresSeNecessario(sheet.getLastRow());
  const resumo = processarLeituras(sheet, true);

  SpreadsheetApp.getUi().alert(
    'Validação concluída na aba "' + CONFIG_V2.ABA_LEITURAS + '"!\n\n' +
    '• FINALIZADOS: ' + resumo.finalizados + '\n' +
    '• EM ANDAMENTO: ' + resumo.andamento + '\n' +
    '• AGUARDANDO: ' + resumo.aguardando + '\n' +
    '• COM ERRO DE DIGITAÇÃO / DUPLICATA: ' + resumo.erros
  );
}

function sincronizarTamanhoValTeores() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetLeit = ss.getSheetByName(CONFIG_V2.ABA_LEITURAS);
  if (!sheetLeit) return;
  const criadas = estenderFormulasValTeoresSeNecessario(Math.max(sheetLeit.getLastRow() + 50, 200));
  SpreadsheetApp.getUi().alert(
    criadas > 0
      ? 'Fórmulas de VAL. TEORES estendidas com sucesso (+' + criadas + ' linhas)!'
      : 'A aba VAL. TEORES já possui fórmulas suficientes para todas as linhas de LEITURAS.'
  );
}

/**
 * Mapeia índices de coluna (base 0) dinamicamente pelo cabeçalho da linha 1
 */
function mapearColunasLeituras(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 28);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(normalizarTexto);

  const achar = (candidatos) => {
    for (let i = 0; i < candidatos.length; i++) {
      const c = normalizarTexto(candidatos[i]);
      const exato = headers.indexOf(c);
      if (exato !== -1) return exato;
    }
    for (let i = 0; i < candidatos.length; i++) {
      const c = normalizarTexto(candidatos[i]);
      for (let j = 0; j < headers.length; j++) {
        if (headers[j] && headers[j].indexOf(c) !== -1) return j;
      }
    }
    return -1;
  };

  return {
    N_LABOR: achar(['Nº LABOR', 'N LABOR', 'NUMERO', 'LAB']),
    ANALISE: achar(['ANALISE', 'PACOTE']),
    PH: achar(['PH H2O', 'PH H20', 'PH']),
    MO: achar(['M.O', 'MO', 'MAT. ORG']),
    CONDUT: achar(['CONDUT.', 'CONDUT', 'CE']),
    P_UMID: achar(['P. UMID (P1)', 'P. UMID', 'P1']),
    UMIDADE: achar(['UMIDADE (P2)', 'UMIDADE', 'P2']),
    PORO: achar(['PORO.', 'PORO', 'POROSIDADE']),
    DENSI: achar(['DENSI.', 'DENSI', 'DENSIDADE']),
    PERMEA: achar(['PERMEA.', 'PERMEA', 'PERMEABILIDADE']),
    S: achar(['S', 'SULFATOS']),
    DILUICAO: achar(['DILUICAO S', 'DILUICAO']),
    FIS_1: achar(['F - 1ª LEIT.', 'F - 1° LEITURA', 'F 1', '1A LEIT']),
    FIS_2: achar(['F - 2ª LEIT.', 'F - 2° LEITURA', 'F 2', '2A LEIT']),
    H_AL: achar(['H+AL']),
    H_AL_BRANCO: achar(['H+AL (BRANCO)', 'BRANCO']),
    CA: achar(['LEIT. CA', 'CA']),
    MG: achar(['LEIT. MG', 'MG']),
    K: achar(['LEIT. K', 'K']),
    AL: achar(['ALUMINIO (AL)', 'ALUMINIO']),
    AREIA_G: achar(['AREIA GROSSA']),
    AREIA_F: achar(['AREIA FINA']),
    STATUS: achar(['STATUS']),
    PENDENCIAS: achar(['PENDENCIAS']),
    TOTAL_COLS: lastCol
  };
}

function processarLeituras(sheet) {
  const lastRow = sheet.getLastRow();
  const resumo = { finalizados: 0, andamento: 0, aguardando: 0, erros: 0 };
  if (lastRow < 2) return resumo;

  const colMap = mapearColunasLeituras(sheet);
  if (colMap.N_LABOR === -1 || colMap.STATUS === -1 || colMap.PENDENCIAS === -1) return resumo;

  const valores = sheet.getRange(2, 1, lastRow - 1, colMap.TOTAL_COLS).getValues();

  // Contar duplicatas de Nº LABOR
  const contagemLab = {};
  for (let i = 0; i < valores.length; i++) {
    const lab = normalizarNLab(valores[i][colMap.N_LABOR]);
    if (lab) contagemLab[lab] = (contagemLab[lab] || 0) + 1;
  }

  const outStatus = [];
  const outPend = [];
  const bgStatus = [];
  const bgPend = [];

  for (let i = 0; i < valores.length; i++) {
    const av = avaliarLinha(valores[i], colMap, contagemLab);
    outStatus.push([av.status]);
    outPend.push([av.pendencia]);
    bgStatus.push([av.corStatus]);
    bgPend.push([av.corPend]);

    if (av.status === 'FINALIZADO') resumo.finalizados++;
    else if (av.status === 'ERRO') resumo.erros++;
    else if (av.status === 'EM ANDAMENTO') resumo.andamento++;
    else if (av.status === 'AGUARDANDO') resumo.aguardando++;
  }

  sheet.getRange(2, colMap.STATUS + 1, valores.length, 1).setValues(outStatus).setBackgrounds(bgStatus);
  sheet.getRange(2, colMap.PENDENCIAS + 1, valores.length, 1).setValues(outPend).setBackgrounds(bgPend);
  return resumo;
}

function processarIntervaloLinhas(sheet, colMap, rowIni, rowFim) {
  const qtd = rowFim - rowIni + 1;
  if (qtd <= 0) return;

  const lastRow = sheet.getLastRow();
  const todosLabs = sheet.getRange(2, colMap.N_LABOR + 1, Math.max(1, lastRow - 1), 1).getValues();
  const contagemLab = {};
  for (let i = 0; i < todosLabs.length; i++) {
    const lab = normalizarNLab(todosLabs[i][0]);
    if (lab) contagemLab[lab] = (contagemLab[lab] || 0) + 1;
  }

  const valores = sheet.getRange(rowIni, 1, qtd, colMap.TOTAL_COLS).getValues();
  const outStatus = [];
  const outPend = [];
  const bgStatus = [];
  const bgPend = [];

  for (let i = 0; i < valores.length; i++) {
    const av = avaliarLinha(valores[i], colMap, contagemLab);
    outStatus.push([av.status]);
    outPend.push([av.pendencia]);
    bgStatus.push([av.corStatus]);
    bgPend.push([av.corPend]);
  }

  sheet.getRange(rowIni, colMap.STATUS + 1, qtd, 1).setValues(outStatus).setBackgrounds(bgStatus);
  sheet.getRange(rowIni, colMap.PENDENCIAS + 1, qtd, 1).setValues(outPend).setBackgrounds(bgPend);
}

/**
 * Identifica os parâmetros obrigatórios para TODOS os pacotes usados na rotina:
 * CORROSÃO, Cor/Densi/MO, COR / DENSI / MO, Cor/Den/CTC/Areias,
 * GRAN + PERM., GRANU + PERMEA., GRANU/PERME., F + PERME., F
 */
function identificarPacote(textoRaw) {
  const t = normalizarTexto(textoRaw);
  const ehCorrosao = t === '' || /\bCOR/.test(t);
  const pedeDensi = /\bDEN/.test(t);
  const pedeMO = /\bM\.?\s*O\b/.test(t) || t.indexOf('CARB') !== -1;
  const pedePermea = ehCorrosao || t.indexOf('PERM') !== -1;
  const pedeFisica = ehCorrosao || t.indexOf('GRAN') !== -1 || t.indexOf('FIS') !== -1 || /\bF\b/.test(t);
  const pedeCTC = /\bCTC\b/.test(t);
  const pedeAreias = t.indexOf('AREIA') !== -1;

  return {
    pedePH: ehCorrosao,
    pedeCondut: ehCorrosao,
    pedeUmidade: ehCorrosao,
    pedePoro: ehCorrosao,
    pedePermea: pedePermea,
    pedeS: ehCorrosao,
    pedeFisica: pedeFisica,
    pedeHAl: ehCorrosao,
    pedeDensi: pedeDensi,
    pedeMO: pedeMO,
    pedeCTC: pedeCTC,
    pedeAreias: pedeAreias
  };
}

function avaliarLinha(row, colMap, contagemLab) {
  const nLab = normalizarNLab(row[colMap.N_LABOR]);
  if (!nLab) {
    return { status: '', pendencia: '', corStatus: '#ffffff', corPend: '#ffffff' };
  }

  const alertas = [];
  if (contagemLab && contagemLab[nLab] > 1) {
    alertas.push('Nº LABOR duplicado (' + nLab + ')');
  }

  // Detecta pH que o Google Sheets converteu em Data (ex: 6.02 -> 06/02/2026)
  if (colMap.PH !== -1) {
    const valPh = row[colMap.PH];
    if (valPh instanceof Date || (typeof valPh === 'number' && valPh > 14)) {
      alertas.push('pH virou DATA (redigite com vírgula)');
    }
  }

  // Detecta erro de digitação em PERMEA.
  if (colMap.PERMEA !== -1) {
    const valPerm = row[colMap.PERMEA];
    if (foiPreenchido(valPerm) && !ehDispensado(valPerm)) {
      const segs = extrairSegundos(valPerm);
      if (segs === null || segs <= 0) {
        alertas.push('PERMEA. formato inválido ("' + valPerm + '")');
      }
    }
  }

  const p = identificarPacote(colMap.ANALISE !== -1 ? row[colMap.ANALISE] : '');
  const obrigatorios = [];

  const add = (cond, nome, idx) => {
    if (cond && idx !== -1) obrigatorios.push({ nome: nome, val: row[idx] });
  };

  add(p.pedePH, 'pH', colMap.PH);
  add(p.pedeCondut, 'CONDUT.', colMap.CONDUT);
  add(p.pedeUmidade, 'UMIDADE', colMap.UMIDADE);
  add(p.pedePoro, 'PORO.', colMap.PORO);
  add(p.pedePermea, 'PERMEA.', colMap.PERMEA);
  add(p.pedeS, 'S', colMap.S);
  add(p.pedeFisica, 'F-1ª Leit.', colMap.FIS_1);
  add(p.pedeFisica, 'F-2ª Leit.', colMap.FIS_2);
  add(p.pedeHAl, 'H+AL', colMap.H_AL);
  add(p.pedeDensi, 'DENSI.', colMap.DENSI);
  add(p.pedeMO, 'M.O', colMap.MO);
  add(p.pedeCTC, 'Ca', colMap.CA);
  add(p.pedeCTC, 'Mg', colMap.MG);
  add(p.pedeCTC, 'K', colMap.K);
  add(p.pedeAreias, 'Areia Grossa', colMap.AREIA_G);
  add(p.pedeAreias, 'Areia Fina', colMap.AREIA_F);

  const faltantes = [];
  let preenchidos = 0;

  for (let i = 0; i < obrigatorios.length; i++) {
    if (foiPreenchido(obrigatorios[i].val)) preenchidos++;
    else faltantes.push(obrigatorios[i].nome);
  }

  if (alertas.length > 0) {
    return {
      status: 'ERRO',
      pendencia: '⚠ ' + alertas.join(' | ') + (faltantes.length ? ' • Falta: ' + faltantes.join(', ') : ''),
      corStatus: '#fecaca',
      corPend: '#fef2f2'
    };
  }

  if (obrigatorios.length > 0 && faltantes.length === 0) {
    return {
      status: 'FINALIZADO',
      pendencia: 'Pronto para Laudo',
      corStatus: '#d1fae5',
      corPend: '#f0fdf4'
    };
  }

  if (preenchidos > 0) {
    return {
      status: 'EM ANDAMENTO',
      pendencia: 'Falta: ' + faltantes.join(', '),
      corStatus: '#fef3c7',
      corPend: '#fffbeb'
    };
  }

  return {
    status: 'AGUARDANDO',
    pendencia: 'Falta: ' + faltantes.join(', '),
    corStatus: '#f1f5f9',
    corPend: '#f8fafc'
  };
}

/**
 * Copia as fórmulas da linha 2 de VAL. TEORES caso LEITURAS ultrapasse o nº de linhas com fórmula
 */
function estenderFormulasValTeoresSeNecessario(targetLastRow) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetVal = ss.getSheetByName(CONFIG_V2.ABA_TEORES);
  if (!sheetVal || targetLastRow < 2) return 0;

  const currentFormulaRows = sheetVal.getLastRow();
  if (currentFormulaRows >= targetLastRow) return 0;

  const templateRange = sheetVal.getRange(2, 1, 1, 17);
  const startNew = Math.max(3, currentFormulaRows + 1);
  const count = targetLastRow - startNew + 1;
  if (count <= 0) return 0;

  templateRange.copyTo(sheetVal.getRange(startNew, 1, count, 17), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
  return count;
}

/* ============================================================================
 * AUXILIARES
 * ============================================================================ */

function normalizarTexto(v) {
  return String(v || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizarNLab(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .replace(/\.0+$/, '')
    .replace(/^\d{4}\//, '');
}

function foiPreenchido(val) {
  return val !== null && val !== undefined && String(val).trim() !== '';
}

function ehDispensado(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim().toUpperCase();
  return s === 'X' || s === 'NS' || s === '*' || s === '-';
}

function extrairSegundos(val) {
  if (val === null || val === undefined || ehDispensado(val)) return null;
  if (typeof val === 'number') return val > 0 ? (val < 1 ? val * 86400 : val) : null;
  if (val instanceof Date && !isNaN(val.getTime())) {
    const t = val.getHours() * 3600 + val.getMinutes() * 60 + val.getSeconds();
    return t > 0 ? t : null;
  }
  const str = String(val).toLowerCase().trim();
  if (/^\d{1,2}:\d{1,2}(:\d{1,2})?$/.test(str)) {
    const p = str.split(':').map(Number);
    return p.length === 3 ? (p[0] * 3600 + p[1] * 60 + p[2]) : (p[0] * 60 + p[1]);
  }
  let h = 0, m = 0, s = 0;
  const mh = str.match(/(\d+(?:[.,]\d+)?)\s*h/);
  const mm = str.match(/(\d+(?:[.,]\d+)?)\s*m/);
  const ms = str.match(/(\d+(?:[.,]\d+)?)\s*[se]/);
  if (mh) h = parseFloat(mh[1].replace(',', '.'));
  if (mm) m = parseFloat(mm[1].replace(',', '.'));
  if (ms) s = parseFloat(ms[1].replace(',', '.'));
  if (!mh && !mm && !ms) {
    const n = parseFloat(str.replace(',', '.'));
    if (!isNaN(n)) s = n;
  }
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : null;
}
