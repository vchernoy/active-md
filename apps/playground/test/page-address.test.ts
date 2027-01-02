// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { dropShareLink, readAddress, showShareLink } from '../src/page-address';

const read = (address: string) => readAddress(new URL(address, 'https://activemd.app') as unknown as Location);

it('finds the example that the address names, by its present or an earlier name, or by /demo/', () => {
  for (const [address, id] of [['/?example=queue-recovery', 'queue-recovery'], ['/?example=api-rate-limit', 'api-throughput'],
    ['/?example=sample', 'compound-interest'], ['/demo/', 'api-throughput'], ['/demo/index.html', 'api-throughput'],
    ['/active-md/demo/?example=queue-recovery', 'queue-recovery'], ['/demo/?example=unknown', 'api-throughput']] as const) {
    expect([address, read(address)]).toMatchObject([address, { named: true, example: { id } }]);
  }
});

it('shows the default example for any other name', () => {
  for (const address of ['/', '/?example=unknown', '/?example=../private.md', '/?example=constructor', '/?example=', '/demo', '/demo/x', '/mydemo.html']) {
    expect([address, read(address)]).toMatchObject([address, { named: false, example: { id: 'compound-interest' } }]);
  }
});

it('knows the address of the Playground itself', () => {
  for (const [address, home] of [['/', '/'], ['/demo/', '/'], ['/demo/index.html', '/'], ['/active-md/?example=sample#try', '/active-md/'],
    ['/active-md/demo/?a=1', '/active-md/'], ['/active-md/index.html', '/active-md/index.html']] as const) expect(read(address).home).toBe(home);
});

it('recognizes a shared document, a damaged one too', () => {
  expect(read('/#doc=abc&in=x')).toMatchObject({ hash: '#doc=abc&in=x', shared: true });
  expect(read('/#doc=')).toMatchObject({ shared: true });
  expect(read('/#try')).toMatchObject({ hash: '#try', shared: false });
  expect(read('/')).toMatchObject({ hash: '', shared: false });
});

it.each([
  ['/', 'on a first visit'], ['/?utm=x#try', 'on a first visit'],
  ['/?home', 'always'], ['/?home&playground', 'always'], ['/?home&example=unknown', 'always'],
  ['/?playground', 'never'], ['/?playground=edit', 'never'], ['/?example=unknown', 'never'],
  ['/?example=queue-recovery', 'never'], ['/?home&example=queue-recovery', 'never'], ['/demo/?home', 'never'],
  ['/#doc=abc', 'never'], ['/?home#doc=abc', 'never'],
])('%s shows the start page: %s', (address, startPage) => {
  expect(read(address).startPage).toBe(startPage);
});

it('asks for the source only for ?playground=edit without an example', () => {
  expect(read('/?playground=edit').writing).toBe(true);
  for (const address of ['/', '/?playground', '/?playground=Edit', '/?example=queue-recovery&playground=edit', '/demo/?playground=edit']) expect(read(address).writing).toBe(false);
});

const { origin } = location;
const now = () => location.href.slice(origin.length);
beforeEach(() => history.replaceState(null, '', '/app/?playground&x=1#old'));

it('shows a share link without the query, which an example keeps', () => {
  const entries = history.length;
  expect(showShareLink('#doc=abc', { named: true })).toBe(origin + '/app/?playground&x=1#doc=abc');
  expect(now()).toBe('/app/?playground&x=1#doc=abc');
  expect(showShareLink('#doc=def', { named: false })).toBe(origin + '/app/#doc=def');
  expect(now()).toBe('/app/#doc=def');
  expect(history.length).toBe(entries);
});

it('drops a share link and keeps the rest of the address', () => {
  dropShareLink();
  expect(now()).toBe('/app/?playground&x=1');
  dropShareLink();
  expect(now()).toBe('/app/?playground&x=1');
});
