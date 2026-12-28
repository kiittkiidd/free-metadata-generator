# StockMeta Companion (Manifest V3 Extension)

Ekstensi simpel dua tab untuk workflow microstock:
- **Flow Queue** (`flow.google.com`): paste prompt, klik generate, tunggu delay, lanjut berikutnya. Download gambar tetap lewat **Download project (`.zip`)** di Google Flow.
- **Adobe Stock** (`contributor.stock.adobe.com/en/uploads`): centang otomatis **"Created using generative AI tools"** dan **"People and Property are fictional"** (untuk tile terpilih, lewat `Select All + Tag Page`, atau satu per satu dengan `Step Through Tiles`). Tombol `Submit` selalu tetap manual.

Tidak memakai CDN luar (aman dengan uBlock bawaan Helium) dan tidak meminta izin `downloads`.

## Cara Install / Reload (`Load unpacked`)

1. **Helium:** buka `helium://extensions` (Chrome: `chrome://extensions`).
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked** dan pilih folder `apps/flow-extension/` (kalau sudah terpasang, cukup klik ikon **Reload** lalu refresh tab Adobe Stock / Flow).
4. Klik ikon **StockMeta Companion** di toolbar. Panel otomatis membuka tab yang cocok dengan halaman aktif (`Flow Queue` atau `Adobe Stock`).

## Tab Adobe Stock

1. Buka `https://contributor.stock.adobe.com/en/uploads`.
2. Pastikan opsi **Created using generative AI tools** dan **People and Property are fictional** sesuai dengan batch kamu. Centang `fictional` hanya bila semua gambar target memang berisi orang/properti fiksi.
3. Pilih mode:
   - **Select All + Tag Page**: klik checkbox `Select All` bawaan Adobe lalu centang kedua kotak.
   - **Tag Selected**: hanya memproses tile yang sedang kamu pilih (cocok untuk batch campuran).
   - **Step Through Tiles**: mengklik tile satu per satu dengan jeda `Step delay per tile (ms)` jika bulk checkbox Adobe tidak muncul atau kamu ingin verifikasi tiap file.
4. Opsi **Click "Save work" after tagging** mati secara default supaya kamu bisa mengecek dulu. Klik **Save work** di panel atau di halaman Adobe, lalu review dan klik **Submit** sendiri secara manual.

## Tab Flow Queue

1. Buka project di `https://flow.google.com/` lalu atur **Image / Rasio / Model / Resolusi / x1-x4** di popover bawaan Flow.
2. Klik **Import CSV** (kolom `prompt`, atau CSV 1 kolom) atau tempel 1 prompt per baris lalu klik **Add to Queue**.
3. Atur **Delay (sec)** (default `5` detik) dan **Run limit** (`0` = kirim semua prompt di queue).
4. Klik **Start**. Jika auto-detect meleset, buka **DOM Selectors** lalu gunakan **Pick Prompt** / **Pick Submit** (`Esc` untuk batal).

## Pengaman

- Tidak pernah mencoba melewati atau memecahkan CAPTCHA. Pada Flow, challenge verifikasi manusia atau alert error otomatis membuat antrean **paused**.
- Pada Adobe Stock, ekstensi tidak pernah mengklik tombol **Submit**.
- Hanya meminta izin host `https://flow.google.com/*`, `https://labs.google/*`, dan `https://contributor.stock.adobe.com/*`.
- Ikon `icons/icon-*.png` adalah placeholder geometris monokrom sederhana untuk syarat Manifest V3.
