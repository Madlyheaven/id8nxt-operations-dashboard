# Service operations dashboard

An operations lead can see request volume, the fraction of traffic that failed, and recorded spend. The dashboard highlights the strongest recent error-rate increase and lets the lead inspect its time series and service metrics in one click.

## Run locally

Requires Node.js 20 or later and npm. From this directory, run `npm start` and open [localhost:3000](http://localhost:3000). There are no dependencies to install. Run `npm test` to check the data handling and the dashboard calculations.

## How it works

- `GET /api/usage` returns the cleaned daily readings, aggregates, and alert. Pass `service=search` or `days=7` to scope the response. The supported windows are 7, 14, and 30 days ending on the last date in the export.
- Error rate is total errors divided by total requests. The service table shows the latest day's reported p95. A combined p95 would require the underlying latency distributions.
- The alert compares the latest day with the previous seven days in the selected window, or fewer if the window is shorter. A service needs at least 1,000 requests on each side of the comparison and an increase of at least 0.5 percentage points and 1.5×. The strongest qualifying increase wins. In this export, search is the service to investigate.

## Data decisions

- Kept the provided export intact and sorted the cleaned readings by date and service. The October 12 duplicate payments row contributes once.
- October 19 has conflicting `payments-api` and `Payments-API` readings. Kept the canonical `payments-api` reading and discarded the conflicting row. The missing `web-gateway` reading remains a coverage gap. Reassigning it would require confirmation from the source owner.
- Kept the two rows with missing latency and omitted those latency readings. Treated the negative search cost on October 9 as unknown because the export gives no way to distinguish a refund from a bad value. Its requests and errors still count.

With more time, I’d add an ingestion review that stores questionable rows with a reason and lets an operator resolve them against the source system.
