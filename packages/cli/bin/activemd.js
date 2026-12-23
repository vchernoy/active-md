#!/usr/bin/env node
// A file of its own, so that it runs through the symlink npm makes for a command.
// Loads the rest here to turn a broken install into one line instead of a stack trace.
const args = process.argv.slice(2);
let run;
try {
  ({ run } = await import('../dist/check.js'));
} catch (cause) {
  const error = `Cannot load the renderer (${cause?.code ?? cause?.name}). Install the command again; in the active-md repository, run npm ci and npm run build.`;
  run = () => ({ code: 2, output: args.includes('--json') ? JSON.stringify({ error }) : error });
}
const { code, output } = await run(args);
process.exitCode = code;
// The reader of a pipe can close it early (activemd … | head).
process.stdout.on('error', () => { process.exitCode = 2; });
process.stdout.write(output + '\n');
