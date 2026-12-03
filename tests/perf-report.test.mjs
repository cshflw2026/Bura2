import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPerfReportState,
  resetPerfReportState,
  recordPerfFrame,
  percentileFromSorted,
  computePerfReport,
  formatPerfReportText,
} from '../src/perf-report.js';

test('perf report computes exact average, FPS, p95, p99, and worst frame ms on synthetic data', () => {
  const state = createPerfReportState(256, 60000);
  // Push 100 shuffled frames spanning 1.00 .. 100.00 ms
  for (let i = 0; i < 100; i++) {
    const val = ((i * 37) % 100) + 1;
    assert.equal(recordPerfFrame(state, val), true);
  }
  const rep = computePerfReport(state, {
    qualityTier: 'medium',
    dpr: 1.25,
    resScale: 0.85,
    drawCalls: 112,
    triangles: 98400,
    activeRagdolls: 5,
  });

  assert.equal(rep.sampleCount, 100);
  assert.equal(rep.avgMs, 50.5);
  assert.ok(Math.abs(rep.fps - 1000 / 50.5) < 1e-6);
  assert.equal(rep.p95Ms, 95);
  assert.equal(rep.p99Ms, 99);
  assert.equal(rep.worstMs, 100);
  assert.equal(rep.over33Pct, 67);
  assert.equal(rep.qualityTier, 'medium');
  assert.equal(rep.dpr, 1.25);
  assert.equal(rep.resScale, 0.85);
  assert.equal(rep.drawCalls, 112);
  assert.equal(rep.triangles, 98400);
  assert.equal(rep.activeRagdolls, 5);

  const text = formatPerfReportText(rep, {
    title: 'Izvještaj performansi',
    avg: 'Prosjek',
    p95: '95. percentil',
    p99: '99. percentil',
    worst: 'Najgori okvir',
    over33: 'Okviri > 33 ms',
    quality: 'Kvaliteta',
    qualityValue: 'Srednja',
    dpr: 'DPR',
    draws: 'Pozivi crtanja',
    tris: 'Trokuti',
    ragdolls: 'Aktivni ragdollovi',
  });
  assert.match(text, /95\.00 ms/);
  assert.match(text, /99\.00 ms/);
  assert.match(text, /100\.00 ms/);
  assert.match(text, /Okviri > 33 ms: 67\.0%/);
  assert.match(text, /85%/);
  assert.match(text, /Aktivni ragdollovi: 5/);
});

test('perf ring buffer evicts frames older than 60s window and wraps cleanly without allocations', () => {
  const state = createPerfReportState(128, 60000);
  // Push 40 spikes of 1000 ms (40s), then 60 fast frames of 1000 ms (60s) -> only last 60 frames remain in 60s window
  for (let i = 0; i < 40; i++) recordPerfFrame(state, 500); // 20s
  for (let i = 0; i < 40; i++) recordPerfFrame(state, 1000); // +40s = 60s
  for (let i = 0; i < 60; i++) recordPerfFrame(state, 1000); // total 120s -> oldest 60s evicted

  const rep = computePerfReport(state);
  assert.equal(rep.sampleCount, 60);
  assert.equal(rep.avgMs, 1000);
  assert.equal(rep.worstMs, 1000);

  resetPerfReportState(state);
  assert.equal(computePerfReport(state).sampleCount, 0);
  assert.equal(percentileFromSorted(new Float32Array(0), 0, 0.95), 0);
  assert.equal(recordPerfFrame(state, -5), false);
  assert.equal(recordPerfFrame(state, NaN), false);
});
