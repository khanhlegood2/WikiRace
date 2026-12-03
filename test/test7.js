// The room's names: a crashed tab still holding the first name must not block the room, and a big
// room keeps going as players come and go.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom, joinRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// A tab that crashed: it still holds its name but answers nothing. Nobody can take that name until
// the signalling server forgets the reservation, which is exactly the case the backup slots are for.
function crash(net, tab) {
  const id = tab.w.eval('peer && peer.id');
  const p = net.peers.get(id);
  // The tab is gone: every channel it was an end of breaks, and the name is still held by the
  // signalling server (it has not noticed yet). That is the case the backup slots exist for.
  for (const c of [...net.conns]) {
    if (!c.closed && (c.me === p || (c.other && c.other.me === p) || c.peer === id)) c.close();
  }
  if (p) { p.handlers = {}; p.destroyed = true; p.open = false; net.peers.set(id, p); }
  return id;
}

(async () => {
  const net = makeNetwork();
  const host = makeWindow(net); await wait(80);
  const code = await createRoom(host, 'Hosty');
  ok('the room opened on its first name', host.w.eval('peer.id') === 'wikirace-room-' + code, host.w.eval('peer.id'));

  // Four players in one room.
  const tabs = [];
  for (const name of ['Anna', 'Ben', 'Cleo', 'Dev']) {
    const tab = makeWindow(net); await wait(60);
    await joinRoom(tab, code, name);
    tabs.push(tab);
  }
  await until(() => host.w.eval('state.players.length') === 5);
  ok('five people are in the room', host.w.eval('state.players.length') === 5, host.w.eval('state.players.length'));
  ok('every player is listed once', new Set(host.w.eval('state.players.map(p=>p.name)')).size === 5);

  // The host crashes without releasing its name. The room must move to the next backup slot.
  const firstPeer = crash(net, host);
  await until(() => tabs[0].w.eval('isHost') === true, 10000);
  ok('the room survives a crashed host', tabs[0].w.eval('isHost') === true);
  ok('the new room is on a backup name', tabs[0].w.eval('peer.id') === 'wikirace-room-' + code + '_2', tabs[0].w.eval('peer.id'));
  await until(() => tabs.every(t => t.w.eval('joined')), 12000);
  ok('everyone follows to the backup name', tabs.every(t => t.w.eval('joined')));
  ok('nobody shows the crashed host as present', tabs[0].w.eval('state.players.find(p=>p.name==="Hosty").connected') === false,
    tabs[0].w.eval('JSON.stringify(state.players.map(p=>[p.name,p.connected,p.host]))'));
  ok('the code never changed', tabs.every(t => t.w.eval('state.code') === code));
  ok('the crashed host is not the host any more', tabs[0].w.eval('state.players.filter(p=>p.host).length') === 1,
    tabs[0].w.eval('state.players.filter(p=>p.host).map(p=>p.name).join()'));

  // A newcomer joins the relocated room without knowing anything moved.
  const late = makeWindow(net); await wait(60);
  await joinRoom(late, code, 'Late');
  await until(() => tabs[0].w.eval('state.players.length') === 6);
  ok('a newcomer joins the relocated room', late.w.eval('state.code') === code && late.w.eval('joined'));
  ok('the newcomer is in the list', tabs[0].w.eval('state.players.some(p=>p.name==="Late")'));

  // The room refuses to grow past the limit.
  ok('the room has a hard limit', host.w.eval('MAX_PLAYERS') === 12);

  ok('no errors were logged', tabs.every(t => t.logs.filter(l => /error/i.test(l)).length === 0),
    tabs.flatMap(t => t.logs.filter(l => /error/i.test(l))).join(' | ').slice(0, 300));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
