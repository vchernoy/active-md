// The start page (#540): what a first visit shows before the Playground. It is the same bundle and the same page
// address; main.ts decides when to show it. Nothing here reads or writes storage, so its numbers last for one visit.
import { mount } from '@vchernoy/active-runtime';
import { renderActive } from '@vchernoy/remark-active';
import { setupAIInstructions } from './ai-instructions';
import { EXAMPLES, findExample, type Example } from './examples';

/** The one live calculation: a short form of examples/compound-interest.md, rendered by the same engine as any document. */
export const LIVE_SOURCE = [
  '```calc',
  'input principal = 10000 in 1..10000000',
  'input rate = 8 in 0..30',
  'input years = 10 in 1..50',
  'final = principal * (1 + rate / 100) ^ years',
  'kept = 100 * principal / final',
  '```',
  '',
  '::edit[Deposit]{input=principal step=1000 format=int}',
  '::slider[Yearly rate]{input=rate step=0.5 format=pct:1}',
  '::edit[Years]{input=years step=1}',
  '',
  'After :value[years] years you have **\\$:value[final]{format=fixed:2}**',
  '',
  ':::bars[Deposit and interest]{stack=percent labels=none format=fixed:2}',
  '::bar[Balance]',
  '::segment[Deposit {{kept | pct:1}}]{value=principal color=1}',
  '::segment[Interest {{100 - kept | pct:1}}]{value="final - principal" color=3}',
  ':::',
].join('\n');

// Card pictures: 72 × 48, drawn with the classes in style.css (l1–l4 lines, f1–f3 fills) so they follow the theme.
const AXES = '<path class="l4" d="M8 6V42H66"/>';
const ART = {
  limit: `${AXES}<path class="l1" d="M8 40L30 18H64"/><path class="l3 dash" d="M8 18H30"/>`,
  queue: `${AXES}<path class="l1 tint" d="M8 42L26 12 60 42Z"/>`,
  monitor: '<rect class="l1" x="14" y="7" width="44" height="27" rx="3"/><path class="l1" d="M36 34v7M25 42h22"/><path class="l3 dash" d="M22 27L49 14"/>',
  cost: `${AXES}<rect class="f1" x="15" y="12" width="11" height="30"/><rect class="f2" x="32" y="22" width="11" height="20"/><rect class="f2" x="49" y="29" width="11" height="13"/>`,
  fees: `${AXES}<path class="l1" d="M8 39Q42 34 64 8"/><path class="l3" d="M8 39Q42 36 64 19"/>`,
  mortgage: `${AXES}<rect class="f1" x="14" y="13" width="12" height="29"/><rect class="f1" x="32" y="20" width="12" height="22"/><rect class="f1" x="50" y="27" width="12" height="15"/><rect class="f3" x="14" y="35" width="12" height="7"/><rect class="f3" x="32" y="31" width="12" height="11"/><rect class="f3" x="50" y="33" width="12" height="9"/>`,
  holdings: '<rect class="f1" x="8" y="7" width="56" height="7" rx="1.5"/><rect class="f2" x="8" y="20" width="38" height="7" rx="1.5"/><rect class="f3" x="8" y="33" width="22" height="7" rx="1.5"/>',
  growth: `${AXES}<path class="l1" d="M8 32L26 26 44 19 64 11"/><path class="l2" d="M8 32L26 31 44 30 64 29"/>`,
  quiz: '<circle class="l4" cx="16" cy="12" r="5.5"/><circle class="f2" cx="16" cy="25" r="5.5"/><circle class="l4" cx="16" cy="38" r="5.5"/><path class="l4" d="M29 12h30M29 25h36M29 38h24"/>',
  fall: `${AXES}<path class="l1 dash" d="M12 8Q40 9 60 42"/><circle class="f3" cx="52" cy="29" r="5"/>`,
} as const;

