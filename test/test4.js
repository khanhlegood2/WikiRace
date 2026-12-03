// Static checks: every file the page asks for exists, and the page loads them in the right order.
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

const html = read('index.html');

// every local script and stylesheet exists
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
const local = scripts.filter(s => !/^https?:/.test(s));
ok('every local script exists', local.every(f => fs.existsSync(path.join(ROOT, f))), local.join(','));
const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1]).filter(s => !/^https?:/.test(s));
ok('the stylesheet exists', css.every(f => fs.existsSync(path.join(ROOT, f))), css.join(','));

// the order matters: POOL before the code that reads it, i18n before app.js, app.js last
const idx = f => local.indexOf(f);
ok('the article pool comes before the app', idx('pool.js') >= 0 && idx('pool.js') < idx('app.js'));
ok('the Vietnamese pool comes after the English one', idx('pool.vi.js') > idx('pool.js'));
ok('the words come before the app', idx('i18n.js') < idx('app.js'));
ok('invites come before the app', idx('qr.js') < idx('app.js'));
ok('the app is last', local[local.length - 1] === 'app.js', local.join(','));
ok('PeerJS is loaded from a pinned version', scripts.some(s => /peerjs@\d+\.\d+\.\d+/.test(s)), scripts.join(','));

// every element the app looks up by id exists in the page
const app = read('app.js');
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const wanted = new Set([...app.matchAll(/\$\('([A-Za-z][\w]*)'\)/g)].map(m => m[1]));
const missing = [...wanted].filter(id => !ids.has(id));
ok('every id the app uses exists in the page', missing.length === 0, missing.join(','));

// every word the page and the app ask for is translated, in both languages
const i18n = read('i18n.js');
// The words live in STRINGS, which has the same shape as LANGS above it, and SERVER_STRINGS below
// it: start at STRINGS and stop at the first two-space `vi:` after it, which is its Vietnamese half.
const dict = i18n.slice(i18n.indexOf('const STRINGS'));
const en = dict.slice(dict.indexOf('\n  en: {'), dict.indexOf('\n  vi: {'));
const vi = dict.slice(dict.indexOf('\n  vi: {'), dict.indexOf('\n};'));
// The half's own `en:` / `vi:` label sits at two spaces; the words themselves sit deeper.
const keys = s => new Set([...s.matchAll(/^[ \t]{4,}([A-Za-z_][\w]*):/gm)].map(m => m[1]));
const enKeys = keys(en), viKeys = keys(vi);
ok('both languages have every word', enKeys.size === viKeys.size && [...enKeys].every(k => viKeys.has(k)),
  `${enKeys.size} vs ${viKeys.size}`);
const usedT = new Set([...app.matchAll(/\bt\('([\w]+)'/g)].map(m => m[1]));
const usedHtml = new Set([...html.matchAll(/data-i18n(?:-title|-aria|-placeholder)?="([\w]+)"/g)].map(m => m[1]));
const untranslated = [...usedT, ...usedHtml].filter(k => !enKeys.has(k));
ok('every word on screen has a translation', untranslated.length === 0, untranslated.join(','));
ok('the camera and highlight words are there',
  ['camTitle', 'camFull', 'mediaBlocked', 'hiTitle', 'hiBlocked', 'allowHead'].every(k => enKeys.has(k)));

// the game's own files parse
for (const f of ['app.js', 'i18n.js', 'qr.js', 'relay.js', 'pool.js', 'pool.vi.js']) {
  const r = require('child_process').spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
  ok(`${f} parses`, r.status === 0, (r.stderr || '').split('\n')[0]);
}

console.log(`\n${pass}/${pass + fail} pass`);
process.exit(fail ? 1 : 0);
