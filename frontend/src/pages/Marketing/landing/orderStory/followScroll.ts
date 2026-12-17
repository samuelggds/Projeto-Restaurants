// Progress is in story units. Only smooth nearby input, never replay a jump to a different chapter.
export function followScroll(
  current: number,
  target: number,
  elapsedMs: number,
  unit: number,
  touch: boolean,
) {
  const delta = target - current;
  if (Math.abs(delta) > 0.75) return target;

  // Exponential decay gives the same response at 60 and 120 Hz. Touch already has native inertia.
  const remaining = delta * Math.exp(-elapsedMs / (touch ? 32 : 58));
  return Math.abs(remaining * unit) < 0.5 ? target : target - remaining;
}
