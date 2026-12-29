// gh 를 부르는 것만 가로챈다. git 과 codex 는 실제 프로세스로 돈다
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const real = cp.spawnSync;
cp.spawnSync = (cmd, args, opts) => {
  if (!/^gh(\.exe)?$/i.test(path.basename(cmd))) return real(cmd, args, opts);
  const f = process.env.FAKE_GH;
  const s = JSON.parse(fs.readFileSync(f, 'utf8'));
  s.calls.push(args.join(' '));
  let status = 0, stdout = '', stderr = '';
  const k = args.slice(0, 2).join(' ');
  if (k === 'repo view') stdout = 'main';
  else if (args[0] === 'api') stdout = (s.names ?? []).join('\n');
  else if (k === 'pr view' && s.later && s.calls.some((c) => c.startsWith('pr checks'))) stdout = JSON.stringify({ headRefOid: s.head, baseRefName: 'main', state: 'OPEN', url: 'x', ...s.later });
  else if (k === 'pr view') stdout = JSON.stringify({ headRefOid: s.head, baseRefName: s.base ?? 'main', state: s.state ?? 'OPEN', url: 'https://example.invalid/pr/7' });
  else if (k === 'pr create') { s.body = fs.readFileSync(args[args.indexOf('--body-file') + 1], 'utf8'); stdout = 'https://example.invalid/pr/7'; }
  else if (k === 'pr diff') stdout = s.files.join('\n');
  else if (k === 'pr checks') {
    const now = s.rounds.length > 1 ? s.rounds.shift() : s.rounds[0];
    if (now === null) { status = 1; stderr = "no checks reported on the 'x' branch"; }
    else if (typeof now === 'string') { status = 4; stderr = now; }
    else { stdout = JSON.stringify(Object.entries(now).map(([name, bucket]) => ({ name, bucket }))); status = Object.values(now).includes('pending') ? 8 : 0; }
  }
  fs.writeFileSync(f, JSON.stringify(s));
  return { status, stdout, stderr };
};
syncBuiltinESMExports();
