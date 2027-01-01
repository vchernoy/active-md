import { DEFAULT_LIMITS, type Limits, type PreparedModules } from '@vchernoy/calc';
import { calcId, type CalcBlock } from './calc-blocks.js';

/** The public Calc modules that a host passes to a render. */
export type ModuleSnapshot = Extract<PreparedModules, { ok: true }>;

export type ModuleBlocks = {
  blocks: CalcBlock[];
  /** The module that each block comes from, by the block's ID. */
  names: ReadonlyMap<string, string>;
};

const PREFIX = 'module:';
const NOT_A_SNAPSHOT = 'Expected a successful public Calc module snapshot from prepareModules';

/**
 * The blocks of the host's modules, or why the snapshot can't be used. A JavaScript host can pass anything, and every
 * block is sent to readers, so only a frozen result of prepareModules is accepted.
 *
 * The runtime restores positional calc-N IDs from data-active-calc. The server uses those same IDs, and keeps the
 * module names only for the author's messages.
 */
export function readModuleSnapshot(snapshot: ModuleSnapshot | undefined, limits: Limits = DEFAULT_LIMITS): ModuleBlocks | { problem: string } {
  const blocks: CalcBlock[] = [];
  const names = new Map<string, string>();
  if (snapshot === undefined) return { blocks, names };
  if (snapshot?.ok !== true || !Array.isArray(snapshot.blocks) || !Object.isFrozen(snapshot.blocks)) return { problem: NOT_A_SNAPSHOT };
  if (snapshot.blocks.length > limits.maxDefinitions) return { problem: 'too many definitions in the module snapshot' };
  for (const block of snapshot.blocks) {
    if (!Object.isFrozen(block) || typeof block?.id !== 'string' || !block.id.startsWith(PREFIX) || typeof block.text !== 'string') return { problem: NOT_A_SNAPSHOT };
    const name = block.id.slice(PREFIX.length);
    if (!block.text.startsWith(`module ${name} {\n`) || !block.text.endsWith('\n}')) return { problem: NOT_A_SNAPSHOT };
    const id = calcId(blocks.length);
    blocks.push({ id, text: block.text, line: 1 });
    names.set(id, name);
  }
  return { blocks, names };
}
