// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { readEditorLayout } from '../src/editor-layout';
afterEach(() => document.body.replaceChildren());

function editor(style: string): HTMLTextAreaElement {
  const source = document.createElement('textarea');
  source.style.cssText = style;
  Object.defineProperties(source, { clientWidth: { value: 300 }, clientHeight: { value: 200 } });
  document.body.append(source);
  return source;
}

it('reads the size, the line height and the styles that decide where the text wraps', () => {
  const layout = readEditorLayout(editor('font-size: 14px; line-height: 22.5px; padding: 16px 5px 7.5px 44px; tab-size: 2; word-break: break-all'));
  expect(layout).toMatchObject({ width: 300, height: 200, lineHeight: 22.5, paddingTop: 16, paddingBottom: 7.5 });
  expect(layout!.textStyles).toMatchObject({ fontSize: '14px', lineHeight: '22.5px', paddingTop: '16px', paddingRight: '5px',
    paddingBottom: '7.5px', paddingLeft: '44px', tabSize: '2', wordBreak: 'break-all' });
});

it('has no layout when the line height is not a length', () => {
  expect(readEditorLayout(editor('line-height: normal'))).toBeUndefined();
  expect(readEditorLayout(editor('line-height: 0px'))).toBeUndefined();
});
