import { isName } from './name-syntax.js';
import { InvalidModule } from './plain-data.js';

/** Collects the text of modules, one after another, within the source limit that they share. */
export type ModuleWriter = {
  write(text: string): void;
  /** `key`, if it is a Calc name. One that is too long for what is left of the limit is refused unread. */
  checkName(key: unknown): string;
  /** The text written since the last call: one module. */
  take(): string;
};

export function createModuleWriter(limit: number): ModuleWriter {
  let remaining = limit, text = '';
  return {
    write: s => {
      if ((remaining -= s.length) < 0) throw new InvalidModule('modules exceed the Calc source limit');
      text += s;
    },
    checkName: key => {
      if (typeof key === 'string' && key.length <= remaining && isName(key)) return key;
      throw new InvalidModule('expected a Calc identifier within the source limit');
    },
    take: () => {
      const written = text;
      text = '';
      return written;
    },
  };
}
