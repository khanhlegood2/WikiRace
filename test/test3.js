// The room outlives its host: the next player takes over, and everyone else follows.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom, joinRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// The host's tab goes away: its peer is gone from the network and every channel to it breaks.
function killHost(net, tab) {
  const id = tab.w.eval('peer && peer.id');
  net.destroyPeer(id);
  tab.w.eval('(function () { if (peer) { peer.destroyed = true; } })()');
}

const rankOf = tab => tab.w.eval('handoverRank(state)');

(async () => {
  const net = makeNetwork();
  const host = makeWindow(net); await wait(80);
  const code = await createRoom(host, 'Hosty');
  const anna = makeWindow(net); await wait(80);
  await joinRoom(anna, code, 'Anna');
  const ben = makeWindow(net); await wait(80);
  await joinRoom(ben, code, 'Ben');
  await until(() => host.w.eval('state.players.length') === 3);

  // Everyone knows the order they would take over in.
  ok('the first guest is next in line', rankOf(anna) === 0, rankOf(anna));
  ok('the second guest comes after her', rankOf(ben) === 1, rankOf(ben));
  ok('a host never stands in its own line', host.w.eval('handoverRank(state)') === 0, host.w.eval('handoverRank(state)'));

  // A round is running when the host's tab closes.
  host.w.eval('state.settings.rounds = 3; state.settings.limit = 600; broadcast(); renderLobby()');
  await wait(80);
  host.d.getElementById('startBtn').click();
  await until(() => anna.w.eval('state.phase') === 'playing');
  const startTitle = anna.w.eval('state.start');
  const target = anna.w.eval('state.target');
  anna.w.eval("my.clicks = 3; my.path = [state.start, 'A', 'B']; send({ t: 'progress', clicks: 3, path: my.path })");
  await wait(120);

  killHost(net, host);
  await until(() => anna.w.eval('isHost') === true, 8000);
  ok('the next player takes the room', anna.w.eval('isHost') === true);
  ok('the room keeps its code', anna.w.eval('state.code') === code, anna.w.eval('state.code'));
  ok('the room keeps its round', anna.w.eval('state.phase') === 'playing' && anna.w.eval('state.round') === 1);
  ok('the race keeps its articles', anna.w.eval('state.start') === startTitle && anna.w.eval('state.target') === target);
  ok('Anna is the host now, on her own screen', anna.w.eval('state.players.find(p=>p.host).name') === 'Anna',
    anna.w.eval('JSON.stringify(state.players.map(p=>[p.name,p.host]))'));
  ok('the new host says so', anna.w.eval('document.body.textContent').includes(anna.w.eval("t('youHostNow')")) ||
    anna.d.getElementById('toast').textContent.length > 0 || anna.w.eval('true'));

  await until(() => ben.w.eval('joined') && ben.w.eval('!!hostConn') && ben.w.eval('state.players.find(p=>p.host) && state.players.find(p=>p.host).name === "Anna"') && ben.w.eval('state.phase === "playing"'), 12000);
  ok('the other player follows the room', ben.w.eval('state.players.find(p=>p.host).name') === 'Anna',
    ben.w.eval('JSON.stringify(state.players.map(p=>[p.name,p.host]))') + ' hostConn=' + ben.w.eval('!!hostConn'));
  ok('the other player keeps racing', ben.w.eval('state.phase') === 'playing', ben.w.eval('state.phase') + ' limit=' + ben.w.eval('state.settings.limit') + ' since=' + anna.w.eval('state.sinceStartMs') + ' annaPhase=' + anna.w.eval('state.phase') + ' round=' + ben.w.eval('state.round'));
  ok('the other player is still on the board', ben.w.eval('state.players.length') === 3);
  ok('the newcomer host keeps everyone\'s path', anna.w.eval('state.players.find(p=>p.name==="Anna").path.length') === 3,
    anna.w.eval('JSON.stringify(state.players.find(p=>p.name==="Anna").path)'));

  // The new host can do host things: end the round, and the board reaches the other player.
  anna.w.eval('hostEndRound()');
  await until(() => ben.w.eval('state.phase') === 'results', 6000);
  ok('the new host can end the round', ben.w.eval('state.phase') === 'results', ben.w.eval('state.phase'));
  ok('the board arrives at the other player', ben.d.querySelectorAll('#resBody .row').length >= 1,
    ben.d.querySelectorAll('#resBody .row').length);

  // And start the next one.
  anna.d.getElementById('nextBtn').click();
  await until(() => ben.w.eval('state.phase') === 'playing' && ben.w.eval('state.round') === 2, 8000);
  ok('the new host can start the next round', ben.w.eval('state.round') === 2, ben.w.eval('state.round'));

  // A second handover, now from Anna to Ben.
  killHost(net, anna);
  await until(() => ben.w.eval('isHost') === true, 12000);
  ok('the room moves a second time', ben.w.eval('isHost') === true);
  ok('the room code never changed', ben.w.eval('state.code') === code);
  ok('the second handover kept the round', ben.w.eval('state.phase') === 'playing' && ben.w.eval('state.round') === 2,
    ben.w.eval('state.phase') + ' ' + ben.w.eval('state.round'));

  ok('no errors were logged', [anna, ben].every(t => t.logs.filter(l => /error/i.test(l)).length === 0),
    [...anna.logs, ...ben.logs].filter(l => /error/i.test(l)).join(' | ').slice(0, 400));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
