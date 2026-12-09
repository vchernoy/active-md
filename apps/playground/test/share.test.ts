import { describe, expect, it } from 'vitest';
import { decodeDocument, decodeShare, DocumentTooLarge, encodeDocument, MAX_DOCUMENT_BYTES, MAX_SHARED_INPUTS, shareLink, ValuesTooLarge } from '../src/share.js';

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
