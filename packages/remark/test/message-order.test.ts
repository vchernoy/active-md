import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

it('reports the mistakes of a document phase by phase, not in the order of its lines', () => {
  // One mistake for each phase, roughly from the last phase to the first, so that the lines can't give the same order.
  const page = `:::when[k > 0]
::edit[K]{input=k}
:::

:::radio[R]{input=n}
::option[One]{value=1}
::option[Nine]{value=9}
:::

::edit[N]{input=n max=5}

::slider[S]{input=missing}

::::question{type=number}
:answer[2]{tolerance=-1}

:value[total]
::::

::quiz-submit[Check]{seed=nope}

:::when[n > 0]
\`\`\`calc
w = 1
\`\`\`
:::

::choice[Stray]

The total is {{total}}.

\`\`\`calc
input n = 1 in 0..10
input k = 1 in 0..1
input a = [1, 2] in [1, 2, 3]
total = sum(a)
wrong = nothing + 1
\`\`\`
`;
  expect(renderActive(page).messages.map(m => `${m.line}:${m.column} ${m.severity}: ${m.message}`)).toEqual([
    // The Markdown as written, then its structure.
    '30:14 warning: {{total}} in prose is shown as literal text; use :value[total] outside math',
    '28:1 error: quiz choice must be inside a question container',
    "23:1 error: calc blocks can't be inside :::when; definitions are global, use if()",
    // What the quiz reads: the content of questions, seeds, answers.
    '17:1 error: quiz question: quizzes can\'t read the array input "a" yet',
    '20:1 error: quiz seed must name a declared calc input',
    '15:1 error: quiz answer tolerance must be a finite nonnegative number',
    // Calc itself.
    '37:9 error: unknown name "nothing"',
    // The render walk, then the checks that need every control.
    '12:1 error: unknown input "missing"',
    '5:1 error: radio options must fit the range of numeric controls sharing its input',
    '1:1 error: k can hide its own only control: :::when[k > 0] depends on k (including dependencies through definitions)',
  ]);
});
