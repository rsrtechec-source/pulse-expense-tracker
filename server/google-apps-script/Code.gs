/**
 * PULSE – Smart Expense Tracker (RSR Technologies)
 * Dynamic Google Apps Script Webhook for PostgreSQL -> Google Sheets Sync.
 *
 * Automatically maintains:
 * 1. "Expenses" master tab (all transactions with real Dates + column filter dropdowns)
 * 2. "Filter Dashboard" interactive dynamic tab (Project, Paid By, Consolidated Paid By, Start/End Date
 *    pickers + live FILTER(), QUERY(), SUM(), COUNT(), AVERAGE(), MAX() formulas)
 * 3. "Summary" live overview tab (overall, project-wise, and payment totals)
 * 4. Dynamic per-project tabs (automatically created & updated per Project Name with column filters)
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this entire file into Code.gs and press Ctrl+S to save.
 * 3. Optional security: Project Settings -> Script Properties -> add SYNC_SECRET.
 * 4. Deploy -> New deployment (or Manage deployments -> Edit -> New version):
 *    - Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web app URL into Render -> GOOGLE_SHEETS_WEBHOOK_URL.
 */

var MASTER_SHEET = 'Expenses';
var FILTER_SHEET = 'Filter Dashboard';
var SUMMARY_SHEET = 'Summary';
var HEADERS = [
  'id',
  'project',
  'amount',
  'date',
  'paymentType',
  'category',
  'description',
  'paidBy',
  'paidByConsolidated',
  'paidFor',
  'vendor',
  'addedBy',
  'receipt',
  'createdAt',
  'updatedAt',
];

function getOrCreateSheet_(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}

function toSheetDate_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return val;
  }
  var str = String(val || '').trim();
  var m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return str;
}

function applySheetFilter_(sheet, colCount) {
  var existingFilter = sheet.getFilter();
  if (existingFilter) {
    existingFilter.remove();
  }
  var lastRow = Math.max(sheet.getLastRow(), 1);
  sheet.getRange(1, 1, lastRow, colCount).createFilter();
}

function formatDataSheetColumns_(sheet) {
  var lastRow = Math.max(sheet.getLastRow(), 2);
  sheet.getRange(2, 3, lastRow - 1, 1).setNumberFormat('#,##,##0.00');
  sheet.getRange(2, 4, lastRow - 1, 1).setNumberFormat('yyyy-mm-dd');
}

function ensureMasterHeaders_(sheet) {
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  } else if (sheet.getLastColumn() < HEADERS.length) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#EEF2FF');
  sheet.setFrozenRows(1);
}

