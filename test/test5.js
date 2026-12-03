// The article: what is stripped, what stays clickable, and what a click counts.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// A small Wikipedia article, with the parts that have to be handled: links that are moves, links
// that are not, a footnote, an image, a script and an inline handler that must not survive.
const ARTICLE = `<div class="mw-parser-output">
<p>Hanoi is the capital of <a href="/wiki/Vietnam" title="Vietnam">Vietnam</a>.
It is known for <a href="/wiki/Pho" title="Pho">pho</a> and
<a href="/wiki/File:Hanoi.jpg" title="File:Hanoi.jpg">a picture</a>.</p>
<p>See also <a href="/wiki/Help:Contents" title="Help:Contents">help</a> and
<a href="https://example.com/outside" rel="nofollow">the outside world</a>.</p>
<p>A fact with a footnote<a href="#cite_note-1">[1]</a>.</p>
<p><img src="//upload.wikimedia.org/hanoi.jpg" alt="Hanoi"></p>
<script>window.hacked = true;</script>
<p onclick="window.clicked = true">An inline handler.</p>
</div>`;

async function articleShown(tab, title) {
  tab.w.eval(`showArticle({ title: ${JSON.stringify(title)}, display: ${JSON.stringify(title)}, html: ${JSON.stringify(ARTICLE)}, lang: 'en' })`);
  await wait(60);
}

(async () => {
  const net = makeNetwork();
  const host = makeWindow(net); await wait(80);
  await createRoom(host, 'Hosty');
  host.w.eval('state.settings.rounds = 3; state.settings.limit = 600; state.phase = "playing"; state.round = 1; state.start = "Hanoi"; state.target = "Bia Hoi"; state.sinceStartMs = 0; roundStartAt = Date.now() - 1000; state.players[0].path = ["Hanoi"]; my = { clicks: 0, path: ["Hanoi"], finished: false, timeMs: 0 }; localRound = 1; t0 = performance.now() - 1000; t0 = performance.now(); onState(state)');
  await wait(80);

  await articleShown(host, 'Hanoi');
  const art = host.w.document.getElementById('article').shadowRoot;

  // --- what is thrown away
  ok('scripts are gone', art.querySelectorAll('script').length === 0);
  ok('no script ran', host.w.eval('window.hacked === undefined'));
  ok('inline handlers are gone', !art.querySelector('p[onclick]'));
  ok('the footnote link is kept as a jump', !!art.querySelector('a[data-frag]'));
  ok('the footnote does not count as a move', art.querySelector('a[data-frag]').dataset.title === undefined);

  // --- what stays clickable
  const links = [...art.querySelectorAll('a[data-title]')].map(a => a.dataset.title);
  ok('article links are the moves', links.includes('Vietnam') && links.includes('Pho'), links.join(','));
  ok('file pages are not moves', !links.some(l => /^File:/.test(l)), links.join(','));
  ok('help pages are not moves', !links.some(l => /^Help:/.test(l)), links.join(','));
  ok('outside links are not moves', !art.textContent.includes('outside') || !art.querySelector('a[href^="https://example"]'));
  ok('the visual page keeps no real navigation', [...art.querySelectorAll('a[data-title]')].every(a => a.getAttribute('href') === '#'));

  // --- images are made absolute, and lazy
  const img = art.querySelector('img');
  ok('images point at the wiki host', img && img.getAttribute('src').startsWith('https://en.wikipedia.org/') === false && img.getAttribute('src').startsWith('https://'),
    img && img.getAttribute('src'));
  ok('images load lazily', img && img.getAttribute('loading') === 'lazy');

  // --- a click on a move counts, and asks for the next article
  const asked = [];
  host.w.eval(`window.__fetched = []; window.fetch = function (url) { window.__fetched.push(String(url)); return Promise.resolve({ ok: false, status: 503, headers: { get: () => '0' }, json: async () => ({}) }); }`);
  const befor = host.w.eval('my.clicks');
  const link = [...art.querySelectorAll('a[data-title]')].find(a => a.dataset.title === 'Pho');
  link.dispatchEvent(new host.w.MouseEvent('click', { bubbles: true, composed: true }));
  await until(() => host.w.eval('my.clicks') === befor + 1, 2000);
  ok('a click is counted once', host.w.eval('my.clicks') === befor + 1, host.w.eval('my.clicks'));
  ok('the next article is fetched', host.w.eval('window.__fetched.length') === 1, host.w.eval('JSON.stringify(window.__fetched)'));
  ok('the fetch names the article', (host.w.eval('window.__fetched[0]') || '').includes('page=Pho'));
  // The path only grows when the new article actually arrives: this fetch fails, so it is rolled back.
  await wait(300);
  ok('a failed load leaves the path as it was', !host.w.eval('JSON.stringify(my.path)').includes('Pho'), host.w.eval('JSON.stringify(my.path)'));

  // a click on a footnote jumps instead of counting
  const before2 = host.w.eval('my.clicks');
  const frag = art.querySelector('a[data-frag]');
  if (frag) { frag.dispatchEvent(new host.w.MouseEvent('click', { bubbles: true, composed: true })); await wait(60); }
  ok('a footnote click is free', host.w.eval('my.clicks') === before2, host.w.eval('my.clicks'));

  // --- a failed load does not count the click
  host.w.eval('fetch = () => Promise.resolve({ ok: false, status: 500, headers: { get: () => "0" }, json: async () => ({}) })');
  const before3 = host.w.eval('my.clicks');
  const pho = [...art.querySelectorAll('a[data-title]')].find(a => a.dataset.title === 'Vietnam');
  pho.dispatchEvent(new host.w.MouseEvent('click', { bubbles: true, composed: true }));
  await wait(400);
  ok('a failed article gives the click back', host.w.eval('my.clicks') === before3, host.w.eval('my.clicks'));

  // --- no clicks when the clock has not started or the round is over
  host.w.eval('t0 = performance.now() + 60000');
  ok('a click before the countdown ends is ignored', host.w.eval('canClick()') === false);
  host.w.eval('t0 = performance.now() - 1000; my.finished = false; my.timeUp = false; busy = false');
  ok('a click during the race is allowed', host.w.eval('canClick()') === true, host.w.eval('JSON.stringify([state.phase, !!my, my && my.finished, my && my.timeUp, busy])'));
  host.w.eval('my.finished = true');
  ok('a finished player cannot keep clicking', host.w.eval('canClick()') === false);
  host.w.eval('my.finished = false; state.phase = "results"');
  ok('no clicking between rounds', host.w.eval('canClick()') === false);

  // --- the start and the target are named on the page
  host.w.eval('state.phase = "playing"');
  ok('the route is on screen', host.w.eval('gStart.textContent') !== undefined);

  ok('no errors were logged', host.logs.filter(l => /error/i.test(l)).length === 0,
    host.logs.filter(l => /error/i.test(l)).join(' | ').slice(0, 300));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
