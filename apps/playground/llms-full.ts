import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const raw = 'https://raw.githubusercontent.com/vchernoy/active-md/main/';

// The whole file must stay small enough for an assistant to read in one piece.
export const MAX_KIB = 96;

// Only the quick reference and the example documents are source material.
// Linked manuals and the design proposals they discuss are never inlined.
export function fullReference(index = read('apps/playground/public/llms.txt')): string {
  const section = index.split(/^## Example documents\s*$/m)[1]?.split(/^## /m)[0];
  const links = [...(section ?? '').matchAll(/^- \[[^\]]+\]\(([^)]+)\)/gm)];
  if (!links.length) throw new Error('llms.txt has no example documents');
  const examples = links.map(([, url]) => {
    const path = url!.slice(raw.length);
    if (!url!.startsWith(raw) || !/^examples\/[a-z0-9-]+\.md$/.test(path)) {
      throw new Error('Expected a raw main example link in llms.txt: ' + url);
    }
    return path;
  });

  const { version } = JSON.parse(read('packages/remark/package.json'));
  const parts = [
    '# ActiveMD authoring reference',
    'The public Playground tracks main. This build uses the repository source for @vchernoy/remark-active ' +
      version + '. Check your installed version before using a feature. This build does not confirm npm publication.',
    'Each example is a separate document. Keep its Calc definitions separate from the other examples.',
  ];
  for (const path of ['docs/CONTROLS.md', ...examples]) {
    const body = read(path).replace(/\]\(([A-Z-]+\.md|#[a-z-]+)\)/g, (_, target: string) =>
      '](' + (target.startsWith('#')
        ? 'https://github.com/vchernoy/active-md/blob/main/' + path + target
        : new URL(target, raw + path).href) + ')');
    parts.push('---\n\nSource: [' + path + '](' + raw + path + ')', body.trim());
  }
  const text = parts.join('\n\n') + '\n';
  if (Buffer.byteLength(text) > MAX_KIB * 1024) {
    throw new Error('llms-full.txt exceeds ' + MAX_KIB + ' KiB. Review the example selection.');
  }
  return text;
}