function ensureFilterDashboard_(ss, forceRebuild) {
  var existing = ss.getSheetByName(FILTER_SHEET);
  var sheet = existing || ss.insertSheet(FILTER_SHEET);
  var marker = existing ? String(sheet.getRange('A1').getValue() || '') : '';
  var needsSetup = forceRebuild || !existing || marker.indexOf('PULSE - Dynamic Filter Dashboard') === -1;

  if (!needsSetup) {
    return sheet;
  }

  // Preserve current user filter choices if rebuilding
  var prevProject = existing ? String(sheet.getRange('B3').getValue() || 'All Projects') : 'All Projects';
  var prevUser = existing ? String(sheet.getRange('B4').getValue() || 'All Users') : 'All Users';
  var prevGroup = existing ? String(sheet.getRange('B5').getValue() || 'All Groups') : 'All Groups';
  var prevCat = existing ? String(sheet.getRange('B6').getValue() || 'All Categories') : 'All Categories';
  var prevPay = existing ? String(sheet.getRange('B7').getValue() || 'All Payment Modes') : 'All Payment Modes';
  var prevVendor = existing ? String(sheet.getRange('B8').getValue() || 'All Vendors') : 'All Vendors';
  var prevStart = existing ? sheet.getRange('B9').getValue() : '';
  var prevEnd = existing ? sheet.getRange('B10').getValue() : '';

  var existingFilter = sheet.getFilter();
  if (existingFilter) {
    existingFilter.remove();
  }
  sheet.clear();
  sheet.setFrozenRows(14);

  // Title Banner
  sheet.getRange('A1:J1').merge();
  sheet
    .getRange('A1')
    .setValue('PULSE - Dynamic Filter Dashboard (Live Formulas)')
    .setFontWeight('bold')
    .setFontSize(13)
    .setBackground('#4E42C4')
    .setFontColor('#FFFFFF');

  // Filter Panel Labels & Default Values
  sheet.getRange('A2:B2').merge().setValue('FILTERS (Select to filter live)').setFontWeight('bold').setBackground('#EEF2FF');
  sheet.getRange('A3').setValue('Project Name').setFontWeight('bold');
  sheet.getRange('A4').setValue('Paid By (Username)').setFontWeight('bold');
  sheet.getRange('A5').setValue('Paid By (Consolidated)').setFontWeight('bold');
  sheet.getRange('A6').setValue('Category').setFontWeight('bold');
  sheet.getRange('A7').setValue('Payment Mode').setFontWeight('bold');
  sheet.getRange('A8').setValue('Vendor / Payee').setFontWeight('bold');
  sheet.getRange('A9').setValue('Start Date (Inclusive)').setFontWeight('bold');
  sheet.getRange('A10').setValue('End Date (Inclusive)').setFontWeight('bold');

  sheet.getRange('B3').setValue(prevProject || 'All Projects');
  sheet.getRange('B4').setValue(prevUser || 'All Users');
  sheet.getRange('B5').setValue(prevGroup || 'All Groups');
  sheet.getRange('B6').setValue(prevCat || 'All Categories');
  sheet.getRange('B7').setValue(prevPay || 'All Payment Modes');
  sheet.getRange('B8').setValue(prevVendor || 'All Vendors');
  sheet.getRange('B9').setValue(prevStart || '');
  sheet.getRange('B10').setValue(prevEnd || '');

  sheet.getRange('B3:B10').setBackground('#F8FAFC').setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  sheet.getRange('B9:B10').setNumberFormat('dd-mm-yyyy');

  sheet.getRange('A11:J11').merge();
  sheet
    .getRange('A11')
    .setValue('Tip: Double-click Start/End Date for calendar picker. Clear Start/End Date cells for All Time.')
    .setFontStyle('italic')
    .setFontColor('#64748B');

  // Hidden helper option lists in X:AC for dynamic dropdowns
  sheet.getRange('X1').setValue('ProjectOptions');
  sheet.getRange('X2').setValue('All Projects');
  sheet.getRange('X3').setFormula('=IFNA(SORT(UNIQUE(FILTER(Expenses!B2:B, Expenses!B2:B<>""))), "")');

  sheet.getRange('Y1').setValue('PaidByOptions');
  sheet.getRange('Y2').setValue('All Users');
  sheet.getRange('Y3').setFormula('=IFNA(SORT(UNIQUE(FILTER(Expenses!H2:H, Expenses!H2:H<>""))), "")');

  sheet.getRange('Z1').setValue('ConsolidatedOptions');
  sheet.getRange('Z2').setValue('All Groups');
  sheet.getRange('Z3').setFormula('=IFNA(SORT(UNIQUE(FILTER(Expenses!I2:I, Expenses!I2:I<>""))), "")');

  sheet.getRange('AA1').setValue('CategoryOptions');
  sheet.getRange('AA2').setValue('All Categories');
  sheet.getRange('AA3').setFormula('=IFNA(SORT(UNIQUE(FILTER(Expenses!F2:F, Expenses!F2:F<>""))), "")');

  sheet.getRange('AB1').setValue('PaymentOptions');
  sheet.getRange('AB2').setValue('All Payment Modes');
  sheet.getRange('AB3').setFormula('=IFNA(SORT(UNIQUE(FILTER(Expenses!E2:E, Expenses!E2:E<>""))), "")');

  sheet.getRange('AC1').setValue('VendorOptions');
  sheet.getRange('AC2').setValue('All Vendors');
  sheet.getRange('AC3').setFormula('=IFNA(SORT(UNIQUE(FILTER(Expenses!K2:K, Expenses!K2:K<>""))), "")');

  sheet.hideColumns(24, 6);

  var projRule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange('X2:X500'), true).setAllowInvalid(true).build();
  var userRule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange('Y2:Y500'), true).setAllowInvalid(true).build();
  var groupRule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange('Z2:Z500'), true).setAllowInvalid(true).build();
  var catRule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange('AA2:AA500'), true).setAllowInvalid(true).build();
  var payRule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange('AB2:AB500'), true).setAllowInvalid(true).build();
  var vendorRule = SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange('AC2:AC500'), true).setAllowInvalid(true).build();
  var dateRule = SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(true).build();

  sheet.getRange('B3').setDataValidation(projRule);
  sheet.getRange('B4').setDataValidation(userRule);
  sheet.getRange('B5').setDataValidation(groupRule);
  sheet.getRange('B6').setDataValidation(catRule);
  sheet.getRange('B7').setDataValidation(payRule);
  sheet.getRange('B8').setDataValidation(vendorRule);
  sheet.getRange('B9:B10').setDataValidation(dateRule);

  // Live KPI Summary Panel (D2:H5)
  sheet.getRange('D2:H2').merge().setValue('DYNAMIC KPI SUMMARY').setFontWeight('bold').setBackground('#EEF2FF');
  sheet.getRange('D3').setValue('Total Expenses (INR)').setFontWeight('bold');
  sheet.getRange('E3').setFormula('=SUM(G15:G)').setNumberFormat('"₹"#,##,##0.00').setFontWeight('bold');
  sheet.getRange('D4').setValue('Transactions').setFontWeight('bold');
  sheet.getRange('E4').setFormula('=COUNT(G15:G)').setNumberFormat('#,##0').setFontWeight('bold');
  sheet.getRange('D5').setValue('Average Expense').setFontWeight('bold');
  sheet.getRange('E5').setFormula('=IF(COUNT(G15:G)>0, AVERAGE(G15:G), 0)').setNumberFormat('"₹"#,##,##0.00');

  sheet.getRange('G3').setValue('Highest Expense').setFontWeight('bold');
  sheet.getRange('H3').setFormula('=IF(COUNT(G15:G)>0, MAX(G15:G), 0)').setNumberFormat('"₹"#,##,##0.00');
  sheet.getRange('G4').setValue('Projects').setFontWeight('bold');
  sheet.getRange('H4').setFormula('=IF(COUNT(G15:G)>0, COUNTA(UNIQUE(FILTER(B15:B, B15:B<>""))), 0)').setNumberFormat('#,##0');
  sheet.getRange('G5').setValue('Users (Paid By)').setFontWeight('bold');
  sheet.getRange('H5').setFormula('=IF(COUNT(G15:G)>0, COUNTA(UNIQUE(FILTER(C15:C, C15:C<>""))), 0)').setNumberFormat('#,##0');
  sheet.getRange('D3:H5').setBackground('#F8FAFC');

  // Filtered Transactions Table (A13:J)
  sheet.getRange('A13:J13').merge().setValue('FILTERED TRANSACTIONS (AUTO-UPDATES FROM FILTERS B3:B10)').setFontWeight('bold').setBackground('#E0E7FF');
  var txHeaders = [
    'Date',
    'Project Name',
    'Paid By',
    'Consolidated Paid By',
    'Vendor / Payee',
    'Category',
    'Amount (INR)',
    'Payment Mode',
    'Description',
    'Added By',
  ];
  sheet.getRange(14, 1, 1, txHeaders.length).setValues([txHeaders]).setFontWeight('bold').setBackground('#4E42C4').setFontColor('#FFFFFF');

  var filterFormula =
    '=IFNA(SORT(FILTER({Expenses!D2:D, Expenses!B2:B, Expenses!H2:H, Expenses!I2:I, Expenses!K2:K, Expenses!F2:F, Expenses!C2:C, Expenses!E2:E, Expenses!G2:G, Expenses!L2:L}, ' +
    'LEN(Expenses!A2:A)>0, ' +
    'IF($B$3="All Projects", ROW(Expenses!A2:A)>0, Expenses!B2:B=$B$3), ' +
    'IF($B$4="All Users", ROW(Expenses!A2:A)>0, Expenses!H2:H=$B$4), ' +
    'IF($B$5="All Groups", ROW(Expenses!A2:A)>0, Expenses!I2:I=$B$5), ' +
    'IF($B$6="All Categories", ROW(Expenses!A2:A)>0, Expenses!F2:F=$B$6), ' +
    'IF($B$7="All Payment Modes", ROW(Expenses!A2:A)>0, Expenses!E2:E=$B$7), ' +
    'IF($B$8="All Vendors", ROW(Expenses!A2:A)>0, Expenses!K2:K=$B$8), ' +
    'IF($B$9="", ROW(Expenses!A2:A)>0, Expenses!D2:D>=$B$9), ' +
    'IF($B$10="", ROW(Expenses!A2:A)>0, Expenses!D2:D<=$B$10)), 1, FALSE), "")';
  sheet.getRange('A15').setFormula(filterFormula);
  sheet.getRange('A15:A').setNumberFormat('dd-mm-yyyy');
  sheet.getRange('G15:G').setNumberFormat('#,##,##0.00');

  // Dynamic Summary Breakdowns (Independent column blocks L:N, P:R, T:V)
  sheet.getRange('L2:N2').merge().setValue('PROJECT SUMMARY (FILTERED)').setFontWeight('bold').setBackground('#EEF2FF');
  sheet
    .getRange('L3')
    .setFormula(
      '=IFNA(QUERY({B15:B, G15:G}, "SELECT Col1, SUM(Col2), COUNT(Col2) WHERE Col1 <> \'\' GROUP BY Col1 ORDER BY SUM(Col2) DESC LABEL Col1 \'Project\', SUM(Col2) \'Total (INR)\', COUNT(Col2) \'Txns\'", 0), "")',
    );
  sheet.getRange('M4:M').setNumberFormat('#,##,##0.00');

  sheet.getRange('P2:R2').merge().setValue('USER SUMMARY - PAID BY (FILTERED)').setFontWeight('bold').setBackground('#EEF2FF');
  sheet
    .getRange('P3')
    .setFormula(
      '=IFNA(QUERY({C15:C, G15:G}, "SELECT Col1, SUM(Col2), COUNT(Col2) WHERE Col1 <> \'\' GROUP BY Col1 ORDER BY SUM(Col2) DESC LABEL Col1 \'Paid By\', SUM(Col2) \'Total (INR)\', COUNT(Col2) \'Txns\'", 0), "")',
    );
  sheet.getRange('Q4:Q').setNumberFormat('#,##,##0.00');

  sheet.getRange('T2:V2').merge().setValue('PAYMENT MODE SUMMARY (FILTERED)').setFontWeight('bold').setBackground('#EEF2FF');
  sheet
    .getRange('T3')
    .setFormula(
      '=IFNA(QUERY({H15:H, G15:G}, "SELECT Col1, SUM(Col2), COUNT(Col2) WHERE Col1 <> \'\' GROUP BY Col1 ORDER BY SUM(Col2) DESC LABEL Col1 \'Payment Mode\', SUM(Col2) \'Total (INR)\', COUNT(Col2) \'Txns\'", 0), "")',
    );
  sheet.getRange('U4:U').setNumberFormat('#,##,##0.00');

  sheet.setColumnWidth(1, 125);
  sheet.setColumnWidth(2, 180);
  sheet.setColumnWidth(3, 150);
  sheet.setColumnWidth(4, 170);
  sheet.setColumnWidth(5, 160);
  sheet.setColumnWidth(6, 150);
  sheet.setColumnWidth(7, 130);
  sheet.setColumnWidth(8, 120);
  sheet.setColumnWidth(9, 220);
  sheet.setColumnWidth(10, 130);

  return sheet;
}

