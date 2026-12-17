import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { cleanUsage, getDashboard } from '../usage.mjs';

const source = JSON.parse(await readFile(new URL('../data/service-usage.json', import.meta.url), 'utf8'));

test('the supplied export preserves usable metrics and leaves the ambiguous service-day missing', () => {
  const dataset = cleanUsage(source);
  assert.equal(dataset.rows.length, 239);
  assert.equal(dataset.services.length, 8);
  assert.deepEqual(dataset.issues, {
    invalidRows: 0, duplicates: 1, conflicts: 1, missingLatency: 2, unknownCost: 1,
  });
  const october19 = dataset.rows.filter(row => row.date === '2026-10-19');
  assert.equal(october19.find(row => row.service === 'payments-api').requests, 95_398);
  assert.equal(october19.some(row => row.service === 'web-gateway'), false);
  const searchCost = dataset.rows.find(row => row.service === 'search' && row.date === '2026-10-09');
  assert.equal(searchCost.cost_cents, null);
  assert.equal(searchCost.requests, 273_809);
  const mediaLatency = dataset.rows.find(row => row.service === 'media-resize' && row.date === '2026-10-05');
  assert.equal(mediaLatency.p95_ms, null);
  assert.equal(mediaLatency.cost_cents, 7_688);
});

test('the service and range filters scope every total and the error rate is weighted by traffic', () => {
  const dashboard = getDashboard(cleanUsage(source), { service: 'search', days: 7 });
  assert.equal(dashboard.start, '2026-10-24');
  assert.equal(dashboard.end, '2026-10-30');
  assert.equal(dashboard.services.length, 1);
  assert.equal(dashboard.rows.length, 7);
  const requests = dashboard.rows.reduce((total, row) => total + row.requests, 0);
  const errors = dashboard.rows.reduce((total, row) => total + row.errors, 0);
  assert.equal(dashboard.overview.errorRate, errors / requests * 100);
  assert.equal(dashboard.services[0].latestP95, 1389);
});

test('the latest-day alert identifies search in the complete window', () => {
  const dataset = cleanUsage(source);
  const dashboard = getDashboard(dataset);
  assert.equal(dashboard.missingServiceDays, 1);
  assert.equal(dashboard.alert.service, 'search');
  assert.equal(dashboard.alert.errorRate.toFixed(2), '3.59');
  assert.equal(dashboard.alert.baselineDays, 7);
  assert.equal(dashboard.daily.at(-1).highlightedRate, dashboard.alert.errorRate);
  assert.equal(getDashboard(dataset, { service: 'auth-api', days: 7 }).alert, null);
});
