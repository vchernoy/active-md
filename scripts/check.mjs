import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const usage = 'Usage: node scripts/check.mjs [--json] <file.md|->';

export async function check(args, read = readFileSync) {
  const json = args.includes('--json');
  const files = args.filter(arg => arg !== '--json');
  const fail = message => ({ code: 2, output: json ? JSON.stringify({ error: message }) : message });
  const [file] = files;
  if (!file || files.length !== 1 || args.length > 2 || (file.startsWith('-') && file !== '-')) {
    return fail(usage);
  }

  let renderActive;
  try {
    ({ renderActive } = await import('@vchernoy/remark-active'));
  } catch {
    return fail('Cannot load the renderer. Run npm ci and npm run build first.');
  }
  let source;
  try {
    source = read(file === '-' ? 0 : file, 'utf8');
  } catch {
    return fail('Cannot read Markdown input.');
  }

  try {
    const { messages } = renderActive(source, { locale: 'en-US', output: 'htmlAndMathml', quizManifest: true });
    const code = messages.some(m => m.severity === 'error') ? 1 : 0;
    if (json) return { code, output: JSON.stringify({ messages }) };
    const lines = messages.map(({ line, column, severity, message }) =>
      [line, column, severity, message].filter(part => part != null).join(': '));
    return { code, output: lines.join('\n') || 'OK' };
  } catch {
    return fail('Cannot render Markdown input.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, output } = await check(process.argv.slice(2));
  process.stdout.write(output + '\n');
  process.exitCode = code;
}
