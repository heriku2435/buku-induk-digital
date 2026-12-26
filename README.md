# Buku Induk Digital

Aplikasi web **Buku Induk Digital** (single-file HTML) yang terhubung dengan **Google Sheets** melalui **Google Apps Script**.

## Fitur Utama
- **Dashboard Analitik:** Total siswa aktif, rasio jenis kelamin (donut chart), distribusi per kelas L/P (stacked bar chart).
- **Input Data Siswa:** Form satuan (NIS 10 digit), unggah foto dari kamera/galeri, import massal `.csv` / `.json` + template CSV.
- **Input Nilai Raport:** Filter per Kelas, Mata Pelajaran, Tahun Pelajaran, Semester, import CSV fleksibel (NIS/NISN/Nama), simpan nilai.
- **Tabel Data Induk & Stambook:** Pencarian, filter, export CSV, edit, hapus, klik nama siswa untuk membuka lembaran Stambook lengkap (riwayat prestasi, nilai raport, `Insert Foto`, **Cetak Stambook A4**).
- **Pengaturan Web:** Identitas sekolah, upload/URL **Kop Sekolah**, sinkronisasi Google Sheets (`Backup ke Sheets` & `Tarik Data`), serta reset/restore/ganti data.

## Tautan Cloud Terhubung
- **Google Apps Script Web App (`/exec`):**
  https://script.google.com/macros/s/AKfycbyjy3KCjiKUhWh6R8ptfQTPkAObNmOdwLUQ6gA_JyhWGOKu7r0aCRpucEyz1zBURT__aw/exec
- **Database Google Sheets (`Database Buku Induk Digital`):**
  https://docs.google.com/spreadsheets/d/1c0k-7HkANDGjHo5pV3cI8SJAz3Sc8J1QxHRkSiDBFmQ/edit?gid=0#gid=0

## Pengaturan GitHub Pages + Subdomain (CNAME)
1. Buka **Settings → Pages** di repository ini.
2. Pilih **Source:** `Deploy from a branch` → branch `main` / `/ (root)` → **Save**.
3. Pada **Custom domain**, masukkan subdomain Anda (mis. `bukuinduk.namadomain.com`) lalu **Save**.
4. Di pengaturan DNS domain Anda, tambahkan record:
   - **Type:** `CNAME`
   - **Name / Host:** `bukuinduk` *(sesuaikan subdomain)*
   - **Target / Value:** `heriku2435.github.io`
5. Tunggu propagasi DNS lalu centang **Enforce HTTPS**.
