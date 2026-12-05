/**
 * Multi-Camera WebRTC Manager
 * Mendukung Webcam Laptop/PC, Kamera Depan/Belakang Smartphone, External USB Webcam,
 * serta Kamera DSLR/Mirrorless via UVC (USB Video Class) atau Capture Card HDMI / Virtual Camera.
 */
(function (global) {
  'use strict';

  class PhotoboothCamera {
    constructor(videoEl, options = {}) {
      this.videoEl = videoEl;
      this.stream = null;
      this.devices = [];
      this.currentDeviceId = '';
      this.facingMode = 'user';
      this.resolution = { width: 1280, height: 720 };
      this.mirrored = true;
      this.onStatusChange = options.onStatusChange || function () {};
      this.onError = options.onError || function () {};
      this.onDevicesUpdated = options.onDevicesUpdated || function () {};

      if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
        navigator.mediaDevices.addEventListener('devicechange', () => {
          this.refreshDevices();
        });
      }
    }

    static isSupported() {
      return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }

    static classifyDeviceLabel(label) {
      const l = (label || '').toLowerCase();
      if (!l) return 'Kamera Perangkat';
      if (l.includes('obs') || l.includes('virtual') || l.includes('eos webcam') || l.includes('imaging edge') || l.includes('nikon') || l.includes('fuji') || l.includes('webcam utility')) {
        return 'Virtual Camera / DSLR Software';
      }
      if (l.includes('cam link') || l.includes('capture') || l.includes('hdmi') || l.includes('elgato') || l.includes('avermedia') || l.includes('usb video')) {
        return 'Capture Card / DSLR UVC';
      }
      if (l.includes('front') || l.includes('depan') || l.includes('facing front')) {
        return 'Kamera Depan';
      }
      if (l.includes('back') || l.includes('rear') || l.includes('belakang') || l.includes('environment')) {
        return 'Kamera Belakang';
      }
      if (l.includes('usb') || l.includes('logitech') || l.includes('external') || l.includes('brio') || l.includes('c920')) {
        return 'External USB Webcam';
      }
      return 'Webcam / Kamera Bawaan';
    }

    async refreshDevices() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
        return [];
      }
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        this.devices = all.filter((d) => d.kind === 'videoinput');
        this.onDevicesUpdated(this.devices);
        return this.devices;
      } catch (err) {
        return [];
      }
    }

    setMirrored(flag) {
      this.mirrored = !!flag;
      if (this.videoEl) {
        this.videoEl.classList.toggle('mirrored', this.mirrored);
      }
    }

    async start(opts = {}) {
      if (!PhotoboothCamera.isSupported()) {
        const msg = !window.isSecureContext
          ? 'Browser memblokir akses kamera karena halaman tidak dibuka melalui HTTPS atau localhost. Gunakan HTTPS atau localhost.'
          : 'Browser Anda tidak mendukung WebRTC MediaDevices API untuk mengakses kamera.';
        this.onError(msg, 'UNSUPPORTED');
        return { ok: false, error: msg };
      }

      if (opts.deviceId !== undefined) this.currentDeviceId = opts.deviceId;
      if (opts.facingMode !== undefined) this.facingMode = opts.facingMode;
      if (opts.resolution) this.resolution = opts.resolution;

      this.stop();

      const videoConstraints = {
        width: { ideal: this.resolution.width },
        height: { ideal: this.resolution.height }
      };

      if (this.currentDeviceId) {
        videoConstraints.deviceId = { exact: this.currentDeviceId };
      } else {
        videoConstraints.facingMode = { ideal: this.facingMode };
      }

      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false
        });
      } catch (err) {
        // Fallback: if exact deviceId or high resolution failed, retry relaxed constraints
        if (err.name === 'OverconstrainedError' || (err.name === 'NotFoundError' && this.currentDeviceId)) {
          try {
            this.currentDeviceId = '';
            this.stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: this.facingMode } },
              audio: false
            });
          } catch (fallbackErr) {
            return this._handleGetUserMediaError(fallbackErr);
          }
        } else {
          return this._handleGetUserMediaError(err);
        }
      }

      this.videoEl.srcObject = this.stream;
      await this.videoEl.play().catch(() => {});
      this.setMirrored(this.mirrored);

      await this.refreshDevices();

      const track = this.stream.getVideoTracks()[0];
      const settings = track ? track.getSettings() : {};
      if (settings.deviceId) {
        this.currentDeviceId = settings.deviceId;
      }

      const info = this.getActiveInfo();
      this.onStatusChange(info);
      return { ok: true, info };
    }

    _handleGetUserMediaError(err) {
      let msg = 'Gagal mengakses kamera.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Izin kamera ditolak. Klik ikon gembok/kamera di bilah alamat browser dan izinkan akses kamera.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'Kamera tidak ditemukan. Pastikan webcam/USB/capture card terhubung atau aktifkan fallback kamera.';
      } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
        msg = 'Kamera sedang digunakan oleh aplikasi lain (Zoom, OBS, atau utilitas DSLR). Tutup aplikasi lain lalu coba lagi.';
      } else if (err.name === 'OverconstrainedError') {
        msg = 'Resolusi yang dipilih tidak didukung oleh kamera ini. Gunakan resolusi HD (1280x720) atau VGA.';
      } else if (err.message) {
        msg = 'Error kamera: ' + err.message;
      }
      this.onError(msg, err.name || 'ERROR');
      return { ok: false, error: msg, code: err.name };
    }

    stop() {
      if (this.stream) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = null;
      }
      if (this.videoEl) {
        this.videoEl.srcObject = null;
      }
    }

    async switchFrontRear() {
      this.currentDeviceId = '';
      this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
      // Mirror automatically for front camera, un-mirror for rear camera
      this.setMirrored(this.facingMode === 'user');
      return this.start({ deviceId: '', facingMode: this.facingMode });
    }

    getCapabilities() {
      if (!this.stream) return null;
      const track = this.stream.getVideoTracks()[0];
      if (!track || typeof track.getCapabilities !== 'function') return null;
      return track.getCapabilities();
    }

    getActiveInfo() {
      if (!this.stream) {
        return { active: false, label: 'Belum terhubung', type: '-', width: 0, height: 0 };
      }
      const track = this.stream.getVideoTracks()[0];
      const settings = track ? track.getSettings() : {};
      const label = (track && track.label) || 'Kamera Aktif';
      return {
        active: true,
        deviceId: settings.deviceId || this.currentDeviceId,
        label,
        type: PhotoboothCamera.classifyDeviceLabel(label),
        width: this.videoEl.videoWidth || settings.width || 0,
        height: this.videoEl.videoHeight || settings.height || 0,
        facingMode: settings.facingMode || this.facingMode,
        frameRate: settings.frameRate ? Math.round(settings.frameRate) : null
      };
    }

    async testCamera() {
      if (!this.stream || !this.videoEl || this.videoEl.readyState < 2) {
        const res = await this.start();
        if (!res.ok) return res;
        await new Promise((r) => setTimeout(r, 300));
      }
      const info = this.getActiveInfo();
      const snapshot = this.captureDataUrl(0.82);
      if (!snapshot || info.width === 0) {
        return { ok: false, error: 'Stream kamera aktif namun frame gambar belum terbaca.' };
      }
      return { ok: true, info, snapshot };
    }

    captureDataUrl(quality = 0.94) {
      if (!this.videoEl || this.videoEl.videoWidth === 0 || this.videoEl.videoHeight === 0) {
        return null;
      }
      const w = this.videoEl.videoWidth;
      const h = this.videoEl.videoHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (this.mirrored) {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(this.videoEl, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    }
  }

  global.PhotoboothCamera = PhotoboothCamera;
})(window);

