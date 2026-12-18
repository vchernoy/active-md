import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

// Tax brackets by filing status: the loop over range(0, len(b.rates) - 1) reads a live record, so
// its cost bound is the most an array can hold and the program's bound is over the step budget.
// The session then runs the unsimplified graph, and a control attribute naming a constant
// definition must still resolve to it.
const model = `\`\`\`calc
Single = 1
input filing = 1 in 1..2
input income = 90000 in 0..2000000
single = { deduction: 16100, rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 12400, 50400, 105700, 201775, 256225, 640600, 1e20] }
joint = { deduction: 32200, rates: [10, 12, 22, 24, 32, 35, 37], starts: [0, 24800, 100800, 211400, 403550, 512450, 768700, 1e20] }
statuses = [single, joint]
b = statuses[filing - 1]
taxable = max(0, income - b.deduction)
fn part(i) max(0, min(taxable, b.starts[i + 1]) - b.starts[i])
rows = for i in range(0, len(b.rates) - 1) do { rate: b.rates[i], amount: part(i), tax: part(i) * b.rates[i] / 100 }
owed = sum(for r in rows do r.tax)
\`\`\`

`;

it('resolves an option value naming a constant definition in a costly program', () => {
  const result = renderActive(model + ':::select[Filing status]{input=filing}\n::option[Single]{value=Single}\n::option[Married filing jointly]{value=2}\n:::\n\nTax: :value[owed]{format=int}', { locale: 'en-US' });
  expect(result.messages).toEqual([]);
  const doc = new JSDOM(result.html).window.document;
  expect([...doc.querySelectorAll('option')].map(o => o.value)).toEqual(['1', '2']);
});

it('still rejects an option value that reads an input in a costly program', () => {
  const result = renderActive(model + ':::select[Filing status]{input=filing}\n::option[Single]{value="income / 90000"}\n::option[Married filing jointly]{value=2}\n:::', { locale: 'en-US' });
  expect(result.messages.map(m => m.message)).toEqual(['option value needs a finite numeric constant proven within calc limits']);
});
