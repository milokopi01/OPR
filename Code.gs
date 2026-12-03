/**
 * ============================================================================
 * OPR Digital Pro — Video ke Google Drive + Kod QR
 * ============================================================================
 * CARA PASANG (sekali sahaja):
 *  1. Buka Google Sheet ini:
 *     https://docs.google.com/spreadsheets/d/1phacGb3KogkESBlKV5ZO4GwgGDAgb9o9LOKSLl_IiSA/edit
 *  2. Menu Extensions → Apps Script.
 *  3. Padam semua kod lama, tampal fail Code.gs ini.
 *  4. Deploy → New deployment → pilih "Web app".
 *     - Execute as: Me
 *     - Who has access: Anyone
 *     → Deploy → benarkan akses (Google akan minta kebenaran Drive + Sheet).
 *  5. Salin URL Web App (.../exec).
 *  6. Dalam app OPR → Langkah 4 (Video & Kod QR) → tampal URL itu → Simpan URL.
 *
 * CARA KERJA:
 *  - Video dimuat naik dari telefon ke folder Google Drive ini secara berperingkat
 *    (2MB setiap bahagian, sesi "resumable" Google Drive — tiada had saiz dari
 *    pihak app; fail besar dibahagi dan dihantar bahagian demi bahagian):
 *     https://drive.google.com/drive/folders/1l6_4MLXbl5bOxyeDMQ4A13RRNil6usu1
 *  - Fail siap dimuat naik akan dibuka untuk "Anyone with the link" (boleh tonton),
 *    pautannya direkod dalam tab _VIDEO dan kod QR dijana dalam app OPR.
 *  - Tab _VIDEO_UPLOAD merekod setiap sesi muat naik (untuk semakan jika gagal).
 *
 * NOTA HAD GOOGLE:
 *  - Apps Script ada had harian Google (cth. UrlFetch). Video biasa telefon
 *    (puluhan–ratusan MB) tiada masalah. Jika video terlalu besar dan gagal,
 *    muat naik video itu terus ke folder Drive di atas secara manual, kemudian
 *    dalam app guna "Tambah Pautan Video" — tampal pautan Drive, QR tetap dijana.
 * ============================================================================
 */
const SHEET_ID = '1phacGb3KogkESBlKV5ZO4GwgGDAgb9o9LOKSLl_IiSA';
const DRIVE_FOLDER_ID = '1l6_4MLXbl5bOxyeDMQ4A13RRNil6usu1';
const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB setiap bahagian
const TAB_VIDEO = '_VIDEO';
const TAB_UPLOAD = '_VIDEO_UPLOAD';
const VIDEO_HEADERS = ['ID', 'NAMA', 'SAIZ_MB', 'MIME', 'DRIVE_FILE_ID', 'PAUTAN', 'TARIKH'];
const UPLOAD_HEADERS = ['UPLOAD_ID', 'NAMA', 'MIME', 'SAIZ', 'JUMLAH_BAHAGIAN', 'DITERIMA', 'SESSION_URL', 'STATUS', 'TARIKH'];

function doGet(e) {
  return json_({ status: 'ok', app: 'OPR Digital Pro — Video', folderId: DRIVE_FOLDER_ID, masa: new Date().toISOString() });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var action = body.action || '';
    if (action === 'initUpload') return json_(initUpload_(body));
    if (action === 'uploadChunk') return json_(uploadChunk_(body));
    if (action === 'listVideos') return json_(listVideos_());
    if (action === 'deleteVideo') return json_(deleteVideo_(body));
    return json_({ ok: false, error: 'Tindakan tidak dikenali: ' + action });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ss_() { return SpreadsheetApp.openById(SHEET_ID); }

function sheet_(name, headers) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
  }
  return sh;
}

function findRow_(sh, col, value) {
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (String(vals[i][col - 1]) === String(value)) return i + 1; // nombor baris (1-based)
  }
  return -1;
}

