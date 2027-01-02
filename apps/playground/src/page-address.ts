import { defaultExample, findExample, type Example } from './examples';

/** What the page's address asks for. */
export type PageAddress = {
  /**
   * The address names an example (?example=id, or the /demo/ alias). Such a page never reads or replaces the regular
   * Playground's draft; its edits are tab-local.
   */
  named: boolean;
  /** The named example, or the one that the regular Playground shows without a draft. */
  example: Example;
  /** The Playground's own address, without the /demo/ alias, query or hash. */
  home: string;
  /** The hash, and whether it carries a shared document. */
  hash: string;
  shared: boolean;
  /**
   * When to show the start page (#540) in place of the Playground. ?home always shows it, except over an example or a
   * shared document; ?playground never does.
   */
  startPage: 'always' | 'never' | 'on a first visit';
  /** "Write your own" on the start page (?playground=edit) asks for the source. */
  writing: boolean;
};

/** Only bundled examples resolve, so unknown names never become fetch paths. Earlier names (sample, api-rate-limit) keep working. */
export function readAddress({ search, pathname, hash }: Pick<Location, 'search' | 'pathname' | 'hash'>): PageAddress {
  const params = new URLSearchParams(search);
  const demoAlias = /\/demo\/(?:index\.html)?$/.test(pathname);
  const example = findExample(params.get('example')) ?? (demoAlias ? findExample('api-rate-limit') : undefined);
  const named = example !== undefined;
  const shared = hash.startsWith('#doc=');
  return {
    named,
    example: example ?? defaultExample,
    home: pathname.replace(/demo\/(?:index\.html)?$/, ''),
    hash,
    shared,
    startPage: named || shared ? 'never' : params.has('home') ? 'always'
      : params.has('playground') || params.has('example') ? 'never' : 'on a first visit',
    writing: !named && params.get('playground') === 'edit',
  };
}

/**
 * Puts a share link in the address bar and returns the whole address. The link carries its document, so ?playground has
 * nothing to add; a named example keeps its address.
 */
export function showShareLink(hash: string, { named }: Pick<PageAddress, 'named'>): string {
  history.replaceState(null, '', location.pathname + (named ? location.search : '') + hash);
  return location.href;
}

/** Once the text changes, the address bar must not keep pointing at an older shared document. */
export function dropShareLink(): void {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
}