function resetFilterDashboard() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ensureFilterDashboard_(ss, false);
  sheet.getRange('B3').setValue('All Projects');
  sheet.getRange('B4').setValue('All Users');
  sheet.getRange('B5').setValue('All Groups');
  sheet.getRange('B6').setValue('All Categories');
  sheet.getRange('B7').setValue('All Payment Modes');
  sheet.getRange('B8').setValue('All Vendors');
  sheet.getRange('B9').setValue('');
  sheet.getRange('B10').setValue('');
}

function rebuildFilterDashboard() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureFilterDashboard_(ss, true);
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('PULSE Expenses')
    .addItem('Reset Dashboard Filters', 'resetFilterDashboard')
    .addItem('Rebuild Filter Dashboard', 'rebuildFilterDashboard')
    .addToUi();
}

function safeProjectTabName_(projectName) {
  var cleaned = String(projectName || 'General')
    .replace(/[\\\/\?\*\[\]:]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) cleaned = 'General';
  if (cleaned === MASTER_SHEET || cleaned === SUMMARY_SHEET || cleaned === FILTER_SHEET) {
    cleaned = cleaned + ' (Project)';
  }
  return cleaned.slice(0, 95);
}

function toRow_(expense) {
  return [
    String(expense.id || ''),
    String(expense.project || ''),
    Number(expense.amount || 0),
    toSheetDate_(expense.date),
    String(expense.paymentType || ''),
    String(expense.category || ''),
    String(expense.description || ''),
    String(expense.paidBy || ''),
    String(expense.paidByConsolidated || ''),
    String(expense.paidFor || ''),
    String(expense.vendor || ''),
    String(expense.addedBy || ''),
    String(expense.receipt || ''),
    String(expense.createdAt || ''),
    String(expense.updatedAt || ''),
  ];
}

