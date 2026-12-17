/**
 * PULSE – Smart Expense Tracker (RSR Technologies)
 * Dynamic Google Apps Script Webhook for PostgreSQL -> Google Sheets Sync.
 *
 * Automatically maintains:
 * 1. "Expenses" master tab (all transactions with built-in column filters)
 * 2. "Summary" live overview tab (overall, project-wise, and payment totals)
 * 3. Dynamic per-project tabs (automatically created & updated per Project Name, with column filters)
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

function applySheetFilter_(sheet, colCount) {
  var existingFilter = sheet.getFilter();
  if (existingFilter) {
    existingFilter.remove();
  }
  var lastRow = Math.max(sheet.getLastRow(), 1);
  sheet.getRange(1, 1, lastRow, colCount).createFilter();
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

function safeProjectTabName_(projectName) {
  var cleaned = String(projectName || 'General')
    .replace(/[\\\/\?\*\[\]:]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) cleaned = 'General';
  if (cleaned === MASTER_SHEET || cleaned === SUMMARY_SHEET) {
    cleaned = cleaned + ' (Project)';
  }
  return cleaned.slice(0, 95);
}

function toRow_(expense) {
  return [
    String(expense.id || ''),
    String(expense.project || ''),
    Number(expense.amount || 0),
    String(expense.date || ''),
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
      if (!activeTabSet[sheetName] && allSheets.length > 2 && sheetName !== 'Sheet1') {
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
        if (stale && ss.getSheets().length > 2) {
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
