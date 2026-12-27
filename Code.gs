/**
 * Buku Induk Digital - Multi-Tenant Google Apps Script Backend
 *
 * Fitur Keamanan & Multi-Tenant:
 * 1) Dashboard Publik (?action=publicSummary) hanya mengembalikan ringkasan agregat
 *    (jumlah sekolah & total siswa per sekolah), TANPA data pribadi siswa.
 * 2) Login menggunakan Google Identity Services (akun @*.belajar.id).
 *    Verifikasi ID Token dilakukan di sisi server (oauth2.googleapis.com/tokeninfo).
 * 3) Isolasi data per tenant (tenantId = email pengguna terverifikasi).
 *    Setiap pengguna memiliki profil sekolah, DataSiswa, NilaiRaport, Prestasi,
 *    dan Pengaturan Sekolah sendiri.
 * 4) Pengaturan Sistem (Google Client ID, daftar semua tenant) hanya dapat diakses
 *    oleh Super Admin (SUPER_ADMIN_EMAIL).
 * 5) Menggunakan LockService agar penyimpanan bersamaan dari banyak sekolah aman.
 *
 * Sheet yang dikelola otomatis:
 * - Tenants     : tenantId, email, namaLengkap, schoolName, schoolAddr, role, createdAt, updatedAt
 * - DataSiswa   : tenantId, id, nis, nisn, nama, jk, kelas, ttl, status, wali, alamat
 * - NilaiRaport : tenantId, studentId, nis, nama, tahunPelajaran, semester, mapel, nilai
 * - Prestasi    : tenantId, id, studentId, nis, tanggal, judul, tingkat, keterangan
 * - Pengaturan  : tenantId, key, value
 */

var SUPER_ADMIN_EMAIL = 'heriku.ptikhamzanwadi@gmail.com';
var DEFAULT_GOOGLE_CLIENT_ID = '1077485464815-bninrvak7re372u841b26cnkk7va6dn8.apps.googleusercontent.com';

var SHEET_TENANTS = 'Tenants';
var SHEET_SISWA = 'DataSiswa';
var SHEET_NILAI = 'NilaiRaport';
var SHEET_PRESTASI = 'Prestasi';
var SHEET_PENGATURAN = 'Pengaturan';

