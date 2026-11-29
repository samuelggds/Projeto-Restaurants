export const PERFORMANCE_LIMITS = {
  createP95Ms: 2000,
  readP95Ms: 1000,
  generatorP95Ms: 250,
  loopP99Ms: 250,
  maxPending: 300,
  retainedHeapFloorBytes: 64 * 1024 * 1024,
  retainedHeapFraction: 0.5,
} as const;

export function percentileMs(values: readonly number[], fraction: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]);
}

export function ratePerSecond(count: number, durationMs: number) {
  return Math.round(count * 100_000 / Math.max(1, durationMs)) / 100;
}

export function retainedHeapAssessment(samples: readonly number[]) {
  if (samples.length < 3 || samples.some(value => !Number.isFinite(value) || value <= 0))
    throw new Error('Retained heap assessment requires at least three valid post-GC samples.');
  const baseline = samples[0];
  const final = samples[samples.length - 1];
  const growthBytes = final - baseline;
  const budgetBytes = Math.max(PERFORMANCE_LIMITS.retainedHeapFloorBytes,
    Math.round(baseline * PERFORMANCE_LIMITS.retainedHeapFraction));
  const persistentGrowth = samples.slice(1).every(value => value > baseline + budgetBytes);
  return { baseline, final, growthBytes, budgetBytes, persistentGrowth,
    exceeded: growthBytes > budgetBytes && persistentGrowth };
}

export type StageMetrics = {
  scheduled: number; submitted: number; succeeded: number; failed: number;
  createP95Ms: number; readP95Ms: number; generatorP95Ms: number;
  loopP99Ms: number; generatorLimited: boolean; rateLimited: number;
};

export function assessStage(stage: StageMetrics) {
  const reasons: string[] = [];
  if (stage.generatorLimited || stage.submitted !== stage.scheduled ||
      stage.generatorP95Ms > PERFORMANCE_LIMITS.generatorP95Ms)
    reasons.push('generator-limit');
  if (stage.rateLimited) reasons.push('http-rate-limit');
  if (stage.failed || stage.succeeded !== stage.submitted) reasons.push('request-errors');
  if (stage.createP95Ms > PERFORMANCE_LIMITS.createP95Ms) reasons.push('create-p95');
  if (stage.readP95Ms > PERFORMANCE_LIMITS.readP95Ms) reasons.push('read-p95');
  if (stage.loopP99Ms > PERFORMANCE_LIMITS.loopP99Ms) reasons.push('api-event-loop-p99');
  return { passed: reasons.length === 0, reasons };
}
