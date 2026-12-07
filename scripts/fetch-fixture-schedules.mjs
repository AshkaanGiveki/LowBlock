import fs from 'node:fs';
import { createHash } from 'node:crypto';
const root = process.argv[2] || '/tmp/lowblock-fixture-sync';
const plan = JSON.parse(fs.readFileSync(`${root}/plan.json`, 'utf8'));
const report = { attempts: 0, pages: [], errors: [], pending: [] };
if (plan.budget && createHash('sha256').update(process.env.SPORTSAPI_API_KEY || 'missing').digest('hex').slice(0, 16) !== plan.quotaId.split(':')[1]) {
  report.errors.push({ message: 'Hosted key does not match the reserved provider account' });
  fs.writeFileSync(`${root}/report.json`, JSON.stringify(report));
  process.exit(0);
}
const queue = [...plan.tasks];
let lastAttemptAt = 0;
while (queue.length && report.attempts < plan.budget) {
  const task = queue.shift();
  const wait = 6200 - (Date.now() - lastAttemptAt);
  if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
  lastAttemptAt = Date.now();
  report.attempts++;
  try {
    const response = await fetch(`https://api.sportsapipro.com/v2/football/api/schedule/${task.date}?page=${task.page}`, {
      headers: { 'x-api-key': process.env.SPORTSAPI_API_KEY, accept: 'application/json' }, signal: AbortSignal.timeout(45000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = await response.json();
    const events = body.events ?? (Array.isArray(body.data) ? body.data : body.data?.events);
    const total = Number(body.totalPages ?? 1);
    if (body.success === false || body.error || body.partial === true || !Array.isArray(events) ||
      !Number.isInteger(total) || total < task.page || total > 1000 ||
      (body.page != null && Number(body.page) !== task.page) || (task.totalPages && total !== task.totalPages))
      throw new Error('Incomplete or inconsistent schedule page');
    const fetchedAt = new Date().toISOString();
    report.pages.push({ ...task, fetchedAt, body: { events: events.map(item => item.event ?? item), totalPages: total } });
    if (!task.headOnly && task.page < total) queue.push({ ...task, page: task.page + 1, totalPages: total });
    console.log(JSON.stringify({ date: task.date, page: task.page, totalPages: total, events: events.length }));
  } catch (error) {
    report.errors.push({ date: task.date, page: task.page, message: error.message });
  }
  // Always retain completed pages even if a later request fails.
  fs.writeFileSync(`${root}/report.json`, JSON.stringify(report));
}
report.pending = queue;
fs.writeFileSync(`${root}/report.json`, JSON.stringify(report));
console.log(JSON.stringify({ attempts: report.attempts, pages: report.pages.length, pending: queue.length, errors: report.errors }));
