// The waiting room and the small rules around it: names, codes, language, invites.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom, joinRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

(async () => {
  const net = makeNetwork();

  // --- a name is required, and a code is four letters
  const lone = makeWindow(net); await wait(80);
  // The page's own `required` keeps an empty name from reaching the app at all; what matters is
  // that enter() refuses on its own too, in case a browser lets the press through.
  lone.w.eval("enter('create')");
  await wait(50);
  ok('a room needs a name first', lone.w.eval('!state') && lone.d.getElementById('homeErr').textContent.length > 0,
    lone.d.getElementById('homeErr').textContent + ' state=' + lone.w.eval('!!state'));
  ok('nothing was opened without a name', net.peers.size === 0, net.peers.size);

  lone.d.getElementById('name').value = 'Solo';
  lone.d.getElementById('code').value = 'ZZ';
  lone.d.getElementById('joinBtn').click();
  ok('a bad code is refused', /4/.test(lone.d.getElementById('homeErr').textContent) || lone.d.getElementById('homeErr').textContent.length > 0,
    lone.d.getElementById('homeErr').textContent);

  // --- creating
  lone.d.getElementById('name').value = 'Solo';
  lone.d.getElementById('code').value = '';
  const code = await createRoom(lone, 'Solo');
  ok('a room code is four letters', /^[A-Z]{4}$/.test(code), code);
  ok('the waiting room is showing', !lone.d.getElementById('lobby').hidden);
  ok('the code is on screen', lone.d.getElementById('lobbyCode').textContent.replace(/\s/g, '') === code);
  ok('the code is in the address for an invite', lone.w.eval('QR.linkFor(state.code, state.lang)').includes('room=' + code));
  ok('the name is remembered for next time', lone.w.eval("store.get('localStorage','wr-name')") === 'Solo');

  // --- a second tab joins
  const guest = makeWindow(net); await wait(80);
  await joinRoom(guest, code, 'Guest');
  await until(() => lone.w.eval('state.players.length') === 2);
  ok('the host sees the newcomer', lone.w.eval('state.players.length') === 2);
  ok('the newcomer sees both', guest.w.eval('state.players.length') === 2);
  ok('the newcomer is not the host', guest.w.eval('isHost') === false);
  ok('the newcomer sees the same code', guest.w.eval('state.code') === code);
  ok('two players are listed with cursors', lone.d.querySelectorAll('#lobbyPeople .tag').length === 2,
    lone.d.querySelectorAll('#lobbyPeople .tag').length);
  await until(() => lone.d.getElementById('lobbyPeople').textContent.includes(lone.w.eval("t('host')")));
  ok('the host tag is shown', lone.d.getElementById('lobbyPeople').textContent.includes(lone.w.eval("t('host')")),
    lone.d.getElementById('lobbyPeople').textContent);

  // --- the same name twice is told apart
  const twin = makeWindow(net); await wait(80);
  await joinRoom(twin, code, 'Guest');
  await until(() => lone.w.eval('state.players.length') === 3);
  const names = lone.w.eval('JSON.stringify(state.players.map(p=>p.name).sort())');
  ok('a repeated name is made distinct', names.includes('Guest 2'), names);

  // --- a bad code finds nothing
  const lost = makeWindow(net); await wait(80);
  lost.d.getElementById('name').value = 'Lost';
  lost.d.getElementById('code').value = 'QQQQ';
  lost.d.getElementById('joinBtn').click();
  await until(() => lost.d.getElementById('homeErr').textContent.length > 0, 12000);
  ok('a code nobody holds says so', lost.d.getElementById('homeErr').textContent.length > 0,
    lost.d.getElementById('homeErr').textContent);
  ok('a failed join returns home', !lost.d.getElementById('home').hidden);

  // --- language: the host picks, the room follows, guests cannot
  ok('the language switch is live for the host', lone.w.eval('canSetLang()') === true);
  lone.w.eval("setLang('vi')");
  await until(() => guest.w.eval('state.lang') === 'vi');
  ok('the room follows the host', guest.w.eval('state.lang') === 'vi');
  ok('the guest screen is in Vietnamese', guest.d.body.getAttribute('lang') === 'vi' || guest.w.eval("lang") === 'vi');
  ok('every word has a Vietnamese version', guest.w.eval("Object.keys(STRINGS.vi).length") === guest.w.eval("Object.keys(STRINGS.en).length"),
    guest.w.eval("Object.keys(STRINGS.vi).length") + ' vs ' + guest.w.eval("Object.keys(STRINGS.en).length"));
  ok('a guest may not take the language', (() => {
    guest.w.eval("onLangChosen('en')");
    return lone.w.eval('state.lang') === 'vi';
  })());
  lone.w.eval("setLang('en')");
  await until(() => guest.w.eval('state.lang') === 'en');
  ok('the host can put it back', guest.w.eval('state.lang') === 'en');

  // --- the waiting room's settings are the host's alone
  ok('a guest cannot change the round count', (() => {
    const before = lone.w.eval('state.settings.rounds');
    guest.d.getElementById('setRounds').value = '7';
    guest.d.getElementById('setRounds').dispatchEvent(new guest.w.Event('change'));
    return lone.w.eval('state.settings.rounds') === before;
  })());
  ok('the host can', (() => {
    lone.d.getElementById('setRounds').value = '5';
    lone.d.getElementById('setRounds').dispatchEvent(new lone.w.Event('change'));
    return lone.w.eval('state.settings.rounds') === 5;
  })());
  await until(() => guest.w.eval('state.settings.rounds') === 5);
  ok('and the room sees the new number', guest.w.eval('state.settings.rounds') === 5);
  ok('the round count is remembered for next time', lone.w.eval("JSON.parse(store.get('localStorage','wr-settings')).rounds") === 5);

  // --- invites: the link and the QR always agree
  ok('the invite link carries the room', lone.w.eval('QR.linkFor(state.code, state.lang)').includes('room=' + code));
  lone.d.getElementById('lobbyQrBtn').click();
  ok('the QR dialog opens', lone.d.getElementById('qrDialog').open === true);
  lone.w.eval("document.getElementById('qrDialog').close()");

  // --- leaving and coming back
  // The first Guest leaves; the twin called "Guest 2" stays, so exactly one Guest-named row goes.
  guest.w.eval('leaveRoom()');
  await until(() => lone.w.eval('state.players.length') === 2);
  ok('a player who leaves is dropped', lone.w.eval('state.players.length') === 2,
    lone.w.eval('JSON.stringify(state.players.map(p=>p.name))'));
  ok('the one who stayed keeps the room', lone.w.eval('state.players.some(p=>p.name==="Guest 2")') === true);

  ok('no errors were logged', [lone, guest, twin, lost].every(t => t.logs.filter(l => /error/i.test(l)).length === 0),
    [...lone.logs, ...guest.logs, ...twin.logs, ...lost.logs].filter(l => /error/i.test(l)).join(' | ').slice(0, 400));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