function readAllMasterRows_(masterSheet) {
  var lastRow = masterSheet.getLastRow();
  if (lastRow <= 1) return [];
  return masterSheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
}

function syncDynamicTabs_(ss, allRows, targetProjectNames) {
  ensureFilterDashboard_(ss, false);

  var byProject = {};
  var byPayment = {};
  var grandTotal = 0;

  for (var i = 0; i < allRows.length; i++) {
    var row = allRows[i];
    var project = String(row[1] || 'General');
    var amount = Number(row[2] || 0);
    var payment = String(row[4] || 'Other');

    grandTotal += amount;

    if (!byProject[project]) {
      byProject[project] = { total: 0, count: 0, rows: [] };
    }
    byProject[project].total += amount;
    byProject[project].count += 1;
    byProject[project].rows.push(row);

    if (!byPayment[payment]) {
      byPayment[payment] = { total: 0, count: 0 };
    }
    byPayment[payment].total += amount;
    byPayment[payment].count += 1;
  }

  // 1. Update Summary sheet
  var summarySheet = getOrCreateSheet_(ss, SUMMARY_SHEET);
  summarySheet.clearContents();
  var summaryRows = [
    ['PULSE - Live Expense Summary (RSR Technologies)', '', '', ''],
    ['Last Synced', new Date().toLocaleString(), '', ''],
    ['Overall Expenses (INR)', grandTotal, 'Total Transactions', allRows.length],
    ['Active Projects', Object.keys(byProject).length, '', ''],
    ['', '', '', ''],
    ['PROJECT-WISE BREAKDOWN', 'Total Amount (INR)', 'Transactions', 'Share %'],
  ];

  var projectNames = Object.keys(byProject).sort(function (a, b) {
    return byProject[b].total - byProject[a].total;
  });

  for (var p = 0; p < projectNames.length; p++) {
    var pName = projectNames[p];
    var pInfo = byProject[pName];
    var share = grandTotal > 0 ? ((pInfo.total / grandTotal) * 100).toFixed(1) + '%' : '0%';
    summaryRows.push([pName, pInfo.total, pInfo.count, share]);
  }

  summaryRows.push(['', '', '', '']);
  summaryRows.push(['PAYMENT METHOD BREAKDOWN', 'Total Amount (INR)', 'Transactions', 'Share %']);

  var paymentNames = Object.keys(byPayment).sort(function (a, b) {
    return byPayment[b].total - byPayment[a].total;
  });

  for (var m = 0; m < paymentNames.length; m++) {
    var mName = paymentNames[m];
    var mInfo = byPayment[mName];
    var mShare = grandTotal > 0 ? ((mInfo.total / grandTotal) * 100).toFixed(1) + '%' : '0%';
    summaryRows.push([mName, mInfo.total, mInfo.count, mShare]);
  }

  summarySheet.getRange(1, 1, summaryRows.length, 4).setValues(summaryRows);
  summarySheet.getRange(1, 1, 1, 4).setFontWeight('bold').setBackground('#4E42C4').setFontColor('#FFFFFF');
  summarySheet.getRange(6, 1, 1, 4).setFontWeight('bold').setBackground('#EEF2FF');
  var payHeaderRow = 6 + projectNames.length + 2;
  summarySheet.getRange(payHeaderRow, 1, 1, 4).setFontWeight('bold').setBackground('#EEF2FF');

  // 2. Update dynamic per-project sheets
  if (targetProjectNames === null) {
    // Full sync: refresh all project tabs and remove stale tabs
    var activeTabSet = {};
    activeTabSet[MASTER_SHEET] = true;
    activeTabSet[FILTER_SHEET] = true;
    activeTabSet[SUMMARY_SHEET] = true;

    for (var k = 0; k < projectNames.length; k++) {
      var proj = projectNames[k];
      var tabName = safeProjectTabName_(proj);
      activeTabSet[tabName] = true;
      writeProjectTab_(ss, tabName, byProject[proj].rows);
    }

    var allSheets = ss.getSheets();
    for (var s = 0; s < allSheets.length; s++) {
      var sheetName = allSheets[s].getName();
      if (!activeTabSet[sheetName] && allSheets.length > 3 && sheetName !== 'Sheet1') {
        ss.deleteSheet(allSheets[s]);
      }
    }
  } else {
    // Incremental sync: update only touched project tabs
    for (var t = 0; t < targetProjectNames.length; t++) {
      var touchedProj = targetProjectNames[t];
      if (!touchedProj) continue;
      var touchedTab = safeProjectTabName_(touchedProj);
      if (byProject[touchedProj] && byProject[touchedProj].rows.length > 0) {
        writeProjectTab_(ss, touchedTab, byProject[touchedProj].rows);
      } else {
        var stale = ss.getSheetByName(touchedTab);
        if (stale && ss.getSheets().length > 3) {
          ss.deleteSheet(stale);
        }
      }
    }
  }
}

