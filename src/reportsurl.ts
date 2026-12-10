// Where usage reports go (reports.ts): the address of the developer's Cloudflare Worker (reports/worker.js), or null, a
// build without it, which has no reports: no question, no switch, nothing sent. So a Foxhole someone else builds from
// this code doesn't count among the developer's. Never written here: the build's last step (reports-url.mjs) writes it
// into dist/reportsurl.js.
export const REPORTS_URL: string | null = null;
