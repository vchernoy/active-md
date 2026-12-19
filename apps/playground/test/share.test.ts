import { describe, expect, it } from 'vitest';
import { decodeDocument, decodeShare, DocumentTooLarge, encodeDocument, MAX_DOCUMENT_BYTES, MAX_QUIZ_CHARS, MAX_SHARED_INPUTS, QuizTooLarge, shareLink, ValuesTooLarge } from '../src/share.js';

describe('share links', () => {
  it('round-trips documents, including non-Latin text', async () => {
    const md = '# Поездка\n\n```calc\ninput x = 1\n```\n\n:value[x] $$ {{x}} $$ — ✓';
    const hash = await encodeDocument(md);
    expect(hash).toMatch(/^#doc=[A-Za-z0-9_-]+$/);
    expect(await decodeDocument(hash)).toBe(md);
  });

  it('ignores other hashes and rejects damaged links', async () => {
    expect(await decodeDocument('')).toBeUndefined();
    expect(await decodeDocument('#section-2')).toBeUndefined();
    await expect(decodeDocument('#doc=!!!')).rejects.toThrow();
    await expect(decodeDocument('#doc=AAAA')).rejects.toThrow();
  });

  it('refuses links that inflate past the size limit', async () => {
    // A hand-made link (encodeDocument refuses to make one this large).
    const packed = new Uint8Array(await new Response(
      new Blob([new TextEncoder().encode('a'.repeat(MAX_DOCUMENT_BYTES + 1))]).stream().pipeThrough(new CompressionStream('deflate-raw')),
    ).arrayBuffer());
    const hash = '#doc=' + btoa(String.fromCharCode(...packed)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(hash.length).toBeLessThan(5000);
    await expect(decodeDocument(hash)).rejects.toThrow(/too large/);
  });

  it('refuses to make links that could not be opened again', async () => {
    await expect(encodeDocument('a'.repeat(MAX_DOCUMENT_BYTES + 1))).rejects.toBeInstanceOf(DocumentTooLarge);
    // The limit counts UTF-8 bytes: Cyrillic letters take two.
    await expect(encodeDocument('я'.repeat(MAX_DOCUMENT_BYTES / 2 + 1))).rejects.toMatchObject({ bytes: MAX_DOCUMENT_BYTES + 2 });
    expect(await decodeDocument(await encodeDocument('я'.repeat(MAX_DOCUMENT_BYTES / 2)))).toHaveLength(MAX_DOCUMENT_BYTES / 2);
  });
});

describe('shareLink', () => {
  it('returns the link when the text stayed the same', async () => {
    const hash = await shareLink('# Same', () => 1);
    expect(await decodeDocument(hash!)).toBe('# Same');
  });

  it('discards a link whose text changed while it was being made', async () => {
    let revision = 0;
    let finish!: (hash: string) => void;
    const pending = shareLink('# Old document', () => revision, () => new Promise(r => { finish = r; }));
    revision++; // the reader typed "# New document" (or loaded the example) meanwhile
    finish('#doc=OLD');
    expect(await pending).toBeUndefined();
  });
});

describe('reader values in share links (#293)', () => {
  const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  it('leaves links without values exactly as before', async () => {
    const md = '```calc\ninput x = 1\n```';
    expect(await encodeDocument(md, new Map())).toBe(await encodeDocument(md));
    expect(await encodeDocument(md)).not.toContain('&');
    expect(await decodeShare(await encodeDocument(md))).toEqual({ text: md });
  });

  it('round-trips values, including non-Latin names, decimals and negatives', async () => {
    const values = new Map([['x', 5], ['сумма', -12.5], ['rate', 0.075]]);
    const hash = await encodeDocument('# Doc', values);
    expect(hash).toMatch(/^#doc=[A-Za-z0-9_-]+&in=[A-Za-z0-9_-]+$/);
    expect(await decodeShare(hash)).toEqual({ text: '# Doc', inputs: values });
    expect(await decodeDocument(hash)).toBe('# Doc');
  });

  it('drops values that are not finite numbers when making a link', async () => {
    const hash = await encodeDocument('# Doc', new Map([['x', NaN], ['y', Infinity], ['z', 3]]));
    expect((await decodeShare(hash))?.inputs).toEqual(new Map([['z', 3]]));
  });

  it('refuses to make a link that could not carry every value, instead of dropping some', async () => {
    const many = new Map(Array.from({ length: MAX_SHARED_INPUTS + 1 }, (_, i) => [`v${i}`, i]));
    await expect(encodeDocument('# Doc', many)).rejects.toMatchObject({ count: MAX_SHARED_INPUTS + 1 });
    await expect(encodeDocument('# Doc', many)).rejects.toBeInstanceOf(ValuesTooLarge);
    const exactly = new Map([...many].slice(0, MAX_SHARED_INPUTS));
    expect((await decodeShare(await encodeDocument('# Doc', exactly)))?.inputs).toEqual(exactly);
    const long = new Map(Array.from({ length: 300 }, (_, i) => [`${'n'.repeat(200)}${i}`, i]));
    await expect(encodeDocument('# Doc', long)).rejects.toBeInstanceOf(ValuesTooLarge);
  });

  it('opens the document with authored defaults when the values are damaged', async () => {
    const doc = await encodeDocument('# Doc');
    for (const part of ['!!!', b64('not json'), b64('[1,2]'), b64('{"x":"5"}'), b64('{"x":null}'), b64('null'), b64('{"x":1e999}'), 'A'.repeat(70_000)]) {
      expect(await decodeShare(`${doc}&in=${part}`)).toEqual({ text: '# Doc', damagedInputs: true });
    }
    const many = Object.fromEntries(Array.from({ length: MAX_SHARED_INPUTS + 1 }, (_, i) => [`v${i}`, i]));
    expect(await decodeShare(`${doc}&in=${b64(JSON.stringify(many))}`)).toMatchObject({ damagedInputs: true });
  });

  it('still rejects a damaged document even when its values are fine', async () => {
    await expect(decodeShare(`#doc=AAAA&in=${b64('{"x":1}')}`)).rejects.toThrow();
  });
});

describe('quiz state in share links (#318)', () => {
  const state = { version: 1, groups: [{ group: 'q1', fingerprint: 'v3-abc', status: 'checked', inputs: [['variant', 42]], responses: [{ questionId: 'a', type: 'number', text: '12' }] }] };

  it('round-trips quiz state next to values, and alone', async () => {
    const both = await encodeDocument('# Quiz', new Map([['x', 2]]), state);
    expect(both).toMatch(/^#doc=[A-Za-z0-9_-]+&in=[A-Za-z0-9_-]+&quiz=[A-Za-z0-9_-]+$/);
    expect(await decodeShare(both)).toEqual({ text: '# Quiz', inputs: new Map([['x', 2]]), quiz: state });
    const alone = await encodeDocument('# Quiz', undefined, state);
    expect(alone).not.toContain('&in=');
    expect(await decodeShare(alone)).toEqual({ text: '# Quiz', quiz: state });
  });

  it('leaves links without quiz state as before', async () => {
    expect(await encodeDocument('# Quiz', new Map([['x', 2]]), undefined)).toBe(await encodeDocument('# Quiz', new Map([['x', 2]])));
  });

  it('starts quizzes fresh when the quiz state is damaged, keeping the document and values', async () => {
    const withValues = await encodeDocument('# Quiz', new Map([['x', 2]]));
    const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const deflated = async (text: string) => b64(new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()));
    for (const part of ['!!!', 'AAAA', await deflated('not json'), await deflated('[1]'), await deflated('null'), 'A'.repeat(MAX_QUIZ_CHARS + 1)]) {
      expect(await decodeShare(`${withValues}&quiz=${part}`)).toEqual({ text: '# Quiz', inputs: new Map([['x', 2]]), damagedQuiz: true });
    }
  });

  it('refuses quiz state that inflates past its limit (a "zip bomb" part)', async () => {
    const doc = await encodeDocument('# Quiz');
    const huge = await encodeDocument('# Quiz', undefined, undefined);
    expect(huge).toBe(doc);
    const bomb = new Uint8Array(await new Response(new Blob(['{"a":"' + 'x'.repeat(600_000) + '"}']).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const part = btoa(String.fromCharCode(...bomb)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(part.length).toBeLessThan(MAX_QUIZ_CHARS);
    expect(await decodeShare(`${doc}&quiz=${part}`)).toEqual({ text: '# Quiz', damagedQuiz: true });
  });

  it('refuses to make a link whose quiz state would not fit', async () => {
    // Random bytes barely compress: 150,000 of them, as hex, stay far above the link limit.
    const bytes = new Uint8Array(150_000);
    for (let at = 0; at < bytes.length; at += 65_536) crypto.getRandomValues(bytes.subarray(at, at + 65_536));
    const noise = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    await expect(encodeDocument('# Quiz', undefined, { version: 1, groups: [], noise })).rejects.toBeInstanceOf(QuizTooLarge);
  });

  it('ignores parts it does not know', async () => {
    const doc = await encodeDocument('# Quiz');
    expect(await decodeShare(`${doc}&later=abc`)).toEqual({ text: '# Quiz' });
  });
});

describe('structured snapshots (#559)', () => {
  const plain = (state: unknown) => '&s=j.' + btoa(JSON.stringify(state)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  it('preserves scalar compatibility, order, repeats, empty selections and deeply nested records', async () => {
    const inputs = new Map<string, import('@vchernoy/calc').InputValue>([
      ['ticker', 'SPY'], ['texts', ['😀', 'Привет', '']], ['record', {t:'str', value:'VOO'}],
      ['flag', 0], ['lots', [3, 1, 3]], ['extras', []], ['точка', { t: 7, pos: { y: Number.MIN_VALUE } }],
    ]);
    const hash = await encodeDocument('# Doc', inputs);
    expect(hash).toContain('&in=');
    expect(hash).toContain('&s=');
    expect(await decodeShare(hash)).toEqual({ text: '# Doc', inputs });
    expect((await decodeShare(hash.split('&s=')[0]!))?.inputs).toEqual(new Map([['flag', 0]]));
    expect(await decodeShare(await encodeDocument('# Doc', new Map([['extras', []]])))).toEqual({
      text: '# Doc', inputs: new Map([['extras', []]]),
    });
  });

  it('round-trips nested wire values independently of the mounted Calc schema', async () => {
    const tagged = { t: 'rec', fields: { fund: 2, quotes: [[1, 2], []] } };
    const doc = await encodeDocument('# Doc');
    const { inputs } = (await decodeShare(doc + plain({ v: 2, values: [['lots', [tagged, tagged]]] })))!;
    const lot = { fund: 2, quotes: [[1, 2], []] };
    expect(inputs?.get('lots')).toEqual([lot, lot]);
    expect((await decodeShare(await encodeDocument('# Doc', inputs)))?.inputs).toEqual(inputs);
  });

  it('chooses shorter payloads and bounds inflation as well as encoded input length', async () => {
    const inputs = new Map([['lots', Array(250).fill(1)]]);
    const hash = await encodeDocument('# Doc', inputs);
    expect(hash).toContain('&s=d.');
    expect((await decodeShare(hash))?.inputs).toEqual(inputs);
    const doc = await encodeDocument('# Doc');
    const bytes = new Uint8Array(await new Response(new Blob([' '.repeat(500001) + '{"v":2,"values":[]}'])
      .stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const bomb = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await decodeShare(doc + '&s=d.' + bomb)).toEqual({ text: '# Doc', damagedInputs: true });
    expect((await decodeShare(doc + '&s=j.' + 'A'.repeat(64000)))?.damagedInputs).toBe(true);
    await expect(encodeDocument('# Doc', new Map([['n'.repeat(500001), [1]]]))).rejects.toBeInstanceOf(ValuesTooLarge);
  });

  it('skips unknown value tags, rejects invalid envelopes and duplicate names, and preserves quiz state', async () => {
    const doc = await encodeDocument('# Doc', new Map([['x', 1]]), { version: 1, groups: [] });
    const partial = { v: 2, values: [['future', { t: 'future' }], ['bad', [null]], ['ok', [1, 2]]] };
    const shared = await decodeShare(doc + plain(partial));
    expect(shared?.skippedInputs).toEqual(['future', 'bad']);
    expect([...shared!.inputs!]).toEqual([['x', 1], ['ok', [1, 2]]]);
    let nested: unknown = 0;
    for (let i = 0; i < 201; i++) nested = [nested];
    for (const state of [
      { v: 3, values: [] }, { v: 2, values: [['x', []]] }, { v: 2, values: [['a', []], ['a', []]] },
      { v: 2, values: [['a', nested]] }, { v: 2, values: [['a']] }, { v: 2, values: [[0, 2]] },
      { v: 2, values: Array.from({length: 1000}, (_, i) => ['a' + i, []]) },
    ]) {
      expect(await decodeShare(doc + plain(state))).toEqual({ text: '# Doc', damagedInputs: true, quiz: { version: 1, groups: [] } });
    }
  });
});
