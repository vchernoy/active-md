// The Playground's examples are the files in examples/ (#203 follow-up): every example there is
// bundled at build time and offered in the Examples picker. Nothing is fetched at run time, so an
// unknown ?example= name can never become a request path.
const files = import.meta.glob('../../../examples/*.md', { query: '?raw', import: 'default', eager: true });

/** `group` is the examples index heading the example is listed under (the picker's separators). */
export type Example = { readonly id: string; readonly label: string; readonly group: string; readonly text: string };

/** The example a first visit shows, and what the regular Playground resets to. */
export const DEFAULT_EXAMPLE = 'compound-interest';

/** Names used by earlier links. `sample` was the built-in sample; `api-rate-limit` the first demo. */
const ALIASES: Readonly<Record<string, string>> = { sample: DEFAULT_EXAMPLE, 'api-rate-limit': 'api-throughput' };

const fileId = (path: string) => path.slice(path.lastIndexOf('/') + 1, -'.md'.length);
const sources = new Map(Object.entries(files).map(([path, text]) => [fileId(path), text]));
const index = sources.get('README') ?? '';
sources.delete('README');

/**
 * Labels, order and groups come from the examples index (README.md), which CI requires to list every
 * example: each link's label, in order, under the nearest `## ` heading above it.
 */
const labels = new Map<string, string>();
const groups = new Map<string, string>();
let section = '';
for (const line of index.split('\n')) {
  const heading = /^##[ \t]+(.+?)[ \t#]*$/.exec(line);
  if (heading) { section = heading[1]!; continue; }
  for (const [, label, id] of line.matchAll(/\[([^\]]+)\]\(([\w-]+)\.md\)/g)) {
    if (sources.has(id!) && !labels.has(id!)) { labels.set(id!, label!); groups.set(id!, section); }
  }
}
/** Examples the index doesn't list (CI fails on them) still open, at the end. */
const OTHER = 'More';

function heading(text: string): string | undefined {
  return /^#[ \t]+(.+?)[ \t#]*$/m.exec(text)?.[1];
}

const order = [...labels.keys(), ...[...sources.keys()].sort()];
export const EXAMPLES: readonly Example[] = [...new Set(order)]
  .filter(id => sources.has(id))
  .map(id => ({ id, label: labels.get(id) ?? heading(sources.get(id)!) ?? id, group: groups.get(id) || OTHER, text: sources.get(id)! }));

const byId = new Map(EXAMPLES.map(example => [example.id, example]));

/** The bundled example with this name or one of its earlier names; anything else is undefined. */
export function findExample(name: string | null): Example | undefined {
  if (name === null) return undefined;
  const id = Object.hasOwn(ALIASES, name) ? ALIASES[name]! : name;
  return byId.get(id);
}

export const defaultExample: Example = byId.get(DEFAULT_EXAMPLE)!;
