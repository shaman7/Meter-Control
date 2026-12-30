/**
 * Google Apps Script backend for Meter Control v1.4.0
 * Поддерживает: ping, syncReading, deleteReading, ocr
 *
 * Script Properties:
 *   API_TOKEN      - (опционально) токен доступа, совпадающий с настройками приложения
 *   SPREADSHEET_ID - (опционально) ID Google Таблицы (если скрипт не привязан к таблице)
 *   DRIVE_FOLDER_ID- (опционально) ID папки Google Drive для фотографий
 *   OCR_API_URL    - URL внешнего AI/OCR эндпоинта (если используется OCR)
 *   OCR_API_KEY    - API-ключ для OCR (хранится только здесь, не в HTML!)
 */

const SHEET_NAME = 'Readings';
const HEADERS = [
  'ID', 'Date', 'Month', 'MeterType', 'CurrentValue', 'PreviousValue',
  'Consumption', 'Tariff', 'Cost', 'IsMeterReplaced', 'OldFinalValue',
  'PhotoUrl', 'Status', 'UpdatedAt', 'ApartmentId', 'ApartmentNumber'
];

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getProps() {
  return PropertiesService.getScriptProperties();
}

function getSheet() {
  const props = getProps();
  const ssId = props.getProperty('SPREADSHEET_ID');
  const ss = ssId ? SpreadsheetApp.openById(ssId) : SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
  } else {
    // Добавляем новые колонки в существующую таблицу, не меняя старые данные.
    const lastCol = Math.max(sheet.getLastColumn(), HEADERS.length);
    const current = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    ['ApartmentId', 'ApartmentNumber'].forEach((name) => {
      if (current.indexOf(name) < 0) {
        const col = sheet.getLastColumn() + 1;
        sheet.getRange(1, col).setValue(name);
      }
    });
  }
  return sheet;
}

function findRowById(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  return -1;
}

function savePhotoToDrive(photo, meterType, month) {
  if (!photo || !photo.dataUrl) return '';
  const folderId = getProps().getProperty('DRIVE_FOLDER_ID');
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
  const match = /^data:([^;]+);base64,(.+)$/.exec(photo.dataUrl);
  if (!match) return '';
  const mime = match[1];
  const bytes = Utilities.base64Decode(match[2]);
  const name = photo.fileName || (month + '-' + meterType + '.jpg');
  const blob = Utilities.newBlob(bytes, mime, name);
  const file = folder.createFile(blob);
  return file.getUrl();
}

function handleSyncReading(payload) {
  const r = payload && payload.reading;
  if (!r || !r.id) return jsonOut({ ok: false, error: 'Не передана запись reading.id' });
  const sheet = getSheet();
  let photoUrl = r.photoUrl || '';
  if (!photoUrl && Array.isArray(payload.photos) && payload.photos.length > 0) {
    try { photoUrl = savePhotoToDrive(payload.photos[0], r.meterType, r.month); } catch (e) {}
  }
  const row = [
    r.id, r.date, r.month, r.meterType, r.currentValue, r.previousValue,
    r.consumption, r.tariff, r.cost, r.isMeterReplaced ? 'да' : 'нет',
    r.oldFinalValue === null || r.oldFinalValue === undefined ? '' : r.oldFinalValue,
    photoUrl, r.status || '', new Date().toISOString(),
    r.apartmentId || '', r.apartmentNumber || ''
  ];
  const existingRow = findRowById(sheet, r.id);
  if (existingRow > 0) {
    sheet.getRange(existingRow, 1, 1, row.length).setValues([row]);
  } else {
    sheet.appendRow(row);
  }
  return jsonOut({ ok: true, id: r.id, photoUrl: photoUrl });
}

function handleDeleteReading(payload) {
  const id = payload && payload.readingId;
  if (!id) return jsonOut({ ok: false, error: 'Не указан readingId' });
  const sheet = getSheet();
  const existingRow = findRowById(sheet, id);
  if (existingRow > 0) {
    sheet.deleteRow(existingRow);
    return jsonOut({ ok: true, deleted: true, id: id });
  }
  return jsonOut({ ok: true, deleted: false, id: id });
}

function handleOcr(body) {
  const props = getProps();
  const url = props.getProperty('OCR_API_URL');
  const key = props.getProperty('OCR_API_KEY');
  if (!url) return jsonOut({ ok: false, error: 'OCR_API_URL не настроен в Script Properties' });
  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: key ? { Authorization: 'Bearer ' + key } : {},
    payload: JSON.stringify({
      meterType: body.meterType,
      prevValue: body.prevValue,
      imageBase64: body.imageBase64
    }),
    muteHttpExceptions: true
  });
  const text = resp.getContentText();
  try {
    const parsed = JSON.parse(text);
    return jsonOut({ ok: true, result: parsed.result || parsed });
  } catch (e) {
    return jsonOut({ ok: false, error: 'Некорректный ответ OCR-сервера' });
  }
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    const requiredToken = getProps().getProperty('API_TOKEN');
    if (requiredToken && String(body.token || '') !== String(requiredToken)) {
      return jsonOut({ ok: false, error: 'Неверный токен доступа' });
    }
    const action = body.action || '';
    if (action === 'ping') return jsonOut({ ok: true, version: '1.4.0' });
    if (action === 'syncReading') return handleSyncReading(body.payload);
    if (action === 'deleteReading') return handleDeleteReading(body.payload);
    if (action === 'ocr') return handleOcr(body);
    return jsonOut({ ok: false, error: 'Неизвестное действие: ' + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
