# Buku Induk Digital (Multi-Tenant)

Aplikasi web **Buku Induk Digital** multi-tenant berbasis **GitHub Pages + Google Apps Script + Google Sheets** dengan login khusus akun **`belajar.id`**.

## Arsitektur & Keamanan
- **Dashboard Publik (tanpa login):** Hanya menampilkan statistik agregat (jumlah sekolah terdaftar, total siswa aktif, rasio L/P) dan nama sekolah — **tidak ada pengaturan sistem dan tidak ada data pribadi siswa** yang dikirim ke publik.
- **Dashboard Pengguna (Login `belajar.id`):** Setiap akun `@*.belajar.id` otomatis mendapatkan ruang sekolah (*tenant*) sendiri yang terisolasi melalui kolom `tenantId` di Google Sheets:
  - `Tenants` (profil sekolah per akun)
  - `DataSiswa`, `NilaiRaport`, `Prestasi`, `Pengaturan` (semua terisolasi per `tenantId`)
- **Super Admin (`heriku.ptikhamzanwadi@gmail.com`):** Satu-satunya akun yang dapat membuka menu **Pengaturan Sistem** (mengatur `GOOGLE_CLIENT_ID` dan melihat daftar seluruh sekolah/tenant terdaftar).
- **Verifikasi Server-Side:** `Code.gs` memverifikasi Google ID Token lewat `oauth2.googleapis.com/tokeninfo`, memeriksa domain `belajar.id`, dan mengunci penulisan dengan `LockService`.

## Tautan Aktif
- **Domain Publik:** https://bukuinduk.sdn4danger.sch.id
- **Google Apps Script Web App (`/exec`):** https://script.google.com/macros/s/AKfycbyjy3KCjiKUhWh6R8ptfQTPkAObNmOdwLUQ6gA_JyhWGOKu7r0aCRpucEyz1zBURT__aw/exec
- **Database Google Sheets:** https://docs.google.com/spreadsheets/d/1c0k-7HkANDGjHo5pV3cI8SJAz3Sc8J1QxHRkSiDBFmQ/edit?gid=0#gid=0

## Aktivasi 2 Langkah
1. **Perbarui `Code.gs` di Apps Script:**
   Salin seluruh isi `Code.gs` dari repository ini ke editor Apps Script, jalankan fungsi `setupSheets` sekali (untuk migrasi otomatis kolom `tenantId` dan pembuatan tab `Tenants`), lalu klik **Terapkan > Kelola deployment > Edit > Versi: Versi baru > Terapkan** agar URL `/exec` tetap sama.
2. **Pasang Google OAuth 2.0 Web Client ID:**
   - Buka [Google Cloud Console](https://console.cloud.google.com/apis/credentials) → **Create Credentials > OAuth client ID > Web application**.
   - Pada **Authorized JavaScript origins**, tambahkan:
     - `https://bukuinduk.sdn4danger.sch.id`
     - `https://heriku2435.github.io`
   - Salin **Client ID** (`...apps.googleusercontent.com`) lalu simpan ke **Script Properties** Apps Script dengan nama `GOOGLE_CLIENT_ID` (atau isi konstanta `DEFAULT_GOOGLE_CLIENT_ID` di `Code.gs` / `index.html`).
