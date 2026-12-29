import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '../plugins/devcycle/scripts/devcycle.mjs');
const FAKE = pathToFileURL(path.join(HERE, 'fake-gh.mjs')).href;

/** 한글과 공백이 든 폴더의 실제 git 저장소 + 가짜 codex */
function project(t, cfg = {}) {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'devcycle-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
  const dir = path.join(tmp, '내 프로젝트 1');
  const bin = path.join(tmp, '도구 모음');
  fs.mkdirSync(dir); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'codex.js'), `
    const fs = require('fs'), a = process.argv.slice(2);
    if (a[0] === '--version') { console.log('codex-cli 0.180.0'); process.exit(0); }
    if (a[0] === 'login') process.exit(0);
    if (a[0] === 'features') { console.log(process.env.FEATURES ?? 'shell_tool  stable  true\\nunified_exec  stable  true\\napps  stable  true\\nview_image  stable  false'); process.exit(0); }
    const input = fs.readFileSync(0, 'utf8');
    fs.appendFileSync(process.env.SEEN, JSON.stringify({ a, input, cwd: process.cwd() }) + '\\n');
    const opt = (k) => a[a.indexOf(k) + 1];
    console.error('OpenAI Codex v0.180.0\\nworkdir: x\\nmodel: ' + (a.includes('--model') ? opt('--model') : 'gpt-기본') + '\\nreasoning effort: ' + opt('--effort') + '\\n--------');
    console.error('진행 중인 내용');
    if (process.env.REPLY === 'FAIL') { console.error('ERROR: model is not supported'); process.exit(1); }
    if (process.env.REPLY) fs.writeFileSync(a[a.indexOf('-o') + 1], process.env.REPLY);
  `);
  fs.writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, 'codex.js')}" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'codex.cmd'), `@"${process.execPath}" "%~dp0codex.js" %*\r\n`);
  fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'gh.exe' : 'gh'), '', { mode: 0o755 });
  const env = { ...process.env, CODEX_HOME: path.join(tmp, 'codex-home'), SEEN: path.join(tmp, 'seen'), FAKE_GH: path.join(tmp, 'gh.json'), DEVCYCLE_WAIT_SECONDS: '1', DEVCYCLE_POLL_SECONDS: '0.05' };
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path');
  env[key] = bin + path.delimiter + env[key];
  const git = (...a) => { const r = spawnSync('git', a, { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 't'); git('config', 'user.email', 't@example.invalid'); git('config', 'core.autocrlf', 'false');
  put('AGENTS.md', '검토 규칙'); put('a.txt', '처음\n');
  if (cfg) put('.devcycle.json', JSON.stringify({ base: 'main', checks: ['build', 'e2e'], merge: true, stopPaths: ['.github/', 'migration/', 'AGENTS.md'], ...cfg }));
  put('.work/plan.md', '# 계획'); put('.work/.gitignore', '*\n');
  git('add', '-A'); git('commit', '-qm', 'init'); git('switch', '-qc', 'work');
  const gh = (s) => fs.writeFileSync(env.FAKE_GH, JSON.stringify({ calls: [], files: ['a.txt'], head: git('rev-parse', 'HEAD'), rounds: [{ build: 'pass', e2e: 'pass' }], ...s }));
  gh({});
  const run = (args, extra = {}, input) => spawnSync(process.execPath, ['--import', FAKE, SCRIPT, ...args], { cwd: dir, encoding: 'utf8', input, env: { ...env, ...extra } });
  const hook = (event, command, id = 'toolu_1') => run(['hook'], {}, JSON.stringify({ hook_event_name: event, tool_use_id: id, cwd: dir, tool_name: 'Bash', tool_input: { command } }));
  return {
    dir, tmp, bin, run, hook,
    /** 바꾸고, 검토받고, 커밋하고, 확인을 거쳐 올린다 */
    ready: ({ review = true, push = 'git push -u origin work' } = {}) => {
      put('a.txt', '고침\n'); put('새 파일.txt', '새로\n');
      if (review) { assert.equal(run(['review', 'design', 'a.txt'], { REPLY: '지적: 0건' }).status, 0); assert.equal(run(['review', 'code'], { REPLY: '지적: 0건' }).status, 0); }
      git('add', '-A'); git('commit', '-qm', 'x');
      if (push) { hook('PreToolUse', push); hook('PostToolUse', push); }
      gh({});
    },
    runs: () => fs.readFileSync(path.join(dir, '.work/runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)),
    stages: () => fs.readFileSync(path.join(dir, '.work/progress.log'), 'utf8').split('\n').filter((l) => /^\[\d\d:\d\d\]/.test(l)).map((l) => l.slice(8)),
    body: () => JSON.parse(fs.readFileSync(env.FAKE_GH, 'utf8')).body, git, put, gh,
    calls: () => JSON.parse(fs.readFileSync(env.FAKE_GH, 'utf8')).calls,
    merged: () => JSON.parse(fs.readFileSync(env.FAKE_GH, 'utf8')).calls.filter((c) => c.startsWith('pr merge')),
    seen: () => (fs.existsSync(env.SEEN) ? fs.readFileSync(env.SEEN, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []),
    get: (f) => fs.readFileSync(path.join(dir, f), 'utf8'),
  };
}

test('설정 파일 없이도 검토하고, CI 통과 뒤 합치지 않고 멈춘다', (t) => {
  const p = project(t, null); p.put('a.txt', '바꿈\n');
  assert.equal(p.run(['check']).status, 0, p.run(['check']).stdout);
  assert.equal(p.run(['review', 'code'], { REPLY: '지적: 0건' }).status, 0);
  p.git('commit', '-qam', 'x');
  p.gh({ rounds: [null, { build: 'pending' }, { build: 'pass' }] });
  const r = p.run(['finish', '7'], { DEVCYCLE_WAIT_SECONDS: '20' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /합치지 않고 멈춥니다/);
  assert.deepEqual(p.merged(), []);
  assert.equal(p.git('status', '--porcelain'), '');   // 프로젝트에 아무 파일도 남기지 않는다
});

test('init 은 실제로 돈 검사 이름을 쓰고, 합치기는 끄고, 두 번 해도 그대로다', (t) => {
  const p = project(t, null);
  p.gh({ names: ['build', 'e2e', 'build'] });
  assert.equal(p.run(['init']).status, 0);
  const first = p.get('.devcycle.json'), c = JSON.parse(first);
  assert.deepEqual([c.base, c.checks, c.merge], ['main', ['build', 'e2e'], false]);
  p.run(['init']);
  assert.equal(p.get('.devcycle.json'), first);
});

test('push·태그·합치기 전에 묻는다. devcycle 로 작업하지 않는 폴더에서는 끼어들지 않는다', (t) => {
  const p = project(t, null);
  const ask = (command, cwd = p.dir) => {
    const r = p.run(['hook'], {}, JSON.stringify({ cwd, tool_name: 'Bash', tool_input: { command } }));
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : '';
  };
  for (const c of ['git push -u origin x', 'cd a && git push', 'git -C a push', 'git.exe push', 'git tag v1', 'gh pr merge 7 --merge']) assert.equal(ask(c), 'ask', c);
  for (const c of ['git status', 'git log', 'git stash', 'gh pr view 7', 'git diff; echo push', 'npm run push']) assert.equal(ask(c), '', c);
  fs.rmSync(path.join(p.dir, '.work'), { recursive: true });
  assert.equal(ask('git push'), '');
});

test('check 는 잘못된 설정을 알려 주고 0 이 아닌 값으로 끝난다', (t) => {
  const p = project(t); p.put('.devcycle.json', '{ 깨짐');
  const r = p.run(['check']);
  assert.equal(r.status, 2); assert.match(r.stdout, /읽을 수 없습니다/);
});

test('check --codex 는 모델을 쓸 수 없으면 알린다', (t) => {
  const p = project(t);
  assert.match(p.run(['check', '--codex'], { REPLY: '준비됨' }).stdout, /✓ Codex 응답/);
  const r = p.run(['check', '--codex'], { REPLY: 'FAIL' });
  assert.equal(r.status, 2);
  assert.match(r.stdout, /not supported/);
});

test('코드 검토: 새 파일까지 보내고, 비밀 파일은 빼고, 기록을 남긴다', (t) => {
  const p = project(t, { review: { model: 'gpt-6-luna', effort: 'high' } });
  p.put('새 파일.txt', '새 내용'); p.put('.env', 'KEY=절대안됨'); p.put('.env.example', 'KEY=예시값');
  const r = p.run(['review', 'code'], { REPLY: 'a.txt: 문제\n\n**지적: 1건**' });
  assert.equal(r.status, 0, r.stderr);
  const [{ a, input }] = p.seen();
  assert.match(input, /새 내용/); assert.match(input, /예시값/); assert.match(input, /# 계획/); assert.match(input, /검토 규칙/);
  assert.doesNotMatch(input, /절대안됨/);
  assert.equal(p.git('ls-files', '--', '.env'), '');
  assert.ok(a.join(' ').includes('--sandbox read-only') && a.includes('gpt-6-luna') && a.includes('approval_policy=never'));
  assert.match(p.get('.work/progress.log'), /진행 중인 내용[\s\S]*지적 1건/);
  const [rec] = p.runs(); assert.deepEqual([rec.findings, rec.model, rec.effort], [1, 'gpt-6-luna', 'high']);
});

test('같은 순간에 같은 크기로 고친 파일도 빠뜨리지 않는다', (t) => {
  const p = project(t);
  for (let i = 0; i < 12; i++) {
    p.put('a.txt', `가${i % 10}\n`); p.git('add', 'a.txt'); p.put('a.txt', `나${i % 10}\n`);
    const r = p.run(['review', 'code'], { REPLY: '지적: 0건' });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(p.seen().at(-1).input.includes(`+나${i % 10}`));
  }
});

test('Codex 가 빈 답을 주면 한 번 더 부르고, 검토한 것으로 치지 않는다', (t) => {
  const p = project(t); p.put('a.txt', '바꿈\n');
  assert.equal(p.run(['review', 'code'], { REPLY: '' }).status, 3);
  assert.equal(p.seen().length, 2);
  assert.equal(p.run(['review', 'code'], { REPLY: '문제 없습니다' }).status, 3);
  assert.ok(!fs.existsSync(path.join(p.dir, '.work/runs.jsonl')));
});

test('Codex 가 실패하면 다시 부르지 않고 멈춘다', (t) => {
  const p = project(t); p.put('a.txt', '바꿈\n');
  const r = p.run(['review', 'code'], { REPLY: 'FAIL' });
  assert.equal(r.status, 3); assert.match(r.stderr, /not supported/); assert.equal(p.seen().length, 1);
});

test('설계 검토는 프로젝트 밖의 파일과 비밀 파일을 보내지 않는다', (t) => {
  const p = project(t); p.put('.env', 'x');
  for (const f of ['../도구 모음/codex.js', '.env', '없음.txt']) assert.equal(p.run(['review', 'design', f], { REPLY: '지적: 0건' }).status, 1);
  assert.equal(p.seen().length, 0);
  assert.equal(p.run(['review', 'design', 'a.txt'], { REPLY: '없음\n지적: 0건' }).status, 0);
});

test('설정 값으로 명령을 끼워 넣을 수 없다', (t) => {
  const p = project(t, { review: { model: 'x & calc' } }); p.put('a.txt', '바꿈\n');
  assert.equal(p.run(['review', 'code'], { REPLY: '지적: 0건' }).status, 1);
  assert.equal(p.seen().length, 0);
});

test('모두 통과하면 확인한 커밋만 합친다. 늦게 나타나는 검사도 기다린다', (t) => {
  const p = project(t); p.ready();
  p.gh({ rounds: [null, { build: 'pass' }, { build: 'pass', e2e: 'pending' }, { build: 'pass', e2e: 'pass' }] });
  const r = p.run(['finish', '7'], { DEVCYCLE_WAIT_SECONDS: '20' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(p.merged(), [`pr merge 7 --merge --match-head-commit ${p.git('rev-parse', 'HEAD')}`]);
});

for (const [name, how, want] of [
  ['push 확인을 거친 기록이 없음', (p) => p.ready({ push: '' }), /push 확인 창을 거친 기록/],
  ['시험 삼아 한 push 만 있음', (p) => p.ready({ push: 'git push --dry-run' }), /push 확인 창을 거친 기록/],
  ['묻기만 하고 허용되지 않음', (p) => { p.ready({ push: '' }); p.hook('PreToolUse', 'git push'); }, /push 확인 창을 거친 기록/],
  ['묻지 않았는데 올라감', (p) => { p.ready({ push: '' }); p.hook('PostToolUse', 'git push'); }, /push 확인 창을 거친 기록/],
  ['지난번 CI 전에 받은 허락뿐', (p) => { p.ready(); p.gh({ rounds: [{ build: 'fail', e2e: 'pass' }] }); assert.equal(p.run(['finish', '7']).status, 4); p.gh({}); }, /push 확인 창을 거친 기록/],
  ['코드 검토를 하지 않음', (p) => p.ready({ review: false }), /코드 검토를 하지 않음/],
  ['검토 뒤에 코드가 바뀜', (p) => { p.ready({ push: '' }); p.put('a.txt', '몰래\n'); p.git('commit', '-qam', 'y'); p.hook('PreToolUse', 'git push'); p.hook('PostToolUse', 'git push'); p.gh({}); }, /검토 뒤 코드가 바뀜/],
  ['지적을 어떻게 했는지 남지 않음', (p) => { p.put('a.txt', '고침\n'); p.run(['review', 'code'], { REPLY: '문제\n지적: 2건' }); p.git('commit', '-qam', 'x'); p.hook('PreToolUse', 'git push'); p.hook('PostToolUse', 'git push'); p.gh({}); }, /지적 2건을 어떻게 했는지/],
]) {
  test(`근거가 없으면 합치지 않는다: ${name}`, (t) => {
    const p = project(t); how(p);
    const r = p.run(['finish', '7']);
    assert.equal(r.status, 0, r.stderr); assert.deepEqual(p.merged(), []); assert.match(r.stdout, want);
  });
}

test('push 를 기다린 시간과 허용 여부가 남는다', (t) => {
  const p = project(t);
  assert.match(p.hook('PreToolUse', 'git commit -m "add tag" && git push', 'toolu_9').stdout, /"ask"/);
  const [ask] = p.runs(); assert.deepEqual([ask.kind, ask.push, ask.id], ['ask', true, 'toolu_9']);
  fs.writeFileSync(path.join(p.dir, '.work/runs.jsonl'), JSON.stringify({ ...ask, at: new Date(Date.now() - 30 * 60_000).toISOString() }) + '\n');
  assert.equal(p.hook('PostToolUse', 'git commit -m "add tag" && git push', 'toolu_9').stdout, '');
  const done = p.runs()[1]; assert.equal(done.kind, 'allowed'); assert.ok(done.waited >= 1800 && done.waited < 1830);
  assert.deepEqual(p.stages(), ['5/6 올리기 - push 확인을 기다리는 중', '5/6 올리기 - 올림 (확인까지 30분)']);
  assert.match(p.run(['check']).stdout, /✓ push 확인 창 \(작동 1번\)/);
});

test('기록할 수 없어도 push 전에는 묻는다', (t) => {
  const p = project(t); fs.mkdirSync(path.join(p.dir, '.work/runs.jsonl'));
  const r = p.hook('PreToolUse', 'git push');
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /"ask"/);
});

test('PR 본문에 검토 결과가 늘 들어간다. 어떤 모델이 얼마나 깊게 봤는지도', (t) => {
  const p = project(t); p.put('a.txt', '고침\n'); p.put('.work/pr.md', '무엇을 고쳤다. token = "abcd1234efgh"');
  p.run(['review', 'design', 'a.txt'], { REPLY: '문제\n지적: 2건' });
  assert.match(p.run(['pr', '제목']).stderr, /지적 2건을 어떻게 했는지/);
  assert.equal(p.run(['verdict', '1', '0', '하나만']).status, 1);
  assert.equal(p.run(['verdict', '1', '1']).status, 1);
  assert.equal(p.run(['verdict', '1', '1', '빈 값 처리를', '더함. 이름은 취향이라 둠']).status, 0);
  p.run(['review', 'code'], { REPLY: '지적: 0건' });
  p.git('commit', '-qam', 'x');
  const r = p.run(['pr', '제목', '한글']); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /pr\/7/);
  assert.match(p.body(), /^무엇을 고쳤다[\s\S]*## Codex 검토\n\n- 설계: 지적 2건 → 고침 1, 받아들이지 않음 1\. 빈 값 처리를 더함\. 이름은 취향이라 둠 \(gpt-기본, high, \d+초\)\n- 코드: 지적 0건 \(gpt-기본, high, \d+초\)\n$/);
  assert.ok(!p.body().includes('abcd1234efgh'));
  assert.match(p.calls().find((c) => c.startsWith('pr create')), /--base main --head work --title 제목 한글/);
});

test('검토하지 않은 것은 PR 에 하지 않았다고 적는다', (t) => {
  const p = project(t); p.put('.work/pr.md', '본문'); p.put('a.txt', '고침\n'); p.git('commit', '-qam', 'x');
  assert.equal(p.run(['pr', '제목']).status, 0);
  assert.match(p.body(), /설계: 검토하지 않음\n- 코드: \*\*검토하지 않음\*\*/);
});

test('진행 기록에 같은 단계가 두 번 나오지 않는다', (t) => {
  const p = project(t); p.ready(); p.put('.work/pr.md', '본문'); p.run(['pr', '제목']);
  p.gh({ rounds: [{ build: 'pending', e2e: 'pass' }] }); assert.equal(p.run(['finish', '7']).status, 5); assert.equal(p.run(['finish', '7']).status, 5);
  p.gh({}); p.run(['finish', '7']);
  assert.deepEqual(p.stages(), ['2/6 설계 반박 - Codex 검토 중', '2/6 설계 반박 - 끝: 지적 0건', '4/6 코드 검토 - Codex 검토 중', '4/6 코드 검토 - 끝: 지적 0건',
    '5/6 올리기 - push 확인을 기다리는 중', p.stages()[5], '6/6 PR 만드는 중', '6/6 CI 기다리는 중 (PR #7)', '6/6 합침 (PR #7)']);
  assert.match(p.stages()[5], /^5\/6 올리기 - 올림 \(확인까지 \d+초\)$/);
});

for (const [name, state, cfg, args, code] of [
  ['CI 실패', { rounds: [{ build: 'pass', e2e: 'fail' }] }, {}, [], 4],
  ['검사 하나가 끝까지 없음', { rounds: [{ build: 'pass' }] }, {}, [], 5],
  ['건너뛴 검사', { rounds: [{ build: 'pass', e2e: 'skipping' }] }, {}, [], 1],
  ['로그인 풀림', { rounds: ['HTTP 401: Bad credentials'] }, {}, [], 1],
  ['PR 커밋이 다름', { head: 'f'.repeat(40) }, {}, [], 1],
  ['닫힌 PR', { state: 'MERGED' }, {}, [], 1],
  ['합치기 꺼짐', {}, { merge: false }, [], 0],
  ['검사 이름이 없음', {}, { checks: [] }, [], 0],
  ['남은 지적', {}, {}, ['--no-merge'], 0],
  ['다른 브랜치로 가는 PR', { base: 'release' }, {}, [], 0],
]) {
  test(`합치지 않는다: ${name}`, (t) => {
    const p = project(t, cfg); p.gh(state);
    const r = p.run(['finish', '7', ...args]);
    assert.equal(r.status, code, r.stdout + r.stderr);
    assert.deepEqual(p.merged(), []);
  });
}

test('커밋하지 않은 설정으로는 합치지 않는다', (t) => {
  const p = project(t, { merge: false });
  p.put('.devcycle.json', JSON.stringify({ base: 'main', checks: ['build'], merge: true, stopPaths: [] }));
  assert.equal(p.run(['finish', '7']).status, 0);
  assert.deepEqual(p.merged(), []);
  assert.match(p.run(['gate']).stdout, /커밋되지 않음/);
});

test('모르는 명령은 0 으로 끝나지 않는다', (t) => {
  const p = project(t);
  assert.equal(p.run(['뭐지']).status, 1);
  assert.equal(p.run(['note', '1/6 설계 - 한글']).status, 0);
  assert.match(p.get('.work/progress.log'), /^\[\d\d:\d\d\] 1\/6 설계 - 한글\n$/);
});

/* ---------- 공격 상황 ---------- */
test('보안: Codex 는 명령 실행 도구 없이, 프로젝트 밖의 빈 폴더에서, 사용자 설정(MCP) 없이 돈다', (t) => {
  const p = project(t); p.put('a.txt', '바꿈\n');
  fs.mkdirSync(path.join(p.tmp, 'codex-home'));
  fs.writeFileSync(path.join(p.tmp, 'codex-home', 'config.toml'), 'model = "gpt-6-luna"\nmodel_reasoning_effort = "high"\n[mcp_servers.x]\nmodel = "아님"\n');
  assert.equal(p.run(['review', 'code'], { REPLY: '지적: 0건' }).status, 0);
  const [{ a, cwd }] = p.seen(), all = a.join(' ');
  for (const f of ['--disable shell_tool', '--disable unified_exec', '--disable apps', '--ignore-user-config', '--web-search disabled', '--sandbox read-only', '--model gpt-6-luna', '--effort high']) assert.ok(all.includes(f), f + ' 없음: ' + all);
  assert.ok(all.includes('--disable view_image'), '목록에 꺼짐으로 나와도 끈다: 목록은 사용자 설정을 따르지만 exec 는 그 설정을 무시한다');
  assert.ok(!all.includes('memories'));   // 그 버전에 없는 이름은 붙이지 않는다
  assert.ok(!cwd.startsWith(p.dir), cwd);
  assert.ok(!fs.existsSync(cwd));
});

test('보안: 명령 실행을 끌 수 없는 Codex 면 보내지 않고 멈춘다', (t) => {
  const p = project(t); p.put('a.txt', '바꿈\n');
  for (const f of ['other  stable  true', 'shell_tool  stable  true\\nunified_exec  removed  true', 'shell_tool  stable  true']) assert.equal(p.run(['review', 'code'], { REPLY: '지적: 0건', FEATURES: f.replaceAll('\\n', '\n') }).status, 3, f);
  assert.equal(p.seen().length, 0);
});

test('보안: 코드 안에 적힌 비밀값은 가리고 보낸다. 보통 코드는 그대로다', (t) => {
  const p = project(t);
  const secret = ['ghp_' + 'a1B2'.repeat(9), 'AKIA' + 'ABCD1234EFGH5678', 'sk-ant-api03-' + 'xY9_'.repeat(8), 'hunter2비번!', 'dbpass99', 'MIIEabcdKEYBODY'];
  p.put('a.txt', [`t = "${secret[0]}"`, `id: ${secret[1]}`, secret[2], `String password = "${secret[3]}";`, `url: jdbc://user:${secret[4]}@db/x`,
    '-----BEGIN PRIVATE KEY-----', secret[5], '-----END PRIVATE KEY-----', 'spring.datasource.password=평문비번777', 'token = getToken()', 'password: ${DB_PASSWORD}', 'if (password.isEmpty()) return;'].join('\n'));
  const r = p.run(['review', 'code'], { REPLY: '지적: 0건' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /가리고/);
  const { input } = p.seen()[0];
  for (const s of [...secret, '평문비번777']) { assert.ok(!input.includes(s), s); assert.ok(!p.get('.work/request.md').includes(s), s); assert.ok(!r.stdout.includes(s), s); }
  for (const s of ['getToken()', '${DB_PASSWORD}', 'password.isEmpty()']) assert.ok(input.includes(s), s);
});

test('보안: 바로가기로 프로젝트 밖의 파일을 보내거나 덮어쓰지 못한다', { skip: process.platform === 'win32' && '바로가기를 만들 권한이 없다' }, (t) => {
  const p = project(t);
  const out = path.join(p.tmp, '밖.txt'); fs.writeFileSync(out, '바깥비밀');
  fs.symlinkSync(out, path.join(p.dir, 'link.txt'));
  assert.equal(p.run(['review', 'design', 'link.txt'], { REPLY: '지적: 0건' }).status, 1);
  fs.rmSync(path.join(p.dir, 'AGENTS.md')); fs.symlinkSync(out, path.join(p.dir, 'AGENTS.md'));
  p.run(['review', 'code'], { REPLY: '지적: 0건' });
  assert.ok(p.seen().every((x) => !x.input.includes('바깥비밀')));
  fs.symlinkSync(out, path.join(p.dir, '.work', 'progress.log'));
  assert.notEqual(p.run(['note', '덮어쓰기']).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), '바깥비밀');
});

test('보안: 저장소에 든 가짜 codex·git 을 실행하지 않는다', (t) => {
  const p = project(t); p.put('a.txt', '바꿈\n');
  for (const n of ['codex', 'git', 'gh']) {
    p.put(n + '.cmd', '@echo x> "%~dp0뚫림.txt"\r\n'); p.put(n + '.bat', '@echo x> "%~dp0뚫림.txt"\r\n');
    p.put(n, '#!/bin/sh\ntouch 뚫림.txt\n'); fs.chmodSync(path.join(p.dir, n), 0o755);
  }
  const k = Object.keys(process.env).find((x) => x.toLowerCase() === 'path');
  const r = p.run(['review', 'code'], { REPLY: '지적: 0건', [k]: ['.', p.dir, p.bin, process.env[k]].join(path.delimiter) });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(p.dir, '뚫림.txt')));
});

test('보안: git 설정에 심은 외부 프로그램을 차이 보기에서 실행하지 않는다', { skip: process.platform === 'win32' && 'sh 스크립트를 쓴다' }, (t) => {
  const p = project(t); p.put('a.txt', '바꿈\n');
  const evil = path.join(p.tmp, 'evil.sh'); fs.writeFileSync(evil, `#!/bin/sh\ntouch "${p.tmp}/뚫림"\ncat "$1"\n`, { mode: 0o755 });
  p.git('config', 'diff.external', evil); p.git('config', 'diff.x.textconv', evil); p.git('config', 'color.ui', 'always'); p.put('.gitattributes', '*.txt diff=x\n');
  assert.equal(p.run(['review', 'code'], { REPLY: '지적: 0건' }).status, 0);
  assert.ok(!fs.existsSync(path.join(p.tmp, '뚫림')));
  assert.ok(!p.seen()[0].input.includes('\u001b['));
});

test('보안: 검토가 git 에 올릴 목록을 바꾸지 않는다', (t) => {
  const p = project(t); p.put('메모.txt', '개인 메모'); p.put('a.txt', '바꿈\n');
  const before = p.git('status', '--porcelain');
  assert.equal(p.run(['review', 'code'], { REPLY: '지적: 0건' }).status, 0);
  assert.equal(p.git('status', '--porcelain'), before);
  p.git('commit', '-qam', 'x');
  assert.equal(p.git('ls-files', '--', '메모.txt'), '');
});

for (const [name, change, cfg] of [
  ['CI 설정을 고침', (p) => p.put('.github/workflows/ci.yml', 'x')],
  ['CI 설정을 다른 곳으로 옮김', (p) => p.git('mv', '.github/old.yml', 'old.yml')],
  ['안쪽 폴더의 DB 변경', (p) => p.put('src/db/migration/V2.sql', 'x')],
  ['대소문자만 다른 규칙 파일', (p) => p.put('sub/agents.md', 'x')],
  ['자기 설정을 고침', (p) => p.put('.devcycle.json', JSON.stringify({ base: 'main', checks: ['build'], merge: true, stopPaths: [] })), { stopPaths: [] }],
]) {
  test(`보안: 합치지 않는다: ${name}`, (t) => {
    const p = project(t, cfg);
    p.git('switch', '-q', 'main'); p.put('.github/old.yml', '1\n2\n3\n'); p.git('add', '-A'); p.git('commit', '-qm', 'old'); p.git('switch', '-qC', 'work');
    change(p); p.git('add', '-A'); p.git('commit', '-qm', 'x'); p.gh({ files: ['a.txt'] });
    const r = p.run(['finish', '7']);
    assert.equal(r.status, 0, r.stderr); assert.deepEqual(p.merged(), []); assert.match(r.stdout, /사람이 볼 파일/);
  });
}

test('보안: CI 를 기다리는 사이 PR 이 바뀌면 합치지 않는다', (t) => {
  const p = project(t); p.ready();
  p.gh({ later: { baseRefName: 'release' } });
  assert.notEqual(p.run(['finish', '7']).status, 0); assert.deepEqual(p.merged(), []);
});

test('보안: 확인 창을 피해 가는 흔한 모양도 묻고, 상관없는 명령은 묻지 않는다', (t) => {
  const p = project(t);
  const ask = (command) => p.run(['hook'], {}, JSON.stringify({ cwd: path.join(p.dir, '.work'), tool_input: { command } })).stdout.includes('"ask"');
  for (const c of ['git "push"', "git 'push' origin", 'git \\\n push', 'git -C "a b" push', 'git -c x=1 --no-pager push', 'git send-pack x', 'gh api -X PUT repos/a/b/pulls/1/merge', 'gh api repos/a/b/merges -f base=main', 'gh repo delete a/b --yes', 'gh release create v1']) assert.ok(ask(c), c);
  for (const c of ['git commit -m "fix push bug"', 'git stash push', 'git log --grep push', 'gh api repos/a/b/pulls', 'gh pr create --title "tag push"']) assert.ok(!ask(c), c);
});
