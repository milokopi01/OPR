/**
 * ============================================================================
 * OPR Digital Pro — Video ke Google Drive + Kod QR + Pangkalan Data OPR Master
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
 *  5. URL Web App (.../exec) SUDAH dimasukkan dalam kod app (baris 6 index.html)
 *     — pengguna app tidak perlu tampal apa-apa dan tidak nampak URL itu.
 *  6. KEMAS KINI: Deploy → Manage deployments → pensel pada deployment sedia
 *     ada → Version: New version → Deploy (URL kekal sama).
 *
 *  ⚠ JANGAN muat naik fail Code.gs ini ke repo GitHub awam — ia hanya untuk
 *    Apps Script. PIN Master Admin ada di dalam fail ini.
 *
 * VIDEO (tab _VIDEO / _VIDEO_UPLOAD):
 *  - Video dimuat naik dari telefon ke folder Google Drive ini secara berperingkat
 *    (2MB setiap bahagian, sesi "resumable" Google Drive — tiada had saiz dari
 *    pihak app; fail besar dibahagi dan dihantar bahagian demi bahagian):
 *     https://drive.google.com/drive/folders/1l6_4MLXbl5bOxyeDMQ4A13RRNil6usu1
 *  - Fail siap dimuat naik akan dibuka untuk "Anyone with the link" (boleh tonton),
 *    pautannya direkod dalam tab _VIDEO dan kod QR dijana dalam app OPR.
 *
 * PRIVASI VIDEO SETIAP PENGGUNA:
 *  - Setiap telefon ada ID pelanggan rawak sendiri (opr_client_id) yang dijana
 *    sekali dan disimpan dalam telefon itu sahaja — ID ini tidak dipaparkan.
 *  - Setiap video direkod dengan CLIENT_ID pemiliknya. listVideos hanya
 *    pulangkan video milik ID itu — pengguna lain TIDAK nampak pautan video anda.
 *  - Padam video dan sambung sesi muat naik hanya dibenarkan untuk pemiliknya.
 *  - Folder Drive tetap satu (milik Naim) supaya QR boleh dimain — tapi app
 *    tidak pernah papar isi folder atau pautan video pengguna lain.
 *
 * VIDEO TERKINI DI ATAS:
 *  - Baris video baharu disisip di ATAS (baris 2) dalam tab _VIDEO — video
 *    terkini sentiasa di atas sekali dalam senarai Sheet. Dalam aplikasi
 *    Google Drive pula, susunan "Last modified" (lalai) juga letak fail
 *    terbaharu di atas — klik "Last modified" jika paparan folder berubah.
 *
 * PANGKALAN DATA OPR MASTER (tab _OPR):
 *  - Setiap OPR yang disimpan pengguna disandarkan SENYAP ke tab _OPR —
 *    satu salinan dalam peranti pengguna, satu salinan di sini. App tidak
 *    tunjuk apa-apa kepada pengguna tentang sandaran ini.
 *  - Rekod penuh (teks + gambar + video + design) dibahagi kepada bahagian
 *    40,000 aksara setiap baris (had sel Google Sheet 50,000 aksara).
 *  - Hanya Master Admin (PIN 202020) boleh melihat koleksi ini: listOPR,
 *    getOPR dan deleteOPR semuanya semak PIN di pihak server. PIN ini
 *    HANYA ada dalam fail ini — ia tidak ditulis dalam kod app.
 *  - Master boleh buka mana-mana OPR dalam app untuk diedit, dijana semula
 *    (Jana semula) dan dieksport PDF untuk dicetak.
 *
 * NOTA HAD SAIZ & GOOGLE:
 *  - App ini TIADA had saiz video — video sebesar mana pun dimuat naik
 *    berperingkat (2MB setiap bahagian) melalui sesi resumable Drive.
 *  - Jika muat naik terputus (internet putus / app tertutup), tekan "Cuba
 *    semula" — app sambung dari bahagian terakhir (resumeUpload), bukan
 *    dari awal. Sesi lama disimpan dalam tab _VIDEO_UPLOAD.
 *  - Had praktikal dari Google: Apps Script hadkan panggilan UrlFetch
 *    kepada 20,000 sehari (akaun Gmail percuma) dan setiap panggilan pula
 *    — video yang sangat besar guna banyak panggilan. Jika kuota harian
 *    habis, sambung semula keesokan hari; bahagian yang sudah naik kekal.
 *  - Jika video terlalu besar dan gagal, muat naik video itu terus ke
 *    folder Drive di atas secara manual, kemudian dalam app guna
 *    "Tambah Pautan Video" — tampal pautan Drive, QR tetap dijana.
 * ============================================================================
 */
