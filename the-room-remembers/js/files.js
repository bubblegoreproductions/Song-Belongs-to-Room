/* THE ROOM REMEMBERS — local file helpers for the Studio: tag reading, WAV writing, ZIP packing.
   Everything happens in this browser; nothing is uploaded and original files are never changed. */
(function () {
  'use strict';
  const RR = (window.RR = window.RR || {});

  /* ---------- MP3 tags (ID3v2.2/2.3/2.4, with ID3v1 fallback), reading only a small slice ---------- */
  function decodeText(bytes, enc) {
    try {
      if (enc === 0) return new TextDecoder('latin1').decode(bytes);
      if (enc === 1) return new TextDecoder('utf-16').decode(bytes);
      if (enc === 2) return new TextDecoder('utf-16be').decode(bytes);
      return new TextDecoder('utf-8').decode(bytes);
    } catch (e) { return ''; }
  }
  const clean = (s) => String(s || '').replace(/\u0000/g, ' ').replace(/\s+/g, ' ').trim();
  const syncsafe = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
  RR.readTags = async function (file) {
    const tags = {};
    try {
      const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
      if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
        const ver = head[3];
        const size = Math.min(syncsafe(head, 6), 512 * 1024);
        const b = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer());
        let i = 0;
        if (head[5] & 0x40 && ver >= 3) i += ver === 4 ? syncsafe(b, 0) : ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) + 4;
        const idLen = ver === 2 ? 3 : 4;
        const map = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album', TYER: 'year', TDRC: 'year', TYE: 'year', TPE2: 'albumArtist', TCON: 'genre', TCO: 'genre' };
        while (i + idLen * 2 < b.length) {
          const id = String.fromCharCode.apply(null, b.subarray(i, i + idLen));
          if (!/^[A-Z0-9]+$/.test(id)) break;
          let fs;
          if (ver === 2) fs = (b[i + 3] << 16) | (b[i + 4] << 8) | b[i + 5];
          else if (ver === 4) fs = syncsafe(b, i + 4);
          else fs = (b[i + 4] << 24) | (b[i + 5] << 16) | (b[i + 6] << 8) | b[i + 7];
          const hl = ver === 2 ? 6 : 10;
          if (fs <= 0 || i + hl + fs > b.length) break;
          if (map[id] && !tags[map[id]]) {
            const body = b.subarray(i + hl, i + hl + fs);
            tags[map[id]] = clean(decodeText(body.subarray(1), body[0]));
          }
          i += hl + fs;
        }
      }
      if (!tags.title && file.size > 128) {
        const t = new Uint8Array(await file.slice(file.size - 128).arrayBuffer());
        if (t[0] === 0x54 && t[1] === 0x41 && t[2] === 0x47) {
          const s = (a, n) => clean(new TextDecoder('latin1').decode(t.subarray(a, a + n)));
          tags.title = s(3, 30); tags.artist = tags.artist || s(33, 30); tags.album = tags.album || s(63, 30); tags.year = tags.year || s(93, 4);
        }
      }
    } catch (e) { /* tags are optional */ }
    Object.keys(tags).forEach((k) => { if (!tags[k]) delete tags[k]; });
    return tags;
  };

  /* ---------- 16-bit WAV from an AudioBuffer range (used for publishing an excerpt) ---------- */
  RR.encodeWav = function (buffer, start, end) {
    const sr = buffer.sampleRate;
    const ch = Math.min(2, buffer.numberOfChannels);
    const a = Math.max(0, Math.floor((start || 0) * sr));
    const b = Math.min(buffer.length, Math.ceil((end == null ? buffer.duration : end) * sr));
    const n = Math.max(0, b - a);
    const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); out.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
    out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
    w(36, 'data'); out.setUint32(40, n * ch * 2, true);
    const data = []; for (let c = 0; c < ch; c++) data.push(buffer.getChannelData(c));
    const fade = Math.min(Math.round(sr * 0.01), n >> 1); // 10 ms edges so the excerpt does not click
    let o = 44;
    for (let i = 0; i < n; i++) {
      let g = 1;
      if (a > 0 && i < fade) g = i / fade;
      if (b < buffer.length && i > n - fade) g = (n - i) / fade;
      for (let c = 0; c < ch; c++) {
        const v = Math.max(-1, Math.min(1, data[c][a + i] * g));
        out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
        o += 2;
      }
    }
    return new Blob([out.buffer], { type: 'audio/wav' });
  };
  RR.wavSize = (buffer, start, end) => {
    const ch = Math.min(2, buffer.numberOfChannels);
    const n = Math.max(0, Math.min(buffer.length, Math.ceil(end * buffer.sampleRate)) - Math.floor(start * buffer.sampleRate));
    return 44 + n * ch * 2;
  };

  /* ---------- ZIP (stored, no compression: audio and images are already compressed) ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  RR.makeZip = async function (files) {
    const parts = [], central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const data = f.data instanceof Uint8Array ? f.data : new Uint8Array(await (f.data instanceof Blob ? f.data.arrayBuffer() : new Blob([f.data]).arrayBuffer()));
      const name = new TextEncoder().encode(f.path);
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 0x0314, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true);
      ch.setUint16(30, 0, true); ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, f.executable ? (0o100755 << 16) >>> 0 : (0o100644 << 16) >>> 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((a, b) => a + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
  };
})();
