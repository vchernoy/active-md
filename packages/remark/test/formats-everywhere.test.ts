import { expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderActive } from '../src/index.js';

// One set of format specs for every place a number is shown (#144, #151).
const calc = '```calc\ninput us = 60 in 0..100\nrate = 7.25\n```\n\n';
const outputs = (md: string) => {
  const r = renderActive(calc + md, { locale: 'en-US' });
  expect(r.messages).toEqual([]);
  const d = new JSDOM(r.html).window.document;
  return {
    outputs: [...d.querySelectorAll('output, .active-chart-share')].map(o => o.textContent),
    math: [...d.querySelectorAll('annotation')].map(a => a.textContent!.replace(/\s+/g, '')),
    labels: [...d.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label')),
  };
};

it.each([
  ['pct', '60%', '7%'],
  ['pct:1', '60.0%', '7.3%'],
  ['fixed:2', '60.00', '7.25'],
  ['int', '60', '7'],
])('format %s gives the same text in :value, {{…}}, a label, the slider and a pie', (spec, us, rate) => {
  expect(outputs(`:value[us]{format=${spec}}`).outputs).toEqual([us]);
  expect(outputs(`:slider{input=us format=${spec}}`).outputs).toEqual([us]);
  expect(outputs(`$$x = {{us | ${spec}}}$$`).math[0]).toBe(`x={${us.replace('%', '\\%')}}`);
  expect(outputs(`:edit[Rate {{rate | ${spec}}}]{input=us}`).labels).toContain(`Rate ${rate}`);
  expect(outputs(`:::pie[P]{labels=value format=${spec}}\n::slice[US]{value=us}\n::slice[Rest]{value="100 - us"}\n:::`).outputs[0]).toBe(us);
});

it('percent is for fractions and pct for numbers already in percent', () => {
  const calcShare = '```calc\ninput share = 0.6 in 0..1\n```\n\n';
  const r = renderActive(calcShare + ':value[share]{format=percent} :value[share * 100]{format=pct}', { locale: 'en-US' });
  expect(r.messages).toEqual([]);
  expect([...new JSDOM(r.html).window.document.querySelectorAll('output')].map(o => o.textContent)).toEqual(['60%', '60%']);
});