const SHEET_ID = '1phacGb3KogkESBlKV5ZO4GwgGDAgb9o9LOKSLl_IiSA';
const DRIVE_FOLDER_ID = '1l6_4MLXbl5bOxyeDMQ4A13RRNil6usu1';
const CHUNK_SIZE = 2 * 1024 * 1024; // 2MB setiap bahagian
const TAB_VIDEO = '_VIDEO';
const TAB_UPLOAD = '_VIDEO_UPLOAD';
const VIDEO_HEADERS = ['ID', 'NAMA', 'SAIZ_MB', 'MIME', 'DRIVE_FILE_ID', 'PAUTAN', 'TARIKH', 'CLIENT_ID'];
const UPLOAD_HEADERS = ['UPLOAD_ID', 'NAMA', 'MIME', 'SAIZ', 'JUMLAH_BAHAGIAN', 'DITERIMA', 'SESSION_URL', 'STATUS', 'TARIKH', 'CLIENT_ID'];
const TAB_OPR = '_OPR';
const OPR_HEADERS = ['ID', 'CLIENT_ID', 'TAJUK', 'SEKOLAH', 'TARIKH', 'KEMASKINI', 'BAHAGIAN', 'JSON'];
const OPR_CHUNK = 40000; // aksara setiap baris (had sel Sheet 50,000)
const MASTER_PIN = '202020'; // PIN Master Admin — hanya dalam fail ini

function doGet(e) {
  return json_({ status: 'ok', app: 'OPR Digital Pro — Video + Pangkalan Data OPR', folderId: DRIVE_FOLDER_ID, masa: new Date().toISOString() });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var action = body.action || '';
    if (action === 'initUpload') return json_(initUpload_(body));
    if (action === 'resumeUpload') return json_(resumeUpload_(body));
    if (action === 'uploadChunk') return json_(uploadChunk_(body));
    if (action === 'listVideos') return json_(listVideos_(body.clientId));
    if (action === 'deleteVideo') return json_(deleteVideo_(body));
    if (action === 'saveOPR') return json_(saveOPR_(body));
    if (action === 'listOPR') return json_(listOPR_(body.pin));
    if (action === 'getOPR') return json_(getOPR_(body.pin, body.id));
    if (action === 'deleteOPR') return json_(deleteOPR_(body.pin, body.id));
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
  if (!sh) sh = ss.insertSheet(name);
  ensureHeaders_(sh, headers);
  return sh;
}

// Tambah lajur baharu pada tab lama (jika belum ada) tanpa usik data sedia ada.
function ensureHeaders_(sh, headers) {
  if (sh.getLastRow() === 0) { sh.appendRow(headers); return; }
  var row = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (!row[i]) sh.getRange(1, i + 1).setValue(headers[i]);
  }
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
  var clientId = String(b.clientId || '');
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
  sh.appendRow([uploadId, name, mime, size, totalChunks, 0, sessionUrl, 'memulakan', new Date().toISOString(), clientId]);
  return { ok: true, uploadId: uploadId, totalChunks: totalChunks, chunkSize: CHUNK_SIZE };
}

