// @vitest-environment jsdom
import { renderActive, rehypeActiveKatex, remarkActive, activeSchema, rehypeActiveWrap } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import rehypeSanitize from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import remarkDirective from 'remark-directive';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { mount } from '../src/index.js';

function setup(md: string, html = renderActive(md, { locale: 'en-US' }).html) {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  const m = mount(host, { locale: 'en-US' });
  const set = (name: string, value: string) => {
    const el = host.querySelector<HTMLInputElement>(`input[data-active-input="${name}"]`)!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const on = (selector: string) => [...host.querySelectorAll(selector)].map(el => el.classList.contains('active-flow-on'));
  return { host, m, set, on };
}

const calc = '```calc\ninput score = 640 in 300..850\napproved = score > 700\n```\n\n:edit{input=score}\n\n';
const FLOW = ':::flow[Loan]\n::node[Score {{score | fixed:0}}?]{id=check shape=diamond}\n::node[Yes]{id=yes active=approved}\n::node[No]{id=no active="not approved"}\n'
  + '::edge[yes]{from=check to=yes active=approved}\n::edge{from=check to=no active="not approved"}\n:::\n';

it('toggles highlights on nodes, edge labels, SVG edges and the text alternative', () => {
  const { host, set, on } = setup(calc + FLOW);
  expect(on('.active-flow-node')).toEqual([false, false, true]);
  expect(on('.active-flow-edge')).toEqual([false, true]);
  set('score', '750');
  expect(on('.active-flow-node')).toEqual([false, true, false]);
  expect(on('.active-flow-edge')).toEqual([true, false]);
  expect(on('.active-flow-label')).toEqual([true]);
  expect(on('.active-flow-steps .active-flow-step')).toEqual([false, true, false, true, false]);
  // {{…}} placeholders are ordinary value views.
  expect(host.querySelector('.active-flow-node .active-value')!.textContent).toBe('750');
  expect(host.querySelector('.active-flow-steps li')!.textContent).toBe('Score 750? → yes: Yes (current); No (current)');
});

it('does not touch the layout when inputs change', () => {
  const { host, set } = setup(calc + FLOW);
  const before = host.querySelector('svg')!.outerHTML.replace(/ active-flow-on/g, '');
  set('score', '800');
  expect(host.querySelector('svg')!.outerHTML.replace(/ active-flow-on/g, '')).toBe(before);
});

it('evaluates a flow inside a when once it is shown', () => {
  const md = '```calc\ninput show = 0 in 0..1\ninput x = 0 in 0..1\n```\n\n:edit{input=show}\n\n::::when[show]\n:::flow[T]\n::node[A {{x + 5}}]{id=a active="x == 0"}\n:::\n::::\n';
  const { host, set, on } = setup(md);
  expect(on('.active-flow-node')).toEqual([false]);
  expect(host.querySelector('.active-flow-node .active-value')!.textContent).toBe('');
  set('show', '1');
  expect(on('.active-flow-node')).toEqual([true]);
  expect(host.querySelector('.active-flow-node .active-value')!.textContent).toBe('5');
});

it('leaves an item unhighlighted when its expression fails', () => {
  const md = '```calc\ninput x = 1 in 0..2\n```\n\n:edit{input=x}\n\n:::flow[T]\n::node[A]{id=a active="1 / x"}\n:::\n';
  const { set, on } = setup(md);
  expect(on('.active-flow-node')).toEqual([true]);
  set('x', '0');
  expect(on('.active-flow-node')).toEqual([false]);
});

it('draws the edges with DOM calls when the host did not add the server SVG', () => {
  // The pipeline without rehypeActivePies: sanitized HTML with the numbers but no SVG.
  const file = unified().use(remarkParse).use(remarkDirective).use(remarkActive, { locale: 'en-US' }).use(remarkRehype)
    .use(rehypeActiveWrap).use(rehypeSanitize, activeSchema).use(rehypeActiveKatex).use(rehypeStringify, { allowDangerousHtml: true })
    .processSync(calc + FLOW);
  const bare = String(file);
  expect(bare).not.toContain('<svg');
  const server = renderActive(calc + FLOW, { locale: 'en-US' }).html;
  const { host } = setup(calc + FLOW, bare);
  const drawn = host.querySelector('svg')!;
  const expected = document.createElement('div');
  expected.innerHTML = server;
  expect(drawn.outerHTML).toBe(expected.querySelector('svg')!.outerHTML);
});
