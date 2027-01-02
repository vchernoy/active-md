/** How to call the command; also the message of a call that doesn't fit. */
export const USAGE = 'Usage: activemd check [--json] [--strict] [--timeout <ms>] <file.md|-> ...';
export const SCENARIO_USAGE = 'Usage: activemd check [--json] [--strict] [--timeout <ms>] --scenarios <file.json> <file.md|->';
export const MODULE_USAGE = 'Usage: activemd check [--json] [--strict] [--timeout <ms>] --modules <file.json> [--scenarios <file.json>] <file.md|->';

export const HELP = `${USAGE}
${SCENARIO_USAGE}
${MODULE_USAGE}

Checks ActiveMD documents: renders each one with its default values and prints the errors and warnings.
Works offline. Use - to read a document from standard input, and ./-name.md for a file whose name starts with a dash.

Options:
  --json     Print the result as JSON
  --strict   Exit with 1 on warnings too
  --timeout <ms>           Stop each document check after 1–600000 ms in a worker thread
  --scenarios <file.json>  Check typed scenarios for one document
  --modules <file.json>    Check one document with an explicit inline module snapshot
  --help     Print this help
  --version  Print the version

Exit codes: 0 no errors, 1 document, timeout or scenario failure, 2 wrong usage, unreadable file or invalid scenario or module schema.`;