/** Cari sesi muat naik yang belum siap (nama + saiz + pemilik sama) untuk disambung. */
function resumeUpload_(b) {
  var name = String(b.name || '');
  var size = Number(b.size || 0);
  var clientId = String(b.clientId || '');
  if (!name || !size) throw new Error('Nama atau saiz video tiada.');
  var sh = sheet_(TAB_UPLOAD, UPLOAD_HEADERS);
  var vals = sh.getDataRange().getValues();
  for (var i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][1]) === name && Number(vals[i][3]) === size && String(vals[i][9] || '') === clientId) {
      var status = String(vals[i][7] || '');
      if (status === 'memulakan' || status === 'memuat naik') {
        return { ok: true, found: true, uploadId: String(vals[i][0]), received: Number(vals[i][5] || 0), totalChunks: Number(vals[i][4] || 0), chunkSize: CHUNK_SIZE };
      }
    }
  }
  return { ok: true, found: false };
}

/** Hantar satu bahagian (chunk) video ke sesi Drive. */
function uploadChunk_(b) {
  var uploadId = String(b.uploadId || '');
  var index = Number(b.index || 0);
  var data = String(b.data || '');
  var clientId = String(b.clientId || '');
  if (!uploadId || !data) throw new Error('Bahagian tidak lengkap.');
  var sh = sheet_(TAB_UPLOAD, UPLOAD_HEADERS);
  var row = findRow_(sh, 1, uploadId);
  if (row < 0) throw new Error('Sesi muat naik tidak dijumpai. Mula semula.');
  var vals = sh.getRange(row, 1, 1, 10).getValues()[0];
  var owner = String(vals[9] || '');
  if (owner && owner !== clientId) throw new Error('Sesi muat naik ini bukan milik anda.');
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
    // Video terkini disisip di ATAS (baris 2) — bukan di bawah.
    var vsh = sheet_(TAB_VIDEO, VIDEO_HEADERS);
    vsh.insertRowAfter(1);
    vsh.getRange(2, 1, 1, VIDEO_HEADERS.length).setValues([[uploadId, vals[1], (size / 1048576).toFixed(2), mime, fileId, viewLink, new Date().toISOString(), clientId || owner]]);
    sh.getRange(row, 6).setValue(totalChunks);
    sh.getRange(row, 8).setValue('siap');
    return { ok: true, done: true, fileId: fileId, viewLink: viewLink };
  }
  throw new Error('Drive tolak bahagian (HTTP ' + code + '): ' + resp.getContentText().slice(0, 300));
}

/** Senarai video MILIK pemanggil sahaja — pengguna lain tidak nampak. */
function listVideos_(clientId) {
  var sh = sheet_(TAB_VIDEO, VIDEO_HEADERS);
  var vals = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    if (!vals[i][0]) continue;
    if (String(vals[i][7] || '') !== String(clientId || '')) continue;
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

/** Padam video — hanya pemiliknya boleh padam. */
function deleteVideo_(b) {
  var fileId = String(b.fileId || '');
  var clientId = String(b.clientId || '');
  if (!fileId) throw new Error('ID fail tiada.');
  var sh = sheet_(TAB_VIDEO, VIDEO_HEADERS);
  var row = findRow_(sh, 5, fileId);
  if (row < 0) throw new Error('Video tidak dijumpai.');
  var owner = String(sh.getRange(row, 8).getValue() || '');
  if (owner && owner !== clientId) throw new Error('Video ini bukan milik anda.');
  try { DriveApp.getFileById(fileId).setTrashed(true); } catch (err) { /* fail mungkin sudah tiada */ }
  sh.deleteRow(row);
  return { ok: true };
}

// ============================================================================
// PANGKALAN DATA OPR MASTER (tab _OPR)
// ============================================================================

function checkMasterPin_(pin) {
  if (String(pin || '') !== MASTER_PIN) throw new Error('PIN Master Admin salah.');
}

/** Cari semua baris milik satu OPR (nombor baris 1-based). */
function findOprRows_(sh, id) {
  var last = sh.getLastRow();
  if (last <= 1) return [];
  var ids = sh.getRange(1, 1, last, 1).getValues();
  var rows = [];
  for (var i = 1; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) rows.push(i + 1);
  }
  return rows;
}

/** Padam blok baris satu OPR (sekali gus jika bersebelahan). */
function deleteOprBlock_(sh, id) {
  var rows = findOprRows_(sh, id);
  if (!rows.length) return 0;
  var contiguous = true;
  for (var j = 1; j < rows.length; j++) {
    if (rows[j] !== rows[j - 1] + 1) { contiguous = false; break; }
  }
  if (contiguous) {
    sh.deleteRows(rows[0], rows.length);
  } else {
    for (var k = rows.length - 1; k >= 0; k--) sh.deleteRow(rows[k]);
  }
  return rows.length;
}

