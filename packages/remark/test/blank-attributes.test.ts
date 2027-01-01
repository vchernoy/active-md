import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

const errors = (source: string) => renderActive(`\`\`\`calc\ninput n = 3 in 0..10\n\`\`\`\n\n${source}`).messages.map(m => m.message);

// Each was 0 before (#888): a scale or a limit that the author didn't write. `good`: a value that the attribute takes.
it.each<[directive: string, name: string, good: string, chart: (value: string) => string]>([
  ['::meter', 'min', '0', v => `::meter[M]{value=n min="${v}" max=10}`],
  ['::meter', 'max', '5', v => `::meter[M]{value=n max="${v}"}`],
  ['::meter', 'low', '1', v => `::meter[M]{value=n max=10 low="${v}"}`],
  ['::meter', 'high', '8', v => `::meter[M]{value=n max=10 high="${v}"}`],
  ['::meter', 'optimum', '5', v => `::meter[M]{value=n max=10 optimum="${v}"}`],
  ['::grid', 'total', '5', v => `::grid[G]{total="${v}" filled=n}`],
  ['::grid', 'columns', '5', v => `::grid[G]{total=10 filled=n columns="${v}"}`],
  [':::numberline', 'min', '0', v => `:::numberline[N]{min="${v}" max=5}\n::point[p]{value=1}\n:::`],
  [':::numberline', 'max', '5', v => `:::numberline[N]{min=0 max="${v}"}\n::point[p]{value=1}\n:::`],
  [':::numberline', 'ticks', '5', v => `:::numberline[N]{min=0 max=5 ticks="${v}"}\n::point[p]{value=1}\n:::`],
  [':::bars', 'max', '5', v => `:::bars[B]{max="${v}"}\n::bar[a]{value=1}\n:::`],
  [':::table', 'limit', '2', v => `:::table[T]{from="{y: 1}" next="{y: row.y + 1}" limit="${v}"}\n::col[Y]{value=row.y}\n:::`],
  [':::table', 'every', '2', v => `:::table[T]{from="{y: 1}" next="{y: row.y + 1}" limit=4 every="${v}"}\n::col[Y]{value=row.y}\n:::`],
  [':::line', 'min', '0', v => `:::line[L]{from="{y: 1}" next="{y: row.y + 1}" limit=3 min="${v}"}\n::series[Y]{value=row.y}\n:::`],
])('%s refuses a blank %s=', (_, name, good, chart) => {
  for (const blank of ['', ' ']) expect(errors(chart(blank))).toEqual([expect.stringContaining(`${name} needs a finite numeric constant (it is blank)`)]);
  expect(errors(chart(good))).toEqual([]);
});
