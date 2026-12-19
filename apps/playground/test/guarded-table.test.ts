// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { renderActive } from '@vchernoy/remark-active';
import { mount } from '@vchernoy/active-runtime';

it('runs the guarded portfolio in the controls guide without sorting the stored array', () => {
  const guide = readFileSync('docs/CONTROLS.md', 'utf8');
  const doc = guide.slice(guide.indexOf('```calc'), guide.indexOf('\n- Use a complete shape'));
  const rendered = renderActive(doc);
  expect(rendered.messages).toEqual([]);
  const root = document.createElement('div');
  root.innerHTML = rendered.html;
  const { session, destroy } = mount(root);
  try {
    const add = root.querySelector('button')!;
    session.set('fund', 4);
    add.click();
    session.set('fund', 2);
    add.click();
    expect([...root.querySelectorAll('tbody tr')].map(tr => tr.firstElementChild?.textContent)).toEqual(['2', '4']);
    expect(session.allInputValues().get('lots')).toEqual([{fund:4, qty:1}, {fund:2, qty:1}]);
    for (let i = 2; i < 10; i++) add.click();
    const full = session.allInputValues();
    expect(full.get('lots')).toHaveLength(10);
    add.click();
    expect(root.textContent).toContain('The portfolio already has ten lots.');
    expect(session.allInputValues()).toEqual(full);
    session.set('lots', []);
    expect(root.textContent).not.toContain('The portfolio already has ten lots.');
  } finally {
    destroy();
  }
});
