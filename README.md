# VoiLabs AI Chat Box

Web Chat Box berbasis Next.js dengan tampilan dark mode minimalis (mengikuti desain project Pakar Kopi Fullwash) dan terintegrasi langsung dengan **VoiLabs Cloud API** (`https://ai.voi.co.id/quickstart`).

## Fitur Utama

- **Tampilan Dark Minimalis**: Sidebar riwayat percakapan yang dapat dilipat (*collapsible*), *floating prompt input capsule*, dan rendering Markdown lengkap (`react-markdown` + `remark-gfm`).
- **Streaming Respons Real-time**: Menampilkan token jawaban secara langsung dari endpoint OpenAI-compatible VoiLabs (`https://ai.voi.co.id/v1/chat/completions`), termasuk dukungan panel **Proses Penalaran AI** (`<think>` / `reasoning_content`).
- **Pemilih Model VoiLabs Cloud**: Mengambil daftar model aktif secara otomatis dari `https://ai.voi.co.id/v1/models` lengkap dengan pencarian model.
- **Pengaturan API & Preferensi**: Konfigurasi `VOI_API_KEY`, `VOI_BASE_URL`, `VOI_MODEL_ID`, *System Prompt*, dan *Temperature* langsung dari modal Pengaturan di UI maupun `.env.local`.
- **Riwayat Lokal Otomatis**: Sesi chat disimpan otomatis di `localStorage` browser.

## Cara Menjalankan

1. Salin atau isi `.env.local`:
   ```env
   VOI_BASE_URL=https://ai.voi.co.id/v1
   VOI_API_KEY=isi_api_key_voilabs_anda_disini
   VOI_MODEL_ID=deepseek-v4.1-flash-1017
   ```
   *(Anda juga bisa langsung mengisi API key melalui tombol **Pengaturan API** di dalam aplikasi web.)*

2. Install dependensi dan jalankan server pengembangan:
   ```bash
   npm install
   npm run dev
   ```

3. Buka `http://localhost:3000` di browser.
