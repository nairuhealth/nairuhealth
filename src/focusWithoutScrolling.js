let skipFocusReveal = 0;

export function focusRevealSuppressed() {
  return skipFocusReveal > 0;
}

export function focusWithoutScrolling(el) {
  if (!(el instanceof HTMLElement)) return;
  skipFocusReveal += 1;
  try {
    el.focus({ preventScroll: true });
  } finally {
    const release = () => { skipFocusReveal = Math.max(0, skipFocusReveal - 1); };
    if (typeof queueMicrotask === "function") queueMicrotask(release);
    else setTimeout(release, 0);
  }
}
