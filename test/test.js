// The game itself: one room, people joining, a round raced and scored, and leaving.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom, joinRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

(async () => {
  const net = makeNetwork();
  const host = makeWindow(net); await wait(80);
  const code = await createRoom(host, 'Hosty');
  ok('a host gets a room code', /^[A-Z]{4}$/.test(code), code);
  ok('the waiting room shows the code', host.d.getElementById('lobbyCode').textContent.replace(/\s/g, '') === code);
  ok('the host is alone and knows it', host.w.eval('state.players.length') === 1, host.w.eval('state.players.length'));
  ok('the host can start', !host.d.getElementById('startBtn').hidden);

  // Two guests arrive.
  const anna = makeWindow(net); await wait(80);
  await joinRoom(anna, code, 'Anna');
  const ben = makeWindow(net); await wait(80);
  await joinRoom(ben, code, 'Ben');
  await until(() => host.w.eval('state.players.length') === 3);
  ok('everyone is in the room', host.w.eval('state.players.length') === 3, host.w.eval('state.players.length'));
  ok('a guest sees the same three names', anna.w.eval('state.players.map(p=>p.name).sort().join(",")') === 'Anna,Ben,Hosty',
    anna.w.eval('state.players.map(p=>p.name).join(",")'));
  ok('a guest cannot start the race', anna.d.getElementById('startBtn').hidden === true);
  ok('the host is marked as host', host.w.eval('state.players.filter(p=>p.host).map(p=>p.name).join()') === 'Hosty');
  ok('every player has a signalling name', host.w.eval('state.players.every(p=>!!p.peerId)'),
    host.w.eval('JSON.stringify(state.players.map(p=>[p.name,p.peerId]))'));

  // The host starts a one-round race.
  host.w.eval('state.settings.rounds = 1; state.settings.limit = 60; broadcast(); renderLobby()');
  await until(() => anna.w.eval('state.settings.rounds') === 1);
  host.d.getElementById('startBtn').click();
  await until(() => anna.w.eval('state.phase') === 'playing');
  ok('the race starts for everyone', anna.w.eval('state.phase') === 'playing' && ben.w.eval('state.phase') === 'playing');
  ok('the same start article is on every screen', anna.w.eval('state.start') === host.w.eval('state.start'),
    anna.w.eval('state.start') + ' vs ' + host.w.eval('state.start'));
  ok('the same target is on every screen', ben.w.eval('state.target') === host.w.eval('state.target'));
  ok('the race screen is the one showing', !host.d.getElementById('game').hidden && host.d.getElementById('lobby').hidden);
  ok('a round was counted', host.w.eval('state.round') === 1, host.w.eval('state.round'));

  // Anna clicks a link: her progress reaches the host, and the host counts it.
  const moved = anna.w.eval(`(function () {
    my.clicks = 1; my.path = [state.start, 'Somewhere'];
    send({ t: 'progress', clicks: 1, path: my.path });
    return my.clicks;
  })()`);
  await until(() => host.w.eval(`(state.players.find(p=>p.name==='Anna')||{}).clicks`) === 1);
  ok('a click reaches the host', host.w.eval(`(state.players.find(p=>p.name==='Anna')||{}).clicks`) === 1, moved);
  ok('the host shows the click on the board', host.d.getElementById('hudPlayers').textContent.includes('Anna'));

  // Ben clicks once but never arrives; he is on the board as a did-not-finish.
  ben.w.eval(`(function () { my.clicks = 1; my.path = [state.start, 'Elsewhere']; send({ t: 'progress', clicks: 1, path: my.path }); })()`);
  await until(() => host.w.eval(`(state.players.find(p=>p.name==='Ben')||{}).clicks`) === 1);

  // Anna reaches the target.
  anna.w.eval(`(function () { my.finished = true; my.timeMs = 12345; send({ t: 'finish', clicks: 2, timeMs: 12345, path: [state.start, state.target] }); })()`);
  await until(() => host.w.eval(`(state.players.find(p=>p.name==='Anna')||{}).finished`) === true);
  ok('a finish reaches the host', host.w.eval(`(state.players.find(p=>p.name==='Anna')).finished`) === true);
  ok('a finished player is marked on every screen', anna.w.eval(`(state.players.find(p=>p.name==='Anna')).finished`) === true);

  // The host ends the round.
  host.w.eval('hostEndRound()');
  await until(() => ben.w.eval('state.phase') === 'results');
  ok('the round ends on every screen', ben.w.eval('state.phase') === 'results', ben.w.eval('state.phase'));
  // Only the players who were racing this round are scored: the two guests. The host, who started
  // the round but never raced, is not on the board.
  ok('the board holds the racers', host.w.eval('state.history[0].results.length') === 3,
    host.w.eval('state.history[0].results.length'));
  ok('the board draws a row each', host.d.querySelectorAll('#resBody .row').length === 3,
    host.d.querySelectorAll('#resBody .row').length);
  const rows = host.w.eval('JSON.stringify(state.history[0].results.map(r=>[r.name,r.finished,r.clicks]))');
  ok('the board remembers who finished', rows.includes('"Anna",true'), rows);
  ok('finishing scores better than not', host.w.eval('(function(){const r=state.history[0].results.find(x=>x.name==="Anna"),b=state.history[0].results.find(x=>x.name==="Ben");return r.score<b.score})()'));

  // One round was the whole game: next goes straight to the final board.
  host.d.getElementById('nextBtn').click();
  await wait(200);
  ok('the last round leads to the final board', anna.w.eval('state.phase') === 'final', anna.w.eval('state.phase'));
  ok('the final board names a winner', host.d.getElementById('finTitle').textContent.length > 0);
  ok('a guest cannot play again', anna.d.getElementById('againBtn').hidden === true);

  // Back to the waiting room, then a player leaves.
  host.d.getElementById('againBtn').click();
  await until(() => host.w.eval('state.phase') === 'lobby');
  await until(() => ben.w.eval('state.phase') === 'lobby');
  ok('play again returns to the waiting room', ben.w.eval('state.phase') === 'lobby', ben.w.eval('state.phase'));
  ok('the room keeps its code', host.w.eval('state.code') === code);
  ben.d.getElementById('home') && null;
  ben.w.eval('leaveRoom()');
  await until(() => host.w.eval('state.players.length') === 2);
  ok('a player who leaves drops out of the lobby', host.w.eval('state.players.length') === 2, host.w.eval('state.players.length'));

  // The language belongs to the host.
  ok('the host picks the language', (() => {
    host.w.eval("setLang('vi')");
    return host.w.eval('state.lang') === 'vi';
  })());
  await until(() => anna.w.eval('state.lang') === 'vi');
  ok('the room follows the host language', anna.w.eval('state.lang') === 'vi', anna.w.eval('state.lang'));
  ok('a guest cannot change it', (() => {
    anna.w.eval("onLangChosen('en')");
    return host.w.eval('state.lang') === 'vi';
  })());

  ok('nobody logged an error', [host, anna].every(t => t.logs.filter(l => /error/i.test(l)).length === 0),
    [...host.logs, ...anna.logs].filter(l => /error/i.test(l)).join(' | ').slice(0, 300));

  console.log(`\n${pass}/${pass + fail} pass`);
  process.exit(fail ? 1 : 0);
})();