var HEADERS_TENANTS = ['tenantId', 'email', 'namaLengkap', 'schoolName', 'schoolAddr', 'role', 'createdAt', 'updatedAt'];
var HEADERS_SISWA = ['tenantId', 'id', 'nis', 'nisn', 'nama', 'jk', 'kelas', 'ttl', 'status', 'wali', 'alamat'];
var HEADERS_NILAI = ['tenantId', 'studentId', 'nis', 'nama', 'tahunPelajaran', 'semester', 'mapel', 'nilai'];
var HEADERS_PRESTASI = ['tenantId', 'id', 'studentId', 'nis', 'tanggal', 'judul', 'tingkat', 'keterangan'];
var HEADERS_PENGATURAN = ['tenantId', 'key', 'value'];

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : '';

  if (action === 'publicSummary') {
    return jsonOutput_(getPublicSummary_());
  }

  if (action === 'systemInfo') {
    var props = PropertiesService.getScriptProperties();
    return jsonOutput_({
      status: 'success',
      googleClientId: props.getProperty('GOOGLE_CLIENT_ID') || DEFAULT_GOOGLE_CLIENT_ID || '',
      allowedDomain: 'belajar.id'
    });
  }

  // Endpoint lama getData dinonaktifkan untuk publik agar data pribadi siswa aman
  if (action === 'getData') {
    return jsonOutput_({
      status: 'error',
      code: 'AUTH_REQUIRED',
      message: 'Endpoint publik tidak mengembalikan data pribadi siswa. Silakan login menggunakan akun belajar.id.'
    });
  }

  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Buku Induk Digital (Multi-Tenant)')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function doPost(e) {
  try {
    var payload = {};
    if (e && e.postData && e.postData.contents) {
      payload = JSON.parse(e.postData.contents);
    }
    var action = payload.action || '';

    if (action === 'publicSummary') {
      return jsonOutput_(getPublicSummary_());
    }

    // Semua aksi tenant & admin WAJIB membawa idToken Google yang valid
    var user = verifyGoogleIdToken_(payload.idToken || '');
    if (!user.ok) {
      return jsonOutput_({ status: 'error', code: 'UNAUTHORIZED', message: user.message });
    }

    if (action === 'loadTenant') {
      return jsonOutput_(loadTenantData_(user));
    }

    if (action === 'saveTenant') {
      return jsonOutput_(saveTenantData_(user, payload));
    }

    if (action === 'saveSystemConfig') {
      if (!user.isSuperAdmin) {
        return jsonOutput_({ status: 'error', code: 'FORBIDDEN', message: 'Hanya Admin yang dapat mengubah pengaturan sistem.' });
      }
      var props = PropertiesService.getScriptProperties();
      if (typeof payload.googleClientId === 'string') {
        props.setProperty('GOOGLE_CLIENT_ID', payload.googleClientId.trim());
      }
      return jsonOutput_({ status: 'success', message: 'Pengaturan sistem berhasil disimpan.' });
    }

    if (action === 'addAdminEmail') {
      if (!user.isSuperAdmin) {
        return jsonOutput_({ status: 'error', code: 'FORBIDDEN', message: 'Hanya Admin yang dapat menambahkan email admin.' });
      }
      return jsonOutput_(addAdminEmail_(payload.email || ''));
    }

    if (action === 'removeAdminEmail') {
      if (!user.isSuperAdmin) {
        return jsonOutput_({ status: 'error', code: 'FORBIDDEN', message: 'Hanya Admin yang dapat menghapus email admin.' });
      }
      return jsonOutput_(removeAdminEmail_(payload.email || ''));
    }

    return jsonOutput_({ status: 'error', message: 'Aksi tidak dikenali: ' + action });
  } catch (err) {
    return jsonOutput_({ status: 'error', message: err.toString() });
  }
}

function jsonOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Verifikasi Google ID Token di sisi server (Google Identity Services)
 */
function getAdminEmails_() {
  var owner = SUPER_ADMIN_EMAIL.toLowerCase();
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('ADMIN_EMAILS') || '[]';
  var list = [];
  try {
    var parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (var i = 0; i < parsed.length; i++) {
        var em = String(parsed[i] || '').trim().toLowerCase();
        if (em && list.indexOf(em) === -1) list.push(em);
      }
    }
  } catch (e) {}
  if (list.indexOf(owner) === -1) list.unshift(owner);
  return list;
}

function addAdminEmail_(rawEmail) {
  var email = String(rawEmail || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return { status: 'error', message: 'Format email tidak valid.' };
  }
  var list = getAdminEmails_();
  if (list.indexOf(email) !== -1) {
    return { status: 'error', message: 'Email tersebut sudah terdaftar sebagai admin.' };
  }
  list.push(email);
  PropertiesService.getScriptProperties().setProperty('ADMIN_EMAILS', JSON.stringify(list));
  return { status: 'success', message: 'Berhasil menambahkan admin: ' + email, adminEmails: list };
}

function removeAdminEmail_(rawEmail) {
  var email = String(rawEmail || '').trim().toLowerCase();
  if (email === SUPER_ADMIN_EMAIL.toLowerCase()) {
    return { status: 'error', message: 'Pemilik utama sistem tidak dapat dihapus dari daftar admin.' };
  }
  var list = getAdminEmails_().filter(function(em) { return em !== email; });
  PropertiesService.getScriptProperties().setProperty('ADMIN_EMAILS', JSON.stringify(list));
  return { status: 'success', message: 'Admin dihapus: ' + email, adminEmails: list };
}

function verifyGoogleIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    return { ok: false, message: 'Token login tidak ditemukan. Silakan login kembali.' };
  }

  var resp = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken),
    { muteHttpExceptions: true }
  );

  if (resp.getResponseCode() !== 200) {
    return { ok: false, message: 'Token login tidak valid atau sudah kedaluwarsa.' };
  }

  var info = JSON.parse(resp.getContentText() || '{}');
  var email = String(info.email || '').trim().toLowerCase();
  var verified = (info.email_verified === true || info.email_verified === 'true');
  var exp = Number(info.exp || 0);
  var nowSec = Math.floor(Date.now() / 1000);

  if (!email || !verified) {
    return { ok: false, message: 'Email Google belum terverifikasi.' };
  }
  if (exp && exp < nowSec) {
    return { ok: false, message: 'Sesi login telah berakhir. Silakan login kembali.' };
  }

  var props = PropertiesService.getScriptProperties();
  var expectedClientId = (props.getProperty('GOOGLE_CLIENT_ID') || DEFAULT_GOOGLE_CLIENT_ID || '').trim();
  if (expectedClientId && String(info.aud || '').trim() !== expectedClientId) {
    return { ok: false, message: 'Client ID token tidak cocok dengan aplikasi ini.' };
  }

  var adminEmails = getAdminEmails_();
  var isPrimaryOwner = (email === SUPER_ADMIN_EMAIL.toLowerCase());
  var isSuperAdmin = (adminEmails.indexOf(email) !== -1);
  var isBelajarId = /^[^@\s]+@([a-z0-9-]+\.)*belajar\.id$/i.test(email);

  if (!isBelajarId && !isSuperAdmin) {
    return {
      ok: false,
      message: 'Akses ditolak. Gunakan akun resmi belajar.id (@*.belajar.id). Email Anda: ' + email
    };
  }

  return {
    ok: true,
    tenantId: email,
    email: email,
    name: String(info.name || email.split('@')[0]),
    picture: String(info.picture || ''),
    isSuperAdmin: isSuperAdmin,
    role: isPrimaryOwner ? 'superadmin' : (isSuperAdmin ? 'admin' : 'tenant')
  };
}

/**
 * Setup awal & migrasi otomatis dari skema lama (tanpa tenantId) ke skema multi-tenant
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  ensureSheet_(ss, SHEET_TENANTS, HEADERS_TENANTS);

  var sSiswa = ensureSheet_(ss, SHEET_SISWA, HEADERS_SISWA);
  migrateLegacySheetIfNeeded_(sSiswa, HEADERS_SISWA);
  sSiswa.getRange('C:D').setNumberFormat('@');

  var sNilai = ensureSheet_(ss, SHEET_NILAI, HEADERS_NILAI);
  migrateLegacySheetIfNeeded_(sNilai, HEADERS_NILAI);
  sNilai.getRange('C:C').setNumberFormat('@');

  var sPrestasi = ensureSheet_(ss, SHEET_PRESTASI, HEADERS_PRESTASI);
  migrateLegacySheetIfNeeded_(sPrestasi, HEADERS_PRESTASI);
  sPrestasi.getRange('D:D').setNumberFormat('@');

  var sPengaturan = ensureSheet_(ss, SHEET_PENGATURAN, HEADERS_PENGATURAN);
  migrateLegacySheetIfNeeded_(sPengaturan, HEADERS_PENGATURAN);

  return { status: 'success', message: 'Semua sheet multi-tenant siap digunakan.' };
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

/**
 * Jika sheet lama belum punya kolom "tenantId" di kolom A,
 * sisipkan kolom A dan isi data lama dengan SUPER_ADMIN_EMAIL.
 */
function migrateLegacySheetIfNeeded_(sheet, expectedHeaders) {
  if (sheet.getLastRow() === 0) return;
  var firstHeader = String(sheet.getRange(1, 1).getValue() || '').trim();
  if (firstHeader === 'tenantId') return;

  sheet.insertColumnBefore(1);
  sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold').setBackground('#e2e8f0');

  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    var tenantVals = [];
    for (var i = 2; i <= lastRow; i++) {
      tenantVals.push([SUPER_ADMIN_EMAIL]);
    }
    sheet.getRange(2, 1, tenantVals.length, 1).setValues(tenantVals);
  }
}

