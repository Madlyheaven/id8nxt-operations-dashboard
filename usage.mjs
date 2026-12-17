const DAY = 86_400_000;

export function cleanUsage(source) {
  const groups = new Map();
  const issues = { invalidRows: 0, duplicates: 0, conflicts: 0, missingLatency: 0, unknownCost: 0 };

  for (const row of source) {
    const service = typeof row?.service === 'string' ? row.service.trim().toLowerCase() : '';
    const region = typeof row?.region === 'string' ? row.region.trim().toLowerCase() : '';
    const date = row?.date;
    const time = Date.parse(date);
    if (!service || !region || !Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date ||
        !Number.isSafeInteger(row.requests) || row.requests < 0 ||
        !Number.isSafeInteger(row.errors) || row.errors < 0 || row.errors > row.requests) {
      issues.invalidRows++;
      continue;
    }

    const key = JSON.stringify([date, service, region]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({
      canonical: row.service === service,
      entry: {
        date, service, region, requests: row.requests, errors: row.errors,
        p95_ms: Number.isFinite(row.p95_ms) && row.p95_ms > 0 ? row.p95_ms : null,
        cost_cents: Number.isFinite(row.cost_usd) && row.cost_usd >= 0 ? Math.round(row.cost_usd * 100) : null,
      },
    });
  }

  const rows = [];
  for (const group of groups.values()) {
    const readings = new Map();
    for (const { entry, canonical } of group) {
      const key = JSON.stringify(entry);
      const existing = readings.get(key);
      if (existing) issues.duplicates++;
      readings.set(key, { entry, canonical: canonical || Boolean(existing?.canonical) });
    }

    const distinct = [...readings.values()];
    const canonical = distinct.filter(reading => reading.canonical);
    // Keep an unambiguous canonical reading. Never guess which service a conflicting row belongs to.
    const accepted = distinct.length === 1 ? distinct[0] : canonical.length === 1 ? canonical[0] : null;
    issues.conflicts += distinct.length - Number(Boolean(accepted));
    if (!accepted) continue;
    const { entry } = accepted;
    issues.missingLatency += Number(entry.p95_ms === null);
    issues.unknownCost += Number(entry.cost_cents === null);
    rows.push(entry);
  }

  rows.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service) || a.region.localeCompare(b.region));
  if (!rows.length) throw new Error('The usage file has no valid rows.');

  const first = Date.parse(rows[0].date);
  const last = Date.parse(rows.at(-1).date);
  const dates = Array.from({ length: (last - first) / DAY + 1 }, (_, index) =>
    new Date(first + index * DAY).toISOString().slice(0, 10));
  return {
    rows, dates, issues, sourceRows: source.length,
    services: [...new Set(rows.map(row => row.service))].sort(),
  };
}

function summarize(rows) {
  let requests = 0;
  let errors = 0;
  let cost = 0;
  let costReadings = 0;
  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
    if (row.cost_cents !== null) {
      cost += row.cost_cents;
      costReadings++;
    }
  }
  return {
    requests, errors,
    errorRate: requests ? errors / requests * 100 : null,
    spend: costReadings ? cost / 100 : null,
    costReadings,
  };
}

export function getDashboard(dataset, { service = '', days = 30 } = {}) {
  const dates = dataset.dates.slice(-days);
  const start = dates[0];
  const end = dates.at(-1);
  const selected = service ? [service] : dataset.services;
  const rows = dataset.rows.filter(row => row.date >= start && (!service || row.service === service));
  const services = [];
  const alerts = [];
  const baselineDates = dates.slice(-8, -1);

  for (const name of selected) {
    const serviceRows = rows.filter(row => row.service === name);
    const latestRows = serviceRows.filter(row => row.date === end);
    const previous = serviceRows.filter(row => baselineDates.includes(row.date));
    const latest = summarize(latestRows);
    const baseline = summarize(previous);
    // Percentiles cannot be combined across regions from these daily summaries.
    const latestP95 = latestRows.length === 1 ? latestRows[0].p95_ms : null;
    const observedDays = new Set(serviceRows.map(row => row.date)).size;
    services.push({
      service: name, regions: [...new Set(serviceRows.map(row => row.region))].sort(), observedDays,
      ...summarize(serviceRows), latestP95, latest,
    });

    if (latest.errorRate !== null && baseline.errorRate !== null && latest.requests >= 1000 &&
        baseline.requests >= 1000 && latest.errorRate - baseline.errorRate >= 0.5 &&
        latest.errorRate >= baseline.errorRate * 1.5) {
      alerts.push({
        service: name, errorRate: latest.errorRate, baseline: baseline.errorRate,
        increase: latest.errorRate - baseline.errorRate, baselineDays: new Set(previous.map(row => row.date)).size,
        errors: latest.errors, p95: latestP95,
      });
    }
  }

  const alert = alerts.sort((a, b) => b.increase - a.increase)[0] ?? null;
  const daily = dates.map(date => {
    const dayRows = rows.filter(row => row.date === date);
    return {
      date, ...summarize(dayRows),
      highlightedRate: alert && !service ? summarize(dayRows.filter(row => row.service === alert.service)).errorRate : null,
    };
  });

  return {
    allServices: dataset.services, service, start, end, days: dates.length,
    overview: summarize(rows),
    missingServiceDays: dates.length * selected.length - services.reduce((sum, item) => sum + item.observedDays, 0),
    issues: dataset.issues, sourceRows: dataset.sourceRows, cleanedRows: dataset.rows.length,
    daily, alert, services: services.sort((a, b) => (b.errorRate ?? -1) - (a.errorRate ?? -1)), rows,
  };
}
