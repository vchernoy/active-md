import { MAX_ROWS } from './generated-rows.js';

/** A line chart's numbers, as on the page (`data-active-line-values`): generated rows, shown row numbers, and per series a value per shown row (undefined: a gap). */
export type LineData = { count: number; rows: number[]; values: (number | undefined)[][] };

/** `count|row,row,…|v,v,,v;v,…`: an empty value is a gap. */
export function lineValuesAttribute(d: LineData): string {
  return `${d.count}|${d.rows.join(',')}|${d.values.map(s => s.map(v => (v === undefined ? '' : String(v))).join(',')).join(';')}`;
}

/** Parses `data-active-line-values` strictly: undefined unless it has `series` series of finite numbers or gaps, one per shown row. */
export function parseLineValues(raw: unknown, series: number): LineData | undefined {
  if (typeof raw !== 'string' || raw.length > 200_000) return undefined;
  const parts = raw.split('|');
  if (parts.length !== 3) return undefined;
  const isInt = (s: string) => /^\d{1,3}$/.test(s);
  if (!isInt(parts[0]!)) return undefined;
  const count = Number(parts[0]);
  if (count < 1 || count > MAX_ROWS) return undefined;
  const rowTexts = parts[1]!.split(',');
  if (!rowTexts.every(isInt)) return undefined;
  const rows = rowTexts.map(Number);
  if (rows.some((r, i) => r >= count || (i > 0 && r <= rows[i - 1]!))) return undefined;
  const lists = parts[2]!.split(';');
  if (lists.length !== series) return undefined;
  const values: (number | undefined)[][] = [];
  for (const list of lists) {
    const texts = list.split(',');
    if (texts.length !== rows.length) return undefined;
    const out: (number | undefined)[] = [];
    for (const t of texts) {
      if (t === '') { out.push(undefined); continue; }
      if (!/^-?[\d.]+(e[+-]?\d+)?$/.test(t)) return undefined;
      const v = Number(t);
      if (!Number.isFinite(v)) return undefined;
      out.push(v);
    }
    values.push(out);
  }
  return { count, rows, values };
}
