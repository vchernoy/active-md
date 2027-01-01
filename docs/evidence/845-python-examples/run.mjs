// Research harness for #845: runs every NN_name.py of a directory in the bounded CPython/WASI guest of
// experimental/python-wasi and in native CPython, and reports how each ended. See README.md.
//
//   node run.mjs PYTHON_ZIP EXAMPLES_DIR NATIVE_PYTHON ROWS_JSON [STDIN_JSON]
//
// STDIN_JSON: { "1": ["first line", "second line"] }, the lines an example reads. ROWS_JSON holds the programs' output: keep it local.
import { Worker } from 'node:worker_threads';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITS } from '../../../experimental/python-wasi/limits.mjs';

const [zip, dir, native, rowsFile, stdinFile] = process.argv.slice(2);
if (!rowsFile) throw new Error('usage: node run.mjs PYTHON_ZIP EXAMPLES_DIR NATIVE_PYTHON ROWS_JSON [STDIN_JSON]');
const guest = new URL('../../../experimental/python-wasi/guest.mjs', import.meta.url).href;
const stdin = stdinFile ? JSON.parse(readFileSync(stdinFile, 'utf8')) : {};
const bytes = readFileSync(zip);
const stdlib = new Set(JSON.parse(execFileSync(native, ['-S', '-c', 'import json,sys; print(json.dumps(sorted(sys.stdlib_module_names)))'], { encoding: 'utf8' })));
/** The guest's own arguments are visible as sys.argv. The second variant hides them; the program itself is unchanged, so it may start with a `__future__` import. */
const VARIANTS = {
  asIs: text => text,
  cleanArgv: text => `import sys; sys.argv=['example.py']\nexec(compile(${JSON.stringify(text)}, 'lesson.py', 'exec'))\n`,
};

/** The guest with the time limits of the browser host: one for starting, one for running. */
function inGuest(input) {
  return new Promise(resolve => {
    const archive = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    const worker = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { guest, archive, input } });
    const finish = value => { clearTimeout(timer); void worker.terminate(); resolve(value); };
    let timer = setTimeout(() => finish({ failure: 'timeout: startup' }), LIMITS.startupMs);
    worker.on('message', m => {
      if (!m.compiled) return finish(m);
      clearTimeout(timer);
      timer = setTimeout(() => finish({ failure: 'timeout: executing' }), LIMITS.runMs);
    });
    worker.on('error', e => finish({ failure: String(e) }));
  });
}

/** Native CPython as the reference: the guest's wrapper, arguments and stdin, in an empty directory, without site-packages. */
function inNative(source, fixture) {
  const files = mkdtempSync(join(tmpdir(), 'source-')), cwd = mkdtempSync(join(tmpdir(), 'empty-'));
  try {
    const path = join(files, 'source.py');
    writeFileSync(path, source);
    const wrapper = `import sys\nn=int(sys.argv[1])\nwith open(${JSON.stringify(path)}, encoding='utf-8') as f: source=f.read()\nexec(compile(source,'lesson.py','exec'), {'__name__':'__main__','n':n})\n`;
    const r = spawnSync(native, ['-B', '-S', '-c', wrapper, '0', '0'], { cwd, input: fixture, timeout: 20_000, env: { LC_ALL: 'C.UTF-8' } });
    if (r.error || r.status === null) throw r.error ?? new Error(`native Python ended with ${r.signal}`);
    // The guest's working directory is `/`.
    const text = stream => String(stream).replaceAll(cwd, '');
    return { exit: r.status, output: text(r.stdout), stderr: text(r.stderr) };
  } finally { for (const d of [files, cwd]) rmSync(d, { recursive: true, force: true }); }
}

/** The error a traceback ends with, or the message a program exits with. WASI numbers the same errors differently. */
const lastLine = stderr => stderr.replace(/\x1b\[[0-9;]*m/g, '').replace(/\[Errno \d+\] /g, '').trim().split('\n').at(-1) ?? '';

/** How a run ended, from its first failure: a program stopped by one thing may need another one too. */
function outcome(run, reference) {
  if (!run.result) return run.failure;
  const { exit, output, stderr, truncated, error } = run.result;
  if (truncated) return 'output truncated';
  if (error) return `guest stopped: ${error}`;
  if (exit === 0) return reference.exit !== 0 ? 'different' : output === reference.output && stderr === reference.stderr ? 'same output' : 'runs, output differs';
  const last = lastLine(stderr);
  const missing = /No module named '([\w.]+)'/.exec(last)?.[1].split('.')[0];
  if (missing) return stdlib.has(missing) ? `standard library without ${missing}` : 'needs a third-party package';
  if (last.includes('temporary directory')) return 'writes files';
  if (last.includes('getaddrinfo')) return 'needs the network';
  if (exit === 2 && last.includes('error:')) return 'needs command-line arguments';
  if (/^(FAILED|NO TESTS RAN)/.test(last)) return 'unittest finds no tests';
  if (reference.exit === exit && lastLine(reference.stderr) === last) return 'fails as native does';
  // Native CPython got past this point: the guest has no directory that a program can write to.
  if (last.includes('FileNotFoundError')) return 'writes files';
  return `other: ${last}`;
}

const rows = [];
for (const file of readdirSync(dir).filter(f => /^\d\d_.*\.py$/.test(f)).sort()) {
  const id = Number(file.slice(0, 2)), fixture = (stdin[id] ?? []).map(line => `${line}\n`).join('');
  const row = { id, file };
  for (const [variant, prepare] of Object.entries(VARIANTS)) {
    const source = prepare(readFileSync(join(dir, file), 'utf8'));
    const reference = inNative(source, fixture);
    const run = Buffer.byteLength(source) > LIMITS.sourceBytes ? { failure: 'source too large' } : await inGuest({ source, fixture, n: 0 });
    row[variant] = { outcome: outcome(run, reference), run, reference };
  }
  rows.push(row);
}
writeFileSync(rowsFile, JSON.stringify(rows, null, 1));
for (const variant of Object.keys(VARIANTS)) {
  const tally = new Map(), results = rows.flatMap(r => r[variant].run.result ?? []);
  for (const r of rows) tally.set(r[variant].outcome, (tally.get(r[variant].outcome) ?? 0) + 1);
  const most = pick => Math.max(...results.map(pick));
  console.log(variant, { examples: rows.length, ran: results.filter(r => r.exit === 0 && !r.truncated && !r.error).length, ...Object.fromEntries([...tally].sort((a, b) => b[1] - a[1])) });
  console.log('  most', { outputBytes: most(r => Buffer.byteLength(r.output + r.stderr)), memoryPages: most(r => r.finalPages), runMs: Math.round(most(r => r.runMs)), hostCalls: most(r => r.hostCalls) });
}
