/**
 * Buku Induk Digital - Google Apps Script Backend
 * Mendukung:
 * 1) Menampilkan antarmuka aplikasi (index.html)
 * 2) API REST (GET ?action=getData, POST simpan semua data)
 * 3) Pemanggilan langsung google.script.run (syncSaveAll / syncLoadAll)
 *
 * Sheet yang dikelola otomatis:
 * - DataSiswa   : id, nis, nisn, nama, jk, kelas, ttl, status, wali, alamat, foto
 * - NilaiRaport : studentId, nis, nama, tahunPelajaran, semester, mapel, nilai
 * - Prestasi    : id, studentId, nis, tanggal, judul, tingkat, keterangan
 * - Pengaturan  : key, value
 */

var SHEET_SISWA = 'DataSiswa';
var SHEET_NILAI = 'NilaiRaport';
var SHEET_PRESTASI = 'Prestasi';
var SHEET_PENGATURAN = 'Pengaturan';

function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'getData') {
    var data = loadAllData_();
    return ContentService
      .createTextOutput(JSON.stringify(data))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Buku Induk Digital')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  try {
    var payload = {};
    if (e && e.postData && e.postData.contents) {
      payload = JSON.parse(e.postData.contents);
    }
    var result = saveAllData_(payload);
    return ContentService
      .createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Fungsi dipanggil dari frontend melalui google.script.run
 */
function syncLoadAll() {
  return loadAllData_();
}

function syncSaveAll(payload) {
  return saveAllData_(payload);
}

/**
 * Setup awal sheet agar header dan format kolom Teks Biasa siap digunakan
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  var sSiswa = ensureSheet_(ss, SHEET_SISWA, [
    'id', 'nis', 'nisn', 'nama', 'jk', 'kelas', 'ttl', 'status', 'wali', 'alamat'
  ]);
  // Format kolom nis dan nisn sebagai Plain Text (@) agar nol di depan tidak hilang
  sSiswa.getRange('B:C').setNumberFormat('@');

  var sNilai = ensureSheet_(ss, SHEET_NILAI, [
    'studentId', 'nis', 'nama', 'tahunPelajaran', 'semester', 'mapel', 'nilai'
  ]);
  sNilai.getRange('B:B').setNumberFormat('@');

  var sPrestasi = ensureSheet_(ss, SHEET_PRESTASI, [
    'id', 'studentId', 'nis', 'tanggal', 'judul', 'tingkat', 'keterangan'
  ]);
  sPrestasi.getRange('C:C').setNumberFormat('@');

  ensureSheet_(ss, SHEET_PENGATURAN, ['key', 'value']);

  return { status: 'success', message: 'Semua sheet berhasil disiapkan.' };
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e2e8f0');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function loadAllData_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sSiswa = ss.getSheetByName(SHEET_SISWA) || ss.getSheets()[0];
  var sNilai = ss.getSheetByName(SHEET_NILAI);
  var sPrestasi = ss.getSheetByName(SHEET_PRESTASI);
  var sPengaturan = ss.getSheetByName(SHEET_PENGATURAN);

  var students = [];
  if (sSiswa && sSiswa.getLastRow() > 1) {
    var rows = sSiswa.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (!r[0] && !r[1] && !r[3]) continue;
      students.push({
        id: String(r[0] || ('S' + i)),
        nis: String(r[1] || ''),
        nisn: String(r[2] || ''),
        nama: String(r[3] || ''),
        jk: String(r[4] || 'L'),
        kelas: String(r[5] || 'Kelas 1'),
        ttl: String(r[6] || ''),
        status: String(r[7] || 'Aktif'),
        wali: String(r[8] || ''),
        alamat: String(r[9] || ''),
        foto: '',
        grades: {},
        achievements: []
      });
    }
  }

  var studentById = {};
  var studentByNis = {};
  for (var j = 0; j < students.length; j++) {
    studentById[students[j].id] = students[j];
    if (students[j].nis) studentByNis[students[j].nis] = students[j];
  }

  if (sNilai && sNilai.getLastRow() > 1) {
    var nRows = sNilai.getDataRange().getValues();
    for (var ni = 1; ni < nRows.length; ni++) {
      var nr = nRows[ni];
      var sid = String(nr[0] || '');
      var snis = String(nr[1] || '');
      var st = studentById[sid] || studentByNis[snis];
      if (!st) continue;
      var ta = String(nr[3] || '2025/2026');
      var sem = String(nr[4] || 'Semester 1 (Ganjil)');
      var mapel = String(nr[5] || '');
      var nilai = Number(nr[6]);
      if (!mapel || isNaN(nilai)) continue;
      var key = ta + '||' + sem;
      if (!st.grades[key]) st.grades[key] = {};
      st.grades[key][mapel] = nilai;
    }
  }

  if (sPrestasi && sPrestasi.getLastRow() > 1) {
    var pRows = sPrestasi.getDataRange().getValues();
    for (var pi = 1; pi < pRows.length; pi++) {
      var pr = pRows[pi];
      var psid = String(pr[1] || '');
      var pnis = String(pr[2] || '');
      var pst = studentById[psid] || studentByNis[pnis];
      if (!pst) continue;
      pst.achievements.push({
        id: String(pr[0] || ('P' + pi)),
        tanggal: String(pr[3] || ''),
        judul: String(pr[4] || ''),
        tingkat: String(pr[5] || 'Sekolah'),
        keterangan: String(pr[6] || '')
      });
    }
  }

  var settings = {};
  if (sPengaturan && sPengaturan.getLastRow() > 1) {
    var setRows = sPengaturan.getDataRange().getValues();
    for (var si = 1; si < setRows.length; si++) {
      var sk = String(setRows[si][0] || '');
      if (sk) settings[sk] = String(setRows[si][1] || '');
    }
  }

  return {
    status: 'success',
    students: students,
    settings: settings,
    syncedAt: new Date().toISOString()
  };
}

function saveAllData_(payload) {
  setupSheets();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var students = (payload && Array.isArray(payload.students)) ? payload.students : [];
  var settings = (payload && payload.settings && typeof payload.settings === 'object') ? payload.settings : null;

  // 1. Tulis DataSiswa (10 kolom utama)
  var sSiswa = ss.getSheetByName(SHEET_SISWA);
  sSiswa.clearContents();
  var siswaRows = [['id', 'nis', 'nisn', 'nama', 'jk', 'kelas', 'ttl', 'status', 'wali', 'alamat']];
  var nilaiRows = [['studentId', 'nis', 'nama', 'tahunPelajaran', 'semester', 'mapel', 'nilai']];
  var prestasiRows = [['id', 'studentId', 'nis', 'tanggal', 'judul', 'tingkat', 'keterangan']];

  for (var i = 0; i < students.length; i++) {
    var st = students[i];
    var id = String(st.id || ('S' + Date.now() + '_' + i));
    var nis = String(st.nis || '');
    var nisn = String(st.nisn || '');
    var nama = String(st.nama || '');
    siswaRows.push([
      id,
      "'" + nis,
      "'" + nisn,
      nama,
      String(st.jk || 'L'),
      String(st.kelas || ''),
      String(st.ttl || ''),
      String(st.status || 'Aktif'),
      String(st.wali || ''),
      String(st.alamat || '')
    ]);

    if (st.grades && typeof st.grades === 'object') {
      var gradeKeys = Object.keys(st.grades);
      for (var gk = 0; gk < gradeKeys.length; gk++) {
        var periodKey = gradeKeys[gk];
        var parts = periodKey.split('||');
        var ta = parts[0] || '2025/2026';
        var sem = parts[1] || 'Semester 1 (Ganjil)';
        var mapels = st.grades[periodKey] || {};
        var mapelNames = Object.keys(mapels);
        for (var mk = 0; mk < mapelNames.length; mk++) {
          var m = mapelNames[mk];
          var val = mapels[m];
          if (val === '' || val === null || typeof val === 'undefined') continue;
          nilaiRows.push([id, "'" + nis, nama, ta, sem, m, Number(val)]);
        }
      }
    }

    if (Array.isArray(st.achievements)) {
      for (var ak = 0; ak < st.achievements.length; ak++) {
        var ac = st.achievements[ak];
        prestasiRows.push([
          String(ac.id || ('P' + Date.now() + '_' + ak)),
          id,
          "'" + nis,
          String(ac.tanggal || ''),
          String(ac.judul || ''),
          String(ac.tingkat || ''),
          String(ac.keterangan || '')
        ]);
      }
    }
  }

  sSiswa.getRange(1, 1, siswaRows.length, siswaRows[0].length).setValues(siswaRows);
  sSiswa.getRange('B:C').setNumberFormat('@');
  sSiswa.getRange(1, 1, 1, siswaRows[0].length).setFontWeight('bold').setBackground('#e2e8f0');

  var sNilai = ss.getSheetByName(SHEET_NILAI);
  sNilai.clearContents();
  sNilai.getRange(1, 1, nilaiRows.length, nilaiRows[0].length).setValues(nilaiRows);
  sNilai.getRange('B:B').setNumberFormat('@');
  sNilai.getRange(1, 1, 1, nilaiRows[0].length).setFontWeight('bold').setBackground('#e2e8f0');

  var sPrestasi = ss.getSheetByName(SHEET_PRESTASI);
  sPrestasi.clearContents();
  sPrestasi.getRange(1, 1, prestasiRows.length, prestasiRows[0].length).setValues(prestasiRows);
  sPrestasi.getRange('C:C').setNumberFormat('@');
  sPrestasi.getRange(1, 1, 1, prestasiRows[0].length).setFontWeight('bold').setBackground('#e2e8f0');

  if (settings) {
    var sPengaturan = ss.getSheetByName(SHEET_PENGATURAN);
    sPengaturan.clearContents();
    var setRows = [['key', 'value']];
    var keys = Object.keys(settings);
    for (var sk = 0; sk < keys.length; sk++) {
      var k = keys[sk];
      // Lewati data base64 yang sangat besar agar batas sel Sheets tidak terlampaui
      var v = String(settings[k] || '');
      if (v.length > 45000) continue;
      setRows.push([k, v]);
    }
    sPengaturan.getRange(1, 1, setRows.length, 2).setValues(setRows);
    sPengaturan.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#e2e8f0');
  }

  return {
    status: 'success',
    message: 'Berhasil mencadangkan ' + students.length + ' siswa, ' + (nilaiRows.length - 1) + ' nilai, dan ' + (prestasiRows.length - 1) + ' prestasi.',
    count: students.length,
    syncedAt: new Date().toISOString()
  };
}
