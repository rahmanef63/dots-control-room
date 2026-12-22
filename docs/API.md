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
