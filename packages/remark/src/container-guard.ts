import type { Construct, Effects, Tokenize } from './micromark-constructs.js';
import type { NestedLine, NestedLines } from './nested-lines.js';
import type { TooDeep } from './nesting-limit.js';

/**
 * A list item asks whether its line is a thematic break, up to the end of the line: for `- - - … a`, at each marker.
 * What ends the first such run ends the others, so it is asked once.
 */
function askOnce(effects: Effects, line: NestedLine): Effects {
  return {
    ...effects,
    check: (construct, ok, nok) => (construct.name !== 'thematicBreak' ? effects.check(construct, ok, nok) : marker =>
      (line.isNoBreak(marker) ? nok(marker) : effects.check(construct, ok, code => { line.setNoBreak(marker); return nok(code); })(marker))),
  };
}

/** Starts a quote, list item or footnote, unless it would be too deep. */
const guardStart = ({ tokenize }: Construct, lines: NestedLines, tooDeep: TooDeep): Tokenize => function (effects, ok, nok) {
  const at = this.now();
  const line = lines.at(at.line);
  const asking = askOnce(effects, line);
  if (!line.fits(at.offset)) return tokenize.call(this, asking, code => { tooDeep.add(at); return nok(code); }, nok);
  return marker => tokenize.call(this, asking, code => { line.start(at.offset, marker); return ok(code); }, nok)(marker);
};

/** Finds on a line that one of them goes on. */
const guardContinuation = ({ tokenize }: Construct, lines: NestedLines): Tokenize => function (effects, ok, nok) {
  const line = lines.at(this.now().line);
  return tokenize.call(this, effects, code => { line.continue(); return ok(code); }, nok);
};

/** The construct of a quote, list item or footnote, which counts its levels and refuses those that are too deep. */
export function guardContainer(construct: Construct, lines: NestedLines, tooDeep: TooDeep): Construct {
  const { continuation } = construct;
  return {
    ...construct,
    tokenize: guardStart(construct, lines, tooDeep),
    ...(continuation ? { continuation: { ...continuation, tokenize: guardContinuation(continuation, lines) } } : {}),
  };
}