function upsertTenantProfile_(ss, user, schoolName, schoolAddr) {
  var sheet = ensureSheet_(ss, SHEET_TENANTS, HEADERS_TENANTS);
  var rows = sheet.getDataRange().getValues();
  var now = new Date().toISOString();

  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').toLowerCase() === user.tenantId) {
      var nextSchool = schoolName || String(rows[i][3] || ('Sekolah ' + user.name));
      var nextAddr = (typeof schoolAddr === 'string') ? schoolAddr : String(rows[i][4] || '');
      sheet.getRange(i + 1, 3, 1, 6).setValues([[
        user.name,
        nextSchool,
        nextAddr,
        user.role,
        rows[i][6] || now,
        now
      ]]);
      return {
        tenantId: user.tenantId,
        email: user.email,
        namaLengkap: user.name,
        schoolName: nextSchool,
        schoolAddr: nextAddr,
        role: user.role,
        createdAt: String(rows[i][6] || now),
        updatedAt: now
      };
    }
  }

  var initialSchool = schoolName || ('Sekolah ' + user.name);
  var row = [user.tenantId, user.email, user.name, initialSchool, schoolAddr || '', user.role, now, now];
  sheet.appendRow(row);
  return {
    tenantId: user.tenantId,
    email: user.email,
    namaLengkap: user.name,
    schoolName: initialSchool,
    schoolAddr: schoolAddr || '',
    role: user.role,
    createdAt: now,
    updatedAt: now
  };
}

/**
 * Ringkasan publik TANPA data pribadi siswa (nama, NIS, NISN, nilai, dll tidak dikirim)
 */
function getPublicSummary_() {
  setupSheets();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sTenants = ss.getSheetByName(SHEET_TENANTS);
  var sSiswa = ss.getSheetByName(SHEET_SISWA);

  var countsByTenant = {};
  var maleCount = 0;
  var femaleCount = 0;
  var totalStudents = 0;

  if (sSiswa && sSiswa.getLastRow() > 1) {
    var sRows = sSiswa.getDataRange().getValues();
    for (var i = 1; i < sRows.length; i++) {
      var tid = String(sRows[i][0] || '').toLowerCase();
      var status = String(sRows[i][8] || 'Aktif');
      if (!tid || status !== 'Aktif') continue;
      countsByTenant[tid] = (countsByTenant[tid] || 0) + 1;
      totalStudents++;
      var jk = String(sRows[i][5] || 'L').toUpperCase();
      if (jk === 'P') femaleCount++; else maleCount++;
    }
  }

  var schools = [];
  if (sTenants && sTenants.getLastRow() > 1) {
    var tRows = sTenants.getDataRange().getValues();
    for (var ti = 1; ti < tRows.length; ti++) {
      var tr = tRows[ti];
      var tId = String(tr[0] || '').toLowerCase();
      if (!tId) continue;
      schools.push({
        schoolName: String(tr[3] || 'Sekolah Terdaftar'),
        totalSiswa: countsByTenant[tId] || 0,
        updatedAt: String(tr[7] || '')
      });
    }
  }

  var props = PropertiesService.getScriptProperties();
  return {
    status: 'success',
    googleClientId: props.getProperty('GOOGLE_CLIENT_ID') || DEFAULT_GOOGLE_CLIENT_ID || '',
    totalSchools: schools.length,
    totalStudents: totalStudents,
    maleCount: maleCount,
    femaleCount: femaleCount,
    schools: schools,
    generatedAt: new Date().toISOString()
  };
}

