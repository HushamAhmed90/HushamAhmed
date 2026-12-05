// Telegram broadcast to subscribers, in batches that survive Vercel's short function lifetime.
//
// Decisions (5 Dec 2026):
// - Batches of BATCH messages; each run stops early at its time budget and hands over to the next run.
// - The cursor is saved AFTER sending (every SAVE_EVERY messages): a crash can resend at most
//   SAVE_EVERY messages, but never skips anyone. A duplicate is better than a missed appointment.
// - A Redis lock (SET NX EX) makes sure only one run sends at a time; two runs would double everything.
// - 429 from Telegram: wait retry_after and retry the same message. If the wait does not fit in this
//   run, stop without advancing; the next run continues from the same person.
// - 403 / "chat not found": the person blocked the bot; remove them from the subscriber set.
// - The next run is started with waitUntil (does not wait for it, is not killed early), and a cron
//   every minute resumes any job whose chain broke.
const lib = require('./_lib');

const BATCH = 150;
const SAVE_EVERY = 25;
const PACE_MS = 40;          // ~25 msg/s, under Telegram's ~30/s
const BUDGET_MS = 45000;     // stop starting new sends after this (maxDuration is 60 s)
const LOCK_S = 70;

const K = { subs: 'tg:subs', job: 'tg:bc:job', list: 'tg:bc:list', lock: 'tg:bc:lock', draft: (c) => `tg:bc:draft:${c}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function api(token) {
  return async (method, body) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return r.json().catch(() => ({ ok: false, error_code: r.status }));
  };
}

// One message with 429 handling. Returns 'ok' | 'gone' | 'fail' | 'later' (wait does not fit).
async function sendOne(tg, chat, payload, deadline, stats) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await tg('sendMessage', { chat_id: chat, ...payload });
    if (r.ok) return 'ok';
    const code = r.error_code;
    if (code === 429) {
      stats.r429 = (stats.r429 || 0) + 1;
      const wait = ((r.parameters && r.parameters.retry_after) || 1) * 1000 + 250;
      if (Date.now() + wait > deadline) return 'later';
      await sleep(wait);
      continue;
    }
    if (code === 403 || (code === 400 && /chat not found|user is deactivated/i.test(r.description || ''))) return 'gone';
    if (code >= 500) { await sleep(500); continue; }
    return 'fail';
  }
  return 'fail';
}

async function lock() {
  const token = lib.rand(9);
  const ok = await lib.r1('SET', K.lock, token, 'NX', 'EX', LOCK_S);
  return ok === 'OK' ? token : null;
}
async function unlock(token) {
  if ((await lib.r1('GET', K.lock)) === token) await lib.r1('DEL', K.lock);
}

async function getJob() {
  const flat = await lib.r1('HGETALL', K.job);
  if (!flat || !flat.length) return null;
  const j = {};
  for (let i = 0; i < flat.length; i += 2) j[flat[i]] = flat[i + 1];
  for (const k of ['total', 'pos', 'ok', 'fail', 'gone', 'r429']) j[k] = Number(j[k] || 0);
  return j;
}
const saveJob = (j) => lib.r1('HSET', K.job, 'pos', j.pos, 'ok', j.ok, 'fail', j.fail, 'gone', j.gone, 'r429', j.r429, 'touched', Date.now(), 'status', j.status);

// Snapshot the subscriber set into a list, so the order is fixed while sending.
async function start({ text, admin, payload }) {
  const job = await getJob();
  if (job && job.status === 'running') return { error: 'busy', job };
  const subs = (await lib.r1('SMEMBERS', K.subs)) || [];
  await lib.r1('DEL', K.list);
  for (let i = 0; i < subs.length; i += 500) await lib.r1('RPUSH', K.list, ...subs.slice(i, i + 500));
  await lib.r1('DEL', K.job);
  await lib.r1('HSET', K.job, 'id', lib.rand(6), 'payload', JSON.stringify(payload), 'text', text.slice(0, 200), 'admin', String(admin),
    'total', subs.length, 'pos', 0, 'ok', 0, 'fail', 0, 'gone', 0, 'r429', 0, 'status', subs.length ? 'running' : 'done', 'started', Date.now(), 'touched', Date.now());
  return { total: subs.length };
}

// One run: up to BATCH messages. Returns { more } so the caller can start the next run.
async function runBatch(token, opts = {}) {
  const t0 = Date.now();
  const deadline = t0 + (opts.budget || BUDGET_MS);
  const lk = await lock();
  if (!lk) return { more: false, why: 'locked' };
  let job;
  try {
    job = await getJob();
    if (!job || job.status !== 'running') return { more: false, why: 'idle' };
    const tg = api(token);
    const payload = JSON.parse(job.payload);
    const chats = (await lib.r1('LRANGE', K.list, job.pos, job.pos + BATCH - 1)) || [];
    const stats = { r429: 0 };
    let sinceSave = 0;
    for (const chat of chats) {
      if (Date.now() > deadline) break;
      const r = await sendOne(tg, chat, payload, deadline, stats);
      if (r === 'later') break;                       // do not advance: next run retries this person
      if (r === 'ok') job.ok++;
      else if (r === 'gone') { job.gone++; await lib.r1('SREM', K.subs, chat); }
      else job.fail++;
      job.pos++;
      if (++sinceSave >= SAVE_EVERY) { job.r429 += stats.r429; stats.r429 = 0; await saveJob(job); sinceSave = 0; }
      if (opts.pace !== 0) await sleep(opts.pace || PACE_MS);
    }
    job.r429 += stats.r429;
    if (job.pos >= job.total) job.status = 'done';
    await saveJob(job);
    if (job.status === 'done' && !opts.noReport) {
      const secs = Math.round((Date.now() - Number(job.started)) / 1000);
      await tg('sendMessage', { chat_id: job.admin, text: `✅ خلص الإعلان\n\nوصل لـ: ${job.ok} شخص\nما وصل: ${job.fail}\nحاظرين البوت (انشالوا من القائمة): ${job.gone}\nالمدة: ${secs} ثانية` });
    }
    return { more: job.status === 'running', job };
  } finally {
    await unlock(lk);
  }
}

module.exports = { K, start, runBatch, getJob, sendOne, api, BATCH, SAVE_EVERY };
