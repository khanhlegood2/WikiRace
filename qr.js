// Game9KWikiRace QR codes: a tiny QR encoder (byte mode, error correction level L) and the widget that
// puts a room's invite link on screen. Self-contained: no library, no network, no build step.
'use strict';

const QR = (() => {
  // ---------- Reed-Solomon over GF(256), the polynomial the QR spec uses ----------
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
  function rsPoly(degree) {                 // (x - a^0)(x - a^1)... in GF(256)
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= mul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly;
  }
  function rsRemainder(data, degree) {
    const gen = rsPoly(degree), rem = new Uint8Array(degree);
    for (const b of data) {
      const factor = b ^ rem[0];
      rem.copyWithin(0, 1);
      rem[degree - 1] = 0;
      for (let i = 0; i < degree; i++) rem[i] ^= mul(gen[i + 1], factor);
    }
    return rem;
  }

  // ---------- per-version numbers (error correction level L) ----------
  // [version, codewords in total, EC codewords per block, [blocks, data codewords per block] groups]
  const TABLE = [
    [1, 26, 7, [[1, 19]]],
    [2, 44, 10, [[1, 34]]],
    [3, 70, 15, [[1, 55]]],
    [4, 100, 20, [[1, 80]]],
    [5, 134, 26, [[1, 108]]],
    [6, 172, 18, [[2, 68]]],
    [7, 196, 20, [[2, 78]]],
    [8, 242, 24, [[2, 97]]],
    [9, 292, 30, [[2, 116]]],
    [10, 346, 18, [[2, 68], [2, 69]]],
  ];
  const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  // format bits: error correction level L (=01) shifted above the 3-bit mask, with its 10-bit
  // BCH remainder and the 0x5412 mask the spec applies to the whole 15-bit word
  const FORMAT = [];                         // FORMAT[mask], computed once from the BCH rule
  for (let mask = 0; mask < 8; mask++) {
    const raw = (1 << 3) | mask;             // 01 = level L
    let rem = raw;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    FORMAT[mask] = ((raw << 10) | rem) ^ 0x5412;
  }
  const formatBits = mask => FORMAT[mask];

  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    r => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  const sizeOf = version => version * 4 + 17;
  const dataCodewords = spec => spec[3].reduce((n, [blocks, cw]) => n + blocks * cw, 0);

  // text -> codewords: 4-bit byte-mode header, the UTF-8 bytes, a terminator, then 0xEC/0x11 padding
  function bitStream(bytes, spec) {
    const capacityBits = dataCodewords(spec) * 8;
    const out = [];
    const push = (value, len) => { for (let i = len - 1; i >= 0; i--) out.push((value >>> i) & 1); };
    push(4, 4);                                                  // byte mode
    push(bytes.length, spec[0] <= 9 ? 8 : 16);
    for (const b of bytes) push(b, 8);
    for (let i = 0; i < 4 && out.length < capacityBits; i++) out.push(0);   // terminator
    while (out.length % 8) out.push(0);
    // fill the rest with alternating 0xEC/0x11 pad codewords, starting with 0xEC
    for (let k = 0; out.length < capacityBits; k++) push(k % 2 === 0 ? 0xec : 0x11, 8);
    const codewords = [];
    for (let i = 0; i < out.length; i += 8) codewords.push(out.slice(i, i + 8).reduce((n, b) => (n << 1) | b, 0));
    return codewords;
  }

  // split the data into blocks, append each block's EC codewords, then interleave as the spec asks
  function interleave(dataCw, spec) {
    const [, totalCw, ecPerBlock, groups] = spec;
    const blocks = [];
    let at = 0;
    for (const [count, len] of groups) {
      for (let i = 0; i < count; i++) {
        const data = Uint8Array.from(dataCw.slice(at, at + len));
        at += len;
        blocks.push({ data, ec: rsRemainder(data, ecPerBlock) });
      }
    }
    const out = [];
    const longest = Math.max(...blocks.map(b => b.data.length));
    for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.data.length) out.push(b.data[i]);
    for (let i = 0; i < ecPerBlock; i++) for (const b of blocks) out.push(b.ec[i]);
    if (out.length !== totalCw) throw new Error('QR codeword count');
    return out;
  }

  function makeMatrix(version) {
    const size = sizeOf(version);
    return {
      size,
      modules: Array.from({ length: size }, () => new Array(size).fill(false)),
      reserved: Array.from({ length: size }, () => new Array(size).fill(false)),
    };
  }

  function placeFinder(m, row, col) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const y = row + r, x = col + c;
      if (y < 0 || y >= m.size || x < 0 || x >= m.size) continue;
      const dark = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      m.modules[y][x] = dark;
      m.reserved[y][x] = true;
    }
  }

  function placeAlignment(m, version) {
    for (const r of ALIGN[version]) for (const c of ALIGN[version]) {
      if ((r === 6 && c === 6) || (r === 6 && c === m.size - 7) || (r === m.size - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        m.modules[r + dr][c + dc] = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        m.reserved[r + dr][c + dc] = true;
      }
    }
  }

  function placeTiming(m) {
    for (let i = 8; i < m.size - 8; i++) {
      m.modules[6][i] = m.modules[i][6] = i % 2 === 0;
      m.reserved[6][i] = m.reserved[i][6] = true;
    }
  }

  // The 15 format bits, written twice: first around the top-left finder (bit 14 at (8,0), then
  // across, then up column 8 to bit 0 at (0,8)), then split between the bottom-left and top-right
  // finders (bit 14 at (size-1,8) up to bit 8 at (size-7,8), bits 0..7 at (8,size-1) leftwards).
  function placeFormat(m, mask) {
    const bits = formatBits(mask);
    const bit = i => ((bits >>> i) & 1) === 1;
    const put = (r, c, i) => { m.modules[r][c] = bit(i); m.reserved[r][c] = true; };
    for (let i = 0; i <= 5; i++) put(8, i, 14 - i);
    put(8, 7, 8); put(8, 8, 7); put(7, 8, 6);
    for (let i = 0; i <= 5; i++) put(5 - i, 8, 5 - i);
    for (let i = 0; i <= 6; i++) put(m.size - 1 - i, 8, 14 - i);
    for (let i = 0; i <= 7; i++) put(8, m.size - 1 - i, i);
    m.modules[m.size - 8][8] = true;          // the always-dark module
    m.reserved[m.size - 8][8] = true;
  }

  // versions 7 and up carry an 18-bit version word (6-bit number + 12-bit BCH remainder),
  // stored twice: a 3x6 block under the top-right finder and a 6x3 block left of the bottom-left one
  function placeVersion(m, version) {
    if (version < 7) return;
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bits >>> i) & 1) === 1;
      const a = m.size - 11 + (i % 3), b = Math.floor(i / 3);
      m.modules[b][a] = m.modules[a][b] = dark;
      m.reserved[b][a] = m.reserved[a][b] = true;
    }
  }

  // zig-zag the codeword bits into the free modules, two columns at a time, right to left:
  // upwards in the first pair of columns, downwards in the next, and so on
  function placeData(m, codewords) {
    const total = codewords.length * 8;
    let i = 0;
    for (let right = m.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;             // column 6 is the vertical timing pattern
      for (let vert = 0; vert < m.size; vert++) {
        for (let j = 0; j < 2; j++) {
          const upward = ((right + 1) & 2) === 0;
          const row = upward ? m.size - 1 - vert : vert;
          const col = right - j;
          if (m.reserved[row][col]) continue;
          m.modules[row][col] = i < total && ((codewords[i >> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  const applyMask = (m, mask) => {
    for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) {
      if (!m.reserved[r][c] && MASKS[mask](r, c)) m.modules[r][c] = !m.modules[r][c];
    }
  };

  // the four penalty rules of the spec, used to pick the calmest of the eight masks
  function penalty(m) {
    const size = m.size, mod = m.modules;
    let score = 0;
    const runs = line => {
      let s = 0, run = 1;
      for (let i = 1; i < line.length; i++) {
        if (line[i] === line[i - 1]) run++;
        else { if (run >= 5) s += run - 2; run = 1; }
      }
      if (run >= 5) s += run - 2;
      return s;
    };
    for (const row of mod) score += runs(row);
    for (let c = 0; c < size; c++) score += runs(mod.map(row => row[c]));
    // a run that looks like a finder pattern (dark 1:1:3:1:1 with a light gap) costs 40 each way
    const P1 = [true, false, true, true, true, false, true, false, false, false, false];
    const P2 = P1.map(b => !b);
    const startsWith = (get, len, pattern) => {
      for (let k = 0; k < 11; k++) {
        if (k >= len) return false;
        if (get(k) !== pattern[k]) return false;
      }
      return true;
    };
    for (let r = 0; r < size; r++) {
      const row = mod[r];
      for (let c = 0; c + 11 <= size; c++) {
        const at = k => row[c + k];
        if (startsWith(at, 11, P1) || startsWith(at, 11, P2)) score += 40;
      }
    }
    for (let c = 0; c < size; c++) {
      for (let r = 0; r + 11 <= size; r++) {
        const at = k => mod[r + k][c];
        if (startsWith(at, 11, P1) || startsWith(at, 11, P2)) score += 40;
      }
    }
    let dark = 0;
    for (const row of mod) for (const b of row) if (b) dark++;
    score += Math.floor(Math.abs((dark / (size * size)) * 100 - 50) / 5) * 10;
    return score;
  }

  // Returns a boolean matrix (true = dark module) for any UTF-8 string up to version 10-L.
  function encode(text) {
    const bytes = new TextEncoder().encode(text);
    let spec = null;
    for (const candidate of TABLE) {
      const bits = 4 + (candidate[0] <= 9 ? 8 : 16) + bytes.length * 8;
      if (bits <= dataCodewords(candidate) * 8) { spec = candidate; break; }
    }
    if (!spec) throw new Error('QR: text too long');
    const version = spec[0];
    const dataCw = interleave(bitStream(bytes, spec), spec);
    let best = null;
    for (let mask = 0; mask < 8; mask++) {
      const m = makeMatrix(version);
      placeFinder(m, 0, 0); placeFinder(m, 0, m.size - 7); placeFinder(m, m.size - 7, 0);
      placeAlignment(m, version);
      placeTiming(m);
      placeVersion(m, version);
      placeFormat(m, mask);
      placeData(m, dataCw);
      applyMask(m, mask);
      const score = penalty(m);
      if (!best || score < best.score) best = { score, modules: m.modules.map(row => row.slice()) };
    }
    return best.modules;
  }

  // ---------- the widget (browser only, so a plain node harness can still load this file) ----------
  const DARK = '#0d1233', PALE = '#ffffff';

  // Paint the code onto a canvas with a four-module quiet zone, the margin a camera needs.
  // Modules get a whole number of pixels, as close to 300 CSS px wide as that allows: uneven
  // module sizes are what makes a displayed code hard to scan.
  function draw(canvas, text, scale) {
    const modules = QR.encode(text);
    const size = modules.length, quiet = 4, total = size + quiet * 2;
    const px = scale || Math.max(3, Math.min(10, Math.round(300 / total)));
    canvas.width = canvas.height = total * px;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = PALE;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = DARK;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
      if (modules[r][c]) ctx.fillRect((c + quiet) * px, (r + quiet) * px, px, px);
    }
  }

  // The invite link: this page, the room code, and the room's language so the phone opens the
  // game already on the right Wikipedia. With no room yet the code is simply left out.
  const linkFor = (code, lang) => {
    const base = location.href.split(/[?#]/)[0];
    const qs = (code ? '?room=' + code : '') + (lang ? (code ? '&' : '?') + 'lang=' + lang : '');
    return base + qs;
  };

  // One room-code rule for the whole app: exactly four letters A-Z.
  // What room a link points at: a bare query ("?room=ABCD&lang=en"), or a whole invite link copied
  // from the address bar ("https://host/path/?room=ABCD"). A phone that scans the code opens the
  // whole link, so both forms have to give the same answer.
  const codeFrom = search => {
    let query = String(search || '');
    const mark = query.indexOf('?');
    if (mark >= 0) query = query.slice(mark + 1);
    if (query.startsWith('http')) query = '';
    const room = (new URLSearchParams(query).get('room') || '').toUpperCase();
    return /^[A-Z]{4}$/.test(room) ? room : '';
  };

  function init({ getCode, getLang, t, screen }) {
    const dlg = document.getElementById('qrDialog');
    const art = document.getElementById('qrArt');
    const hint = document.getElementById('qrHint');
    const codeEl = document.getElementById('qrCode');
    if (!dlg || !art || !hint || !codeEl) return { open() {}, close() {}, refresh() {} };

    // What the code should show right now. A room gives its invite link; on the home screen there
    // is no room yet, so the code is this page, ready to be scanned and typed into.
    function desired() {
      const code = getCode();
      const lang = getLang();
      if (code) return { key: code + '|' + lang, link: linkFor(code, lang) };
      if (screen() === 'home') return { key: 'home|' + lang, link: linkFor('', lang) };
      return null;
    }

    function paint() {
      const target = desired();
      if (!target) { art.replaceChildren(); return; }
      if (art.firstChild && art.firstChild.dataset.key === target.key) return;
      const canvas = document.createElement('canvas');
      try { draw(canvas, target.link); }
      catch { art.replaceChildren(); return; }      // never let a bad room code break the dialog
      canvas.dataset.key = target.key;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', t('scanTitle'));
      art.replaceChildren(canvas);
    }

    function refresh() {
      const code = getCode();
      // Scanning works on every screen: a phone that joins mid-race starts from the same article
      // and is scored from the next round, which is what the panel says while the race is on.
      const live = screen() === 'home' || screen() === 'lobby';
      hint.textContent = live ? t('scanHint') : t('scanLater');
      codeEl.textContent = code;
      codeEl.parentElement.hidden = !code;
      paint();
    }

    function open() {
      refresh();
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    }

    function close() {
      if (typeof dlg.close === 'function' && dlg.open) dlg.close();
      else dlg.removeAttribute('open');
    }

    // A click that lands on the dialog itself (not the card) is a backdrop click.
    dlg.addEventListener('click', e => { if (e.target === dlg) close(); });
    dlg.addEventListener('close', () => art.replaceChildren());
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && (dlg.open || dlg.hasAttribute('open'))) close();
    });

    return { open, close, refresh };
  }

  return { encode, draw, linkFor, codeFrom, init };
})();
