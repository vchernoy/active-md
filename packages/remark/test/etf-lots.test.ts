import { readFileSync } from 'node:fs';
import { createSession, parse } from '@vchernoy/calc';
import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

it('keeps repeated ETF purchases distinct and edits by original index', () => {
  const source = readFileSync(new URL('../../../examples/etf-lots.md', import.meta.url), 'utf8');
  expect(renderActive(source).messages).toEqual([]);
  const text = source.split('```calc')[1]!.split('```')[0]!;
  const live = createSession(parse([{id:'lots', text}]));
  const [add, replace, remove] = [...source.matchAll(/apply="([^"]+)"/g)].map(m => m[1]!);
  const tickers = () => (live.allInputValues().get('lots') as {ticker:string}[]).map(x => x.ticker);
  for (let i = 0; i < 3; i++) expect(live.apply(add!)).toBeUndefined();
  expect(tickers()).toEqual(['VOO','VOO','VOO']);
  expect(live.set('position', 2)).toBeUndefined();
  expect(live.set('ticker', 'BND')).toBeUndefined();
  expect(live.apply(replace!)).toBeUndefined();
  expect(tickers()).toEqual(['VOO','BND','VOO']);
  expect(live.apply(remove!)).toBeUndefined();
  expect(tickers()).toEqual(['VOO','VOO']);
  for (let i = 0; i < 2; i++) expect(live.apply(remove!)).toBeUndefined();
  expect(tickers()).toEqual([]);
});
