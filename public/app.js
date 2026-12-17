import { drawErrorRate } from './chart.js';

const $ = id => document.getElementById(id);
const integer = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const percent = value => value === null ? '—' : `${value.toFixed(2)}%`;
const dollars = value => value === null ? '—' : money.format(value);
const formatDate = (value, format = date) => format.format(new Date(value));

let current;
let pending;
let selection = { service: '', days: 30 };
let focusAfterLoad = false;

function element(tag, value, className) {
  const item = document.createElement(tag);
  if (value !== undefined) item.textContent = value;
  if (className) item.className = className;
  return item;
}

function cell(row, label, value, className) {
  const item = element('td', undefined, className);
  if (label) item.dataset.label = label;
  item.append(value);
  row.append(item);
  return item;
}

function loadService(service, restoreFocus = false) {
  selection = { ...selection, service };
  focusAfterLoad = restoreFocus;
  return load();
}

function renderAlert(data) {
  const alert = data.alert;
  $('alert').hidden = !alert;
  if (!alert) return;
  $('alert-title').textContent = `Investigate ${alert.service}`;
  const latency = alert.p95 === null ? '' : ` · ${integer.format(alert.p95)} ms p95`;
  $('alert-description').textContent = `${percent(alert.errorRate)} error rate on ${formatDate(data.end)} vs ${percent(alert.baseline)} over the prior ${alert.baselineDays} reporting days · ${integer.format(alert.errors)} failed requests${latency}`;
  const action = $('alert-action');
  action.hidden = Boolean(data.service);
  action.textContent = `Inspect ${alert.service} →`;
  action.dataset.service = alert.service;
}

function renderTrend(data) {
  const compare = data.alert && !data.service;
  const label = data.service || 'All services';
  $('legend').replaceChildren(element('span', label));
  if (compare) $('legend').append(element('span', data.alert.service, 'highlight'));

  const columns = ['Date', 'Requests', 'Error rate'];
  if (compare) columns.push(`${data.alert.service} error rate`);
  const headings = element('tr');
  for (const column of columns) {
    const item = element('th', column);
    item.scope = 'col';
    headings.append(item);
  }
  $('daily-head').replaceChildren(headings);
  $('daily-body').replaceChildren(...data.daily.map(day => {
    const row = element('tr');
    cell(row, '', formatDate(day.date));
    cell(row, '', integer.format(day.requests));
    cell(row, '', percent(day.errorRate));
    if (compare) cell(row, '', percent(day.highlightedRate));
    return row;
  }));
  $('chart').setAttribute('aria-label', `Daily error rate for ${label}${compare ? ` and ${data.alert.service}` : ''}. Exact values are available in Daily data.`);
  drawErrorRate($('chart'), data.daily);
}

function renderBreakdown(data) {
  const total = data.daily.at(-1).errors;
  $('breakdown-date').textContent = `${formatDate(data.end)} · ${integer.format(total)} failed requests`;
  const list = $('breakdown');
  const items = data.services.filter(item => item.latest.errors > 0)
    .sort((a, b) => b.latest.errors - a.latest.errors).slice(0, 5);
  list.replaceChildren(...items.map(item => {
    const name = element('span', item.service, 'breakdown-name');
    const count = element('span', integer.format(item.latest.errors), 'breakdown-count');
    const line = element('div', undefined, 'breakdown-line');
    line.append(name, count);
    const bar = element('progress');
    bar.max = total;
    bar.value = item.latest.errors;
    bar.setAttribute('aria-label', `${item.service} share of failed requests`);
    const entry = element('li', undefined, 'breakdown-entry');
    if (item.service === data.alert?.service) entry.classList.add('highlight');
    entry.append(line, bar);
    return entry;
  }));
  if (!items.length) list.append(element('li', data.daily.at(-1).requests ? 'No failures recorded.' : 'No traffic recorded.', 'breakdown-empty'));
}

function renderServices(data) {
  $('clear-service').hidden = !data.service;
  $('services').replaceChildren(...data.services.map(item => {
    const row = element('tr');
    const name = data.service ? element('strong', item.service) : element('button', item.service, 'service-button');
    if (!data.service) {
      name.type = 'button';
      name.dataset.service = item.service;
      name.setAttribute('aria-label', `View ${item.service}`);
    }
    const location = item.regions.join(', ') || 'No readings';
    const coverage = item.observedDays < data.days ? ` · ${item.observedDays}/${data.days} days` : '';
    cell(row, '', name).append(element('span', location + coverage, 'service-meta'));
    cell(row, 'Requests', integer.format(item.requests));
    cell(row, 'Error rate', element('span', percent(item.errorRate), item.service === data.alert?.service ? 'rate-chip hot' : 'rate-chip'));
    cell(row, 'Latest p95', item.latestP95 === null ? '—' : `${integer.format(item.latestP95)} ms`);
    cell(row, 'Recorded spend', dollars(item.spend));
    return row;
  }));
}