function loadTenantData_(user) {
  setupSheets();
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var profile = upsertTenantProfile_(ss, user, '', undefined);

  var sSiswa = ss.getSheetByName(SHEET_SISWA);
  var sNilai = ss.getSheetByName(SHEET_NILAI);
  var sPrestasi = ss.getSheetByName(SHEET_PRESTASI);
  var sPengaturan = ss.getSheetByName(SHEET_PENGATURAN);

  var students = [];
  if (sSiswa && sSiswa.getLastRow() > 1) {
    var rows = sSiswa.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (String(r[0] || '').toLowerCase() !== user.tenantId) continue;
      if (!r[1] && !r[2] && !r[4]) continue;
      students.push({
        id: String(r[1] || ('S' + i)),
        nis: String(r[2] || ''),
        nisn: String(r[3] || ''),
        nama: String(r[4] || ''),
        jk: String(r[5] || 'L'),
        kelas: String(r[6] || 'Kelas 1'),
        ttl: String(r[7] || ''),
        status: String(r[8] || 'Aktif'),
        wali: String(r[9] || ''),
        alamat: String(r[10] || ''),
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
      if (String(nr[0] || '').toLowerCase() !== user.tenantId) continue;
      var st = studentById[String(nr[1] || '')] || studentByNis[String(nr[2] || '')];
      if (!st) continue;
      var ta = String(nr[4] || '2025/2026');
      var sem = String(nr[5] || 'Semester 1 (Ganjil)');
      var mapel = String(nr[6] || '');
      var nilai = Number(nr[7]);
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
      if (String(pr[0] || '').toLowerCase() !== user.tenantId) continue;
      var pst = studentById[String(pr[2] || '')] || studentByNis[String(pr[3] || '')];
      if (!pst) continue;
      pst.achievements.push({
        id: String(pr[1] || ('P' + pi)),
        tanggal: String(pr[4] || ''),
        judul: String(pr[5] || ''),
        tingkat: String(pr[6] || 'Sekolah'),
        keterangan: String(pr[7] || '')
      });
    }
  }

  var settings = {};
  if (sPengaturan && sPengaturan.getLastRow() > 1) {
    var setRows = sPengaturan.getDataRange().getValues();
    for (var si = 1; si < setRows.length; si++) {
      if (String(setRows[si][0] || '').toLowerCase() !== user.tenantId) continue;
      var sk = String(setRows[si][1] || '');
      if (sk && sk !== 'scriptUrl') settings[sk] = String(setRows[si][2] || '');
    }
  }

  if (!settings.schoolName) settings.schoolName = profile.schoolName;
  if (!settings.schoolAddr && profile.schoolAddr) settings.schoolAddr = profile.schoolAddr;

  var result = {
    status: 'success',
    user: {
      tenantId: user.tenantId,
      email: user.email,
      name: user.name,
      picture: user.picture,
      role: user.role,
      isSuperAdmin: user.isSuperAdmin
    },
    profile: profile,
    students: students,
    settings: settings,
    syncedAt: new Date().toISOString()
  };

  if (user.isSuperAdmin) {
    var countsActive = {};
    var countsAll = {};
    if (sSiswa && sSiswa.getLastRow() > 1) {
      var allSiswaRows = sSiswa.getDataRange().getValues();
      for (var ai = 1; ai < allSiswaRows.length; ai++) {
        var atid = String(allSiswaRows[ai][0] || '').toLowerCase();
        if (!atid) continue;
        countsAll[atid] = (countsAll[atid] || 0) + 1;
        if (String(allSiswaRows[ai][8] || 'Aktif') === 'Aktif') {
          countsActive[atid] = (countsActive[atid] || 0) + 1;
        }
      }
    }

    var sTenants = ss.getSheetByName(SHEET_TENANTS);
    var tenants = [];
    if (sTenants && sTenants.getLastRow() > 1) {
      var tRows = sTenants.getDataRange().getValues();
      for (var ti = 1; ti < tRows.length; ti++) {
        var tidKey = String(tRows[ti][0] || '').toLowerCase();
        if (!tidKey) continue;
        tenants.push({
          tenantId: tidKey,
          email: String(tRows[ti][1] || ''),
          namaLengkap: String(tRows[ti][2] || ''),
          schoolName: String(tRows[ti][3] || ''),
          schoolAddr: String(tRows[ti][4] || ''),
          role: String(tRows[ti][5] || 'tenant'),
          totalSiswa: countsActive[tidKey] || 0,
          totalData: countsAll[tidKey] || 0,
          createdAt: String(tRows[ti][6] || ''),
          updatedAt: String(tRows[ti][7] || '')
        });
      }
    }
    var props = PropertiesService.getScriptProperties();
    result.adminData = {
      tenants: tenants,
      adminEmails: getAdminEmails_(),
      primaryOwner: SUPER_ADMIN_EMAIL.toLowerCase(),
      googleClientId: props.getProperty('GOOGLE_CLIENT_ID') || DEFAULT_GOOGLE_CLIENT_ID || ''
    };
  }

  return result;
}

function replaceTenantRows_(sheet, headers, tenantId, newTenantRows) {
  var existing = sheet.getLastRow() > 1 ? sheet.getDataRange().getValues().slice(1) : [];
  var keptRows = [];
  for (var i = 0; i < existing.length; i++) {
    if (String(existing[i][0] || '').toLowerCase() !== tenantId) {
      keptRows.push(existing[i]);
    }
  }
  var allRows = [headers].concat(keptRows, newTenantRows);
  sheet.clearContents();
  sheet.getRange(1, 1, allRows.length, headers.length).setValues(allRows);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e2e8f0');
}

function saveTenantData_(user, payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    setupSheets();
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var students = (payload && Array.isArray(payload.students)) ? payload.students : [];
    var settings = (payload && payload.settings && typeof payload.settings === 'object') ? payload.settings : {};

    var schoolName = String(settings.schoolName || ('Sekolah ' + user.name)).trim();
    var schoolAddr = String(settings.schoolAddr || '').trim();
    upsertTenantProfile_(ss, user, schoolName, schoolAddr);

    var siswaNew = [];
    var nilaiNew = [];
    var prestasiNew = [];

    for (var i = 0; i < students.length; i++) {
      var st = students[i];
      var id = String(st.id || ('S' + Date.now() + '_' + i));
      var nis = String(st.nis || '');
      var nisn = String(st.nisn || '');
      var nama = String(st.nama || '');

      siswaNew.push([
        user.tenantId,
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
            nilaiNew.push([user.tenantId, id, "'" + nis, nama, ta, sem, m, Number(val)]);
          }
        }
      }

      if (Array.isArray(st.achievements)) {
        for (var ak = 0; ak < st.achievements.length; ak++) {
          var ac = st.achievements[ak];
          prestasiNew.push([
            user.tenantId,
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

    var sSiswa = ss.getSheetByName(SHEET_SISWA);
    replaceTenantRows_(sSiswa, HEADERS_SISWA, user.tenantId, siswaNew);
    sSiswa.getRange('C:D').setNumberFormat('@');

    var sNilai = ss.getSheetByName(SHEET_NILAI);
    replaceTenantRows_(sNilai, HEADERS_NILAI, user.tenantId, nilaiNew);
    sNilai.getRange('C:C').setNumberFormat('@');

    var sPrestasi = ss.getSheetByName(SHEET_PRESTASI);
    replaceTenantRows_(sPrestasi, HEADERS_PRESTASI, user.tenantId, prestasiNew);
    sPrestasi.getRange('D:D').setNumberFormat('@');

    var setNew = [];
    var allowedKeys = ['schoolName', 'schoolAddr', 'principalName', 'principalNip', 'logoUrl', 'kopImage'];
    for (var sk = 0; sk < allowedKeys.length; sk++) {
      var k = allowedKeys[sk];
      var v = String(settings[k] || '');
      if (v.length > 45000) continue; // Hindari batas 50.000 karakter per sel Google Sheets
      setNew.push([user.tenantId, k, v]);
    }
    var sPengaturan = ss.getSheetByName(SHEET_PENGATURAN);
    replaceTenantRows_(sPengaturan, HEADERS_PENGATURAN, user.tenantId, setNew);

    return {
      status: 'success',
      message: 'Tersimpan untuk ' + schoolName + ': ' + students.length + ' siswa, ' + nilaiNew.length + ' nilai, ' + prestasiNew.length + ' prestasi.',
      count: students.length,
      syncedAt: new Date().toISOString()
    };
  } finally {
    lock.releaseLock();
  }
}
