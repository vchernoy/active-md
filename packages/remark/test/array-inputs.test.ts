import { expect, it } from 'vitest';
import { renderActive } from '../src/index.js';

// #86: array inputs in rendered documents, before any checkbox control exists.
const calc = '```calc\ninput extras = [20, 10] in 0..100\ntotal = 50 + sum(extras)\n```\n\n';

it('renders formulas over an array input with its canonical default', () => {
  const result = renderActive(calc + 'Total :value[total]; count :value[len(extras)]; insured :value[sum(for x in extras do x == 10)]\n\n:::when[len(extras) >= 2]\nTwo or more\n:::\n');
  expect(result.messages).toEqual([]);
  expect([...result.html.matchAll(/<output[^>]*>([^<]*)<\/output>/g)].map(m => m[1])).toEqual(['80', '2', '1']);
  expect(result.html).toContain('Two or more');
});

it.each([
  [':value[extras]', '"extras" is an array'],
  [':edit{input=extras}', '"extras" is an array input; this control edits one number'],
  [':slider{input=extras}', '"extras" is an array input; this control edits one number'],
  [':::radio[Extras]{input=extras}\n::option[A]{value=10}\n:::', '"extras" is an array input; a radio edits one number'],
  [':::select[Extras]{input=extras}\n::option[A]{value=10}\n:::', '"extras" is an array input; a select edits one number'],
  [':edit[Count {{len(extras)}}]{input=other}', 'interpolation depends on a Calc input'],
])('reports %j with a position', (markdown, message) => {
  const source = calc.replace('```\n', 'input other = 1\n```\n') + markdown + '\n';
  const messages = renderActive(source).messages;
  expect(messages).toEqual([expect.objectContaining({ line: 7, message: expect.stringContaining(message) })]);
});

it('refuses quiz answers and conditions that read an array input', () => {
  const quiz = ':::question{type=number}\nHow many?\n\n:answer[len(extras)]\n:::\n\n::quiz-submit[Check]\n';
  const answer = renderActive(calc + quiz, { quizManifest: true });
  expect(answer.messages.map(m => [m.line, m.message])).toEqual([[9, 'quiz answer: quizzes can\'t read the array input "extras" yet']]);
  expect(answer.quiz).toBeUndefined();
  const condition = renderActive(calc + '::::when[total > 60]\n' + quiz.replace('len(extras)', '1') + '::::\n', { quizManifest: true });
  expect(condition.messages.map(m => m.message)).toEqual(['quiz condition: quizzes can\'t read the array input "extras" yet']);
});