/* QR Code generator (byte mode, ECC M) - ringkas & teruji */
const QR = (function () {
  const ECC_PER_BLOCK = [-1,10,16,26,18,24,16,18,22,22,26,30,22,22,24,24,28,28,26,26,26,26,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28,28];
  const NUM_BLOCKS    = [-1,1,1,1,2,2,4,4,4,5,5,5,8,9,9,10,10,11,13,14,16,17,17,18,20,21,23,25,26,28,29,31,33,35,37,38,40,43,45,47,49];

  function rawModules(v) {
    let r = (16 * v + 128) * v + 64;
    if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; }
    return r;
  }
  function dataCodewords(v) { return Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[v] * NUM_BLOCKS[v]; }

  function rsDivisor(deg) {
    const res = new Array(deg).fill(0); res[deg - 1] = 1; let root = 1;
    for (let i = 0; i < deg; i++) {
      for (let j = 0; j < res.length; j++) { res[j] = mul(res[j], root); if (j + 1 < res.length) res[j] ^= res[j + 1]; }
      root = mul(root, 2);
    }
    return res;
  }
  function mul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; }
  function rsRemainder(data, div) {
    const res = div.map(() => 0);
    for (const b of data) {
      const f = b ^ res.shift(); res.push(0);
      div.forEach((c, i) => (res[i] ^= mul(c, f)));
    }
    return res;
  }

  function utf8(str) { return Array.from(new TextEncoder().encode(str)); }

  function encode(text) {
    const bytes = utf8(text);
    let ver = 1;
    for (; ver <= 40; ver++) {
      const cc = ver < 10 ? 8 : 16;
      if (4 + cc + bytes.length * 8 <= dataCodewords(ver) * 8) break;
    }
    if (ver > 40) throw new Error('Teks terlalu panjang untuk QR');
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
    const cap = dataCodewords(ver) * 8;
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (let pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) { let b = 0; for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j]; data.push(b); }

    // bagi blok + ECC
    const nb = NUM_BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver];
    const raw = Math.floor(rawModules(ver) / 8);
    const numShort = nb - (raw % nb), shortLen = Math.floor(raw / nb);
    const blocks = [], div = rsDivisor(eccLen);
    for (let i = 0, k = 0; i < nb; i++) {
      const len = shortLen - eccLen + (i < numShort ? 0 : 1);
      const d = data.slice(k, k + len); k += len;
      const e = rsRemainder(d, div);
      if (i < numShort) d.push(0);
      blocks.push(d.concat(e));
    }
    const out = [];
    for (let i = 0; i < blocks[0].length; i++)
      blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= numShort) out.push(b[i]); });
    return build(ver, out);
  }

  function build(ver, codewords) {
    const size = ver * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(false));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, d) => { m[y][x] = d; fn[y][x] = true; };

    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (ver > 1) {
      const n = Math.floor(ver / 7) + 2;
      const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
      const pos = [6];
      for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
      pos.forEach((px, i) => pos.forEach((py, j) => {
        if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
          set(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }));
    }
    const drawFormat = (mask) => {
      const dataBits = (0 << 3) | mask; // ECC M = 0b00
      let rem = dataBits; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      const bits = ((dataBits << 10) | rem) ^ 0x5412;
      const g = (i) => ((bits >>> i) & 1) !== 0;
      for (let i = 0; i <= 5; i++) set(8, i, g(i));
      set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, g(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, g(i));
      set(8, size - 8, true);
    };
    drawFormat(0);
    if (ver >= 7) {
      let rem = ver; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      const bits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const b = ((bits >>> i) & 1) !== 0, a = size - 11 + (i % 3), c = Math.floor(i / 3);
        set(a, c, b); set(c, a, b);
      }
    }
    // data zigzag
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
        if (!fn[y][x] && i < codewords.length * 8) { m[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
      }
    }
    const applyMask = (mask) => {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let inv;
        switch (mask) {
          case 0: inv = (x + y) % 2 === 0; break;
          case 1: inv = y % 2 === 0; break;
          case 2: inv = x % 3 === 0; break;
          case 3: inv = (x + y) % 3 === 0; break;
          case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: inv = x * y % 2 + x * y % 3 === 0; break;
          case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
          default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
        }
        if (!fn[y][x] && inv) m[y][x] = !m[y][x];
      }
    };
    const penalty = () => {
      let r = 0;
      const line = (get) => {
        for (let a = 0; a < size; a++) {
          let run = 1, prev = get(a, 0);
          for (let b = 1; b < size; b++) {
            const c = get(a, b);
            if (c === prev) { run++; if (run === 5) r += 3; else if (run > 5) r++; } else { run = 1; prev = c; }
          }
        }
      };
      line((a, b) => m[a][b]); line((a, b) => m[b][a]);
      for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
        const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) r += 3;
      }
      const pat = [true, false, true, true, true, false, true, false, false, false, false];
      const chk = (get) => {
        for (let a = 0; a < size; a++) for (let b = 0; b <= size - 11; b++) {
          let f = true, rv = true;
          for (let k = 0; k < 11; k++) { const v = get(a, b + k); if (v !== pat[k]) f = false; if (v !== pat[10 - k]) rv = false; }
          if (f) r += 40; if (rv) r += 40;
        }
      };
      chk((a, b) => m[a][b]); chk((a, b) => m[b][a]);
      let dark = 0; m.forEach(row => row.forEach(v => { if (v) dark++; }));
      r += (Math.ceil(Math.abs(dark * 20 - size * size * 10) / (size * size)) - 1) * 10;
      return r;
    };
    let best = 0, bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      applyMask(mask); drawFormat(mask);
      const s = penalty(); if (s < bestScore) { bestScore = s; best = mask; }
      applyMask(mask);
    }
    applyMask(best); drawFormat(best);
    return m;
  }

  function toCanvas(canvas, text, px, margin) {
    const m = encode(text), n = m.length, q = margin == null ? 4 : margin;
    const scale = Math.max(2, Math.floor(px / (n + q * 2)));
    canvas.width = canvas.height = (n + q * 2) * scale;
    const c = canvas.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#000';
    m.forEach((row, y) => row.forEach((v, x) => { if (v) c.fillRect((x + q) * scale, (y + q) * scale, scale, scale); }));
  }
  return { encode, toCanvas };
})();

