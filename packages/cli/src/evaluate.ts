import { DEFAULT_LIMITS, pageStepsUsed, prepareModules, withinPage, type ModuleEntry } from '@vchernoy/calc';
import { renderActive, type RenderMessage } from '@vchernoy/remark-active';
import { runScenarios, skippedScenarios, SCENARIO_LIMITS, type Scenario, type ScenarioResult } from './scenarios.js';

export type StandardResult = { messages: RenderMessage[] } | { error: string };
export type ExplicitResult = { messages: RenderMessage[]; results?: ScenarioResult[] } | { error: string };

export type WorkerJob =
  | { kind: 'standard'; source: string }
  | { kind: 'explicit'; source: string; entries?: ModuleEntry[] | undefined; scenarios?: Scenario[] | undefined; strict: boolean };

export type WorkerReply =
  | { kind: 'ready' }
  | { kind: 'standard'; result: StandardResult }
  | { kind: 'explicit'; result: ExplicitResult };

export function evaluateStandard(source: string): StandardResult {
  try {
    return { messages: renderActive(source, { locale: 'en-US', output: 'htmlAndMathml', quizManifest: true }).messages };
  } catch {
    return { error: 'Cannot render Markdown input.' };
  }
}

export function evaluateExplicit(
  source: string,
  entries: ModuleEntry[] | undefined,
  scenarios: Scenario[] | undefined,
  strict: boolean,
): ExplicitResult {
  const limits = scenarios ? SCENARIO_LIMITS : DEFAULT_LIMITS;
  try {
    return withinPage(limits, (): ExplicitResult => {
      // Preparation, combined render and all scenarios belong to one bounded page.
      let modules: Extract<ReturnType<typeof prepareModules>, { ok: true }> | undefined;
      if (entries) {
        try {
          const prepared = prepareModules(entries, limits);
          if (!prepared.ok || pageStepsUsed() >= 1) return { error: 'Cannot prepare module snapshot.' };
          modules = prepared;
        } catch {
          return { error: 'Cannot prepare module snapshot.' };
        }
      }
      const { messages: rawMessages, program } = renderActive(source, {
        locale: 'en-US', output: 'htmlAndMathml', quizManifest: true, limits,
        ...(modules ? { modules } : {}),
      });
      // Even a diagnostic at an authored document position can quote a value
      // resolved from the module snapshot (for example a choice domain).
      // Module mode therefore withholds ALL renderer message text, not just
      // diagnostics whose source is a module. Keep severity and available
      // numeric document coordinates; no-module output is unchanged.
      const messages = modules ? rawMessages.map(({ severity, line, column }): RenderMessage => ({
        severity, message: 'Diagnostic details withheld for module-enabled check.',
        ...(line != null ? { line } : {}), ...(column != null ? { column } : {}),
      })) : rawMessages;
      if (modules && pageStepsUsed() >= 1)
        messages.push({ severity: 'error', message: 'Module check work limit exceeded.' });
      const blocked = messages.some(({ severity }) => severity === 'error' || strict);
      return { messages, ...(scenarios ? { results: blocked ? skippedScenarios(scenarios) : runScenarios(program, scenarios) } : {}) };
    });
  } catch {
    return { error: 'Cannot render Markdown input.' };
  }
}
