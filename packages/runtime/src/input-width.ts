/**
 * Character budget for a plain number box, set by `mount` as `--active-input-ch` on the element.
 * With both bounds: the longest bound or starting value plus one, 3..12. Without both: 8, or more
 * when the starting value needs it, up to 12 (#268). Formatted boxes use `boxWidth`.
 */
export function inputWidth(min: string, max: string, value: string, step: string): number {
  // Without both bounds the box can't know how long a value gets: 8 characters, or more when the start needs it.
  // A formatted box uses the same rule (boxWidth), so the two kinds of box line up.
  if (!min.trim() || !max.trim() || !Number.isFinite(Number(min)) || !Number.isFinite(Number(max)))
    return Math.max(8, Math.min(12, value.trim().length + 1));
  const decimals = (text: string): number => {
    const [mantissa = '', exponent = '0'] = text.toLowerCase().split('e');
    return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent));
  };
  const precision = Math.min(20, Math.max(...[min, max, value, step].filter(text => text.trim() && Number.isFinite(Number(text))).map(decimals)));
  const length = (text: string): number => {
    const number = Number(text);
    if (!text.trim() || !Number.isFinite(number)) return 0;
    // Large exponential values already exceed the maximum useful input width.
    if (Math.abs(number) >= 1e12) return 12;
    return number.toFixed(precision).length;
  };
  return Math.max(3, Math.min(12, Math.max(length(min), length(max), length(value)) + 1));
}
