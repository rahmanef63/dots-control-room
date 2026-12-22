# Keamanan dan batas publikasi

**Owner-only.** Deploy sebagai **private ChatGPT Site**. Identitas dipasok ingress Sites lewat `oai-authenticated-user-id`; Worker membandingkan ID dengan konfigurasi instance `OWNER_SITE_USER_ID`. Email bukan kunci, tidak ada auto-claim oleh pengunjung pertama. Ingress lain yang tidak menyaring header client **tidak didukung**: jangan mengaktifkan origin alternatif/public subdomain yang memungkinkan caller mengirim header identitas langsung. OAuth platform, akun, dan visibilitas Site tidak ikut disalin ke template GitHub.

Konfigurasi bernama saja:
- `OWNER_SITE_USER_ID` (wajib pada instance, nilai tidak ada dalam repo).
- `ENABLE_SCOPED_REPORTS` (opsional, mati secara default, mengizinkan hanya penambahan bukti bertiket per slot dari private service caller).
- `DB` (binding D1 dari Sites). Raw credentials tidak boleh berada dalam manifest, browser, konten isu/PR, URL, screenshot atau file konfigurasi Git.

Tanpa identitas autentik: 401. Bukan owner: 403. Belum ada owner terkait: 503 untuk data, kecuali `GET /api/whoami` mengembalikan hanya identitas caller yang sudah login untuk bootstrap. Laporan langsung dengan tiket dibatasi dan tidak dapat dipakai untuk membaca. Tanpa DB, endpoint data mengembalikan 503, bukan data contoh. Feed kosong/terlambat tidak dianggap “berhasil”. Semua respons dashboard memakai private/no-store; browser tidak menyimpan snapshot atau tiket. Kebijakan sumber halaman membatasi script ke nonce dan koneksi ke origin sendiri. Beberapa preferensi UI (view/theme/motion) saja boleh di local storage.

**Sebelum membagikan:**
1. Gunakan repo/checkout baru, **bukan fork dengan Git history** atau clone mirror Site privat. Allowlist hanya `ui`, `worker`, `scripts`, `tests`, `docs`, `drizzle`, `.openai/hosting.example.json`, `.gitignore`, `README.md`, `package.json`.
2. Tinjau staged tree, branch/tag/commit/raw history: tak ada fixture produksi, account/site ID, domain privat, catatan kontak, file dari Library, tiket, screenshot, transkrip, secret, log, database atau cache build. Jalankan `npm run privacy` pada checkout distribusi yang belum dikonfigurasi dengan Site ID. Jika perlu, sediakan daftar kata privat tambahan dengan variabel lokal `DOTS_PRIVATE_MARKERS` (satu per baris); nilainya tidak ditulis ke repo atau log. Scanner heuristik, bukan jaminan.
3. Pastikan contoh berasal dari generator sintetis dan ID dummy bukan identitas orang. Jalankan semua tes. Verifikasi casing status terakhir vs aktif di tabel, Kanban, detail, mobile/keyboard, serta UI saat akses ditolak.
4. Dapatkan keputusan eksplisit pemilik mengenai audience, lisensi, dan distribusi. Template GitHub tetap privat sampai diputuskan. Memberi akses repo bukan memberi akses Site atau data instance. Tidak ada deployment otomatis.