it.each([
  ['Shown :value[len(extras)]', 7, 7],
  ['Shown :value[total]', 7, 7],
  ['Shown ${{len(extras)}}$', 7, 7],
])('reports array-input reads in quiz question display %j', (display, line, column) => {
  const quiz = ':::question{type=number}\n' + display + '\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
  const result = renderActive(calc + quiz, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line, column, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-input displays outside questions and numeric displays inside them', () => {
  const result = renderActive(calc + ':value[len(extras)]\n\n:::question{type=number}\nShown :value[2] and ${{2}}$\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
});


it('reports hidden quiz displays before pruning and without manifest opt-in', () => {
  const source = calc + '::::when[0]\n:::question{type=number}\nShown :value[len(extras)]\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n::::\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(source, options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 8, column: 7, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
    expect(result.html).not.toContain('data-active-value');
  }
});


it.each(['good', 'bad'])('reports array-input reads in quiz value %s conditions', key => {
  const question = ':::question{type=number}\nShown :value[1]{' + key + '="total > 60"}\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 7, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows array-dependent value tone outside questions and numeric tone inside them', () => {
  const result = renderActive(calc + ':value[1]{good="len(extras) > 0"}\n\n:::question{type=number}\nShown :value[1]{good="1" bad="0"}\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html).toContain('active-tone-good');
});

it('renders membership tests over an array input and positions their type errors (#423)', () => {
  const result = renderActive(calc + 'Insured :value[10 in extras], tracked :value[30 in extras]\n\n:::when[20 in extras and 10 in extras]\nBoth\n:::\n\n:::when[10 not in extras]\nNever\n:::\n');
  expect(result.messages).toEqual([]);
  expect([...result.html.matchAll(/<output[^>]*>([^<]*)<\/output>/g)].map(m => m[1])).toEqual(['1', '0']);
  expect(result.html).toContain('Both');
  const wrong = renderActive(calc + ':value[{ a: 1 } in extras]\n\n:value[1 in total]\n');
  expect(wrong.messages.map(m => [m.line, m.message])).toEqual([
    [6, expect.stringContaining('"in" compares a record { a } with an array of numbers; the types can never be equal')],
    [8, expect.stringContaining('in needs an array on the right')],
  ]);
});

it.each([
  'value="len(extras)"',
  'value=total',
  'value=1 show="len(extras) > 0"',
  'value=1 show="total > 60"',
])('reports array-input reads in quiz pie slice %s', attributes => {
  const question = '::::question{type=number}\n:::pie[Choices]\n::slice[Selected]{' + attributes + '}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 8, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('checks quiz pie dependencies before hidden branches are pruned', () => {
  const source = calc + ':::::when[0]\n::::question{type=number}\n:::pie[Choices]\n::slice[Selected]{value=total}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line: 9, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-dependent pies outside questions and numeric pies inside them', () => {
  const source = calc + ':::pie[Outside]\n::slice[Selected]{value=total show="len(extras) > 0"}\n:::\n\n::::question{type=number}\n:::pie[Inside]\n::slice[Fixed]{value=1 show=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="pie"/g)).toHaveLength(2);
});

it.each([
  ['::bar[Selected]{value="len(extras)"}', 8],
  ['::bar[Selected]{value=total}', 8],
  ['::bar[Selected]{value=1 show="len(extras) > 0"}', 8],
  ['::bar[Selected]{value=1 show="total > 60"}', 8],
  ['::bar[Selected]\n::segment[A]{value=total}', 9],
  ['::bar[Selected]\n::segment[A]{value=1 show="len(extras) > 0"}', 9],
  ['::bar[Selected]{show="total > 60"}\n::segment[A]{value=1}', 8],
])('reports array-input reads in quiz bar rows %s', (rows, line) => {
  const question = '::::question{type=number}\n:::bars[Choices]\n' + rows + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('checks quiz bar dependencies before hidden branches are pruned', () => {
  const source = calc + ':::::when[0]\n::::question{type=number}\n:::bars[Choices]\n::bar[Selected]{value=total}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line: 9, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-dependent bars outside questions and numeric stacked bars inside them', () => {
  const source = calc + ':::bars[Outside]\n::bar[Selected]{value=total show="len(extras) > 0"}\n:::\n\n::::question{type=number}\n:::bars[Inside]\n::bar[Fixed]{show=1}\n::segment[A]{value=1 show=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="bars"/g)).toHaveLength(2);
});

it.each([
  '::point[Selected]{value="len(extras)"}',
  '::point[Selected]{value=total}',
  '::range[Selected]{from="len(extras)" to=90}',
  '::range[Selected]{from=total to=90}',
  '::range[Selected]{from=0 to="len(extras)"}',
  '::range[Selected]{from=0 to=total}',
])('reports array-input reads in quiz number-line marks %s', mark => {
  const question = '::::question{type=number}\n:::numberline[Choices]{min=0 max=100}\n' + mark + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 8, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('checks quiz number-line marks before hidden branches are pruned', () => {
  const source = calc + ':::::when[0]\n::::question{type=number}\n:::numberline[Choices]{min=0 max=100}\n::range[Selected]{from=0 to=total}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line: 9, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-dependent number lines outside questions and numeric marks inside them', () => {
  const source = calc + ':::numberline[Outside]{min=0 max=100}\n::point[Selected]{value=total}\n::range[Chosen]{from=0 to="len(extras)"}\n:::\n\n::::question{type=number}\n:::numberline[Inside]{min=0 max=100}\n::point[Fixed]{value=1}\n::range[Span]{from=0 to=2}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="numberline"/g)).toHaveLength(2);
});

it.each([
  '::meter[Selected]{value="len(extras)" max=100}',
  '::meter[Selected]{value=total max=100}',
  ':meter[Selected]{value="len(extras)" max=100}',
  ':meter[Selected]{value=total max=100}',
  '::grid[Selected]{total=100 filled="len(extras)"}',
  '::grid[Selected]{total=100 filled=total}',
])('reports array-input reads in quiz meter/grid displays %s', display => {
  const question = ':::question{type=number}\n' + display + '\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each(['::meter[Selected]{value=total max=100}', '::grid[Selected]{total=100 filled=total}'])('checks hidden quiz meter/grid display %s before pruning', display => {
  const source = calc + '::::when[0]\n:::question{type=number}\n' + display + '\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line: 8, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-dependent meter/grid displays outside questions and numeric displays inside', () => {
  const source = calc + '::meter[Outside]{value=total max=100}\n\n::grid[Outside]{total=100 filled="len(extras)"}\n\n:::question{type=number}\n::meter[Fixed]{value=1 max=100}\n\nInline :meter[Fixed]{value=1 max=100}\n\n::grid[Fixed]{total=4 filled=1}\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-meter=/g)).toHaveLength(3);
  expect(result.html.match(/data-active-grid=/g)).toHaveLength(2);
});

it.each([
  '::triangle[Selected]{a="EXPR" b=1}',
  '::triangle[Selected]{a=1 b="EXPR"}',
  '::triangle[Selected]{a=1 b=1 angle="EXPR"}',
  '::rect[Selected]{width="EXPR" height=1}',
  '::rect[Selected]{width=1 height="EXPR"}',
  '::circle[Selected]{r="EXPR"}',
])('reports array-input reads in quiz shape argument %s', template => {
  for (const expression of ['len(extras)', 'total']) for (const options of [{}, { quizManifest: true }]) {
    const display = template.replace('EXPR', expression);
    const question = ':::question{type=number}\n' + display + '\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each(['::triangle[Selected]{a=total b=1}', '::rect[Selected]{width=total height=1}', '::circle[Selected]{r=total}'])('checks hidden quiz shape %s before pruning', display => {
  const source = calc + '::::when[0]\n:::question{type=number}\n' + display + '\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line: 8, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-dependent shapes outside questions and numeric shapes inside', () => {
  const source = calc + '::triangle[Outside]{a=total b=1}\n\n::rect[Outside]{width="len(extras)" height=1}\n\n::circle[Outside]{r=total}\n\n:::question{type=number}\n::triangle[Fixed]{a=1 b=1}\n\n::rect[Fixed]{width=1 height=2}\n\n::circle[Fixed]{r=1}\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="shape"/g)).toHaveLength(6);
});

it.each([
  ['::node[A]{id=a active="len(extras) > 0"}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}', 8],
  ['::node[A]{id=a active="total > 60"}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}', 8],
  ['::node[A]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b active="len(extras) > 0"}', 10],
  ['::node[A]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b active="total > 60"}', 10],
])('reports array-input reads in quiz flow activation %s', (rows, line) => {
  const question = '::::question{type=number}\n:::flow[Choices]\n' + rows + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each([
  ['::node[A]{id=a active="total > 60"}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}', 9],
  ['::node[A]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b active="total > 60"}', 11],
])('checks hidden quiz flow activation %s before pruning', (rows, line) => {
  const source = calc + ':::::when[0]\n::::question{type=number}\n:::flow[Choices]\n' + rows + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows array-dependent flows outside questions and numeric activation inside', () => {
  const source = calc + ':::flow[Outside]\n::node[A]{id=a active="len(extras) > 0"}\n::node[B]{id=b}\n::edge[Go]{from=a to=b active="total > 60"}\n:::\n\n::::question{type=number}\n:::flow[Inside]\n::node[A]{id=a active=1}\n::node[B]{id=b}\n::edge[Go]{from=a to=b active=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="flow"/g)).toHaveLength(2);
});

it.each([
  ['::node[Count {{len(extras)}}]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}', 8],
  ['::node[Total {{total | fixed:0}}]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}', 8],
  ['::node[A]{id=a}\n::node[B]{id=b}\n::edge[Count {{len(extras)}}]{from=a to=b}', 10],
  ['::node[A]{id=a}\n::node[B]{id=b}\n::edge[Total {{total}}]{from=a to=b}', 10],
  ['::node[Count {{ { n = len(extras); n } }}]{id=a}', 8],
  ['::node[Count ${{len(extras)}}$]{id=a}', 8],
])('reports one positioned array-input error in quiz flow label %s', (rows, line) => {
  const question = '::::question{type=number}\n:::flow[Choices]\n' + rows + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each([
  ['::node[Total {{total}}]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}', 9],
  ['::node[A]{id=a}\n::node[B]{id=b}\n::edge[Total {{total}}]{from=a to=b}', 11],
])('checks hidden quiz flow label %s before pruning', (rows, line) => {
  const source = calc + ':::::when[0]\n::::question{type=number}\n:::flow[Choices]\n' + rows + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows outside array flow labels and numeric, escaped or literal question labels', () => {
  const source = calc + ':::flow[Outside]\n::node[Total {{total}}]{id=a}\n:::\n\n::::question{type=number}\n:::flow[Inside]\n::node[Fixed {{2}}]{id=a}\n::node[Literal \\{{len(extras)}}]{id=b}\n::node[:value[len(extras)]]{id=c}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html).toContain(':value[len(extras)]');
  expect(result.html).toContain('Literal {{len(extras)}}');
});

it.each(['Count {{len(extras)}} and {{', 'Count {{total | nonsense}}'])('keeps invalid flow label %s as its original label error', label => {
  const source = calc + '::::question{type=number}\n:::flow[Choices]\n::node[' + label + ']{id=a}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toHaveLength(1);
  expect(result.messages[0]!.message).not.toContain('quiz question:');
  expect(result.quiz).toBeUndefined();
});

it.each(['{{1 | nonsense}} {{total}}', '{{total}} {{1 | nonsense}}'])('validates every flow-label format before array dependency reporting: %s', label => {
  const question = '::::question{type=number}\n:::flow[Choices]\n::node[' + label + ']{id=a}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const visible = renderActive(calc + question, { quizManifest: true });
  expect(visible.messages).toHaveLength(1);
  expect(visible.messages[0]!.message).not.toContain('quiz question:');
  expect(visible.quiz).toBeUndefined();
  const hidden = renderActive(calc + ':::::when[0]\n' + question + ':::::\n', { quizManifest: true });
  expect(hidden.messages).toEqual([]);
  expect(hidden.quiz?.groups).toHaveLength(1);
});

it.each([
  [':::pie[Count {{len(extras)}}]\n::slice[A]{value=1}\n:::', 7],
  [':::pie[Fixed]\n::slice[Total {{total | fixed:0}}]{value=1}\n:::', 8],
  [':::bars[Total {{total}}]\n::bar[A]{value=1}\n:::', 7],
  [':::bars[Fixed]\n::bar[Count {{len(extras)}}]{value=1}\n:::', 8],
  [':::bars[Fixed]\n::bar[A]\n::segment[Total {{total}}]{value=1}\n:::', 9],
  [':::pie[Fixed]\n::slice[Count ${{len(extras)}}$]{value=1}\n:::', 8],
  [':::pie[Fixed]\n::slice[Count {{ { n = len(extras); n } }}]{value=1}\n:::', 8],
])('reports one positioned array-input error in explicit quiz chart label %s', (chart, line) => {
  const question = '::::question{type=number}\n' + chart + '\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + question, options);
    expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each([
  [':::pie[Total {{total}}]\n::slice[A]{value=1}\n:::', 8],
  [':::bars[Fixed]\n::bar[Total {{total}}]{value=1}\n:::', 9],
])('checks hidden explicit quiz chart label %s before pruning', (chart, line) => {
  const source = calc + ':::::when[0]\n::::question{type=number}\n' + chart + '\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n:::::\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ line, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});

it('allows outside array chart labels and numeric or escaped question chart labels', () => {
  const source = calc + ':::pie[Outside {{total}}]\n::slice[Count {{len(extras)}}]{value=1}\n:::\n\n::::question{type=number}\n:::bars[Fixed {{2}}]\n::bar[Literal \\{{len(extras)}}]{value=1}\n:::\n\n:::pie[Fixed]\n::slice[Mixed :value[1] {{2}}]{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html).toContain('Literal {{len(extras)}}');
});

it.each(['{{1 | nonsense}} {{total}}', '{{total}} {{1 | nonsense}}'])('preserves the original explicit chart-label error for %s', label => {
  const question = '::::question{type=number}\n:::pie[Fixed]\n::slice[' + label + ']{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const body of [question, ':::::when[0]\n' + question + ':::::\n']) {
    const result = renderActive(calc + body, { quizManifest: true });
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]!.message).not.toContain('quiz question:');
    expect(result.quiz).toBeUndefined();
  }
});


it.each([
  [':::pie[Count :value[1] {{len(extras)}}]\n::slice[A]{value=1}\n:::', 7],
  [':::pie[Fixed]\n::slice[:value[1] {{total | fixed:0}}]{value=1}\n:::', 8],
  [':::bars[Total {{total}} :value[1]]\n::bar[A]{value=1}\n:::', 7],
  [':::bars[Fixed]\n::bar[{{len(extras)}} :value[1]]{value=1}\n:::', 8],
  [':::bars[Fixed]\n::bar[A]\n::segment[:value[1] ${{total}}$]{value=1}\n:::', 9],
])('checks mixed quiz chart labels before pruning: %s', (chart, line) => {
  const question = '::::question{type=number}\n' + chart + '\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: line + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('preserves mixed chart label inline-value checks but treats other child markup literally', () => {
  const question = '::::question{type=number}\n:::pie[Fixed]\n::slice[{{1}} :value[total]]{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(calc + question);
  expect(result.messages).toEqual([expect.objectContaining({ line: 8, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  const allowed = renderActive(calc + question.replace('{{1}} :value[total]', '\\{{len(extras)}} :value[1]{good="total > 0"}'), { quizManifest: true });
  // good= is rejected inside a chart label; it is not a rendered tone dependency.
  expect(allowed.messages).toHaveLength(1);
  expect(allowed.messages[0]!.message).toBe('chart label: a :value in a chart label accepts only format');
});

it.each([':value[total] {{1 | nonsense}}', '{{1 | nonsense}} :value[total]', ':value[1] {{total}} {{1 | nonsense}}'])('preserves invalid mixed chart label rendering: %s', label => {
  const question = '::::question{type=number}\n:::pie[Fixed]\n::slice[' + label + ']{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const visible = renderActive(calc + question, { quizManifest: true });
  expect(visible.messages).toHaveLength(1);
  expect(visible.messages[0]!.message).not.toContain('quiz question:');
  const hidden = renderActive(calc + ':::::when[0]\n' + question + ':::::\n', { quizManifest: true });
  expect(hidden.messages).toHaveLength(1);
  expect(hidden.messages[0]!.message).toContain('chart label: unknown format');
  expect(hidden.quiz).toBeUndefined();
});


it('allows mixed chart labels outside questions and numeric, escaped or literal child content inside', () => {
  const source = calc + ':::pie[Outside :value[total] {{len(extras)}}]\n::slice[A]{value=1}\n:::\n\n::::question{type=number}\n:::bars[Fixed {{2}} :value[1]]\n::bar[Literal \\{{len(extras)}} :value[1] :other[:value[total]]]{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(source, { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
});

it.each(['len(extras) > 0', 'total > 0'])('checks quiz line-series visibility before pruning: %s', show => {
  const question = '::::question{type=number}\n:::line[Trend]{from=0 next="row + 1" limit=2}\n::series[A]{value=row show="' + show + '"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 8 + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows array-dependent line visibility outside questions and numeric visibility inside', () => {
  const line = (show: string) => ':::line[Trend]{from=0 next="row + 1" limit=2}\n::series[A]{value=row show="' + show + '"}\n:::\n';
  const result = renderActive(calc + line('total > 0') + '\n::::question{type=number}\n' + line('1') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="line"/g)).toHaveLength(2);
});

it.each([
  ['Count {{len(extras)}}', 'A', 7],
  ['Trend', 'Total {{total | fixed:0}}', 8],
  ['Total {{total}} :value[1]', 'A', 7],
  ['Trend', ':value[1] ${{len(extras)}}$', 8],
  ['Trend', ':value[total]', 8],
])('checks quiz line labels before pruning: %s / %s', (title, label, line) => {
  const question = '::::question{type=number}\n:::line[' + title + ']{from=0 next="row + 1" limit=2}\n::series[' + label + ']{value=row}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: line + Number(hidden), message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows array line labels outside questions and numeric, escaped and literal child labels inside', () => {
  const line = (title: string, label: string) => ':::line[' + title + ']{from=0 next="row + 1" limit=2}\n::series[' + label + ']{value=row}\n:::\n';
  const result = renderActive(calc + line('Outside {{total}}', ':value[len(extras)]') + '\n::::question{type=number}\n' + line('Fixed {{2}} :value[1]', '\\{{len(extras)}} :value[1] :other[:value[total]]') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="line"/g)).toHaveLength(2);
});

it.each([':value[total] {{1 | nonsense}}', '{{1 | nonsense}} :value[total]'])('keeps invalid mixed line labels literal: %s', label => {
  const question = '::::question{type=number}\n:::line[Trend]{from=0 next="row + 1" limit=2}\n::series[' + label + ']{value=row}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]!.message).toContain('chart label: unknown format');
  }
});

it.each(['Count {{len(extras)}}', 'Total {{total | fixed:0}}', ':value[1] ${{total}}$'])('checks generated-bar quiz titles before pruning: %s', title => {
  const question = '::::question{type=number}\n:::bars[' + title + ']{from=0 next="row + 1" limit=2}\n::bar[Row {{row}}]{value=row}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 7 + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows generated titles outside quizzes, literal titles inside, and row-scoped bar labels', () => {
  const bars = (title: string) => ':::bars[' + title + ']{from=0 next="row + 1" limit=2}\n::bar[Row {{row}}]{value=row}\n:::\n';
  const result = renderActive(calc + bars('Outside {{total}}') + '\n::::question{type=number}\n' + bars('\\{{len(extras)}} :value[1] :other[:value[total]]') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html.match(/data-active-chart="bars"/g)).toHaveLength(2);
});

it.each([':value[total] {{1 | nonsense}}', '{{1 | nonsense}} :value[total]'])('preserves invalid mixed generated titles: %s', title => {
  const question = '::::question{type=number}\n:::bars[' + title + ']{from=0 next="row + 1" limit=2}\n::bar[Row {{row}}]{value=row}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]!.message).toContain('chart label: unknown format');
  }
});

const generatorViews = [
  ['table', '::col[Row]{value=row}'],
  ['bars', '::bar[Row {{row}}]{value=row}'],
  ['line', '::series[Row]{value=row}'],
] as const;

it.each(generatorViews)('checks quiz %s generator-chain dependencies before pruning', (name, child) => {
  const chains = [
    'from="len(extras)" next="row + 1" limit=2',
    'from="total - 80" next="row + 1" limit=2',
    'from=0 next="row + len(extras)" limit=2',
    'from=0 next="row + total - 79" limit=2',
    'from=0 next="row + 1" until="row >= len(extras)" limit=3',
    'from=0 next="row + 1" until="row >= total - 78" limit=3',
  ];
  for (const chain of chains) for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const question = '::::question{type=number}\n:::' + name + '[Rows]{' + chain + '}\n' + child + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages, chain).toEqual([expect.objectContaining({ line: 7 + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each(generatorViews)('allows %s array-dependent chains outside quizzes and scoped numeric chains inside', (name, child) => {
  const view = (from: string) => ':::' + name + '[Rows]{from="' + from + '" next="row + 1" limit=2}\n' + child + '\n:::\n';
  const result = renderActive(calc + view('len(extras)') + '\n::::question{type=number}\n' + view('0') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
});

it.each(generatorViews)('keeps %s row scope separate from a global array input and preserves invalid chains', (name, child) => {
  const question = (next: string) => '::::question{type=number}\n:::' + name + '[Rows]{from=0 next="' + next + '" limit=2}\n' + child + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const shadowed = renderActive('```calc\ninput row = [1, 2]\n```\n\n' + question('row + 1'), { quizManifest: true });
  expect(shadowed.messages).toEqual([expect.objectContaining({ severity: 'warning', message: expect.stringContaining('the document defines "row"') })]);
  expect(shadowed.quiz?.groups).toHaveLength(1);
  for (const hidden of [false, true]) {
    const invalid = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question('row.nope + len(extras)') + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(invalid.messages).toHaveLength(hidden ? 0 : 1);
    for (const message of invalid.messages) expect(message.message).not.toContain('quiz question:');
  }
});

it.each([
  ['from=0 next="row + 1"', 'row + len(extras)'],
  ['from=0 next="row + 1"', 'row + total'],
  ['from="{ v: 0 }" next="row with { v: row.v + 1 }"', 'row.v + len(extras)'],
])('checks quiz table cell dependencies before pruning: %s / %s', (chain, cell) => {
  const question = '::::question{type=number}\n:::table[Rows]{' + chain + ' limit=2}\n::col[Plain]{value="0"}\n::col[Value]{value="' + cell + '"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 9 + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows array table cells outside quizzes and scoped record cells inside', () => {
  const view = (value: string) => ':::table[Rows]{from="{ v: 0 }" next="row with { v: row.v + 1 }" limit=2}\n::col[Value]{value="' + value + '"}\n:::\n';
  const result = renderActive(calc + view('row.v + total') + '\n::::question{type=number}\n' + view('row.v') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
});

it('keeps one chain diagnostic instead of repeating it at dependent table cells', () => {
  const result = renderActive(calc + '::::question{type=number}\n:::table[Rows]{from="len(extras)" next="row + 1" limit=2}\n::col[A]{value="row + total"}\n::col[B]{value="len(extras)"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n');
  expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
});

it('preserves visible and hidden invalid table-cell behavior', () => {
  const question = '::::question{type=number}\n:::table[Rows]{from=0 next="row + 1" limit=2}\n::col[Bad]{value="row.nope + len(extras)"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(result.messages).toHaveLength(hidden ? 0 : 1);
    for (const message of result.messages) expect(message.message).not.toContain('quiz question:');
  }
});

it.each([
  ['from=0 next="row + 1"', '', 'row + len(extras)', 9],
  ['from=0 next="row + 1"', '', 'row + total', 9],
  ['from="{ v: 0 }" next="row with { v: row.v + 1 }"', '', 'row.v + len(extras)', 9],
  ['from=0 next="row + 1"', 'x="row + len(extras)"', 'row', 7],
  ['from="{ v: 0 }" next="row with { v: row.v + 1 }"', 'x="row.v + total"', 'row.v', 7],
])('checks quiz line cells before pruning: %s / %s / %s', (chain, x, value, line) => {
  const question = '::::question{type=number}\n:::line[Rows]{' + chain + ' ' + x + ' limit=2}\n::series[Plain]{value=0}\n::series[Value]{value="' + value + '"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: line + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows array line cells outside quizzes and scoped record cells inside', () => {
  const view = (x: string, value: string) => ':::line[Rows]{from="{ v: 0 }" next="row with { v: row.v + 1 }" x="' + x + '" limit=2}\n::series[Value]{value="' + value + '"}\n:::\n';
  const result = renderActive(calc + view('row.v + total', 'row.v + len(extras)') + '\n::::question{type=number}\n' + view('row.v', 'row.v') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
});

it('keeps one line chain diagnostic when x and series also read arrays', () => {
  const result = renderActive(calc + '::::question{type=number}\n:::line[Rows]{from="len(extras)" next="row + 1" x="row + total" limit=2}\n::series[Value]{value="row + total"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n');
  expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
});

it.each(['x', 'value'])('preserves invalid line %s behavior', part => {
  const question = '::::question{type=number}\n:::line[Rows]{from=0 next="row + 1" ' + (part === 'x' ? 'x="row.nope + len(extras)"' : '') + ' limit=2}\n::series[Value]{value="' + (part === 'value' ? 'row.nope + len(extras)' : 'row') + '"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(result.messages).toHaveLength(hidden ? 0 : 1);
    for (const message of result.messages) expect(message.message).not.toContain('quiz question:');
  }
});

it.each([
  ['from=0 next="row + 1"', '::bar[A]{value="row + len(extras)"}', 8],
  ['from=0 next="row + 1"', '::bar[A]{value=1 show="row < len(extras)"}', 8],
  ['from=0 next="row + 1"', '::bar[A]\n::segment[S]{value="row + total"}', 9],
  ['from=0 next="row + 1"', '::bar[A]\n::segment[S]{value=1 show="row < total"}', 9],
  ['from="{ v: 0 }" next="row with { v: row.v + 1 }"', '::bar[A]{value="row.v + total"}', 8],
])('checks scoped quiz bar cells: %s / %s', (chain, children, line) => {
  const question = '::::question{type=number}\n:::bars[Rows]{' + chain + ' limit=2}\n' + children + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: line + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it.each([
  '::bar[A]{value=row}',
  '::bar[A]{value=1 show="row >= 0"}',
  '::bar[A]\n::segment[S]{value=row}',
  '::bar[A]\n::segment[S]{value=1 show="row >= 0"}',
])('keeps generated bar row scope separate from a global array: %s', children => {
  const result = renderActive('```calc\ninput row = [1, 2]\n```\n\n::::question{type=number}\n:::bars[Rows]{from=0 next="row + 1" limit=2}\n' + children + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ severity: 'warning', message: expect.stringContaining('the document defines "row"') })]);
  expect(result.quiz?.groups).toHaveLength(1);
});

it('keeps one generated bar chain diagnostic for dependent value/show cells', () => {
  const result = renderActive(calc + '::::question{type=number}\n:::bars[Rows]{from="len(extras)" next="row + 1" limit=2}\n::bar[A]{value="row + total" show="len(extras) > 0"}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n');
  expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
});

it.each(['::bar[A]{value="row.nope + len(extras)"}', '::bar[A]\n::segment[S]{value=1 show="row.nope + len(extras)"}'])('preserves invalid generated bar cells: %s', children => {
  const question = '::::question{type=number}\n:::bars[Rows]{from=0 next="row + 1" limit=2}\n' + children + '\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(result.messages).toHaveLength(hidden ? 0 : 1);
    for (const message of result.messages) expect(message.message).not.toContain('quiz question:');
  }
});

it.each([
  ['from=0 next="row + 1"', 'Count {{len(extras)}}'],
  ['from=0 next="row + 1"', 'Total {{row + total | fixed:0}} :value[total]'],
  ['from="{ v: 0 }" next="row with { v: row.v + 1 }"', 'Count ${{row.v + len(extras)}}$'],
])('checks scoped quiz generated labels: %s / %s', (chain, label) => {
  const question = '::::question{type=number}\n:::bars[Rows]{' + chain + ' limit=2}\n::bar[' + label + ']{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 8 + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('allows outside array templates and literal/escaped templates in questions', () => {
  const bars = (label: string) => ':::bars[Rows]{from=0 next="row + 1" limit=2}\n::bar[' + label + ']{value=1}\n:::\n';
  const result = renderActive(calc + bars('Outside {{total}}') + '\n::::question{type=number}\n' + bars('Row {{row}} :value[total] $\\{{len(extras)}}$') + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.quiz?.groups).toHaveLength(1);
  expect(result.html).toContain(':value[total]');
});

it('keeps one generated chain diagnostic when a math-shaped label also reads an array', () => {
  const result = renderActive(calc + '::::question{type=number}\n:::bars[Rows]{from="len(extras)" next="row + 1" limit=2}\n::bar[Count ${{len(extras)}}$]{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n');
  expect(result.messages).toEqual([expect.objectContaining({ line: 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
});

it.each(['{{total}} {{1 | nonsense}} :value[total]', '{{1 | nonsense}} {{total}} :value[total]'])('preserves invalid generated label behavior: %s', label => {
  const question = '::::question{type=number}\n:::bars[Rows]{from=0 next="row + 1" limit=2}\n::bar[' + label + ']{value=1}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), { quizManifest: true });
    expect(result.messages).toHaveLength(hidden ? 0 : 1);
    for (const message of result.messages) expect(message.message).not.toContain('quiz question:');
  }
});

const constantVisualLabels = [
  ['number-line point label', (label: string) => ':::numberline[Axis]{min=0 max=10}\n::point[' + label + ']{value=1}\n:::\n'],
  ['number-line range label', (label: string) => ':::numberline[Axis]{min=0 max=10}\n::range[' + label + ']{from=1 to=2}\n:::\n'],
  ['leaf meter label', (label: string) => '::meter[' + label + ']{value=1 max=2}\n'],
  ['inline meter label', (label: string) => ':meter[' + label + ']{value=1 max=2}\n'],
  ['grid label', (label: string) => '::grid[' + label + ']{total=4 filled=1 columns=2}\n'],
  ['triangle title', (label: string) => '::triangle[' + label + ']{a=3 b=4 angle=90}\n'],
  ['rectangle title', (label: string) => '::rect[' + label + ']{width=2 height=3}\n'],
  ['circle title', (label: string) => '::circle[' + label + ']{r=1}\n'],
  ['table title', (label: string) => ':::table[' + label + ']{from=0 next="row + 1" limit=2}\n::col[Row]{value=row}\n:::\n'],
  ['number-line title', (label: string) => ':::numberline[' + label + ']{min=0 max=10}\n::point[A]{value=1}\n:::\n'],
  ['flow title', (label: string) => ':::flow[' + label + ']\n::node[A]{id=a}\n::node[B]{id=b}\n::edge[Go]{from=a to=b}\n:::\n'],
  ['table header', (label: string) => ':::table[Rows]{from=0 next="row + 1" limit=2}\n::col[' + label + ']{value=row}\n:::\n'],
  ['bar segment', (label: string) => ':::bars[Rows]{from=0 next="row + 1" limit=2}\n::bar[A]\n::segment[' + label + ']{value=row}\n:::\n'],
] as const;

it.each(constantVisualLabels)('preserves constant %s diagnostics rather than walking inactive child bindings', (_name, chart) => {
  const labels = [':value[total]', ':other[:value[total]]', '$\\{{len(extras)}}$', '${{len(extras)}}$'];
  for (const label of labels) for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const content = chart(label);
    const wrap = (body: string) => (hidden ? ':::::when[0]\n' + body + ':::::\n' : body);
    const outside = renderActive(calc + wrap(content));
    const result = renderActive(calc + wrap('::::question{type=number}\n' + content + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n'), options);
    const diagnostics = (messages: typeof result.messages) => messages.map(({ severity, message }) => ({ severity, message }));
    // Without quiz opt-in, the whole question is restored as literal source.
    expect(diagnostics(result.messages), label).toEqual('quizManifest' in options ? diagnostics(outside.messages) : []);
    expect(result.messages.every(message => !message.message.includes('quiz question:')), label).toBe(true);
    if ('quizManifest' in options && !outside.messages.some(message => message.severity === 'error')) expect(result.quiz?.groups).toHaveLength(1);
  }
});

const numericControlLabels = [
  ['leaf edit', (label: string) => '::edit[' + label + ']{input=n}\n'],
  ['inline edit', (label: string) => ':edit[' + label + ']{input=n}\n'],
  ['leaf slider', (label: string) => '::slider[' + label + ']{input=n}\n'],
  ['inline slider', (label: string) => ':slider[' + label + ']{input=n}\n'],
  ['radio title', (label: string) => ':::radio[' + label + ']{input=n}\n::option[A]{value=1}\n::option[B]{value=2}\n:::\n'],
  ['select title', (label: string) => ':::select[' + label + ']{input=n}\n::option[A]{value=1}\n::option[B]{value=2}\n:::\n'],
  ['radio option', (label: string) => ':::radio[Choice]{input=n}\n::option[' + label + ']{value=1}\n::option[B]{value=2}\n:::\n'],
  ['select option', (label: string) => ':::select[Choice]{input=n}\n::option[' + label + ']{value=1}\n::option[B]{value=2}\n:::\n'],
] as const;

it.each(numericControlLabels)('preserves constant numeric %s label diagnostics', (_name, control) => {
  const base = calc.replace('total = 50 + sum(extras)', 'total = 50 + sum(extras)\ninput n = 1 in 0..2');
  for (const label of [':value[total]', ':other[:value[total]]', '$\\{{len(extras)}}$', '${{len(extras)}}$']) for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const content = control(label);
    const wrap = (body: string) => hidden ? ':::::when[0]\n' + body + ':::::\n' : body;
    const outside = renderActive(base + wrap(content));
    const result = renderActive(base + wrap('::::question{type=number}\n' + content + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n'), options);
    const diagnostics = (messages: typeof result.messages) => messages.map(({ severity, message }) => ({ severity, message }));
    expect(diagnostics(result.messages), label).toEqual('quizManifest' in options ? diagnostics(outside.messages) : []);
    expect(result.messages.every(message => !message.message.includes('quiz question:')), label).toBe(true);
    if ('quizManifest' in options && !outside.messages.some(message => message.severity === 'error')) expect(result.quiz?.groups).toHaveLength(1);
  }
});


it.each([
  [false, false], [false, true], [true, false], [true, true],
])('reports checkbox bindings before pruning (hidden=%s, optionLabel=%s)', (hidden, optionLabel) => {
  for (const options of [{}, { quizManifest: true }]) for (const title of ['Extras', ':value[total]']) {
    const control = ':::checkbox[' + (optionLabel ? 'Extras' : title) + ']{input=extras}\n::option[' + (optionLabel ? title : 'Ten') + ']{value=10}\n::option[Twenty]{value=20}\n:::\n';
    const question = '::::question{type=number}\n' + control + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' + question + ':::::\n' : question), options);
    const errors = result.messages.filter(message => message.severity === 'error');
    expect(errors).toEqual([expect.objectContaining({ line: hidden ? 8 : 7, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
    const native = renderActive(calc + (hidden ? ':::::when[0]\n' + control + ':::::\n' : control));
    const warnings = (messages: typeof result.messages) => messages.filter(message => message.severity !== 'error').map(message => message.message);
    expect(warnings(result.messages)).toEqual('quizManifest' in options ? warnings(native.messages) : []);
  }
});

it('keeps checkbox controls outside questions usable alongside a numeric quiz', () => {
  const result = renderActive(calc + ':::checkbox[Extras]{input=extras}\n::option[Ten]{value=10}\n::option[Twenty]{value=20}\n:::\n\n::::question{type=number}\nWhat is two?\n\n:answer[2]\n::::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([]);
  expect(result.html).toContain('active-input-checkbox');
  expect(result.quiz?.groups).toHaveLength(1);
});


it.each([':radio', '::radio', ':checkbox', '::checkbox', ':select', '::select', ':unknown', '::unknown', '::value', '::input', '::option'])('preserves unsupported %s literal labels inside quiz questions', form => {
  for (const label of [':value[total]', ':other[:value[total]]', '${{len(extras)}}$']) for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const content = form + '[' + label + ']{input=n}\n';
    const wrap = (body: string) => hidden ? ':::::when[0]\n' + body + ':::::\n' : body;
    const outside = renderActive(calc + wrap(content));
    const result = renderActive(calc + wrap('::::question{type=number}\n' + content + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n'), options);
    const diagnostics = (messages: typeof result.messages) => messages.map(({ severity, message }) => ({ severity, message }));
    expect(diagnostics(result.messages)).toEqual('quizManifest' in options ? diagnostics(outside.messages) : []);
    if ('quizManifest' in options && !hidden) {
      expect(result.quiz?.groups).toHaveLength(1);
      expect(result.html).toContain(content.trim());
    }
  }
});


it('still checks active display children of a supported inline mark', () => {
  const result = renderActive(calc + ':::question{type=number}\n:mark[:value[total]]{color=blue}\n\n:answer[1]\n:::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ severity: 'error', line: 7, column: 7, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});


it('still checks active display children of a quiz choice', () => {
  const result = renderActive(calc + ':::question{type=single}\nChoose\n\n::choice[:value[total]]{correct}\n::choice[Other]\n:::\n\n::quiz-submit[Check]\n', { quizManifest: true });
  expect(result.messages).toEqual([expect.objectContaining({ severity: 'error', line: 9, column: 10, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  expect(result.quiz).toBeUndefined();
});


it.each(['unknown', 'value'])('preserves literal %s containers inside quiz questions', name => {
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const content = ':::' + name + '[:value[total]]\nShown :value[total] and ${{len(extras)}}$\n:::\n';
    const wrap = (body: string) => hidden ? ':::::when[0]\n' + body + ':::::\n' : body;
    const outside = renderActive(calc + wrap(content));
    const result = renderActive(calc + wrap('::::question{type=number}\n' + content + '\n:answer[1]\n::::\n\n::quiz-submit[Check]\n'), options);
    const diagnostics = (messages: typeof result.messages) => messages.map(({severity, message}) => ({severity, message}));
    expect(diagnostics(result.messages)).toEqual('quizManifest' in options ? diagnostics(outside.messages) : []);
    if ('quizManifest' in options && !hidden) {
      expect(result.quiz?.groups).toHaveLength(1);
      expect(result.html).toContain(content.trim());
    }
  }
});

it.each(['note', 'details'])('still checks active content of a supported %s container', name => {
  const result = renderActive(calc + '::::question{type=number}\n:::' + name + '[Title]\n:value[total]\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n', {quizManifest: true});
  expect(result.messages).toEqual([expect.objectContaining({severity: 'error', line: 8, column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet'})]);
  expect(result.quiz).toBeUndefined();
});

it.each([['for x in extras do x', true], ['range(1, 3)', false]] as const)('checks a quiz table with rows=%s (#517)', (rows, reads) => {
  const question = '::::question{type=number}\n:::table[Rows]{from=0 rows="' + rows + '" limit=5}\n::col[A]{value=row}\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const result = renderActive(calc + question, { quizManifest: true });
  if (reads) expect(result.messages).toEqual([expect.objectContaining({ message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
  else expect(result.messages).toEqual([]);
});

it.each(['len(extras) > 0', 'total > 60'])('checks a :::when condition %s inside a quiz question', condition => {
  const question = '::::question{type=number}\nHow many?\n\n:::when[' + condition + ']\nA hint\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  for (const hidden of [false, true]) for (const options of [{}, { quizManifest: true }]) {
    const result = renderActive(calc + (hidden ? ':::::when[0]\n' : '') + question + (hidden ? ':::::\n' : ''), options);
    expect(result.messages).toEqual([expect.objectContaining({ line: 9 + Number(hidden), column: 1, message: 'quiz question: quizzes can\'t read the array input "extras" yet' })]);
    expect(result.quiz).toBeUndefined();
  }
});

it('names string and record inputs in a :::when inside a quiz question, and allows conditions a quiz can read', () => {
  const question = (condition: string) => '::::question{type=number}\nHow many?\n\n:::when[' + condition + ']\nA hint\n:::\n\n:answer[1]\n::::\n\n::quiz-submit[Check]\n';
  const inputs = '```calc\ninput n = 2 in 0..5\ninput city = "Oslo"\n```\n\n';
  expect(renderActive(inputs + question('city == "Oslo"'), { quizManifest: true }).messages)
    .toEqual([expect.objectContaining({ line: 9, message: 'quiz question: quizzes can\'t read the string input "city" yet' })]);
  expect(renderActive('```calc\ninput p = {a: 1} in {a: 0..5}\n```\n\n' + question('p.a > 0'), { quizManifest: true }).messages)
    .toEqual([expect.objectContaining({ message: 'quiz question: quizzes can\'t read the record input "p" yet' })]);
  const allowed = renderActive(inputs + question('n > 1'), { quizManifest: true });
  expect(allowed.messages).toEqual([]);
  expect(allowed.quiz?.groups).toHaveLength(1);
  expect(renderActive(calc + ':::when[total > 60]\nShown\n:::\n', { quizManifest: true }).messages).toEqual([]);
});
