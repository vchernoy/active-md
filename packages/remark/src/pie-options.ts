import { parseFormat, type Format } from '@vchernoy/calc';
import type { ContainerDirective } from 'mdast-util-directive';
import { PIE_LABELS, type PieLabels } from './pie-texts.js';

type PercentFormat = Format & { kind: 'percent' };
/** The options of a :::pie (#143). `share` is the format of its percentages, `format` that of its values. */
export type PieOptions = { labels: PieLabels; share: PercentFormat; format: Format };
type Attributes = NonNullable<ContainerDirective['attributes']>;

/** Reads the options of a pie, or gives a message. */
export function readPieOptions(attrs: Attributes): PieOptions | string {
  if (Object.keys(attrs).some(key => !['labels', 'share', 'digits', 'format'].includes(key))) return 'pie accepts only labels, share (or digits), and format';
  const labels = (attrs.labels ?? 'percent') as PieLabels;
  if (!PIE_LABELS.includes(labels)) return `unknown labels "${attrs.labels ?? ''}" (use percent, value, both or none)`;
  const share = readShare(attrs, labels);
  if (typeof share === 'string') return share;
  const format = readFormat(attrs, labels);
  if (typeof format === 'string') return format;
  return { labels, share, format };
}

/** The percentages: share=percent:N (#151), or the older digits=N, which means the same. */
function readShare({ share, digits }: Attributes, labels: PieLabels): PercentFormat | string {
  if (share === undefined && digits === undefined) return { kind: 'percent', digits: 0 };
  if (share !== undefined && digits !== undefined) return 'use share=percent:N or digits=N, not both';
  if (labels !== 'percent' && labels !== 'both') return `${share !== undefined ? 'share' : 'digits'} sets how percentages are shown; it needs labels=percent or labels=both`;
  if (share === undefined) return /^\d{1,2}$/.test(digits ?? '') && Number(digits) <= 15 ? { kind: 'percent', digits: Number(digits) } : 'digits must be a whole number from 0 to 15';
  const parsed = parseFormat(share ?? undefined);
  if (typeof parsed === 'string') return parsed;
  return parsed.kind === 'percent' ? parsed : 'share is a fraction of the total: use share=percent or share=percent:N';
}

function readFormat({ format }: Attributes, labels: PieLabels): Format | string {
  if (format === undefined) return { kind: 'auto' };
  if (labels !== 'value' && labels !== 'both') return 'format sets how values are shown; it needs labels=value or labels=both';
  return parseFormat(format ?? undefined);
}

/** The attributes of the chart's figure that carry its options to the runtime. */
export function pieOptionProperties(attrs: Attributes, { labels, share }: PieOptions): Record<string, string | string[]> {
  return {
    className: ['active-chart', 'active-pie'], dataActiveChart: 'pie', dataActivePieLabels: labels,
    ...(attrs.share !== undefined || attrs.digits !== undefined ? { dataActivePieShare: `percent:${share.digits}` } : {}),
    ...(attrs.format !== undefined ? { dataActiveFormat: attrs.format ?? '' } : {}),
  };
}
