/* What an author can write in a flowchart, and how much. */

export const MAX_FLOW_NODES = 40;
export const MAX_FLOW_EDGES = 80;
export const MAX_FLOW_LAYERS = 12;
/** Nodes per layer (the grid's columns, or rows with direction=right). */
export const MAX_FLOW_WIDTH = 8;
export const MAX_FLOW_LABEL = 80;
export const MAX_FLOW_PLACEHOLDERS = 4;
export const FLOW_ID = /^[a-z][a-z0-9_-]{0,31}$/;

export type FlowShape = 'box' | 'round' | 'diamond';
export const FLOW_SHAPES: readonly FlowShape[] = ['box', 'round', 'diamond'];
export type FlowDirection = 'down' | 'right';
export const FLOW_DIRECTIONS: readonly FlowDirection[] = ['down', 'right'];
