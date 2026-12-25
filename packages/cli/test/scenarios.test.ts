import { expect, it } from 'vitest';
import { DEFAULT_LIMITS, withinPage } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { run, MAX_BYTES } from '../src/check.js';
import { parseScenarios, runScenarios } from '../src/scenarios.js';

const mkdoc = (text: string) => '\x60\x60\x60calc\n' + text + '\n\x60\x60\x60';
const fixture = mkdoc([
  'input rate = 5 in 0..30',
  'input principal = 12000 in 0..20000',
  'r = rate / 1200',
  'payment = if r == 0 then principal / 12 else principal * r / (1 - (1 + r)^(-12))',
  'input text = "a" in ["a", "b"]',
  'input rec = {qty:1, inner:{xs:[1]}} in {qty:0..9, inner:{xs:array[..2] of 0..5}}',
  'out = {number:payment, nested:{s:text}, xs:rec.inner.xs}',
  'maybe = if rate > 0 then rate else none',
  'quotient = 10 / rate',
  'optional = [maybe, rate]',
  'empty = if rate > 0 then [1] else []',
  'fn f(x) { x + 1 }',
].join('\n'));
type TestCase = { name: string; set: Record<string, unknown>; expect?: Record<string, unknown>; rejects?: string[]; tolerance?: number };
const schema = (scenarios: TestCase[]) => JSON.stringify({ version: 1, scenarios });
const check = (scenarios: TestCase[] | string, document = fixture, extra: string[] = []) =>
  run(['check', '--scenarios', 'cases.json', '-', '--json', ...extra], file =>
    file === '-' ? document : typeof scenarios === 'string' ? scenarios : schema(scenarios));
const result = async (scenarios: TestCase[], document = fixture) => {
  const { code, output } = await check(scenarios, document);
  return { code, ...JSON.parse(output) as { messages: unknown[]; scenarios: { name: string; status: string; problems: {field?: string; message:string}[] }[] } };
};

it('checks exact zero rate, reference payment, fresh defaults, valid domain refusal and structured results', async () => {
  const cases = [
    { name: 'zero rate', set: {rate:0}, expect: {payment:1000, maybe:null, optional:[null,0], empty:[], out:{xs:[1],nested:{s:'a'},number:1000}} },
    { name: 'reference', set: {rate:12, text:'b', rec:{qty:2,inner:{xs:[3,4]}}}, expect: {payment:1066.18546, 'out.nested.s':'b', 'rec.inner.xs':[3,4]}, tolerance:0.0001 },
    { name: 'limit', set: {rate:31, principal:100}, rejects: ['rate'] },
    { name: 'defaults', set: {}, expect: { rate:5, principal:12000, text:'a', rec:{qty:1,inner:{xs:[1]}} } },
  ];
  const actual = await result(cases);
  expect(actual).toEqual({code:0,messages:[],scenarios:cases.map(({name})=>({name,status:'passed',problems:[]}))});
});

it('distinguishes shape, type and hard resources from independent domain rejection', async () => {
  const cases: TestCase[] = [
    {name:'string 31',set:{rate:'31'},rejects:['rate']},
    {name:'string private',set:{rate:'private-value'},rejects:['rate']},
    {name:'wrong nested',set:{rec:{qty:1,inner:{xs:['a']}}},rejects:['rec']},
    {name:'missing nested',set:{rec:{qty:1}},rejects:['rec']},
    {name:'extra nested',set:{rec:{qty:1,inner:{xs:[1]},extra:0}},rejects:['rec']},
    {name:'nested domain',set:{rec:{qty:1,inner:{xs:[6]}}},rejects:['rec']},
    {name:'length domain',set:{rec:{qty:1,inner:{xs:[1,2,3]}}},rejects:['rec']},
    {name:'text domain',set:{text:'secret'},rejects:['text']},
    {name:'resource limit',set:{rec:{qty:1,inner:{xs:new Array(257).fill(1)}}},rejects:['rec']},
    {name:'not rejected',set:{rate:30},rejects:['rate']},
    {name:'extra rejection',set:{rate:31,principal:20001},rejects:['rate']},
    {name:'unknown',set:{missing:31},rejects:['missing']},
    {name:'dotted write',set:{'rec.qty':10},rejects:['rec.qty']},
    {name:'no partial next case',set:{},expect:{rate:5,principal:12000,rec:{qty:1,inner:{xs:[1]}}}},
  ];
  const actual = await result(cases);
  expect(actual.code).toBe(1);
  expect(actual.scenarios.map(s=>s.status)).toEqual(['failed','failed','failed','failed','failed','passed','passed','passed','failed','failed','failed','failed','failed','passed']);
  expect(JSON.stringify(actual)).not.toContain('private-value');
  expect(JSON.stringify(actual)).not.toContain('secret');
});

