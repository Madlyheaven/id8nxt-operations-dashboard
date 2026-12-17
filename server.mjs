import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { cleanUsage, getDashboard } from './usage.mjs';

const source = JSON.parse(await readFile(new URL('./data/service-usage.json', import.meta.url), 'utf8'));
const dataset = cleanUsage(source);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/chart.js', ['chart.js', 'text/javascript; charset=utf-8']],
]);

function send(response, status, type, body) {
  response.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  response.end(body);
}

function json(response, status, body) {
  response.setHeader('Cache-Control', 'no-store');
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(body));
}

createServer(async (request, response) => {
  try {
    const { pathname, searchParams } = new URL(request.url, 'http://localhost');
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET');
      return json(response, 405, { error: 'Use GET for this endpoint.' });
    }

    if (pathname === '/api/usage') {
      const service = searchParams.get('service') ?? '';
      const days = Number(searchParams.get('days') ?? 30);
      if ((service && !dataset.services.includes(service)) || ![7, 14, 30].includes(days)) {
        return json(response, 400, { error: 'Choose a known service and a range of 7, 14 or 30 days.' });
      }
      return json(response, 200, getDashboard(dataset, { service, days }));
    }

    const asset = assets.get(pathname);
    if (!asset) return json(response, 404, { error: 'Page not found.' });
    const [file, type] = asset;
    const content = await readFile(new URL(`./public/${file}`, import.meta.url));
    send(response, 200, type, content);
  } catch (error) {
    console.error(error);
    json(response, 500, { error: 'The dashboard could not be loaded.' });
  }
}).listen(Number(process.env.PORT ?? 3000), () => {
  console.log(`Operations dashboard running at http://localhost:${process.env.PORT ?? 3000}`);
});
