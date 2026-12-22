# Dots Control Room

Dasbor privat untuk menjawab tiga pertanyaan: siapa yang sedang bekerja, langkah apa yang benar-benar dilaporkan, dan kapan laporan terakhir diterima? Tabel dan Kanban menampilkan data yang sama. Klik agen untuk melihat langkah, bukti hasil singkat, waktu, dan kendala. Laporan yang kedaluwarsa tampil sebagai **belum diketahui**, bukan aktivitas yang masih berjalan.

Ini **template source**, bukan akun, Site, data, atau koneksi agent yang bisa diwarisi. Menambah tugas manual tidak menjalankan bot. Tidak ada riset, telemetry, akun demo produksi, pekerjaan terjadwal, atau sinkronisasi dari akun orang lain.

**Membaca tampilan:** kuning menandai pekerjaan berjalan, hijau selesai, dan merah kendala/error; setiap warna dilengkapi label. Di detail agen, model, effort, **MCP digunakan**, dan **MCP tersedia** hanya muncul sesuai laporan. Tersedia tidak berarti pernah dipakai. Tab Riwayat memiliki **Log debug** berisi perubahan status dan kode kendala tanpa pesan mentah. [Cara pengirim melaporkan buktinya](docs/API.md#bukti-metadata-dan-log-debug).

## Coba di komputer sendiri

Prasyarat: Node.js 24+. Tidak ada dependensi npm, database eksternal, atau API key.

```sh
npm test
npm run privacy
npm run dev
```

Buka alamat loopback yang tercetak. Contoh hanya berisi data sintetis, menetapkan identitas palsu **di server lokal saja**, dan mulai ulang dari kosong setiap kali proses ditutup. Waktu mengikuti zona waktu browser. Untuk build lokal tanpa Site ID: `npm run build`. Tes memakai SQLite asli di memori lewat adapter yang meniru antarmuka D1, bukan akun Cloudflare atau hosted D1.

## Buat Site privat milik Anda

1. Melalui ChatGPT Sites, daftarkan **Site baru, privat**. Buka checkout source milik Site baru; jangan memakai checkout, ID, database, data awal, atau domain Site lain. Pertahankan akun/visibility default Anda.
2. Salin hanya source template (tanpa `.git`, `dist` atau data lokal) ke checkout tersebut. Di checkout privat yang terpisah, buat **`.openai/hosting.json`** memakai contoh `.openai/hosting.example.json`. Ganti placeholder dengan **ID baru yang dikembalikan Sites**, bukan nilai yang Anda tebak. Di checkout Site ini saja, pastikan manifest aktual dapat dilacak oleh alur source Sites; baris ignore pada repo template sengaja mencegahnya turut dibagikan.
3. Pakai Worker ES module, **bukan** static Site. Manifest minimal adalah `{"project_id":"<NEW_PRIVATE_SITE_ID>","d1":"DB"}`. Jangan tambahkan `static`. D1 dibuat oleh Sites; ambil binding yang sama melalui `env.DB`. R2 tidak diperlukan: tambahkan `"r2":"BUCKET"` **hanya** jika Anda nanti membuat fitur unggah/berkas. Template ini tidak memiliki endpoint upload.
4. Jalankan `npm test` dan `npm run build:hosted` pada checkout Site. Output: `dist/server/index.js` yang default-export objek `fetch(request, env)`, `dist/.openai/hosting.json`, dan `dist/drizzle/*.sql`. Simpan dan deploy privat melalui workflow Sites. Komit ke repositori GitHub ini **bukan** deploy.
5. Sebelum konfigurasi owner, halaman data gagal tertutup. Dengan Site tetap **owner-private**, buka `/api/whoami` sambil masuk sebagai pemilik untuk melihat ID khusus Site milik Anda. Konfigurasikan **`OWNER_SITE_USER_ID`** lewat pengelolaan secret/runtime Sites (hanya nama variabel ada di repo), lalu verifikasi pembacaan dan pengiriman laporan sintetis. Per akun, ID ini berbeda antar-Site. Jangan jadikan orang pertama yang berkunjung sebagai owner.
6. Sambungkan pengirim laporan Anda sendiri. Lihat [kontrak HTTP](docs/API.md). UI/stream membaca data; tidak membaca otomatis percakapan atau status sesi model. Jangan menerbitkan Site publik sebagai jalan pintas untuk menghidupkan feed.

## Arsitektur

```text
Browser → ingress private ChatGPT Sites → owner gate → Worker ES module → D1
                                                    ↳ R2 hanya jika fitur berkas ditambahkan
```

- `ui/dashboard.html`: vanilla HTML/CSS/JS, tampilan responsif, detail yang dapat dinavigasi dengan keyboard, preferensi tampilan di browser. Tidak ada framework atau layanan gambar pihak ketiga.
- `worker/main.mjs`: otorisasi tiap operasi di sisi server, pekerjaan manual berversi, checkpoint, riwayat, sesi dan laporan subagen, stream yang dibatasi waktu.
- `drizzle/0000_initial.sql`: skema SQLite/D1. Data dipisah ke snapshot, status per-slot, ringkasan kerja, tugas, run, penugasan, laporan dan langkah. D1 menyimpan **record**; bukan satu objek JSON untuk seluruh dashboard. Beberapa metadata laporan kecil di snapshot berupa JSON tervalidasi.
- `scripts/build.mjs`, `tests/`: build deterministik dan tes kontrak dengan fixture sintetis lokal. Tidak ada DDL pada request handler.
- `docs/DATA.md`: migrasi berurutan, rollback dan batas runtime. [Batas kepercayaan dan rilis](docs/SECURITY.md).

UI berbahasa Indonesia dan menampilkan satu koordinator + enam slot. Jumlah slot adalah kontrak v2, bukan klaim bahwa enam agen sedang berjalan. Freshness saat ini **120 detik**; langkah lama diberi konteks historis. Sediakan ulang koneksi dan otorisasi tiap kali membuat Site baru.

**Distribusi:** template ini disiapkan privat. Tidak ada lisensi open-source yang ditetapkan. Memindahkan repo menjadi publik, menambah kolaborator, memasang lisensi, atau membagikan data adalah keputusan pemilik tersendiri.