/* ===== KONFIGURASI (tidak tampil di layar) ===== */
const CONFIG={
 GAS_URL:'https://script.google.com/macros/s/AKfycbxBqhxb02aaihsDuv_Nn2StTC9kM0L-mJHVQL1YEE7g2UIPjEnFeVWJ1V1wIWfLeFgl7w/exec',          // URL Web App Google Apps Script
 GAS_SECRET:'photobooth-secret-2026', // harus sama dengan di Code.gs
 ADMIN_PASSWORD:'photobooth2026'
};
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],W=600,H=1800;
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10);
const LS='fotokita.v3';
let S=Object.assign({name:'Grand Photobooth Event',code:'EVENT_001',date:today(),raw:true,layout:'2x6',off:[]},JSON.parse(localStorage.getItem(LS)||'{}'));
const saveS=()=>localStorage.setItem(LS,JSON.stringify(S));
const toast=m=>{const d=document.createElement('div');d.textContent=m;$('#toasts').append(d);setTimeout(()=>d.remove(),3800)};
const busy=(on,t,s)=>{$('#load').classList.toggle('on',on);if(t){$('#lt').textContent=t;$('#ls').textContent=s||''}};
const esc=s=>String(s||'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const readF=f=>new Promise(r=>{const x=new FileReader();x.onload=()=>r(x.result);x.readAsDataURL(f)});
const loadImg=src=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src});