function renderQuality(data) {
  const { invalidRows, duplicates, conflicts, missingLatency, unknownCost } = data.issues;
  $('quality-summary').textContent = `${data.cleanedRows} of ${data.sourceRows} source rows kept · ${data.missingServiceDays} missing service-days in view`;
  const notes = [
    [invalidRows, `${invalidRows} rows omitted because date, service, region, or request counts could not be used.`],
    [duplicates, `${duplicates} identical duplicate removed.`],
    [conflicts, `${conflicts} conflicting reading excluded. Only unambiguous readings were kept.`],
    [missingLatency, `${missingLatency} latency readings missing. Other metrics from those rows were kept.`],
    [unknownCost, `${unknownCost} negative cost treated as unavailable. Recorded spend includes valid cost readings only.`],
  ];
  $('quality-notes').replaceChildren(...notes.filter(([count]) => count).map(([, note]) => element('li', note)));
}

function render(data) {
  $('period').textContent = `${formatDate(data.start)} – ${formatDate(data.end, fullDate)}`;
  $('freshness').hidden = false;
  $('freshness').textContent = `Data through ${formatDate(data.end)}`;
  $('service').replaceChildren(new Option('All services', ''), ...data.allServices.map(name => new Option(name, name)));
  $('service').value = data.service;
  $('filters').hidden = false;
  for (const button of $('windows').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.days) === selection.days));
  }

  const overview = data.overview;
  $('requests').textContent = compact.format(overview.requests);
  $('requests').title = `${integer.format(overview.requests)} requests`;
  const scope = data.service || `${data.services.length} services`;
  $('requests-note').textContent = `${scope} · ${data.days} days`;
  $('error-rate').textContent = percent(overview.errorRate);
  $('errors-note').textContent = `${integer.format(overview.errors)} failed requests`;
  $('spend').textContent = dollars(overview.spend);
  $('spend-note').textContent = overview.costReadings < data.rows.length || data.missingServiceDays
    ? `USD · cost available on ${overview.costReadings} of ${data.rows.length} rows`
    : `USD across ${data.days} days`;

  $('dashboard').hidden = false;
  renderAlert(data);
  renderTrend(data);
  renderBreakdown(data);
  renderServices(data);
  renderQuality(data);
}

async function load() {
  pending?.abort();
  const request = new AbortController();
  pending = request;
  $('failure').hidden = true;
  $('status').textContent = current ? 'Updating view…' : 'Loading service usage…';
  $('dashboard').setAttribute('aria-busy', 'true');
  const params = new URLSearchParams({ service: selection.service, days: selection.days });
  try {
    const response = await fetch(`/api/usage?${params}`, { signal: request.signal });
    if (!response.ok) throw new Error('Usage API unavailable');
    const result = await response.json();
    if (request.signal.aborted) return;
    current = result;
    $('status').textContent = '';
    render(result);
    if (focusAfterLoad) $('service').focus({ preventScroll: true });
  } catch (error) {
    if (request.signal.aborted) return;
    $('status').textContent = '';
    $('dashboard').hidden = true;
    $('failure').hidden = false;
    $('failure-text').textContent = 'Service usage could not be loaded. Try again.';
  } finally {
    if (pending === request) $('dashboard').setAttribute('aria-busy', 'false');
  }
}

$('service').addEventListener('change', event => loadService(event.target.value));
$('alert-action').addEventListener('click', event => loadService(event.currentTarget.dataset.service, true));
$('clear-service').addEventListener('click', () => loadService('', true));
$('services').addEventListener('click', event => {
  const button = event.target.closest('button[data-service]');
  if (button) loadService(button.dataset.service, true);
});
$('windows').addEventListener('click', event => {
  const button = event.target.closest('button[data-days]');
  if (!button) return;
  selection = { ...selection, days: Number(button.dataset.days) };
  focusAfterLoad = false;
  load();
});
$('retry').addEventListener('click', load);
new ResizeObserver(() => { if (current && !$('dashboard').hidden) drawErrorRate($('chart'), current.daily); }).observe($('chart'));
load();
