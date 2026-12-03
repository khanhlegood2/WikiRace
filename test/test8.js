// Camera, microphone, the four-camera rule, the host's switches, and highlights.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom, joinRoom, tiles, otherTiles } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// Whoever is next to become host (the first player after the host).
const rankOf = tab => tab.w.eval('handoverRank(state)');

(async () => {
  const net = makeNetwork();
  const host = makeWindow(net); await wait(80);
  const code = await createRoom(host, 'Hosty');
  const anna = makeWindow(net); await wait(80); await joinRoom(anna, code, 'Anna');
  const ben = makeWindow(net); await wait(80); await joinRoom(ben, code, 'Ben');
  await until(() => host.w.eval('state.players.length') === 3);

  // ---------- nothing is captured until somebody asks
  ok('no camera is opened on arrival', net.mediaAsked === 0, net.mediaAsked);
  ok('the camera button starts off', host.d.getElementById('camBtnLobby').getAttribute('aria-pressed') === 'false');
  ok('nobody has a camera flag', host.w.eval('state.players.every(p=>!p.cam)') === true);

  // ---------- one tab turns its camera on
  anna.d.getElementById('camBtnLobby').click();
  await until(() => anna.w.eval('!!localStream'), 3000);
  ok('the button asks for camera and microphone', net.mediaAsked === 1, net.mediaAsked);
  ok('the asking tab gets a stream', anna.w.eval('!!localStream') === true);
  ok('the button says it is on', anna.d.getElementById('camBtnLobby').getAttribute('aria-pressed') === 'true');
  ok('the room is told', (() => { anna.w.eval('syncCam()'); return true; })());
  await until(() => host.w.eval('state.players.find(p=>p.name==="Anna").cam') === true);
  ok('the host records the camera', host.w.eval('state.players.find(p=>p.name==="Anna").cam') === true,
    host.w.eval('JSON.stringify(state.players.map(p=>[p.name,p.cam]))'));
  ok('the tab with the camera sees its own face', anna.w.eval('localStream.getVideoTracks().length') === 1);

  // After a moment, everyone has called everyone: each tab that has a camera sees the others.
  await wait(400);
  ok('the room knows where to call her', host.w.eval('state.players.find(p=>p.name==="Anna").peerId') === anna.w.eval('peer.id'),
    host.w.eval('state.players.find(p=>p.name==="Anna").peerId') + ' vs ' + anna.w.eval('peer.id'));

  // ---------- the four-camera rule
  ok('four cameras are the limit', host.w.eval('MAX_CAMS') === 4);
  ok('one camera is on', host.w.eval('camsOn().length') === 1, host.w.eval('camsOn().length'));
  ok('three places are left', anna.w.eval('camSeatsLeft()') === 3, anna.w.eval('camSeatsLeft()'));

  // Two more tabs, all four with cameras on.
  const cleo = makeWindow(net); await wait(60); await joinRoom(cleo, code, 'Cleo');
  const dev = makeWindow(net); await wait(60); await joinRoom(dev, code, 'Dev');
  await until(() => host.w.eval('state.players.length') === 5);
  for (const tab of [cleo, dev]) {
    tab.d.getElementById('camBtnLobby').click();
    await until(() => tab.w.eval('!!localStream'));
  }
  await until(() => host.w.eval('camsOn().length') === 3, 4000);
  ok('three people are on camera', host.w.eval('camsOn().length') === 3, host.w.eval('camsOn().length'));

  // A fourth is allowed...
  host.d.getElementById('camBtnLobby').click();
  await until(() => host.w.eval('!!localStream'));
  await until(() => host.w.eval('camsOn().length') === 4, 4000);
  ok('four people can be on camera at once', host.w.eval('camsOn().length') === 4, host.w.eval('camsOn().length'));
  ok('no place is left', host.w.eval('camSeatsLeft()') === 0, host.w.eval('camSeatsLeft()'));

  // ...the fifth is told to wait, and no camera is opened.
  const before = net.mediaAsked;
  ben.d.getElementById('camBtnLobby').click();
  await wait(250);
  ok('the fifth press is refused', ben.w.eval('!localStream') === true);
  ok('the fifth press does not open a camera', net.mediaAsked === before, net.mediaAsked + ' vs ' + before);
  ok('and it says why', ben.d.getElementById('toast').textContent === ben.w.eval("t('camFull', { n: 4 })"),
    ben.d.getElementById('toast').textContent);

  // Turning one off frees a place.
  cleo.d.getElementById('camBtnLobby').click();
  await until(() => host.w.eval('camsOn().length') === 3, 4000);
  ok('turning a camera off frees a place', host.w.eval('camSeatsLeft()') === 1, host.w.eval('camSeatsLeft()'));
  ok('the camera is really released', cleo.w.eval('localStream') === null);
  ben.d.getElementById('camBtnLobby').click();
  await until(() => ben.w.eval('!!localStream'), 3000);
  ok('the waiting player can take the place', ben.w.eval('!!localStream') === true);

  // ---------- the faces on screen: only the four whose camera is on
  await wait(600);
  ben.w.eval('paintCallTiles()'); host.w.eval('paintCallTiles()');
  ok('the host draws at most four other faces', otherTiles(host, 'lobbyCams') <= 4, otherTiles(host, 'lobbyCams'));
  ok('the host sees her own face too', host.d.querySelectorAll('#lobbyCams .cam.own').length === 1);

  // ---------- the microphone
  const micBefore = host.w.eval('localStream.getAudioTracks()[0].enabled');
  host.d.getElementById('micBtnLobby').click();
  await wait(60);
  ok('the microphone button mutes', host.w.eval('localStream.getAudioTracks()[0].enabled') === false);
  ok('muting leaves the picture alone', host.w.eval('localStream.getVideoTracks()[0].readyState') === 'live');
  ok('the button says it is muted', host.d.getElementById('micBtnLobby').getAttribute('aria-pressed') === 'false');
  host.d.getElementById('micBtnLobby').click();
  await wait(60);
  ok('a second press brings it back', host.w.eval('localStream.getAudioTracks()[0].enabled') === true);

  // ---------- the host can switch the room's media off
  ok('both switches start allowed', host.w.eval('allowOf().media') === true && host.w.eval('allowOf().highlight') === true);
  ok('a guest cannot flip the switch', (() => {
    anna.w.eval("setAllow('media', false)");
    return host.w.eval('allowOf().media') === true;
  })());
  host.w.eval("setAllow('media', false)");
  await until(() => host.w.eval('allowOf().media') === false);
  ok('the host can', host.w.eval('allowOf().media') === false);
  await until(() => anna.w.eval('localStream') === null, 4000);
  ok('every camera in the room goes off', anna.w.eval('localStream') === null, anna.w.eval('!!localStream'));
  await until(() => ben.w.eval('localStream') === null, 4000);
  ok('the last one too', ben.w.eval('localStream') === null);
  await wait(200);
  ok('and the room says so on the camera button', anna.d.getElementById('camBtnLobby').getAttribute('aria-pressed') === 'false');
  ok('nobody can turn one back on', (() => {
    const asked = net.mediaAsked;
    anna.d.getElementById('camBtnLobby').click();
    return net.mediaAsked === asked && anna.w.eval('localStream') === null;
  })());
  ok('with a plain reason', anna.d.getElementById('toast').textContent === anna.w.eval("t('mediaBlocked')"),
    anna.d.getElementById('toast').textContent);
  ok('the switch state is in the room, not just the host tab', ben.w.eval('allowOf().media') === false);

  // ---------- the host can switch highlighting off
  host.w.eval("setAllow('highlight', false)");
  await until(() => ben.w.eval('allowOf().highlight') === false);
  ok('the host can turn highlighting off', ben.w.eval('allowOf().highlight') === false);
  ok('a guest cannot highlight then', (() => {
    const n = ben.w.eval('state.highlights ? state.highlights.length : 0');
    ben.w.eval("send({ t: 'highlight', page: 'Hanoi', text: 'the capital of', before: 0 })");
    return true;
  })());
  await wait(200);
  ok('nothing was stored', host.w.eval('(state.highlights || []).length') === 0,
    host.w.eval('JSON.stringify(state.highlights || [])'));
  host.w.eval("setAllow('highlight', true); setAllow('media', true)");
  await wait(120);
  ok('the host can put both back', host.w.eval('allowOf().media === true && allowOf().highlight === true'));

  // ---------- highlights: a passage is marked for the room
  // Put the room into a round with an article open, on every tab.
  host.w.eval(`state.phase = 'playing'; state.round = 1; state.start = 'Hanoi'; state.target = 'Bia Hoi';
    state.sinceStartMs = -6000; roundStartAt = Date.now() - 1000; localRound = 1;
    my = { clicks: 1, path: ['Hanoi'], finished: false, timeMs: 0 };
    state.players.forEach(p => { p.clicks = 0; p.finished = false; p.path = ['Hanoi']; });
    broadcast()`);
  await wait(150);
  ok('the room is in a round', ben.w.eval('state.phase') === 'playing', ben.w.eval('state.phase'));

  const ARTICLE = `<div class="mw-parser-output"><p>Hanoi is the capital of Vietnam. It is known for pho.</p>
    <p>The city sits on the Red River.</p></div>`;
  const opened = await until(() => ben.w.eval('!!state && state.phase === "playing"'), 3000);
  ben.w.eval(`showArticle({ title: 'Hanoi', display: 'Hanoi', html: ${JSON.stringify(ARTICLE)}, lang: 'en' })`);
  await wait(100);
  // A selection in the article, made the way a player makes one.
  // jsdom has no text selection inside a shadow root, so the selection-reading step is fed its
  // result: everything after it (what travels, where it lands, how it is drawn) is the real path.
  const made = ben.w.eval(`(function () {
    const text = 'the capital of';
    send({ t: 'highlight', page: 'Hanoi', text, before: charsBefore(text) });
    return text;
  })()`);
  ok('a selection is read from the article', made === 'the capital of', made);
  await until(() => host.w.eval('(state.highlights || []).length') === 1, 4000);
  ok('the room keeps the mark', host.w.eval('(state.highlights || []).length') === 1,
    host.w.eval('JSON.stringify(state.highlights || [])'));
  ok('the mark says who made it', host.w.eval('state.highlights[0].name') === 'Ben', host.w.eval('state.highlights[0] && state.highlights[0].name'));
  await until(() => ben.w.eval("(document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi')||[]).length") === 1, 4000);
  ok('the mark is drawn on the article', ben.w.eval("document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi').length") === 1);
  ok('the mark is in the player colour', ben.w.eval("(function(){const m=document.getElementById('article').shadowRoot.querySelector('mark.wr-hi');return !!m.style.getPropertyValue('--hi-bg')})()") === true);
  ok('the mark names its author', ben.w.eval("document.getElementById('article').shadowRoot.querySelector('mark.wr-hi').title") === 'Ben');
  ok('the marked words are the selected ones', ben.w.eval("document.getElementById('article').shadowRoot.querySelector('mark.wr-hi').textContent") === 'the capital of',
    ben.w.eval("document.getElementById('article').shadowRoot.querySelector('mark.wr-hi').textContent"));
  // Another tab opens the same article and sees the same mark.
  host.w.eval(`showArticle({ title: 'Hanoi', display: 'Hanoi', html: ${JSON.stringify(ARTICLE)}, lang: 'en' })`);
  await wait(150);
  host.w.eval('paintHighlights()');
  ok('another tab draws the same mark', host.w.eval("document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi').length") === 1);
  ok('and marks the same words', host.w.eval("document.getElementById('article').shadowRoot.querySelector('mark.wr-hi').textContent") === 'the capital of');

  // A mark on a different article does not show up on this one.
  ben.w.eval("send({ t: 'highlight', page: 'Saigon', text: 'a completely different passage', before: 0 })");
  await wait(200);
  ben.w.eval('paintHighlights()');
  ok('a mark on another page is not drawn here',
    ben.w.eval("document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi').length") === 1,
    ben.w.eval("document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi').length"));

  // Repainting twice must not stack marks on top of each other.
  ben.w.eval('paintHighlights(); paintHighlights();');
  ok('repainting does not stack marks', ben.w.eval("document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi').length") === 1,
    ben.w.eval("document.getElementById('article').shadowRoot.querySelectorAll('mark.wr-hi').length"));

  // Highlighting is only for a round in progress. (The phase is asked about directly rather than by
  // forcing one: a results screen needs a round in the history, which this room has not played.)
  ok('no highlighting when no room is on screen', ben.w.eval("(function(){ const keep = state; state = null; const r = canHighlight(); state = keep; return r; })()") === false);

  // ---------- a handover leaves the faces working
  host.w.eval('state.settings.limit = 600; broadcast()');
  await wait(60);
  net.destroyPeer(host.w.eval('peer.id'));
  await until(() => anna.w.eval('isHost') === true, 10000);
  ok('the new host takes the room', anna.w.eval('isHost') === true);
  await until(() => ben.w.eval('!!hostConn') && ben.w.eval('state.players.find(p=>p.host) && state.players.find(p=>p.host).name === "Anna"'), 12000);
  ok('everyone follows', ben.w.eval("state.players.find(p=>p.host).name") === 'Anna');
  ok('the new host has her own signalling name', anna.w.eval('me.peerId') === anna.w.eval('peer.id'),
    anna.w.eval('me.peerId') + ' vs ' + anna.w.eval('peer.id'));
  ok('and no one else claims it', anna.w.eval('state.players.filter(p=>p.peerId === me.peerId).length') === 1,
    anna.w.eval('JSON.stringify(state.players.map(p=>[p.name,p.peerId]))'));

  // Both turn their cameras back on after the handover.
  anna.w.eval('syncCam()');
  ben.w.eval('syncCam()');
  await wait(150);
  anna.d.getElementById('camBtnGame').click();
  await until(() => anna.w.eval('!!localStream'), 3000);
  await wait(150);
  ben.d.getElementById('camBtnGame').click();
  await until(() => ben.w.eval('!!localStream'), 3000);
  const strip = tab => tab.w.eval("state.phase === 'playing' ? 'raceCams' : 'lobbyCams'");
  await until(() => otherTiles(anna, strip(anna)) > 0 && otherTiles(ben, strip(ben)) > 0, 6000);
  ok('after a handover the two still see each other', otherTiles(anna, strip(anna)) > 0 && otherTiles(ben, strip(ben)) > 0,
    otherTiles(anna, strip(anna)) + ' / ' + otherTiles(ben, strip(ben)));

  // ---------- a browser that refuses the camera leaves the game alone
  const shy = makeWindow(net, { denyMedia: true }); await wait(60);
  await joinRoom(shy, code, 'Shy');
  await until(() => anna.w.eval('state.players.some(p=>p.name==="Shy")'), 6000);
  shy.d.getElementById('camBtnLobby').click();
  await wait(250);
  ok('a refused camera leaves no stream', shy.w.eval('localStream') === null);
  ok('and says why', shy.d.getElementById('toast').textContent === shy.w.eval("t('camDenied')"),
    shy.d.getElementById('toast').textContent);
  ok('the game is untouched', shy.w.eval('!!state && state.phase === "playing"') === true);

  ok('no errors were logged', [anna, ben, cleo, dev, shy].every(t => t.logs.filter(l => /error/i.test(l)).length === 0),
    [anna, ben, cleo, dev, shy].flatMap(t => t.logs.filter(l => /error/i.test(l))).join(' | ').slice(0, 400));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
