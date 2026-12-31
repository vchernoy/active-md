type StepButtons = { up: HTMLButtonElement; down: HTMLButtonElement };

const steppers = new WeakMap<HTMLInputElement, StepButtons>();

/** The mouse step buttons a formatted box gets, since browsers draw arrows only on type="number" (#197). */
export const stepButtons = (input: HTMLInputElement): StepButtons | undefined => steppers.get(input);

/**
 * Two step buttons inside a formatted box's right edge, like the native number-box arrows. A press steps once,
 * holding repeats. They are mouse and touch affordances only: skipped by Tab and hidden from assistive technology,
 * because the spin button already steps with ArrowUp/ArrowDown. Returns the cleanup that restores the markup.
 */
export function addStepper(input: HTMLInputElement, stepBy: (direction: 1 | -1) => void): () => void {
  const doc = input.ownerDocument;
  const wrap = doc.createElement('span');
  wrap.className = 'active-stepped';
  const stepper = doc.createElement('span');
  stepper.className = 'active-stepper';
  stepper.setAttribute('aria-hidden', 'true');
  const button = (direction: 1 | -1): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.tabIndex = -1;
    b.className = direction === 1 ? 'active-step-up' : 'active-step-down';
    b.dataset.activeStep = direction === 1 ? 'up' : 'down';
    return b;
  };
  const up = button(1), down = button(-1);
  stepper.append(up, down);
  input.replaceWith(wrap);
  wrap.append(input, stepper);
  steppers.set(input, { up, down });

  let delay: ReturnType<typeof setTimeout> | undefined;
  let repeat: ReturnType<typeof setInterval> | undefined;
  const stop = (): void => { clearTimeout(delay); clearInterval(repeat); delay = repeat = undefined; };
  const press = (event: Event): void => {
    const target = (event.target as Element | null)?.closest<HTMLButtonElement>('button[data-active-step]');
    if (!target || target.disabled || (event as PointerEvent).button > 0) return;
    // Keep the caret and focus in the box (no focus ring on a hidden button, no text selection while holding);
    // a tap leaves focus alone so a phone doesn't open its keyboard.
    event.preventDefault();
    if ((event as PointerEvent).pointerType !== 'touch') input.focus({ preventScroll: true });
    const direction = target.dataset.activeStep === 'up' ? 1 : -1;
    stop();
    stepBy(direction);
    delay = setTimeout(() => {
      repeat = setInterval(() => { if (target.disabled) stop(); else stepBy(direction); }, 60);
    }, 400);
  };
  stepper.addEventListener('pointerdown', press);
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) stepper.addEventListener(type, stop);
  doc.defaultView?.addEventListener('blur', stop);
  // Like a number box in Chromium: while the box has focus, the wheel or a trackpad swipe over it steps once per
  // event, up for away from the reader. An unfocused box lets the page scroll, and pinch-zoom (ctrlKey) passes.
  const wheel = (event: WheelEvent): void => {
    if (doc.activeElement !== input || event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    stepBy(event.deltaY < 0 ? 1 : -1);
  };
  wrap.addEventListener('wheel', wheel, { passive: false });
  return () => {
    stop();
    wrap.removeEventListener('wheel', wheel);
    doc.defaultView?.removeEventListener('blur', stop);
    steppers.delete(input);
    wrap.replaceWith(input);
  };
}
