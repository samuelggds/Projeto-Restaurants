import assert from 'node:assert/strict';
import test from 'node:test';
import { assessStage, percentileMs, ratePerSecond, retainedHeapAssessment } from './runtimePerformanceMetrics.js';

const healthy = { scheduled: 30, submitted: 30, succeeded: 30, failed: 0, createP95Ms: 100,
  readP95Ms: 50, generatorP95Ms: 1, loopP99Ms: 20, generatorLimited: false, rateLimited: 0 };

test('performance report separates offered, successful and saturated stages', () => {
  assert.equal(ratePerSecond(30, 1000), 30);
  assert.equal(ratePerSecond(0, 1000), 0);
  assert.equal(percentileMs([10, 20, 30, 100], 0.95), 100);
  assert.deepEqual(assessStage(healthy), { passed: true, reasons: [] });
  assert.deepEqual(assessStage({...healthy, loopP99Ms: 251}).reasons, ['api-event-loop-p99']);
  assert.ok(assessStage({...healthy, submitted: 15, succeeded: 15, generatorLimited: true}).reasons.includes('generator-limit'));
  assert.ok(assessStage({...healthy, succeeded: 29, failed: 1, rateLimited: 1}).reasons.includes('http-rate-limit'));
});

test('retained heap alarm distinguishes sustained large growth from temporary allocation', () => {
  const mb = 1024 * 1024;
  assert.equal(retainedHeapAssessment([100, 110, 102].map(n => n * mb)).exceeded, false);
  assert.equal(retainedHeapAssessment([100, 200, 105].map(n => n * mb)).exceeded, false);
  assert.equal(retainedHeapAssessment([100, 170, 180].map(n => n * mb)).exceeded, true);
  assert.throws(() => retainedHeapAssessment([100, 200]), /at least three/u);
});
