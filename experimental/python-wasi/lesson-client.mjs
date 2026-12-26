// Local-only authored lesson. No document-provided configuration or executable
// JavaScript. The installed package enforces the actual runtime boundary.
export function replayEvents(source, result) {
  if (typeof source !== 'string' || source.length > 8192 ||
      result?.status !== 'result' || typeof result.traceTruncated !== 'boolean' ||
      !Array.isArray(result.trace) || result.trace.length > 64) return null;
  const lines = source.split('\n');
  const events = Array.from(result.trace);
  if (!events.length || events.some(line => !Number.isSafeInteger(line) || line < 1 || line > lines.length)) return null;
  return events.map(line => ({ line, text: lines[line - 1] }));
}

function mountLesson(document, window) {
  const $ = id => document.getElementById(id);
  const source = $('source').textContent; // Exact fixed authored text; never a markup parser.
  let cache, active, generation = 0, trace = [], position = 0;
  const message = value => { $('status').textContent = value; };

  // Only the explicit Run path requests the packed browser module or config.
  function getRunner() {
    if (!cache) {
      const entry = {};
      cache = entry;
      entry.promise = Promise.all([import('/runner.mjs'), import('/config.mjs')])
        .then(([{createPythonRunner}, {default:config}]) => {
          // An obsolete dynamic import is not allowed to create a runner.
          if (cache !== entry) throw Error('Obsolete lesson run');
          entry.runtime = createPythonRunner(config);
          return entry.runtime;
        }).catch(error => { if (cache === entry) cache = undefined; throw error; });
    }
    return cache.promise;
  }
  function disposeRunner() {
    const previous = cache;
    cache = undefined;
    previous?.runtime?.dispose();
  }
  function showReplay() {
    const event = trace[position];
    $('position').textContent = event ? `Event ${position + 1} of ${trace.length} · line ${event.line}` : '';
    $('line').textContent = event?.text ?? '';
    $('previous').disabled = !event || position === 0;
    $('first').disabled = !event || position === 0;
    $('next').disabled = !event || position === trace.length - 1;
  }
  function clearResult(note='Run the lesson to record line events.') {
    $('output').textContent = '';
    $('errors').textContent = '';
    $('trace-note').textContent = note;
    trace = [];
    position = 0;
    showReplay();
  }
  function setBusy(busy) {
    $('run').disabled = busy;
    $('stop').disabled = !busy;
    $('reset').disabled = busy;
    $('n').disabled = busy;
  }
  $('run').addEventListener('click', async () => {
    if (active) return;
    const n = $('n').valueAsNumber;
    if (!Number.isSafeInteger(n) || n < 0 || n > 100) {
      clearResult();
      message('Choose an integer from 0 to 100.');
      return;
    }
    const ticket = ++generation;
    const controller = new AbortController();
    active = controller;
    clearResult();
    setBusy(true);
    message('Loading');
    try {
      const runtime = await getRunner();
      if (ticket !== generation) return;
      const result = await runtime.run({source, n, fixture:'', trace:true}, {
        signal:controller.signal,
        onRunning:() => { if (ticket === generation && !controller.signal.aborted) message('Executing'); },
      });
      if (ticket !== generation) return;
      if (controller.signal.aborted || result.status === 'stopped') {
        message('Stopped');
      } else if (result.status === 'result') {
        message(result.exit === 0 && !result.error ? 'Complete' : 'Program did not complete normally');
        $('output').textContent = result.output;
        $('errors').textContent = [result.stderr, result.error, result.truncated ? 'Output truncated at the runner limit.' : ''].filter(Boolean).join('\n');
        trace = replayEvents(source, result) ?? [];
        $('trace-note').textContent = !trace.length ? 'No usable line replay was returned.' :
          result.traceTruncated ? 'Trace is incomplete (at most 64 line events); later events are omitted.' : 'Step through the recorded line events.';
        showReplay();
      } else {
        // Do not display internal details or untrusted payloads on failures.
        message(result.status === 'timeout' ? 'Deadline exceeded' : 'Runner unavailable');
      }
    } catch {
      if (ticket === generation) message(controller.signal.aborted ? 'Stopped' : 'Runner unavailable');
    } finally {
      if (ticket === generation) { active = undefined; setBusy(false); }
    }
  });
  $('stop').addEventListener('click', () => {
    if (!active) return;
    active.abort();
    if (cache?.runtime) {
      cache.runtime.stop();
      message('Stopping');
    } else {
      // Dynamic imports cannot be aborted, but the obsolete import is not
      // allowed to create/run a guest after this cancel.
      ++generation;
      active = undefined;
      disposeRunner();
      setBusy(false);
      message('Stopped');
    }
  });
  $('reset').addEventListener('click', () => {
    if (active) return;
    $('n').value = '4';
    disposeRunner();
    clearResult();
    message('Idle');
  });
  $('n').addEventListener('input', () => { if (!active) { clearResult(); message('Idle'); } });
  $('previous').addEventListener('click', () => { if (position > 0) { position--; showReplay(); } });
  $('first').addEventListener('click', () => { position = 0; showReplay(); });
  $('next').addEventListener('click', () => { if (position + 1 < trace.length) { position++; showReplay(); } });
  window.addEventListener('pagehide', () => {
    ++generation;
    active?.abort();
    active = undefined;
    disposeRunner();
    setBusy(false);
    clearResult();
    message('Idle');
  });
}

if (typeof document !== 'undefined') mountLesson(document, window);