it('compares missing, errors, numbers, strings, arrays, exact record fields and declaration membership', async () => {
  const cases = [
    {name:'none not zero',set:{rate:0},expect:{maybe:0}},
    {name:'error not none',set:{rate:0},expect:{quotient:null}},
    {name:'unknown',set:{},expect:{missing:0}},
    {name:'built-in',set:{},expect:{pi:Math.PI}},
    {name:'function',set:{},expect:{f:0}},
    {name:'not an expression',set:{},expect:{'rate+1':6}},
    {name:'record missing',set:{},expect:{rec:{qty:1}}},
    {name:'record extra',set:{},expect:{rec:{qty:1,inner:{xs:[1]},extra:0}}},
    {name:'array length',set:{},expect:{optional:[5]}},
    {name:'array order',set:{rate:0},expect:{optional:[0,null]}},
    {name:'string exact',set:{},expect:{text:'A'}},
    {name:'inside tolerance',set:{},expect:{rate:5.125},tolerance:0.125},
    {name:'outside tolerance',set:{},expect:{rate:5.125},tolerance:0.124},
  ];
  const actual = await result(cases);
  expect(actual.code).toBe(1);
  expect(actual.scenarios.map(s=>s.status)).toEqual([...Array(11).fill('failed'),'passed','failed']);
  expect(actual.scenarios[1]!.problems[0]!.message).toBe('Formula evaluation failed.');
});

it('keeps special property keys as own Calc names in input/output and rejects duplicate decoded keys', async () => {
  const doc = mkdoc('input constructor = 1\ninput prototype = 2\ninput __proto__ = 3\ninput rec = {constructor:4, prototype:5, __proto__:6}');
  const json = '{"version":1,"scenarios":[{"name":"keys","set":{"constructor":7,"prototype":8,"__proto__":9,"rec":{"constructor":10,"prototype":11,"__proto__":12}},"expect":{"constructor":7,"prototype":8,"__proto__":9,"rec":{"__proto__":12,"prototype":11,"constructor":10},"rec.__proto__":12}}]}';
  expect((await check(json, doc)).code).toBe(0);
  expect((await check(json.replace('"constructor":7','"constructor":7,"constr\\u0075ctor":7'),doc)).code).toBe(2);
  expect((await check(json.replace('"__proto__":12','"__proto__":12,"__proto__":12'),doc)).code).toBe(2);
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
});

it('checks final aggregate capacity independent of JSON key order and fresh defaults', async () => {
  const doc = mkdoc(Array.from({length:9}, (_, i) => 'input a'+i+' = ['+(i<8?new Array(250).fill(1).join(','):'')+']').join('\n')+'\nn = len(a0)+len(a8)');
  const cases = [
    {name:'grow first',set:{a8:[99],a0:[]},expect:{n:1}},
    {name:'shrink first',set:{a0:[],a8:[99]},expect:{n:1}},
    {name:'aggregate expect fails',set:{a8:[99]},expect:{n:251}},
    {name:'aggregate reject fails',set:{a8:[99]},rejects:['a8']},
    {name:'fresh',set:{},expect:{n:250}},
  ];
  const actual = await result(cases,doc);
  expect(actual.code).toBe(1);
  expect(actual.scenarios.map(s=>s.status)).toEqual(['passed','passed','failed','failed','passed']);
  expect(actual.scenarios[3]!.problems).toEqual([{message:'Combined input capacity limit exceeded; not an individual domain rejection.'}]);
});

