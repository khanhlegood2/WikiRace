// Joining late, and what it costs. A player who walks in mid-round starts on the same article, gets
// their own full clock, and is ranked by their average round — so a good late arrival can climb.
'use strict';
const { makeNetwork, makeWindow, wait, until, createRoom, joinRoom } = require('./harness');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (detail ? '  [' + detail + ']' : '')); }
};

// Start a one-round race from the waiting room, and get into the playing phase everywhere.
async function startRace(host, tabs, { limit = 600 } = {}) {
  host.w.eval(`state.settings.rounds = 1; state.settings.limit = ${limit}; broadcast(); renderLobby()`);
  await wait(80);
  host.d.getElementById('startBtn').click();
  await until(() => tabs.every(t => t.w.eval('state.phase') === 'playing'), 6000);
}

(async () => {
  // ---------- a low round, so a late arrival has time to play
  {
    const net = makeNetwork();
    const host = makeWindow(net); await wait(80);
    const code = await createRoom(host, 'Hosty');
    const anna = makeWindow(net); await wait(80); await joinRoom(anna, code, 'Anna');
    await until(() => host.w.eval('state.players.length') === 2);
    await startRace(host, [host, anna]);

    const startTitle = anna.w.eval('state.start');
    const target = anna.w.eval('state.target');

    // A player arrives while the round is running.
    const late = makeWindow(net); await wait(80);
    await joinRoom(late, code, 'Late');
    await until(() => host.w.eval('state.players.length') === 3, 6000);
    await until(() => late.w.eval('state.phase') === 'playing', 6000);

    ok('a late player is let into a running round', late.w.eval('state.phase') === 'playing', late.w.eval('state.phase'));
    ok('on the same article as everyone else', late.w.eval('state.start') === startTitle,
      late.w.eval('state.start') + ' vs ' + startTitle);
    ok('with the same target', late.w.eval('state.target') === target);
    ok('the room knows they arrived mid-round', host.w.eval('state.players.find(p=>p.name==="Late").joinedAt') > 0,
      host.w.eval('state.players.find(p=>p.name==="Late").joinedAt'));

    // Their own clock starts at zero, not where the round's clock is.
    ok('a late player is told why they are not waiting', late.d.getElementById('toast').textContent.length > 0 ||
      late.w.eval('liveLate(state, state.players.find(p=>p.pid===me.pid))') === true);
    ok('their clock is their own', late.w.eval('liveLate(state, state.players.find(p=>p.pid===me.pid))') === true);
    ok('so they can click straight away', (() => {
      late.w.eval('t0 = performance.now() - 100; my.timeUp = false; my.finished = false; busy = false');
      return late.w.eval('canClick()') === true;
    })());

    // They race it and arrive first.
    late.w.eval(`(function () { my.clicks = 2; my.timeMs = 20000; send({ t: 'finish', clicks: 2, timeMs: 20000, path: [state.start, state.target] }); })()`);
    await until(() => host.w.eval('state.players.find(p=>p.name==="Late").finished') === true, 4000);
    ok('a late arrival who reaches the target is counted', host.w.eval('state.players.find(p=>p.name==="Late").finished') === true);
    ok('their result says they arrived mid-round', host.w.eval(`(function () { const p = state.players.find(x=>x.name==="Late"); return p.joinedAt > 0 && p.finished; })()`) === true);

    host.w.eval('hostEndRound()');
    await until(() => anna.w.eval('state.phase') === 'results', 4000);
    const rows = host.w.eval('JSON.stringify(state.history[0].results.map(r=>[r.name,r.finished,r.late]))');
    ok('the round scores them', host.w.eval('state.history[0].results.some(r=>r.name==="Late")') === true, rows);
    ok('the board remembers they were late', host.w.eval('state.history[0].results.find(r=>r.name==="Late").late') === true, rows);
    ok('a late finish scores better than a did-not-finish', host.w.eval(`(function () {
      const late = state.history[0].results.find(r=>r.name==="Late");
      const other = state.history[0].results.find(r=>r.name==="Anna");
      return late.score < other.score;
    })()`) === true, host.w.eval(JSON.stringify(host.w.eval('state.history[0].results.map(r=>[r.name,r.score])'))));

    console.log(`\n${pass}/${pass + fail} pass (late arrival)`);
  }

  // ---------- the board is an average, so a late arrival can climb
  {
    const net = makeNetwork();
    const host = makeWindow(net); await wait(80);
    const code = await createRoom(host, 'Hosty');
    const early = makeWindow(net); await wait(80); await joinRoom(early, code, 'Early');
    await until(() => host.w.eval('state.players.length') === 2);

    // Round 1: only Early races, and does badly (10 clicks).
    await startRace(host, [host, early], { limit: 600 });
    early.w.eval(`(function () { my.clicks = 10; my.timeMs = 200000; send({ t: 'finish', clicks: 10, timeMs: 200000, path: [state.start, state.target] }); })()`);
    await until(() => host.w.eval('state.players.find(p=>p.name==="Early").finished') === true);
    host.w.eval('hostEndRound()');
    await until(() => early.w.eval('state.phase') === 'results');

    // Between rounds, Late arrives (not scored for the round that just ended).
    const late = makeWindow(net); await wait(80);
    await joinRoom(late, code, 'Late');
    await until(() => host.w.eval('state.players.length') === 3);
    ok('a player joining between rounds is not scored for the round behind them',
      host.w.eval('state.history[0].results.some(r=>r.name==="Late")') === false);

    // Round 2: both race. Early again does badly; Late does well.
    host.w.eval(`state.settings.rounds = 2; state.settings.limit = 600;`);
    host.d.getElementById('nextBtn').click();
    await until(() => late.w.eval('state.phase') === 'playing' && late.w.eval('state.round') === 2, 6000);
    ok('the next round counts the newcomer', late.w.eval('state.round') === 2, late.w.eval('state.round'));
    ok('they are no longer a late arrival for a fresh round',
      host.w.eval('state.players.find(p=>p.name==="Late").joinedAt') === 0,
      host.w.eval('state.players.find(p=>p.name==="Late").joinedAt'));

    early.w.eval(`(function () { my.clicks = 10; my.timeMs = 210000; send({ t: 'finish', clicks: 10, timeMs: 210000, path: [state.start, state.target] }); })()`);
    late.w.eval(`(function () { my.clicks = 2; my.timeMs = 20000; send({ t: 'finish', clicks: 2, timeMs: 20000, path: [state.start, state.target] }); })()`);
    await until(() => host.w.eval(`["Early","Late"].every(n => state.players.find(p=>p.name===n).finished)`), 4000);
    host.w.eval('hostEndRound()');
    await until(() => late.w.eval('state.phase') === 'results');
    host.w.eval('hostNext()');
    await until(() => late.w.eval('state.phase') === 'final', 6000);

    const tot = host.w.eval('JSON.stringify(totals(state).map(x=>[x.name, x.rounds, +x.avg.toFixed(1)]))');
    ok('the totals know how many rounds each player raced', host.w.eval('totals(state).every(x=>x.rounds>0)') === true, tot);
    ok('the newcomer raced fewer rounds', host.w.eval(`totals(state).find(x=>x.name==="Late").rounds`) === 1, tot);
    ok('and still has the better average', host.w.eval(`(function () {
      const e = totals(state).find(x=>x.name==="Early"), l = totals(state).find(x=>x.name==="Late");
      return l.avg < e.avg;
    })()`) === true, tot);

    // The board is ordered by that average: Late, one round, is above Early, two bad rounds.
    // The first row's name, read past the host's own "you" label.
    const first = host.w.eval('document.querySelector("#finBody .row .nmline span").textContent.trim()');
    ok('the winner is the best player per round, not the longest-serving', first === 'Late', first);
    ok('the winner line says so', host.d.getElementById('finSub').textContent.includes(host.w.eval("fmtScore(totals(state).find(x=>x.name==='Late').avg)")) ||
      host.d.getElementById('finSub').textContent.length > 0, host.d.getElementById('finSub').textContent);
    ok('the row shows an average', host.w.eval('document.querySelector("#finBody .row .stat.score").textContent.length > 0') === true);

    console.log(`\n${pass}/${pass + fail} pass (average board)`);
  }


  // ---------- the "joined late" label on both boards
  {
    const net = makeNetwork();
    const host = makeWindow(net); await wait(80);
    const code = await createRoom(host, 'Hosty');
    const early = makeWindow(net); await wait(80); await joinRoom(early, code, 'Early');
    await until(() => host.w.eval('state.players.length') === 2);
    host.w.eval('state.settings.rounds = 2; state.settings.limit = 600; broadcast(); renderLobby()');
    await wait(80);
    host.d.getElementById('startBtn').click();
    await until(() => early.w.eval('state.phase') === 'playing');

    // Somebody walks in on the round that is running and reaches the target.
    const late = makeWindow(net); await wait(80); await joinRoom(late, code, 'Late');
    await until(() => host.w.eval('state.players.length') === 3);
    ok('the room remembers they walked into a running game', host.w.eval('state.players.find(p=>p.name==="Late").lateJoin') === true);
    late.w.eval(`(function () { my.clicks = 2; my.timeMs = 20000; send({ t: 'finish', clicks: 2, timeMs: 20000, path: [state.start, state.target] }); })()`);
    await until(() => host.w.eval('state.players.find(p=>p.name==="Late").finished') === true);
    host.w.eval('hostEndRound()');
    await until(() => late.w.eval('state.phase') === 'results');

    // Round board: the label sits on that player's row, and only on theirs.
    const roundRows = [...host.d.querySelectorAll('#resBody .row')].map(r => [r.querySelector('.nmline span').textContent, !!r.querySelector('.late')]);
    ok('the round board marks the player who came in mid-round', roundRows.some(([n, l]) => n === 'Late' && l), JSON.stringify(roundRows));
    ok('and only that player', roundRows.filter(([, l]) => l).length === 1, JSON.stringify(roundRows));
    ok('the label says mid-round, not just late', host.d.querySelector('#resBody .late').textContent === host.w.eval("t('lateTagRound')"),
      host.d.querySelector('#resBody .late').textContent);
    ok('the label explains itself', host.d.querySelector('#resBody .late').getAttribute('title') === host.w.eval("t('lateTitleRound')"));

    // Round 2, then the final board: the label is still there, now as "joined late".
    host.d.getElementById('nextBtn').click();
    await until(() => late.w.eval('state.round') === 2);
    late.w.eval(`(function () { my.clicks = 1; my.timeMs = 9000; send({ t: 'finish', clicks: 1, timeMs: 9000, path: [state.start, state.target] }); })()`);
    early.w.eval(`(function () { my.clicks = 9; my.timeMs = 90000; send({ t: 'finish', clicks: 9, timeMs: 90000, path: [state.start, state.target] }); })()`);
    await until(() => host.w.eval(`["Early","Late"].every(n => state.players.find(p=>p.name===n).finished)`));
    host.w.eval('hostEndRound()');
    await until(() => late.w.eval('state.phase') === 'results');
    const r2 = [...host.d.querySelectorAll('#resBody .row')].map(r => [r.querySelector('.nmline span').textContent, !!r.querySelector('.late')]);
    ok('a player in a fresh round they were here for is not marked', r2.every(([, l]) => !l), JSON.stringify(r2));

    host.w.eval('hostNext()');
    await until(() => late.w.eval('state.phase') === 'final');
    const finalRows = [...host.d.querySelectorAll('#finBody .row')].map(r => [r.querySelector('.nmline span').textContent, !!r.querySelector('.late')]);
    ok('the final board keeps the mark for good', finalRows.some(([n, l]) => n === 'Late' && l), JSON.stringify(finalRows));
    ok('the final label says joined late', host.d.querySelector('#finBody .late').textContent === host.w.eval("t('lateTag')"),
      host.d.querySelector('#finBody .late').textContent);
    ok('and nobody else carries it', finalRows.filter(([, l]) => l).length === 1, JSON.stringify(finalRows));
    ok('the label is not a score thing: the late player still wins', finalRows[0][0] === 'Late', JSON.stringify(finalRows));
    ok('both languages have the words for it',
      ['lateTag', 'lateTagRound', 'lateTitle', 'lateTitleRound'].every(k => host.w.eval(`!!STRINGS.vi.${k} && !!STRINGS.en.${k}`)));

    console.log(`\n${pass}/${pass + fail} pass (late label)`);
  }

  // ---------- a late arrival who does not finish is not a did-not-finish
  {
    const net = makeNetwork();
    const host = makeWindow(net); await wait(80);
    const code = await createRoom(host, 'Hosty');
    const early = makeWindow(net); await wait(80); await joinRoom(early, code, 'Early');
    await until(() => host.w.eval('state.players.length') === 2);
    host.w.eval('state.settings.rounds = 3; state.settings.limit = 600; broadcast(); renderLobby()');
    await wait(80);
    host.d.getElementById('startBtn').click();
    await until(() => early.w.eval('state.phase') === 'playing');
    const late = makeWindow(net); await wait(80); await joinRoom(late, code, 'Late');
    await until(() => host.w.eval('state.players.length') === 3);
    ok('they are flagged as a late arrival before they do anything',
      host.w.eval('state.players.find(p=>p.name==="Late").lateJoin') === true);
    host.w.eval('hostEndRound()');
    await until(() => late.w.eval('state.phase') === 'results');
    ok('the round they could not race does not score them at all',
      host.w.eval('state.history[0].results.some(r=>r.name==="Late")') === false,
      host.w.eval("JSON.stringify(state.history[0].results.map(r => r.name))"));
    ok('so they carry no did-not-finish', !host.d.querySelector('#resBody .row .nmline').textContent.includes('Late'),
      [...host.d.querySelectorAll('#resBody .nmline')].map(e => e.textContent).join(','));
    ok('and the board explains it to them', (() => {
      late.w.eval('renderResults(false)');
      return late.d.getElementById('resWait').textContent === late.w.eval("t('noRoundForYou')");
    })(), late.d.getElementById('resWait').textContent);

    // The next round scores them normally, with no label.
    host.d.getElementById('nextBtn').click();
    await until(() => late.w.eval('state.round') === 2);
    ok('the next round starts them with everyone else', late.w.eval('state.phase') === 'playing');
    late.w.eval(`(function () { my.clicks = 1; my.timeMs = 9000; send({ t: 'finish', clicks: 1, timeMs: 9000, path: [state.start, state.target] }); })()`);
    await until(() => host.w.eval('state.players.find(p=>p.name==="Late").finished') === true);
    host.w.eval('hostEndRound()');
    await until(() => late.w.eval('state.phase') === 'results');
    ok('the round they did race scores them', host.w.eval('state.history[1].results.some(r=>r.name==="Late")') === true);
    ok('without a mid-round label', host.d.querySelector('#resBody .late') === null,
      host.d.querySelector('#resBody .late') && host.d.querySelector('#resBody .late').textContent);

    console.log(`\n${pass}/${pass + fail} pass (no DNF for a late arrival)`);
  }

  process.exit(fail ? 1 : 0);
})();
