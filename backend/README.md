# Penyimpanan frame kustom

`FrameStorage.gs` menambahkan endpoint untuk menyimpan PNG frame di Google Drive dan metadata di sheet `DATA_FRAMES`.

## Pasang ke Apps Script

1. Buka proyek Apps Script yang saat ini digunakan aplikasi.
2. Tambahkan file script baru bernama `FrameStorage` dan salin isi `FrameStorage.gs`.
3. Di `doPost`, setelah `const action = payload.action || '';`, tambahkan sebelum pengecekan action `ping`:

   ```js
   const frameResponse = handleFrameAction_(action, payload);
   if (frameResponse) return frameResponse;
   ```

4. Simpan, lalu **Deploy → Manage deployments → Edit → New version → Deploy** untuk memperbarui Web App yang sudah dipakai aplikasi.
5. Pastikan izin Web App tetap dapat diakses aplikasi dan akun yang menjalankan Apps Script memiliki izin Drive dan Spreadsheet.

Endpoint baru: `saveFrame`, `listFrames`, `getFrame`, dan `deleteFrame`. Foto PNG disimpan di `DIGITAL PHOTOBOOTH/CUSTOM_FRAMES`; daftar dan koordinat area foto disimpan di sheet `DATA_FRAMES`. PNG tidak dibagikan secara publik.
