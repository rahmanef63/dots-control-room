# Kontrak HTTP

Semua path berasal dari origin **Site Anda sendiri**. Tidak ada domain akun, ID nyata atau nilai secret di contoh ini. Di private Sites, hanya pemilik yang sudah login dapat membaca data dan mengelola pekerjaan. Header bernama di bawah adalah penanda tipe permintaan/CSRF guard; **bukan** autentikasi. Semua request mutasi browser harus seasal.

| Fungsi | Route | Perilaku |
|---|---|---|
| Checkpoint terbaru | `GET /api/status` | `null` bila kosong; objek tervalidasi bila ada. |
| Rekam checkpoint | `POST /api/status` | JSON + `X-Control-Room-Update: checkpoint`. Timestamp harus lebih baru; retry identik diterima, payload yang konflik/stale menghasilkan 409. |
| Riwayat | `GET /api/history[?cursor=…]` | 20 per halaman, cursor opaque untuk klien, hasil terbaru dahulu. |
| Stream | `GET /api/live` | SSE event `pulse`, `snapshot`, `renew`; stream berumur pendek sengaja dibuka kembali. Diam bukan bukti agent selesai. |
| Sintaks | `GET /api/schema` | Bentuk data versi saat ini. |
| Tugas manual | `GET, POST /api/work` dan `GET, PATCH, DELETE /api/work/:id` | JSON mutasi + `X-Control-Room-Work: 1`. `Idempotency-Key` UUID v4 opsional untuk create. `If-Match` dari ETag wajib untuk update/arsip; update yang kalah mendapat 412. DELETE mengarsipkan, `?archived=1` melihat arsip, PATCH `{"archived":false}` memulihkan. |
| Report langsung | `GET, POST /api/agent-runs` | POST JSON `{"title":"Example run","tasks":["Check layout"]}` + `X-Control-Room-Log: 1`, 1–6 tugas. Balasan create memberi tiket sekali per slot untuk run 30 menit. Jangan log balasan create. |
| Inspeksi run | `GET /api/agent-runs/:id`, `GET /api/agent-runs/tasks/:slot` | Event bertimestamp dan data penugasan aman, tanpa tiket atau digest. |
| Append bukti | `POST /api/agent-runs/:id/reports` | JSON + `X-Control-Room-Log: 1` dan `X-Control-Room-Agent-Ticket` dari run yang dituju. Seq 1–12 per slot: retry identik aman; konflik berbeda 409. |

**Checkpoint sintetis:** `schema_version:2`, `observed_at` timestamp UTC, `coordinator` state, opsional `coordinator_report`, `agents` enam objek terurut `{slot,state,task,report?}` dan `work` maksimal delapan item `{title,state,note}`. Lihat `fixtureSnapshot` pada `tests/sqlite-fixture.mjs`; jangan mengimpor modul Node itu dari Worker. Status: `queued`, `running`, `blocked`, `done`, `idle`, `unknown`. Awal/akhir/model/effort hanya diisi kalau teramati.

**Laporan sintetis:** `{"slot":1,"seq":1,"state":"done","report":{"summary":"Example review complete","steps":[{"label":"Check synthetic layout","state":"done","result":"Verified locally"}]}}`. Laporan langsung mencatat bukti yang dilaporkan agen; itu berbeda dari checkpoint koordinator atau bukti runtime independen. Kirim ringkasan yang aman, bukan chat/transkrip, instruksi privat, raw log, kredensial, atau penalaran privat.

Pemisahan **owner vs reporter:** default unscoped requests ditolak. Jika Anda memang mengaktifkan private service access operasi append, enable `ENABLE_SCOPED_REPORTS=true` pada instance privat Anda. Nonvisitor tetap harus melewati otorisasi platform **dan** membawa tiket yang sah (run + slot + jendela waktu); tiket tidak dapat membaca, mengubah tugas, atau membuat run. Header identitas milik akun browser yang berbeda selalu ditolak. Template tidak menyimpan, menerbitkan, atau merotasi raw credential Sites; jangan menaruhnya dalam URL, JS, repo atau log. Dengan delegasi mati, append tetap bisa dites oleh pemilik memakai tiket run-nya sendiri.

## Bukti metadata dan Log debug

- Checkpoint: taruh nama model yang benar-benar dilaporkan pada `report.model`, dan effort terkonfirmasi pada `report.reasoning_effort`. Diterima UI: `low`, `medium`, `high`, `xhigh`, `max`, `ultra`, `persistent`. UI menyaring nama model; nilainya bukan tebakan dari tugas atau model default.
- Snapshot dan kiriman langsung dapat membawa dua langkah **independen**. Label persis `MCP digunakan` berarti pengirim melaporkan pemakaian; `MCP tersedia` hanya menyatakan ketersediaan. Gunakan `state:"done"` untuk **bukti yang sudah dicek**, bukan untuk mengubah status tugas. Contoh sintetis: `{"label":"MCP tersedia","state":"done","result":"GitHub, Sites"}`. Ini tidak menghasilkan entri “digunakan”. Jangan memasukkan URL, akun, nama tool privat, token, atau argumen; UI hanya mengenali daftar nama layanan di `reportMeta` / `mcpNames` dalam `ui/dashboard.html`. Masing-masing langkah menggunakan satu dari maksimal enam slot langkah. Daftar tidak dikenali/tidak diberikan ditampilkan sebagai **Belum dilaporkan**, bukan “tidak ada”.
- Route kiriman langsung hanya menyimpan `summary`, `next_step`, dan `steps`. Untuk model/effort kirim checkpoint yang mengamatinya; template tidak menyalin metadata agen lain atau menciptakan metadata dari status sukses. Ini laporan sumber terkait, bukan pengukuran telemetri model otomatis.
- Log debug di Riwayat menampilkan waktu, slot, kategori kejadian, status, dan kode HTTP bila tersedia. UUID korelasi/sesi yang valid bersifat opsional. Teks tugas, notes, isi permintaan/balasan, header, kredensial, dan teks error mentah tidak ditampilkan dalam log ini. Kendala koneksi disimpan di memori tab, bukan D1. Akses ditolak menghapus data log di tab.

### English reporting labels

The default interface is English. The same reporting contract accepts either `MCP used` or `MCP digunakan` for verified use, and either `MCP available` or `MCP tersedia` for availability. Send a completed step with a comma-separated list of recognized service names. Never infer one list from the other. Each metadata step consumes one of the six report steps. The UI excludes these metadata rows from task progress counts.

For a confirmed checkpoint, `{"model":"Astra 6.2","reasoning_effort":"max"}` is an example of reported fields. A configured preference does not prove the actual model or effort. Omit missing values. The direct report endpoint accepts steps, summary and next action only.