/** Simpan senyap satu OPR penuh (ganti salinan lama jika sudah wujud). */
function saveOPR_(b) {
  var rec = b.record;
  if (!rec || !rec.id) throw new Error('Rekod OPR tidak lengkap.');
  var clientId = String(b.clientId || rec.clientId || '');
  var od = rec.oprData || {};
  var tajuk = String(od.tajuk || '');
  var sekolah = String(od.schoolName || '');
  var tarikh = String(od.tarikh || '');
  var kemaskini = String(rec.updatedAt || new Date().toISOString());
  var json = JSON.stringify(rec);
  var parts = [];
  for (var i = 0; i < json.length; i += OPR_CHUNK) parts.push(json.slice(i, i + OPR_CHUNK));
  var sh = sheet_(TAB_OPR, OPR_HEADERS);
  deleteOprBlock_(sh, rec.id);
  var startRow = sh.getLastRow() + 1;
  var rows = parts.map(function (chunk, idx) {
    return [String(rec.id), clientId, tajuk, sekolah, tarikh, kemaskini, idx, chunk];
  });
  sh.getRange(startRow, 1, rows.length, OPR_HEADERS.length).setValues(rows);
  return { ok: true, id: String(rec.id), bahagian: parts.length, saizKb: Math.round(json.length / 1024) };
}

/** Senarai koleksi OPR (metadata sahaja) — Master Admin sahaja, terkini dahulu. */
function listOPR_(pin) {
  checkMasterPin_(pin);
  var sh = sheet_(TAB_OPR, OPR_HEADERS);
  var last = sh.getLastRow();
  if (last <= 1) return { ok: true, opr: [] };
  var vals = sh.getRange(1, 1, last, 7).getValues();
  var map = {};
  for (var i = 1; i < vals.length; i++) {
    var id = String(vals[i][0] || '');
    if (!id) continue;
    if (!map[id]) {
      map[id] = {
        id: id,
        clientId: String(vals[i][1] || ''),
        tajuk: String(vals[i][2] || ''),
        sekolah: String(vals[i][3] || ''),
        tarikh: String(vals[i][4] || ''),
        kemaskini: String(vals[i][5] || ''),
        bahagian: 0
      };
    }
    map[id].bahagian = Math.max(map[id].bahagian, Number(vals[i][6] || 0) + 1);
  }
  var out = Object.keys(map).map(function (k) { return map[k]; });
  out.sort(function (a, b) { return String(b.kemaskini).localeCompare(String(a.kemaskini)); });
  return { ok: true, opr: out };
}

/** Ambil satu OPR penuh (cantum semula bahagian) — Master Admin sahaja. */
function getOPR_(pin, id) {
  checkMasterPin_(pin);
  if (!id) throw new Error('ID OPR tiada.');
  var sh = sheet_(TAB_OPR, OPR_HEADERS);
  var rows = findOprRows_(sh, id);
  if (!rows.length) throw new Error('OPR tidak dijumpai.');
  var parts = rows.map(function (r) {
    var v = sh.getRange(r, 7, 1, 2).getValues()[0];
    return { bahagian: Number(v[0] || 0), json: String(v[1] || '') };
  });
  parts.sort(function (a, b) { return a.bahagian - b.bahagian; });
  var json = parts.map(function (p) { return p.json; }).join('');
  var rec = JSON.parse(json);
  return { ok: true, record: rec };
}

/** Padam satu OPR dari pangkalan data — Master Admin sahaja. */
function deleteOPR_(pin, id) {
  checkMasterPin_(pin);
  if (!id) throw new Error('ID OPR tiada.');
  var sh = sheet_(TAB_OPR, OPR_HEADERS);
  var n = deleteOprBlock_(sh, id);
  if (!n) throw new Error('OPR tidak dijumpai.');
  return { ok: true, dipadam: n };
}