function writeProjectTab_(ss, tabName, rows) {
  var sheet = getOrCreateSheet_(ss, tabName);
  var existingFilter = sheet.getFilter();
  if (existingFilter) {
    existingFilter.remove();
  }
  sheet.clearContents();
  sheet.appendRow(HEADERS);
  sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#EEF2FF');
  sheet.setFrozenRows(1);
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
    formatDataSheetColumns_(sheet);
  }
  applySheetFilter_(sheet, HEADERS.length);
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('SYNC_SECRET');
    if (expectedSecret && payload.secret !== expectedSecret) {
      return jsonOut_({ ok: false, error: 'Unauthorized webhook secret.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var master = getOrCreateSheet_(ss, MASTER_SHEET);
    ensureMasterHeaders_(master);
    var action = String(payload.action || '');

    if (action === 'upsert' && payload.expense) {
      var targetId = String(payload.expense.id);
      var rowValues = toRow_(payload.expense);
      var newProject = String(payload.expense.project || 'General');
      var oldProject = null;
      var updated = false;

      var lastRow = master.getLastRow();
      if (lastRow > 1) {
        var existingRows = master.getRange(2, 1, lastRow - 1, 2).getValues();
        for (var i = 0; i < existingRows.length; i++) {
          if (String(existingRows[i][0]) === targetId) {
            oldProject = String(existingRows[i][1] || '');
            master.getRange(i + 2, 1, 1, HEADERS.length).setValues([rowValues]);
            updated = true;
            break;
          }
        }
      }

      if (!updated) {
        master.appendRow(rowValues);
      }

      formatDataSheetColumns_(master);
      var allRows = readAllMasterRows_(master);
      applySheetFilter_(master, HEADERS.length);
      var touched = [newProject];
      if (oldProject && oldProject !== newProject) {
        touched.push(oldProject);
      }
      syncDynamicTabs_(ss, allRows, touched);

      return jsonOut_({ ok: true, action: updated ? 'updated' : 'inserted', id: targetId });
    }

    if (action === 'delete' && payload.id) {
      var delId = String(payload.id);
      var deletedProject = null;
      var rowCount = master.getLastRow();
      if (rowCount > 1) {
        var colData = master.getRange(2, 1, rowCount - 1, 2).getValues();
        for (var j = colData.length - 1; j >= 0; j--) {
          if (String(colData[j][0]) === delId) {
            deletedProject = String(colData[j][1] || '');
            master.deleteRow(j + 2);
            break;
          }
        }
      }

      var remainingRows = readAllMasterRows_(master);
      applySheetFilter_(master, HEADERS.length);
      syncDynamicTabs_(ss, remainingRows, deletedProject ? [deletedProject] : []);

      return jsonOut_({
        ok: true,
        action: deletedProject !== null ? 'deleted' : 'not_found',
        id: delId,
      });
    }

    if (action === 'sync_all' && Array.isArray(payload.expenses)) {
      var masterFilter = master.getFilter();
      if (masterFilter) {
        masterFilter.remove();
      }
      master.clearContents();
      master.appendRow(HEADERS);
      master.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold').setBackground('#EEF2FF');
      master.setFrozenRows(1);

      var newRows = payload.expenses.map(toRow_);
      if (newRows.length > 0) {
        master.getRange(2, 1, newRows.length, HEADERS.length).setValues(newRows);
        formatDataSheetColumns_(master);
      }
      applySheetFilter_(master, HEADERS.length);
      syncDynamicTabs_(ss, newRows, null);

      return jsonOut_({ ok: true, action: 'sync_all', count: newRows.length });
    }

    return jsonOut_({ ok: false, error: 'Unsupported action.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}