/** Examples shown as cards, in this order inside their group. Names and groups come from the examples index. */
export const FEATURED: readonly { readonly id: string; readonly art: keyof typeof ART; readonly text: string }[] = [
  { id: 'api-throughput', art: 'limit', text: 'Increase concurrent requests. At what point does the rate limit take over?' },
  { id: 'queue-recovery', art: 'queue', text: 'Change incoming traffic, worker capacity and outage duration.' },
  { id: 'monitor', art: 'monitor', text: 'Compare pixel density and data rate against DisplayPort links.' },
  { id: 'llm-token-cost', art: 'cost', text: 'Compare 30-day costs and savings from shorter prompts or replies.' },
  { id: 'fees-over-time', art: 'fees', text: 'How much of your savings goes to fees? Compare two balances over 30 years.' },
  { id: 'mortgage-modules', art: 'mortgage', text: 'Change the rate once to compare three loan terms.' },
  { id: 'etf-portfolio', art: 'holdings', text: 'Add a bond fund, change its share count and see how the positions reorder by value.' },
  { id: 'real-growth', art: 'growth', text: 'Track purchasing power over three years.' },
  { id: 'percent-quiz', art: 'quiz', text: 'Try the discount slider, then start a quiz with fresh numbers.' },
  { id: 'free-fall', art: 'fall', text: 'From short drops to speeds near stars, dwarfs and black holes.' },
];

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function link(address: string, { id }: Example): HTMLAnchorElement {
  const a = make('a');
  a.href = `${address}?example=${id}`;
  return a;
}

/** One group of the examples index: its featured examples as cards, the others behind "All N". */
function group(name: string, address: string, index: number): HTMLElement {
  const all = EXAMPLES.filter(example => example.group === name);
  const cards = FEATURED.filter(({ id }) => findExample(id)?.group === name);
  const rest = all.filter(({ id }) => !cards.some(card => card.id === id));
  const section = make('section', 'home-group');
  const head = make('div', 'home-group-head');
  head.append(make('h3', '', name));
  section.append(head);
  if (cards.length) {
    const list = make('ul', 'home-cards');
    for (const card of cards) {
      const example = findExample(card.id)!;
      const a = link(address, example);
      a.className = 'home-card';
      a.innerHTML = `<svg viewBox="0 0 72 48" width="72" height="48" aria-hidden="true">${ART[card.art]}</svg>`; // constants above
      const words = make('span');
      words.append(make('strong', '', example.label), make('span', 'home-card-text', card.text));
      a.append(words);
      const item = make('li');
      item.append(a);
      list.append(item);
    }
    section.append(list);
  }
  if (rest.length) {
    const list = make('ul', 'home-rest');
    list.id = `home-rest-${index}`;
    list.hidden = true;
    for (const example of rest) {
      const a = link(address, example);
      a.textContent = example.label;
      const item = make('li');
      item.append(a);
      list.append(item);
    }
    const toggle = make('button', 'home-all');
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', list.id);
    const show = (open: boolean) => {
      list.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.textContent = open ? 'Show fewer' : `All ${all.length}`;
      toggle.setAttribute('aria-label', `${toggle.textContent}: ${name}`);
    };
    show(false);
    toggle.addEventListener('click', () => show(toggle.getAttribute('aria-expanded') !== 'true'));
    head.append(toggle);
    section.append(list);
  }
  return section;
}

/** Replace the Playground with the start page. `address` is the Playground's own address, without query or hash. */
export function showHome({ address, hasDraft, locale, aiFallback }: {
  address: string; hasDraft: boolean; locale: string; aiFallback: HTMLDialogElement;
}): void {
  const template = document.getElementById('home-template') as HTMLTemplateElement;
  document.body.classList.add('at-home');
  document.body.append(template.content.cloneNode(true));
  document.title = 'active-md — Documents you can interact with';
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  const live = $('home-live');
  live.innerHTML = renderActive(LIVE_SOURCE, { locale }).html; // sanitized by the renderer, like every document
  mount(live, { locale });

  const write = $<HTMLAnchorElement>('home-write');
  write.href = `${address}?playground=edit`;
  if (hasDraft) write.textContent = 'Continue your document';
  setupAIInstructions($('home-copy-ai'), aiFallback, text => { $('home-status').textContent = text; });

  $('home-groups').append(...[...new Set(EXAMPLES.map(example => example.group))].map((name, i) => group(name, address, i)));
}