it('checks schema, signs, lengths, bounded depth and duplicate fields before rendering', async () => {
  const baseline = schema([{name:'base',set:{},expect:{rate:5}}]);
  for (const body of [
    '', '{', baseline+' null', baseline.replace('"version":1','"version":2'),
    baseline.replace('"version":1','"version":1,"version":1'),
    baseline.replace('"version":1','"version":true'),
    baseline.replace('"rate":5','"rate":1e999'),
    baseline.replace('"rate":5','"rate":5.'),
    baseline.replace('"rate":5','"rate":false'),
    baseline.replace('"set":{}','"set":{"rate":null}'),
    baseline.replace('"expect":{"rate":5}','"expect":{}'),
    baseline.replace('"expect":{"rate":5}','"expect":{"rate":5},"rejects":["rate"]'),
    baseline.replace('"expect":{"rate":5}','"expect":{"rate":5},"tolerance":-1'),
    baseline.replace('"expect":{"rate":5}','"rejects":["rate"]'),
    baseline.replace('"rate":5','"rate":'+ '['.repeat(33)+'0'+']'.repeat(33)),
    baseline.replace('"rate":5','"rate":"\\ud800"'),
    baseline.replace('"name":"base"','"name":"base","extra":"secret"'),
    schema(Array.from({length:33},(_,i)=>({name:'case'+i,set:{},expect:{rate:5}}))),
    schema([{name:'base',set:{},expect:{rate:5}},{name:'base',set:{},expect:{rate:5}}]),
    ' '.repeat(MAX_BYTES+1),
  ]) {
    const actual=await check(body,'private document');
    expect(actual.code,body.slice(0,100)).toBe(2);
    expect(JSON.parse(actual.output)).toHaveProperty('error');
    expect(actual.output).not.toContain('secret');
  }
});

it('skips scenarios on document errors and strict warnings, preserves legacy output otherwise', async () => {
  const body = [{name:'case',set:{},expect:{rate:5}}];
  const invalid = await check(body, ':value[unknown]');
  expect(invalid.code).toBe(1);
  expect(JSON.parse(invalid.output).scenarios[0].status).toBe('skipped');
  const strict = await check(body,fixture+'\n\n:::::', ['--strict']);
  expect(strict.code).toBe(1);
  expect(JSON.parse(strict.output).scenarios[0].status).toBe('skipped');
  expect(await run(['check','-','--json'],()=>fixture)).toEqual({code:0,output:'{"messages":[]}'});
});

it('bounds shared evaluation work and avoids a pass once exhausted', () => {
  const {program} = renderActive(fixture);
  const scenarios = parseScenarios(schema([{name:'one',set:{},expect:{rate:5}},{name:'two',set:{},expect:{rate:5}}]));
  expect(typeof scenarios).not.toBe('string');
  const output = withinPage({...DEFAULT_LIMITS,maxPageSteps:1},()=>runScenarios(program,scenarios as Exclude<typeof scenarios,string>));
  expect(output.map(r=>r.status)).toEqual(['failed','failed']);
});

it('accepts exactly one file with explicit scenarios and escapes terminal names without values', async () => {
  const source=schema([{name:'x\u001b\u202e',set:{text:'private-value'},rejects:['text']}]);
  for (const args of [['--scenarios'],['--scenarios','-','-'],['--scenarios','a.json','-','x.md'],['--scenarios','a.json','--scenarios','b.json','-'],['--scenarios','--json','-']]) {
    expect((await run(['check',...args],()=>{throw Error('must not read');})).code).toBe(2);
  }
  const actual = await run(['check','--scenarios','a.json','-'],file=>file==='-'?fixture:source);
  expect(actual).toEqual({code:0,output:'OK\nScenario x\\u001b\\u202e: PASSED'});
  expect(actual.output).not.toContain('private-value');
});
