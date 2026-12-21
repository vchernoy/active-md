// Offline comparison for #581. No timers or environment reads enter Calc.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { DEFAULT_LIMITS, createSession, parse } from '@vchernoy/calc';

const source = readFileSync(new URL('../examples/etf-lots.md', import.meta.url), 'utf8');
const functions = source.slice(source.indexOf('fn concat('), source.indexOf('\ndraft ='));
assert.ok(functions.includes('fn replaceAt('));
const operations = [
  ['append(xs, 17)', xs => [...xs, 17]],
  ['concat(xs, xs)', xs => xs.concat(xs)],
  ['replaceAt(xs, k, 17)', (xs, k) => xs.with(k, 17)],
  ['removeAt(xs, k)', (xs, k) => xs.toSpliced(k, 1)],
];

// Include construction of the source in both measurements. Consume all output.
function measure(get, n) {
  let check = 0;
  const repeats = Math.max(4, Math.floor(5000 / n));
  const samples = [];
  for (let batch = 0; batch < 8; batch++) {
    const start = performance.now();
    for (let i = 0; i < repeats; i++) {
      for (const v of get()) check += v;
    }
    if (batch) samples.push((performance.now() - start) * 1000 / repeats);
  }
  assert.ok(check > 0);
  return samples.sort((a, b) => a - b)[3].toFixed(2);
}

// Retained results only. Interpreter scratch space can be collected and is excluded.
function retained(get) {
  assert.ok(global.gc, 'Run with node --expose-gc');
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const copies = new Array(64);
    global.gc();
    const before = process.memoryUsage().heapUsed;
    for (let j = 0; j < copies.length; j++) copies[j] = get();
    global.gc();
    samples.push((process.memoryUsage().heapUsed - before) / copies.length);
    assert.equal(copies[0].length, copies.at(-1).length);
  }
  return Math.round(samples.sort((a, b) => a - b)[1]);
}

console.log('rows operation steps resultBytes calc_us js_us calc_heap_B js_heap_B');
for (const n of [10, 100, 1000]) {
  const k = Math.floor(n / 2);
  for (const [expr, native] of operations) {
    const text = functions + '\nxs = range(1, ' + n + ')\nk = ' + k + '\nresult = ' + expr;
    const program = parse([{ id: 'bench', text }]);
    assert.deepEqual(program.diagnostics, []);
    const session = createSession(program);
    const calc = () => session.get('result').items;
    const js = () => native(Array.from({ length: n }, (_, i) => i + 1), k);
    assert.deepEqual(calc(), js());

    let lo = 0, hi = DEFAULT_LIMITS.maxSteps;
    while (hi - lo > 1) {
      const mid = Math.floor((hi + lo) / 2);
      const result = createSession(program, { ...DEFAULT_LIMITS, maxSteps: mid }).get('result');
      if (result.kind === 'error') {
        assert.match(result.message, /too many steps/);
        lo = mid;
      } else {
        assert.deepEqual(result.items, js());
        hi = mid;
      }
    }
    console.log(n, expr.split('(')[0], hi, Buffer.byteLength(JSON.stringify(calc())), measure(calc, n), measure(js, n), retained(calc), retained(js));
  }
}
