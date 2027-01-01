import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const errors = (source: string) => renderActive(`\`\`\`calc\ninput n = 3 in 0..10\n\`\`\`\n\n${source}`).messages.map(m => m.message);

// Each was 0 before (#888): a scale or a limit that the author didn't write.
it.each([
  ['min', (v: string) => `::meter[M]{value=n min="${v}" max=10}`],
  ['max', (v: string) => `::meter[M]{value=n max="${v}"}`],
  ['low', (v: string) => `::meter[M]{value=n max=10 low="${v}"}`],
  ['total', (v: string) => `::grid[G]{total="${v}" filled=n}`],
  ['columns', (v: string) => `::grid[G]{total=10 filled=n columns="${v}"}`],
  ['min', (v: string) => `:::numberline[N]{min="${v}" max=5}\n::point[p]{value=1}\n:::`],
  ['ticks', (v: string) => `:::numberline[N]{min=0 max=5 ticks="${v}"}\n::point[p]{value=1}\n:::`],
  ['max', (v: string) => `:::bars[B]{max="${v}"}\n::bar[a]{value=1}\n:::`],
  ['limit', (v: string) => `:::table[T]{from="{y: 1}" next="{y: row.y + 1}" limit="${v}"}\n::col[Y]{value=row.y}\n:::`],
  ['min', (v: string) => `:::line[L]{from="{y: 1}" next="{y: row.y + 1}" limit=3 min="${v}"}\n::series[Y]{value=row.y}\n:::`],
])('a blank %s= of a chart is refused', (name, chart) => {
  for (const blank of ['', ' ']) expect(errors(chart(blank))).toEqual([expect.stringContaining(`${name} needs a finite numeric constant (it is blank)`)]);
  expect(errors(chart(name === 'min' ? '0' : name === 'low' ? '1' : name === 'limit' ? '2' : '5'))).toEqual([]);
});
