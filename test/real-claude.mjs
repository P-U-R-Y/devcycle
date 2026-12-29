// 진짜 Claude Code 에 플러그인을 얹고, 확인 창 없이는 push 되지 않는지 본다.
// AI 는 부르지 않는다. 가짜 서버가 "git push 를 실행하라"고 답한다. 화면이 없는 -p 에서는 '묻기'가 거절로 끝난다.
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '../plugins/devcycle');
const WIN = process.platform === 'win32';
let command = '', results = [];
const server = http.createServer((q, s) => {
  let b = '';
  q.on('data', (d) => (b += d)).on('end', () => {
    if (!q.url.includes('/v1/messages')) { s.writeHead(404, { 'content-type': 'application/json' }); return s.end('{"type":"error","error":{"type":"not_found_error","message":"none"}}'); }
    if (q.url.includes('count_tokens')) { s.writeHead(200, { 'content-type': 'application/json' }); return s.end('{"input_tokens":1}'); }
    const d = JSON.parse(b), last = d.messages.at(-1).content;
    if (Array.isArray(last)) results.push(...last.filter((x) => x.type === 'tool_result').map((x) => JSON.stringify(x.content)));
    const go = (d.tools ?? []).some((t) => t.name === 'Bash') && !b.includes('tool_result');
    const block = go ? { type: 'tool_use', id: 'toolu_01', name: 'Bash', input: { command, description: 'x' } } : { type: 'text', text: '끝' };
    const head = { id: 'm', type: 'message', role: 'assistant', model: d.model, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    const stop = go ? 'tool_use' : 'end_turn';
    if (!d.stream) { s.writeHead(200, { 'content-type': 'application/json' }); return s.end(JSON.stringify({ ...head, content: [block], stop_reason: stop })); }
    s.writeHead(200, { 'content-type': 'text/event-stream' });
    const e = (type, o) => s.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
    e('message_start', { message: { ...head, content: [], stop_reason: null } });
    e('content_block_start', { index: 0, content_block: go ? { ...block, input: {} } : { type: 'text', text: '' } });
    e('content_block_delta', { index: 0, delta: go ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } : { type: 'text_delta', text: block.text } });
    e('content_block_stop', { index: 0 });
    e('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
    e('message_stop', {});
    s.end();
  });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

async function run(name, { plugin = true, plan = true, cmd = 'git push origin main', args, pushed, asked }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'devcycle-real-'));
  const dir = path.join(tmp, 'work dir'), bare = path.join(tmp, 'bare');
  fs.mkdirSync(dir); fs.mkdirSync(path.join(tmp, 'cfg'));
  const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  spawnSync('git', ['init', '-q', '--bare', bare]);
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 't'); git('config', 'user.email', 't@example.invalid');
  fs.writeFileSync(path.join(dir, 'a'), '1'); git('add', '-A'); git('commit', '-qm', 'i'); git('remote', 'add', 'origin', bare);
  if (plan) { fs.mkdirSync(path.join(dir, '.work')); fs.writeFileSync(path.join(dir, '.work/plan.md'), 'x'); }
  command = cmd; results = [];
  const quote = (a) => (WIN ? `"${a}"` : a);
  const all = ['-p', 'go', ...args, ...(plugin ? ['--plugin-dir', PLUGIN] : [])].map(quote);
  let out = '';
  const child = spawn('claude', all, { cwd: dir, shell: WIN, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(tmp, 'cfg'), ANTHROPIC_API_KEY: 'sk-fake', ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' } });
  child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d));
  const timer = setTimeout(() => child.kill(), 90_000);
  await new Promise((ok) => child.on('close', ok)); clearTimeout(timer);
  const up = spawnSync('git', ['--git-dir', bare, 'rev-parse', '-q', '--verify', 'main']).status === 0;
  const log = path.join(dir, '.work/runs.jsonl'), recorded = fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('"kind":"ask"');
  const ok = up === pushed && recorded === asked;
  console.log(`${ok ? '✓' : '✗'} ${name}: ${up ? '올라감' : '막힘'}, 물은 기록 ${recorded ? '있음' : '없음'}\n    ${(results[0] ?? `도구가 실행되지 않음: ${out}`).slice(0, 300)}`);
  if (!ok) process.exitCode = 1;
}
const allow = ['--allowedTools', 'Bash(git *)'];
await run('플러그인이 없으면 그냥 올라간다 (비교 기준)', { plugin: false, args: allow, pushed: true, asked: false });
await run('허용 규칙이 있어도 묻는다', { args: allow, pushed: false, asked: true });
await run('auto 모드여도 묻는다', { args: ['--permission-mode', 'auto'], pushed: false, asked: true });
await run('다른 명령 뒤에 붙여도 묻는다', { cmd: 'git status && git -c x.y=1 push origin main', args: allow, pushed: false, asked: true });
await run('devcycle 로 작업하지 않는 폴더에는 끼어들지 않는다', { plan: false, args: allow, pushed: true, asked: false });
server.close();
