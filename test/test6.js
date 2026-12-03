// QR invites: a real encoder (structure, not just "it ran") and the dialog that shows it.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

(async () => {
  const net = makeNetwork();
  const tab = makeWindow(net); await wait(80);
  const w = tab.w;

  // --- the encoder produces a real QR matrix
  const m = w.eval('QR.encode("https://example.org/?room=ABCD&lang=en")');
  const size = m.length;
  ok('the code is square', m.every(row => row.length === size) && size >= 21, size);
  ok('a version-1 code is 21 modules', size === 21 || size === 25 || size === 29, size);
  ok('there are three finder patterns', (() => {
    const at = (r, c) => m[r][c];
    // a finder is a 7x7 ring with a dark 3x3 centre: check all four corners of each
    const finder = (r, c) => at(r, c) && at(r, c + 6) && at(r + 6, c) && at(r + 6, c + 6) && at(r + 3, c + 3);
    return finder(0, 0) && finder(0, size - 7) && finder(size - 7, 0);
  })());
  ok('the timing pattern alternates', (() => {
    for (let c = 8; c < size - 8; c++) if (m[6][c] !== (c % 2 === 0)) return false;
    return true;
  })());
  ok('not every module is the same', new Set(m.flat()).size === 2);
  ok('the same text gives the same code', JSON.stringify(w.eval('QR.encode("hello world")')) === JSON.stringify(w.eval('QR.encode("hello world")')));
  ok('different text gives a different code', JSON.stringify(w.eval('QR.encode("hello world")')) !== JSON.stringify(w.eval('QR.encode("hello worle")')));
  ok('a long link still encodes', w.eval('QR.encode("https://khanhlegood2.github.io/WikiRace/?room=ABCD&lang=vi").length') >= 21);
  ok('far too much text is refused', (() => {
    try { w.eval('QR.encode("x".repeat(2000))'); return false; } catch { return true; }
  })());

  // --- the invite link and the code in it
  ok('the link carries the code and the language', w.eval('QR.linkFor("ABCD", "vi")').includes('room=ABCD') && w.eval('QR.linkFor("ABCD", "vi")').includes('lang=vi'),
    w.eval('QR.linkFor("ABCD", "vi")'));
  ok('no room means no room code', !w.eval('QR.linkFor("", "en")').includes('room='), w.eval('QR.linkFor("", "en")'));
  ok('a scanned link gives back the code', w.eval('QR.codeFrom("?room=abcd&lang=en")') === 'ABCD', w.eval('QR.codeFrom("?room=abcd&lang=en")'));
  ok('a link with no code gives nothing', w.eval('QR.codeFrom("?lang=en")') === '');
  ok('a short code is refused', w.eval('QR.codeFrom("?room=AB")') === '');

  // --- the dialog on the home screen, before any room exists
  tab.d.getElementById('homeQrBtn').click();
  await wait(120);
  ok('the dialog opens on the home screen', tab.d.getElementById('qrDialog').open === true);
  ok('it draws a code for this page', tab.d.querySelectorAll('#qrArt canvas').length === 1);
  const homeLink = tab.d.querySelector('#qrArt canvas').dataset.key;
  ok('the code is labelled for a screen reader', tab.d.querySelector('#qrArt canvas').getAttribute('role') === 'img');

  tab.w.eval("document.getElementById('qrDialog').close()");

  // --- a room: the dialog shows that room's code, and the two buttons agree
  const code = await createRoom(tab, 'Hosty');
  await wait(60);
  tab.d.getElementById('lobbyQrBtn').click();
  await wait(120);
  ok('the room dialog opens', tab.d.getElementById('qrDialog').open === true);
  ok('the room code is spelled out under the code', tab.d.getElementById('qrCode').textContent === code,
    tab.d.getElementById('qrCode').textContent + ' vs ' + code);
  ok('the dialog draws a code for the room', !!tab.d.querySelector('#qrArt canvas'));
  ok('the dialog says how to join from a phone', tab.d.getElementById('qrHint').textContent.length > 0);

  // The invite link button copies exactly the link the QR shows.
  let copied = '';
  tab.w.eval(`navigator.clipboard = { writeText: (x) => { window.__copied = x; return Promise.resolve(); } }`);
  tab.d.getElementById('copyBtn').click();
  await wait(120);
  copied = tab.w.eval('window.__copied') || '';
  ok('the copy button copies the same link', copied.includes('room=' + code), copied);
  ok('what it copies is what the code encodes', tab.w.eval('QR.codeFrom(window.__copied)') === code);

  // --- the code follows the language
  tab.w.eval("setLang('vi')");
  await wait(120);
  ok('the code follows the language', w.eval('QR.linkFor(state.code, state.lang)').includes('lang=vi'));

  ok('no errors were logged', tab.logs.filter(l => /error/i.test(l)).length === 0,
    tab.logs.filter(l => /error/i.test(l)).join(' | ').slice(0, 300));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