/* IndexedDB kecil: logo, frame kustom, antrean upload */
const idb=new Promise(r=>{try{const q=indexedDB.open('fotokita',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}catch(e){r(null)}});
const kv=async(m,k,v)=>{const d=await idb;if(!d)return;return new Promise(r=>{const st=d.transaction('kv',m==='get'||m==='keys'?'readonly':'readwrite').objectStore('kv');const q=m==='get'?st.get(k):m==='set'?st.put(v,k):m==='del'?st.delete(k):st.getAllKeys();q.onsuccess=()=>r(q.result);q.onerror=()=>r()})};

/* Google Spreadsheet / Drive lewat Apps Script */
async function gas(action,data){
 if(!CONFIG.GAS_URL)throw new Error('Spreadsheet belum dihubungkan.');
 const r=await fetch(CONFIG.GAS_URL,{method:'POST',body:JSON.stringify(Object.assign({secret:CONFIG.GAS_SECRET,action},data||{}))});
 const j=await r.json();if(!j.ok)throw new Error(j.error||'Gagal');return j}
async function ping(){const d=$('#status .dot');try{const j=await gas('ping');d.className='dot ok';window.SHEET_URL=j.spreadsheet_url;window.DRIVE_URL=j.root_folder_url;return j}catch(e){d.className='dot bad';throw e}}

/* ===== FRAME 2×6 (600×1800 px = 300 DPI) ===== */
const BUILT=[
['rainbow','Rainbow Pop','#FFF1FA','#DDF4FF','#FFFFFF','#5B2A86','#FF4F9A','Fredoka','RAINBOW MOMENTS','dots'],
['film','Vintage Film','#1F1B18','#3A2C22','#F4D9A8','#F4EAD5','#FFB347','Space Mono','KODAK 400 · MEMORIES','film'],
['pink','Pink Aesthetic','#FFD6E8','#FF9CC8','#FFFFFF','#7A1F4B','#FF3D8B','Playfair Display','SWEET SNAPSHOTS','hearts'],
['gold','Black Gold','#141210','#2A2118','#D4AF37','#F8F1E5','#D4AF37','Playfair Display','TIMELESS ELEGANCE','gold'],
['candy','Pastel Candy','#E4D9FF','#CFF6F0','#FFFFFF','#4B2E83','#FF8FB1','Fredoka','GOOD VIBES ONLY','stars'],
['wedding','Wedding Bloom','#FFF8F0','#F6E3D2','#D9B382','#5A3A22','#E58FA6','Playfair Display','FOREVER BEGINS TODAY','flower'],
['bday','Birthday Party','#FFF0F5','#FFE0A8','#FF6F91','#5A1E3C','#FF6F91','Fredoka','HAPPY BIRTHDAY!','confetti'],
['grad','Graduation','#1C2541','#3A4F9A','#F0C05A','#FFF5DC','#F0C05A','Playfair Display','CLASS OF 2026','stars'],
['retro','Retro Photobooth','#FFE9C7','#FFC999','#4A3222','#3B2314','#E2562B','Space Mono','PHOTO AUTOMAT · 1995','checker'],
['pop','Colorful Pop','#FFE14D','#FF5FC8','#FFFFFF','#3D0F6B','#00D4B4','Fredoka','COLOR YOUR MOMENTS','confetti'],
['corp','Corporate Blue','#F4F6FB','#DDE6F7','#1F3C88','#12275E','#2F6BFF','Plus Jakarta Sans','ANNUAL GATHERING','bar']
].map(a=>({id:a[0],name:a[1],bg1:a[2],bg2:a[3],border:a[4],text:a[5],accent:a[6],font:a[7],caption:a[8],orn:a[9]}));
let CUSTOM=[],frameSyncError='';
const frames=()=>BUILT.concat(CUSTOM).filter(f=>!S.off.includes(f.id));
const PAL=['#FF4F9A','#FFD23F','#2EC5FF','#7C4DFF','#1DD3B0','#FF8A3D'];
const defSlots=()=>[0,1,2].map(i=>({x:44,y:70+i*516,w:512,h:490}));
function star(c,x,y,r){c.beginPath();for(let i=0;i<8;i++){const a=i*Math.PI/4,d=i%2?r*.28:r;c.lineTo(x+Math.sin(a)*d,y-Math.cos(a)*d)}c.closePath();c.fill()}
function heart(c,x,y,s){c.beginPath();c.moveTo(x,y+s*.35);c.bezierCurveTo(x-s,y-s*.4,x-s*.2,y-s,x,y-s*.35);c.bezierCurveTo(x+s*.2,y-s,x+s,y-s*.4,x,y+s*.35);c.fill()}
function rrect(c,x,y,w,h,r){r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath()}
function ornaments(c,f){
 const a=f.accent,o=f.orn;c.save();
 if(o==='dots')for(let i=0;i<30;i++){c.fillStyle=PAL[i%6];c.beginPath();c.arc(i%2?578:22,40+i*58,8+(i%3)*3,0,7);c.fill()}
 else if(o==='film'){c.fillStyle='#EAE0D0';for(let y=40;y<H-40;y+=72){rrect(c,12,y,22,38,6);c.fill();rrect(c,W-34,y,22,38,6);c.fill()}}
 else if(o==='hearts')for(let i=0;i<14;i++){c.fillStyle=i%2?a:'#fff';heart(c,i%2?580:20,50+i*125,16+(i%3)*4)}
 else if(o==='gold'){c.strokeStyle=a;c.lineWidth=4;c.strokeRect(14,14,W-28,H-28);c.lineWidth=1.5;c.strokeRect(26,26,W-52,H-52);c.fillStyle=a;[[14,14],[W-14,14],[14,H-14],[W-14,H-14]].forEach(p=>star(c,p[0],p[1],20))}
 else if(o==='confetti')for(let i=0;i<70;i++){c.fillStyle=PAL[i%6];c.save();c.translate((i*197)%W,i<35?(i*53)%64:1600+(i*61)%190);c.rotate(i*.6);c.fillRect(-10,-4,20,8);c.restore()}
 else if(o==='stars')for(let i=0;i<14;i++){c.fillStyle=i%3?a:'#FFD23F';star(c,i%2?578:22,50+i*125,12+(i%3)*5)}
 else if(o==='flower')for(let i=0;i<14;i++){const x=i%2?578:22,y=50+i*125;for(let k=0;k<6;k++){c.fillStyle=k%2?a:'#fff';c.beginPath();c.ellipse(x+Math.cos(k)*8,y+Math.sin(k)*8,8,5,k,0,7);c.fill()}c.fillStyle='#FFD23F';c.beginPath();c.arc(x,y,5,0,7);c.fill()}
 else if(o==='checker')for(let x=0;x<W;x+=30){c.fillStyle=(x/30)%2?a:'#3B2314';c.fillRect(x,0,30,30);c.fillRect(x,H-30,30,30)}
 else if(o==='bar'){c.fillStyle=a;c.fillRect(0,0,W,22);c.fillRect(0,H-22,W,22)}
 c.restore()}
const FILT={none:'',warm:' sepia(22%) saturate(120%)',pink:' saturate(115%) hue-rotate(-10deg)',bw:' grayscale(100%)',sepia:' sepia(78%)',vivid:' saturate(140%) contrast(108%)'};
async function fonts(f){try{await Promise.all([document.fonts.load(`800 38px "${f.font||'Fredoka'}"`),document.fonts.load('700 22px Fredoka')])}catch(e){}}
async function render(cv,o){
 const f=o.frame,sc=o.scale||1;cv.width=W*sc;cv.height=H*sc;const c=cv.getContext('2d');c.scale(sc,sc);
 const slots=f.slots||defSlots();
 const imgs=await Promise.all([0,1,2].map(i=>o.photos&&o.photos[i]?loadImg(o.photos[i]).catch(()=>null):null));
 if(f.img){c.fillStyle='#fff';c.fillRect(0,0,W,H)}else{await fonts(f);const g=c.createLinearGradient(0,0,W,H);g.addColorStop(0,f.bg1);g.addColorStop(1,f.bg2);c.fillStyle=g;c.fillRect(0,0,W,H);ornaments(c,f)}
 const flt=`brightness(${100+(+o.br||0)}%) contrast(${100+(+o.ct||0)}%)`+FILT[o.filter||'none'];
 slots.forEach((s,i)=>{c.save();rrect(c,s.x,s.y,s.w,s.h,f.img?0:20);c.clip();
  const g=c.createLinearGradient(s.x,s.y,s.x+s.w,s.y+s.h);g.addColorStop(0,'#fff');g.addColorStop(1,f.accent||'#ddd');c.fillStyle=g;c.fillRect(s.x,s.y,s.w,s.h);
  const im=imgs[i];if(im){const a=(o.adj&&o.adj[i])||{zoom:1,x:0,y:0},z=Math.max(1,a.zoom),r=im.width/im.height;let dw,dh;if(r>s.w/s.h){dh=s.h*z;dw=dh*r}else{dw=s.w*z;dh=dw/r}
   c.filter=flt;c.drawImage(im,s.x+(s.w-dw)/2+a.x/100*(dw-s.w)/2,s.y+(s.h-dh)/2+a.y/100*(dh-s.h)/2,dw,dh);c.filter='none'}
  c.restore();if(!f.img){c.strokeStyle=f.border;c.lineWidth=9;rrect(c,s.x,s.y,s.w,s.h,20);c.stroke()}});
 if(f.img){const ov=await loadImg(f.img);c.drawImage(ov,0,0,W,H);return}
 const lg=window.LOGO_IMG;let y=1690;
 if(lg){const h=52,w=Math.min(200,h*lg.width/lg.height);c.drawImage(lg,(W-w)/2,1604,w,w*lg.height/lg.width>h?h:w*lg.height/lg.width);y=1722}
 c.textAlign='center';c.fillStyle=f.text;const cap=(o.caption||f.caption||S.name).toUpperCase().slice(0,34);
 c.fillStyle=f.accent;c.fillRect(W/2-110,y-48,220,5);c.fillStyle=f.text;c.font=`800 36px "${f.font}",sans-serif`;c.fillText(cap,W/2,y,W-50);
 c.globalAlpha=.8;c.font=`700 22px "${f.font}",sans-serif`;c.fillText((S.name+'  ·  '+S.date).slice(0,46),W/2,y+40,W-50)}

/* ===== NAVIGASI ===== */
let view='home';
function go(v){view=v;document.body.classList.toggle('booth-mode',v==='booth');['home','booth','admin'].forEach(x=>$('#v-'+x).classList.toggle('hide',x!==v));$$('nav button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
 if(v==='booth'&&!cam.stream&&step()===1)startCam();if(v==='home')showcase()}
async function toggleBoothFullscreen(){try{if(document.fullscreenElement)await document.exitFullscreen();else await $('#v-booth').requestFullscreen()}catch(e){toast('Layar penuh tidak tersedia: '+e.message)}}
document.addEventListener('fullscreenchange',()=>{$('#bFull').textContent=document.fullscreenElement?'⤢ Keluar layar penuh':'⛶ Layar penuh'});
$$('nav button').forEach(b=>b.onclick=()=>go(b.dataset.v));
function step(n){if(n){$('#b-cam').classList.toggle('hide',n!==1);$('#b-edit').classList.toggle('hide',n!==2);$('#b-res').classList.toggle('hide',n!==3);$$('.stepper span').forEach(s=>{const k=+s.dataset.s;s.className=k===n?'on':k<n?'done':''});window._step=n;scrollTo(0,0)}return window._step||1}
async function showcase(){const box=$('#showcase');box.innerHTML='';for(const f of frames().slice(0,3)){const c=document.createElement('canvas');box.append(c);render(c,{frame:f,scale:.35})}}
$('#evTag').textContent='✨ '+S.name;

/* ===== KAMERA & SESI FOTO ===== */
const vid=$('#vid');let shots=[null,null,null],capturing=false,abort=false,timer=3,camLabel='Webcam';
const cam=new PhotoboothCamera(vid,{
 onDevicesUpdated:d=>{const p=$('#camSel').value;$('#camSel').innerHTML=d.map((x,i)=>`<option value="${x.deviceId}">${esc(x.label||'Kamera '+(i+1))}</option>`).join('')||'<option value="">Tidak ada kamera</option>';if(p)$('#camSel').value=p},
 onStatusChange:i=>{$('#ph').classList.add('hide');camLabel=i.label||i.type;$('#camSel').value=i.deviceId||''},
 onError:m=>{$('#ph').classList.remove('hide');$('#camErr').textContent=m}});
const res=()=>{const [w,h]=$('#resSel').value.split('x').map(Number);return{width:w,height:h}};
const startCam=()=>cam.start({deviceId:$('#camSel').value,resolution:res()});
$('#bAct').onclick=startCam;$('#camSel').onchange=startCam;$('#resSel').onchange=startCam;
$('#mir').onchange=e=>cam.setMirrored(e.target.checked);
$$('#timers .chip').forEach(b=>b.onclick=()=>{$$('#timers .chip').forEach(x=>x.classList.remove('on'));b.classList.add('on');timer=+b.dataset.t});
function beep(hi){if(!$('#snd').checked)return;try{const a=new(window.AudioContext||window.webkitAudioContext)(),o=a.createOscillator(),g=a.createGain();o.frequency.value=hi?1050:660;g.gain.setValueAtTime(.15,a.currentTime);g.gain.exponentialRampToValueAtTime(.001,a.currentTime+.14);o.connect(g);g.connect(a.destination);o.start();o.stop(a.currentTime+.15)}catch(e){}}
function drawTray(){for(let i=0;i<3;i++){const s=$('#tray').children[i];s.innerHTML=shots[i]?`<img src="${shots[i]}"><button class="btn sm yl">Retake</button>`:`Foto ${i+1}`;if(shots[i])s.querySelector('button').onclick=()=>retake(i)}
 $('#bNext').disabled=!shots.every(Boolean)||capturing}
$('#tray').innerHTML='<div class="slot"></div>'.repeat(3);drawTray();
async function countdown(n,label){$('#cd').classList.add('on');$('#cds').textContent=label;for(let s=n;s>=1;s--){if(abort){$('#cd').classList.remove('on');return false}$('#cdn').textContent=s;beep(s===1);await sleep(1000)}$('#cd').classList.remove('on');return true}
function snap(i){const d=cam.captureDataUrl(.92);if(!d)return false;const f=$('#flash');f.classList.remove('fire');void f.offsetWidth;f.classList.add('fire');shots[i]=d;drawTray();return true}
function lock(b){capturing=b;$('#bStart').disabled=b;$('#bStop').style.display=b?'inline-flex':'none';drawTray()}
async function sequence(only){
 if(capturing)return;if(!cam.stream){const r=await startCam();if(!r.ok)return toast('Aktifkan kamera dulu, atau unggah foto.')}
 abort=false;lock(true);if(only==null)shots=[null,null,null];drawTray();
 for(const i of only==null?[0,1,2]:[only]){if(abort)break;if(!await countdown(i===0||only!=null?timer:4,`FOTO ${i+1} DARI 3 · SIAP-SIAP!`))break;snap(i);await sleep(500)}
 lock(false);if(shots.every(Boolean))toast('3 foto selesai! 🎉')}
const retake=i=>sequence(i);
$('#bStart').onclick=()=>sequence();$('#bStop').onclick=()=>{abort=true};
$('#fb').onchange=async e=>{const fs=[...e.target.files].slice(0,3);if(!fs.length)return;const l=await Promise.all(fs.map(readF));shots=[0,1,2].map(i=>l[i%l.length]);camLabel='Upload';drawTray();toast('Foto dimuat.')};

/* ===== EDITOR ===== */
let sel='rainbow',filter='none',slotI=0,adj=[0,1,2].map(()=>({zoom:1,x:0,y:0}));
const curFrame=()=>frames().find(f=>f.id===sel)||frames()[0];
const draw=()=>render($('#cv'),{photos:shots,frame:curFrame(),filter,br:$('#br').value,ct:$('#ct').value,caption:$('#cap').value,adj});
function gallery(){const g=$('#frGal');g.innerHTML='';frames().forEach(f=>{const b=document.createElement('button');b.className=f.id===curFrame().id?'on':'';const c=document.createElement('canvas');b.append(c,f.name);g.append(b);render(c,{frame:f,scale:.14});b.onclick=()=>{sel=f.id;gallery();draw()}})}
$('#bNext').onclick=()=>{cam.stop();step(2);gallery();draw()};
$$('#filters .chip').forEach(b=>b.onclick=()=>{$$('#filters .chip').forEach(x=>x.classList.remove('on'));b.classList.add('on');filter=b.dataset.f;draw()});
['br','ct','cap'].forEach(i=>$('#'+i).oninput=draw);
const syncSl=()=>{const a=adj[slotI];$('#zm').value=a.zoom;$('#px').value=a.x;$('#py').value=a.y};
$$('#slotTabs .chip').forEach(b=>b.onclick=()=>{$$('#slotTabs .chip').forEach(x=>x.classList.remove('on'));b.classList.add('on');slotI=+b.dataset.i;syncSl()});
$('#zm').oninput=e=>{adj[slotI].zoom=+e.target.value;draw()};$('#px').oninput=e=>{adj[slotI].x=+e.target.value;draw()};$('#py').oninput=e=>{adj[slotI].y=+e.target.value;draw()};
$('#bRe').onclick=()=>{step(1);startCam()};

/* ===== SIMPAN → DRIVE + SPREADSHEET ===== */
let cur=null;
const pad=n=>String(n).padStart(2,'0');
$('#bSave').onclick=async()=>{
 busy(true,'Menyimpan foto…','Menyusun strip 2×6 inci & mengirim ke Google Drive + Spreadsheet');
 try{await draw();const d=new Date(),ds=today(),id='PHOTO_'+ds.replace(/-/g,'')+'_'+Math.random().toString(16).slice(2,8).toUpperCase();
  const small=await Promise.all(shots.map(async(s,i)=>{const im=await loadImg(s),k=Math.min(1,1280/im.width),c=document.createElement('canvas');c.width=im.width*k;c.height=im.height*k;c.getContext('2d').drawImage(im,0,0,c.width,c.height);return{index:i+1,filename:`shot_${i+1}_${id}.jpg`,base64:c.toDataURL('image/jpeg',.85).split(',')[1]}}));
  const dataUrl=$('#cv').toDataURL('image/jpeg',.93);
  cur={id,dataUrl,rec:{id_foto:id,nama_event:S.name,event_code:S.code,tanggal_pengambilan:ds,waktu_pengambilan:`${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,nama_file:id+'.jpg',desain_frame:curFrame().name,jenis_kamera:camLabel,image_base64:dataUrl.split(',')[1],raw_photos:S.raw?small:[]}};
  step(3);showResult();await sync();
 }catch(e){toast('Gagal: '+e.message)}busy(false)};
async function sync(){
 $('#rstat').innerHTML='<div class="alert">⏳ Mengirim ke Google Drive & Spreadsheet…</div>';
 try{const j=await gas('savePhoto',cur.rec);cur.url=j.download_page_url;cur.sheet=j.spreadsheet_url;kv('del','pend:'+cur.id);showResult();ping().catch(()=>{})}
 catch(e){cur.err=e.message;kv('set','pend:'+cur.id,cur);showResult()}}
function showResult(){
 $('#rimg').src=cur.dataUrl;$('#rmeta').textContent=`${cur.rec.nama_event} · ${cur.rec.tanggal_pengambilan} ${cur.rec.waktu_pengambilan} · ${cur.rec.desain_frame}`;
 $('#bJpg').href=cur.dataUrl;$('#bJpg').download=cur.id+'.jpg';
 const ok=!!cur.url;$('#bSync').style.display=ok?'none':'inline-flex';
 $('#rstat').innerHTML=ok?`<div class="alert ok">☁️ Tersimpan di Google Drive &amp; Spreadsheet${cur.sheet?` · <a href="${esc(cur.sheet)}" target="_blank">Buka Spreadsheet</a>`:''}</div>`:cur.err?`<div class="alert bad">⚠️ Belum tersimpan di Spreadsheet: ${esc(cur.err)}<br>Foto tetap bisa dicetak &amp; diunduh. Klik “Sinkron Ulang”.</div>`:'';
 const q=$('#qrc');
 if(ok){try{QR.toCanvas(q,cur.url,400,4);q.style.opacity=1;$('#qrMsg').innerHTML='Arahkan kamera HP ke QR Code ini untuk membuka &amp; mengunduh foto.'}catch(e){$('#qrMsg').textContent='QR gagal dibuat: '+e.message}}
 else{q.getContext('2d').clearRect(0,0,q.width,q.height);q.style.opacity=.15;$('#qrMsg').textContent='QR muncul otomatis setelah foto tersimpan ke Google Drive.'}}
$('#bSync').onclick=async e=>{e.target.disabled=true;await sync();e.target.disabled=false};
$('#bAgain').onclick=()=>{shots=[null,null,null];adj=[0,1,2].map(()=>({zoom:1,x:0,y:0}));$('#cap').value='';drawTray();step(1);startCam()};
$('#bPng').onclick=async()=>{const im=await loadImg(cur.dataUrl),c=document.createElement('canvas');c.width=im.width;c.height=im.height;c.getContext('2d').drawImage(im,0,0);const a=document.createElement('a');a.href=c.toDataURL('image/png');a.download=cur.id+'.png';a.click()};
$('#bPrint').onclick=()=>{const two=S.layout==='4x6';$('#pgstyle').textContent=`@page{size:${two?'4in':'2in'} 6in;margin:0}`;
 $('#print-root').innerHTML=`<div class="ps${two?' two':''}"><img src="${cur.dataUrl}">${two?`<img src="${cur.dataUrl}">`:''}</div>`;
 const im=$('#print-root img');(im.decode?im.decode():Promise.resolve()).catch(()=>{}).then(()=>setTimeout(()=>{print();if(cur.url)gas('logPrint',{id_foto:cur.id}).catch(()=>{})},200))};

/* ===== ADMIN ===== */
async function loadCustom(){
 const local=[];
 for(const k of(await kv('keys'))||[])if(String(k).startsWith('frame:')){const f=await kv('get',k);if(f)local.push(f)}
 CUSTOM=local;
 const lg=await kv('get','logo');if(lg){window.LOGO_IMG=await loadImg(lg);$('#logoSlot').innerHTML=`<img src="${lg}" alt="Logo event" style="height:30px;border-radius:8px;vertical-align:middle">`}
 else window.LOGO_IMG=await loadImg('assets/images/logo.jpg');

 const remote=[];
 try{
  const result=await gas('listFrames');
  for(const meta of result.frames||[]){
   const image=await gas('getFrame',{frame_id:meta.id});
   remote.push({id:meta.id,name:meta.name,slots:meta.slots,accent:meta.accent,font:meta.font,img:`data:image/png;base64,${image.image_base64}`,cloud:true});
  }
  const remoteIds=new Set(remote.map(f=>f.id));
  for(const f of local){
   if(remoteIds.has(f.id))continue;
   await gas('saveFrame',{frame_id:f.id,name:f.name,image_base64:String(f.img).split(',')[1],slots:f.slots,accent:f.accent,font:f.font});
   remote.push(Object.assign({},f,{cloud:true}));
   await kv('del','frame:'+f.id);
  }
  CUSTOM=remote;
  frameSyncError='';
 }catch(e){
  const remoteIds=new Set(remote.map(f=>f.id));
  CUSTOM=remote.concat(local.filter(f=>!remoteIds.has(f.id)));
  frameSyncError=e.message;
 }
}
function adminFill(){$('#aName').value=S.name;$('#aCode').value=S.code;$('#aDate').value=S.date;$('#aLay').value=S.layout;$('#aRaw').checked=S.raw;
 $('#aFr').innerHTML=BUILT.concat(CUSTOM).map(f=>`<label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" data-fr="${f.id}" ${S.off.includes(f.id)?'':'checked'}> ${esc(f.name)}${f.img?' <span class="tag">kustom</span> <button class="btn sm ln" data-del="${f.id}">Hapus</button>':''}</label>`).join('');
 $('#frameSyncMsg').innerHTML=frameSyncError?`<div class="alert bad">Sinkronisasi frame cloud gagal: ${esc(frameSyncError)}</div>`:'<div class="alert ok">Sinkronisasi aktif. Frame yang diunggah akan disimpan di Google Drive dan terdaftar di Spreadsheet.</div>';
 $$('[data-fr]').forEach(c=>c.onchange=()=>{S.off=S.off.filter(x=>x!==c.dataset.fr);if(!c.checked)S.off.push(c.dataset.fr);saveS()});
 $$('[data-del]').forEach(b=>b.onclick=async e=>{e.preventDefault();b.disabled=true;try{const f=CUSTOM.find(x=>x.id===b.dataset.del);if(f&&f.cloud)await gas('deleteFrame',{frame_id:f.id});else await kv('del','frame:'+b.dataset.del);await loadCustom();adminFill();toast('Frame dihapus')}catch(err){frameSyncError=err.message;adminFill();toast('Gagal menghapus frame: '+err.message)}})}
$('#aGo').onclick=()=>{if($('#apw').value===CONFIG.ADMIN_PASSWORD){$('#a-login').classList.add('hide');$('#a-panel').classList.remove('hide');adminFill()}else toast('Password salah')};
$('#apw').onkeydown=e=>{if(e.key==='Enter')$('#aGo').click()};
$('#aSave').onclick=()=>{S.name=$('#aName').value.trim()||S.name;S.code=$('#aCode').value.trim()||S.code;S.date=$('#aDate').value||today();S.layout=$('#aLay').value;S.raw=$('#aRaw').checked;saveS();$('#evTag').textContent='✨ '+S.name;toast('Pengaturan disimpan')};
$('#aLogo').onchange=async e=>{if(e.target.files[0]){await kv('set','logo',await readF(e.target.files[0]));await loadCustom();toast('Logo disimpan')}};
$('#aTest').onclick=async()=>{$('#aMsg').innerHTML='<div class="alert">Menguji…</div>';try{const j=await ping();$('#aMsg').innerHTML=`<div class="alert ok">✅ ${esc(j.message)}<br>Data tercatat: ${j.row_count} baris<br><a href="${esc(j.spreadsheet_url)}" target="_blank">Buka Spreadsheet</a> · <a href="${esc(j.root_folder_url)}" target="_blank">Buka Folder Drive</a></div>`}catch(e){$('#aMsg').innerHTML=`<div class="alert bad">❌ ${esc(e.message)}</div>`}};
$('#aFrUp').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 try{
  if(!/\.png$/i.test(f.name))throw new Error('Pilih file PNG untuk frame.');
  const src=await readF(f),im=await loadImg(src);
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.drawImage(im,0,0,W,H);const A=(px,py)=>x.getImageData(px,py,1,1).data[3]<12;
  const runs=[];let st=-1;for(let y=0;y<H;y++){const t=A(300,y);if(t&&st<0)st=y;if((!t||y===H-1)&&st>=0){if(y-st>120)runs.push([st,y]);st=-1}}
  let slots=defSlots();
  if(runs.length>=3){slots=runs.slice(0,3).map(r=>{const m=(r[0]+r[1])>>1;let l=300,rt=300;while(l>0&&A(l-1,m))l--;while(rt<W-1&&A(rt+1,m))rt++;return{x:l,y:r[0],w:rt-l+1,h:r[1]-r[0]}});toast('3 area foto terdeteksi otomatis ✅')}
  else toast('Area transparan tidak terdeteksi, memakai posisi standar');
  const id='c'+Date.now(),frame={id,name:f.name.replace(/\.png$/i,'').slice(0,24),img:c.toDataURL('image/png'),slots,accent:'#ddd',font:'Fredoka'};
  await gas('saveFrame',{frame_id:id,name:frame.name,image_base64:frame.img.split(',')[1],slots,accent:frame.accent,font:frame.font});
  await loadCustom();adminFill();toast('Frame tersimpan di Google Drive & Spreadsheet');
 }catch(err){frameSyncError=err.message;adminFill();toast('Gagal menyimpan frame: '+err.message)}
 finally{e.target.value=''}
};

/* ===== AUTO-KIRIM ULANG ANTREAN ===== */
async function flush(){if(!CONFIG.GAS_URL)return;for(const k of(await kv('keys'))||[])if(String(k).startsWith('pend:')){const p=await kv('get',k);try{await gas('savePhoto',p.rec);await kv('del',k);toast('Foto tertunda berhasil dikirim ✅')}catch(e){}}}
window.addEventListener('online',flush);
(async()=>{await loadCustom();showcase();ping().then(flush).catch(()=>{})})();
