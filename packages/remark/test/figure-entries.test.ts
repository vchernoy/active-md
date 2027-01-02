import { expect, it } from 'vitest';
import * as chart from '../src/chart.js';
import * as flow from '../src/flow.js';
import * as visuals from '../src/visuals.js';

/* Hosts and the runtime import these entries of the package. The code inside the package imports the modules behind them. */
it.each([
  ['chart', chart, 'BAR_DIRECTIONS BAR_LABELS BAR_STACKS CHART_COLORS MAX_BARS MAX_BAR_ITEMS MAX_SEGMENTS MAX_SLICES MIN_BAR_WIDTH MISSING_TEXT NOTHING_SHOWN PIE_LABELS STACK_LABELS '
    + 'barLayout barRect barState barSvg barTextHidden barTexts parseSliceColor pieShapes pieState pieSvg pieTexts shownBarLayout shownBy sliceColor stackLayout stackState stackSvg stackTexts zeroLine'],
  ['flow', flow, 'FLOW_DIRECTIONS FLOW_ID FLOW_SHAPES MAX_FLOW_EDGES MAX_FLOW_LABEL MAX_FLOW_LAYERS MAX_FLOW_NODES MAX_FLOW_PLACEHOLDERS MAX_FLOW_WIDTH '
    + 'flowEdgesAttribute flowGeometry flowLayout flowMetrics flowPorts flowSvg isBackEdge parseFlowEdges parseFlowSize'],
  ['visuals', visuals, 'MAX_GRID MAX_GRID_CELLS MAX_MARKS MAX_NUMBERLINE_ITEMS MAX_TICKS SHAPE_ARGS SHAPE_LABEL SHAPE_NAMES '
    + 'colorOf drawingSvg gridFilled isDrawing numberLine shapeDrawing shapeProblem shapeText thirdSide ticksOf'],
])('%s exports what it did before its parts got modules of their own', (_, entry, names) => {
  expect(Object.keys(entry).sort().join(' ')).toBe(names);
});
