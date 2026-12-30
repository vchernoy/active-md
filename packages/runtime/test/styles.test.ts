import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ACTIVE_STYLES, activeStyle } from '../src/index.js';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('every listed style is known; unknown or corrupt values are plain', () => {
  expect(ACTIVE_STYLES.map(style => style.id)).toEqual(['plain', 'sketch', 'brutal', 'notebook', 'chalkboard', 'paper', 'technical', 'contrast']);
  for (const style of ACTIVE_STYLES) expect(activeStyle(style.id)).toBe(style.id);
  for (const value of [null, undefined, '', 'Sketch', 'brutal ', 'url(x)', 1, {}]) expect(activeStyle(value)).toBe('plain');
});

test('styles.css styles every listed style, requests nothing, and sketch.css stays an alias', () => {
  for (const style of ACTIVE_STYLES.filter(style => style.id !== 'plain')) expect(css).toContain(`[data-active-style="${style.id}"]`);
  expect(css).not.toMatch(/url\((?!"data:)/);
  expect(css).not.toMatch(/@import|@font-face/);
  expect(readFileSync(new URL('../sketch.css', import.meta.url), 'utf8')).toContain('@import "./styles.css";');
});

test('action buttons and groups share the quiz theme, including legacy sketch', () => {
  expect(css).toContain(':is(.active-quiz-check, .active-apply)');
  expect(css).toContain(':is(.active-question, .active-controls)');
  expect(css).toContain('.active-stepper > button');
});

test('profile ids and offline drawing tokens remain stable for hosts', () => {
  expect(ACTIVE_STYLES.slice(-3).map(s => s.label)).toEqual(['Paper', 'Technical', 'High Contrast']);
  expect(css).toContain('--sketch-stroke: url("data:image/svg+xml,');
  expect(css).toContain('font-variant-numeric: tabular-nums');
});
