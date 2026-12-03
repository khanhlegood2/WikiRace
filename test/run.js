// Run every suite and print one line per suite. `npm test` in test/ does the same.
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const suites = fs.readdirSync(dir).filter(f => /^test.*\.js$/.test(f)).sort((a, b) => (parseInt(a.replace(/\D/g, '')) || 1) - (parseInt(b.replace(/\D/g, '')) || 1));
let bad = 0;
for (const suite of suites) {
  const r = spawnSync(process.execPath, [path.join(dir, suite)], { cwd: dir, encoding: 'utf8', timeout: 300000 });
  const out = (r.stdout || '') + (r.stderr || '');
  // A suite may print more than one summary (a file with two scenarios): add them up.
  const found = [...out.matchAll(/(\d+)\/(\d+) pass/g)];
  const summary = found.length
    ? `${found.reduce((a, m) => a + +m[1], 0)}/${found.reduce((a, m) => a + +m[2], 0)} pass`
    : (r.status === 0 ? 'ok' : 'FAILED');
  const fails = out.split('\n').filter(l => l.startsWith('FAIL'));
  console.log(`${suite.padEnd(11)} ${summary}`);
  for (const f of fails) console.log('   ' + f);
  if (r.status !== 0) bad++;
}
process.exit(bad ? 1 : 0);
