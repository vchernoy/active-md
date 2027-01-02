// @vitest-environment jsdom
import { createSession, parse, type Session } from '@vchernoy/calc';
import { renderActive } from '@vchernoy/remark-active';
import { expect, it } from 'vitest';
import { readStackFigure } from '../src/stack-figure.js';

const source = 'input a = 1\ninput b = 2\ninput on = 1';
const figure = (bars: string): HTMLElement => {
  const host = document.createElement('div');
  host.innerHTML = renderActive(`\`\`\`calc\n${source}\n\`\`\`\n\n:::bars[Money]\n${bars}:::\n`).html;
  return host.querySelector('figure')!;
};
/** A session that writes down what is compiled. */
function session(): { session: Session; compiled: string[] } {
  const real = createSession(parse([{ id: 'calc-1', text: source }]));
  const compiled: string[] = [];
  const compile = (...args: Parameters<Session['compile']>) => { compiled.push(args[0]); return real.compile(...args); };
  return { compiled, session: { ...real, compile: compile as Session['compile'] } };
}
const TWO = '::bar[Now]{show="on > 0"}\n::segment[Saved]{value=a color=3}\n::segment[Growth]{value="b * 2" show="b > 1"}\n::bar[Later]\n::segment[Saved]{value=7}\n::segment[Growth]{value=8}\n';

it('finds the bars with their segments, the key and the names they read', () => {
  const fig = figure(TWO);
  const found = readStackFigure(session().session, fig)!;
  expect(found.key.map(li => li.querySelector('.active-chart-label')!.textContent)).toEqual(['Saved', 'Growth']);
  expect(found.bars.map(bar => bar.li)).toEqual([...fig.querySelectorAll('.active-bars-list > li')]);
  expect(found.bars.map(bar => [bar.track?.className, bar.total?.className])).toEqual([['active-bar-track', 'active-chart-share'], ['active-bar-track', 'active-chart-share']]);
  expect(found.bars.map(bar => bar.show?.evaluate())).toEqual([{ kind: 'value', value: 1 }, undefined]);
  expect(found.bars.map(bar => bar.segments.map(s => [s.value.evaluate(), s.show?.evaluate(), s.color]))).toEqual([
    [[{ kind: 'value', value: 1 }, undefined, 3], [{ kind: 'value', value: 4 }, { kind: 'value', value: 1 }, 2]],
    [[{ kind: 'value', value: 7 }, undefined, 3], [{ kind: 'value', value: 8 }, undefined, 2]],
  ]);
  expect(new Set(found.deps)).toEqual(new Set(['on', 'a', 'b']));
});

it('compiles a bar at a time: its show=, the values, then their show=', () => {
  const { session: own, compiled } = session();
  readStackFigure(own, figure(TWO));
  expect(compiled).toEqual(['on > 0', 'a', 'b * 2', 'b > 1', '7', '8']);
});

it('refuses a chart whose bars do not fit its key', () => {
  const fig = figure(TWO);
  fig.querySelector('[data-active-segment]')!.remove();
  expect(readStackFigure(session().session, fig)).toBeUndefined();
});

it('reads a figure without a list as a chart without bars', () => {
  const fig = figure(TWO);
  fig.querySelector('.active-bars-list')!.remove();
  expect(readStackFigure(session().session, fig)).toMatchObject({ bars: [], deps: [] });
});