/** Mula sesi muat naik berterusan (resumable) Google Drive. */
function initUpload_(b) {
  var name = String(b.name || 'video.mp4');
  var mime = String(b.mimeType || 'video/mp4');
  var size = Number(b.size || 0);
  if (!size || size <= 0) throw new Error('Saiz video tidak sah.');
  var totalChunks = Math.ceil(size / CHUNK_SIZE);
  var uploadId = 'up_' + new Date().getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  var token = ScriptApp.getOAuthToken();
  var meta = { name: name, mimeType: mime, parents: [DRIVE_FOLDER_ID] };
  var resp = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true', {
    method: 'post',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mime,
      'X-Upload-Content-Length': String(size)
    },
    payload: JSON.stringify(meta),
    muteHttpExceptions: true
  });
  if (resp.getResponseCode() < 200 || resp.getResponseCode() >= 300) {
    throw new Error('Gagal buka sesi Drive (HTTP ' + resp.getResponseCode() + '): ' + resp.getContentText().slice(0, 300));
  }
  var headers = resp.getHeaders();
  var sessionUrl = headers['Location'] || headers['location'];
  if (!sessionUrl) throw new Error('Drive tidak beri URL sesi muat naik.');
  var sh = sheet_(TAB_UPLOAD, UPLOAD_HEADERS);
  sh.appendRow([uploadId, name, mime, size, totalChunks, 0, sessionUrl, 'memulakan', new Date().toISOString()]);
  return { ok: true, uploadId: uploadId, totalChunks: totalChunks, chunkSize: CHUNK_SIZE };
}

/** Hantar satu bahagian (chunk) video ke sesi Drive. */
function uploadChunk_(b) {
  var uploadId = String(b.uploadId || '');
  var index = Number(b.index || 0);
  var data = String(b.data || '');
  if (!uploadId || !data) throw new Error('Bahagian tidak lengkap.');
  var sh = sheet_(TAB_UPLOAD, UPLOAD_HEADERS);
  var row = findRow_(sh, 1, uploadId);
  if (row < 0) throw new Error('Sesi muat naik tidak dijumpai. Mula semula.');
  var vals = sh.getRange(row, 1, 1, 9).getValues()[0];
  var size = Number(vals[3]);
  var totalChunks = Number(vals[4]);
  var sessionUrl = String(vals[6]);
  var mime = String(vals[2]);
  var bytes = Utilities.base64Decode(data);
  var start = index * CHUNK_SIZE;
  var end = Math.min(start + bytes.length, size) - 1;
  var token = ScriptApp.getOAuthToken();
  var resp = UrlFetchApp.fetch(sessionUrl, {
    method: 'put',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size
    },
    payload: Utilities.newBlob(bytes, mime),
    muteHttpExceptions: true
  });
  var code = resp.getResponseCode();
  if (code === 308) {
    // Bahagian diterima, sesi belum lengkap.
    sh.getRange(row, 6).setValue(index + 1);
    sh.getRange(row, 8).setValue('memuat naik');
    return { ok: true, done: false, received: index + 1, totalChunks: totalChunks };
  }
  if (code >= 200 && code < 300) {
    // Bahagian akhir — fail lengkap di Drive.
    var file = JSON.parse(resp.getContentText() || '{}');
    var fileId = file.id;
    if (!fileId) throw new Error('Drive tidak beri ID fail.');
    DriveApp.getFileById(fileId).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    var viewLink = file.webViewLink || ('https://drive.google.com/file/d/' + fileId + '/view');
    var vsh = sheet_(TAB_VIDEO, VIDEO_HEADERS);
    vsh.appendRow([uploadId, vals[1], (size / 1048576).toFixed(2), mime, fileId, viewLink, new Date().toISOString()]);
    sh.getRange(row, 6).setValue(totalChunks);
    sh.getRange(row, 8).setValue('siap');
    return { ok: true, done: true, fileId: fileId, viewLink: viewLink };
  }
  throw new Error('Drive tolak bahagian (HTTP ' + code + '): ' + resp.getContentText().slice(0, 300));
}

/** Senarai semua video yang sudah dimuat naik. */
function listVideos_() {
  var sh = sheet_(TAB_VIDEO, VIDEO_HEADERS);
  var vals = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    if (!vals[i][0]) continue;
    out.push({
      id: String(vals[i][0]),
      name: String(vals[i][1]),
      sizeMb: String(vals[i][2]),
      mime: String(vals[i][3]),
      fileId: String(vals[i][4]),
      url: String(vals[i][5]),
      tarikh: String(vals[i][6])
    });
  }
  return { ok: true, videos: out };
}

/** Padam video (fail Drive + baris rekod). */
function deleteVideo_(b) {
  var fileId = String(b.fileId || '');
  if (!fileId) throw new Error('ID fail tiada.');
  try { DriveApp.getFileById(fileId).setTrashed(true); } catch (err) { /* fail mungkin sudah tiada */ }
  var sh = sheet_(TAB_VIDEO, VIDEO_HEADERS);
  var row = findRow_(sh, 5, fileId);
  if (row > 0) sh.deleteRow(row);
  return { ok: true };
}
