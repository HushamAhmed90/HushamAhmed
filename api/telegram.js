// Telegram bot: answers questions about consulate appointments.
// It only READS /content.json (the single source of truth, written by hand); it never writes it,
// never watches the booking site and never books anything.
//
// Env: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET (Telegram sends it back in a header),
//      TELEGRAM_ADMIN_CHAT_ID (optional, for later broadcasts).
// One-time setup after the env vars are set: open /api/telegram?setup=<TELEGRAM_WEBHOOK_SECRET>
const { r1, send, jsonBody, configured } = require('./_lib');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || '';
const SITE = 'https://husham-ahmed.vercel.app';
const BOOK = 'https://icass.mofa.gov.iq/';

const tg = async (method, body) => {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return r.json().catch(() => ({}));
};

// ---------- texts ----------
const T = {
  Ara: {
    hello: '👋 أهلاً بيك ببوت «هشام للمعاملات».\nأكدر أكلك شنو المواعيد المتاحة بقنصلية فرانكفورت وسفارة برلين.\n\nاختار المدينة، أو اكتب سؤالك مثل: «جوازات برلين» أو «وكالة فرانكفورت».',
    pickCity: 'اختار المدينة 👇', pickService: (c) => `${c}: اختار الخدمة 👇`,
    fr: '🏛️ قنصلية فرانكفورت', be: '🏛️ سفارة برلين', all: '📋 كل المواعيد', lang: '🌐 کوردی',
    back: '🔙 رجوع', notif: '🔔 فعّل الإشعارات', app: '📲 افتح التطبيق', book: '📅 موقع الحجز الرسمي',
    upd: 'آخر تحديث', st: { open: '🟢 متاح', full: '🔴 ماكو مواعيد', far: '🟠 أقرب موعد بعيد' },
    from: 'من', to: 'لحد', days: 'أيام الدوام',
    notFound: 'ما فهمت شنو الخدمة 🤔 اختار من الأزرار، أو اكتب مثلاً: «جوازات فرانكفورت».',
    whichCity: (s) => `«${s}» موجودة بأكثر من مكان، بأي مدينة؟`,
    notices: '📢 إعلانات', allTitle: '📋 كل المواعيد المتاحة',
    foot: 'المعلومات يحدّثها هشام يدوياً من موقع الحجز الرسمي. احجز بنفسك من الموقع الرسمي، والحجز مجاني.',
    err: 'صار خلل بقراءة المواعيد، جرب بعد شوية 🙏',
  },
  Kur: {
    hello: '👋 بەخێربێیت بۆ بۆتی «هشام للمعاملات».\nدەتوانم پێت بڵێم چ ژوانێک لە کونسوڵخانەی فرانکفۆرت و باڵیۆزخانەی بەرلین بەردەستە.\n\nشارەکە هەڵبژێرە، یان پرسیارەکەت بنووسە وەک: «پاسپۆرتی بەرلین».',
    pickCity: 'شارەکە هەڵبژێرە 👇', pickService: (c) => `${c}: خزمەتگوزارییەکە هەڵبژێرە 👇`,
    fr: '🏛️ کونسوڵخانەی فرانکفۆرت', be: '🏛️ باڵیۆزخانەی بەرلین', all: '📋 هەموو ژوانەکان', lang: '🌐 عربي',
    back: '🔙 گەڕانەوە', notif: '🔔 ئاگادارکردنەوە چالاک بکە', app: '📲 بەرنامەکە بکەرەوە', book: '📅 ماڵپەڕی فەرمیی ژوان',
    upd: 'دوایین نوێکردنەوە', st: { open: '🟢 بەردەستە', full: '🔴 ژوان نییە', far: '🟠 نزیکترین ژوان دوورە' },
    from: 'لە', to: 'تا', days: 'ڕۆژانی دەوام',
    notFound: 'تێنەگەیشتم کام خزمەتگوزارییە 🤔 لە دوگمەکان هەڵبژێرە، یان بنووسە: «پاسپۆرتی فرانکفۆرت».',
    whichCity: (s) => `«${s}» لە زیاتر لە شوێنێک هەیە، کام شار؟`,
    notices: '📢 ڕاگەیاندنەکان', allTitle: '📋 هەموو ژوانە بەردەستەکان',
    foot: 'زانیارییەکان هشام بە دەست لە ماڵپەڕی فەرمی نوێ دەکاتەوە. خۆت لە ماڵپەڕی فەرمی ژوان بگرە، بێبەرامبەرە.',
    err: 'هەڵەیەک ڕوویدا، دواتر هەوڵ بدەرەوە 🙏',
  },
};

// ---------- data ----------
let cache = { at: 0, data: null };
async function content(host) {
  if (cache.data && Date.now() - cache.at < 30000) return cache.data;
  const r = await fetch(`https://${host}/content.json?t=${Date.now()}`, { headers: { 'Cache-Control': 'no-cache' } });
  if (!r.ok) throw new Error('content ' + r.status);
  cache = { at: Date.now(), data: await r.json() };
  return cache.data;
}
const cityOf = (id) => (id.startsWith('berlin') ? 'be' : 'fr');
const today = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10); // Germany, close enough for a date
const active = (n) => (!n.from || n.from <= today()) && (!n.to || n.to >= today());
const dmy = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

// Free text → service ids. Tolerates the usual spellings (ه/ة, ى/ي, hamza, Kurdish letters).
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[ً-ْـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/ی/g, 'ي').replace(/ک/g, 'ك').replace(/ە/g, 'ه').replace(/ۆ/g, 'و').replace(/ڕ/g, 'ر').replace(/ڵ/g, 'ل');
const SYN = {
  passport: ['جواز', 'جوازات', 'باسبور', 'پاسپور', 'پاسپۆر', 'passport'],
  nid: ['موحد', 'بطاقه', 'هويه', 'وطنيه', 'كارت', 'ناسنامه'],
  birth: ['ولاد', 'مولود', 'بيان', 'لهدايكبوون', 'ميلاد', 'birth'],
  poa: ['وكال', 'وكاله', 'توكيل', 'بريكار', 'vollmacht', 'poa'],
};
const CITY = { fr: ['فرانكفورت', 'فرانكفورن', 'فرانكفرت', 'فرانكفور', 'frankfurt', 'فرانکفورت'], be: ['برلين', 'برلن', 'berlin', 'بەرلین', 'برلين'] };
function match(text, items) {
  const t = norm(text);
  const has = (arr) => arr.some((w) => t.includes(norm(w)));
  const city = has(CITY.fr) ? 'fr' : has(CITY.be) ? 'be' : null;
  let kind = null;
  for (const k of Object.keys(SYN)) if (has(SYN[k])) { kind = k; break; }
  let ids = items.map((i) => i.id);
  if (kind === 'poa') {
    const general = /عام/.test(t) || /گشتی/.test(text);
    const special = /خاص/.test(t) || /تايبه/.test(t);
    // Berlin has only the special POA; "general" exists only in Frankfurt.
    ids = ids.filter((id) => id.includes('poa') && (general ? id === 'frankfurt-poa' : special ? id !== 'frankfurt-poa' : true));
  } else if (kind) ids = ids.filter((id) => id.endsWith('-' + kind));
  else ids = city ? ids : [];
  if (city) ids = ids.filter((id) => cityOf(id) === city);
  return { ids, city, kind };
}

function card(it, L) {
  const u = T[L];
  const lines = [`<b>${esc(it.place[L])} · ${esc(it.service[L])}</b>`, u.st[it.status] || ''];
  if (it.note && it.note[L]) lines.push('', esc(it.note[L]));
  if (it.days && it.days[L]) lines.push(`🗓️ ${u.days}: ${esc(it.days[L])}`);
  if (it.at) lines.push('', `<i>${u.upd}: ${dmy(it.at)} ${it.at.slice(11, 16)}</i>`);
  return lines.join('\n');
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- keyboards ----------
const kb = (rows) => ({ inline_keyboard: rows });
const home = (L) => kb([[{ text: T[L].fr, callback_data: 'c:fr' }, { text: T[L].be, callback_data: 'c:be' }],
  [{ text: T[L].all, callback_data: 'all' }], [{ text: T[L].lang, callback_data: 'lang' }]]);
const links = (L, back) => [[{ text: T[L].notif, url: `${SITE}/?g=notify` }],
  [{ text: T[L].app, url: `${SITE}/?g=slots` }, { text: T[L].book, url: BOOK }], [{ text: T[L].back, callback_data: back }]];
const services = (items, city, L) => kb([...items.filter((i) => cityOf(i.id) === city)
  .map((i) => [{ text: `${(T[L].st[i.status] || '').slice(0, 2)} ${i.service[L]}`, callback_data: 's:' + i.id }]), [{ text: T[L].back, callback_data: 'home' }]]);

// ---------- per-user language (Redis, optional) ----------
async function getLang(id, fallback) {
  if (!configured()) return fallback;
  try { return (await r1('GET', `tg:lang:${id}`)) || fallback; } catch (e) { return fallback; }
}
async function setLang(id, L) {
  if (!configured()) return;
  try { await r1('SET', `tg:lang:${id}`, L, 'EX', 60 * 60 * 24 * 365); } catch (e) { /* ignore */ }
}
async function tally(key) { // what people ask about, no personal data
  if (!configured()) return;
  try { await r1('HINCRBY', 'tg:asks', key, 1); } catch (e) { /* ignore */ }
}

function allText(data, L) {
  const u = T[L];
  const items = data.slots.items;
  const out = [`<b>${u.allTitle}</b>`];
  for (const c of ['fr', 'be']) {
    out.push('', `<b>${u[c]}</b>`);
    for (const it of items.filter((i) => cityOf(i.id) === c)) {
      const range = it.status === 'open' && it.from ? ` (${u.from} ${dmy(it.from)} ${u.to} ${dmy(it.to)})` : '';
      out.push(`${(u.st[it.status] || '').slice(0, 2)} ${esc(it.service[L])}${range}`);
    }
  }
  const ns = (data.notices || []).filter(active);
  if (ns.length) { out.push('', `<b>${u.notices}</b>`); ns.forEach((n) => out.push('• ' + esc(n.title[L]))); }
  out.push('', `<i>${u.foot}</i>`);
  return out.join('\n');
}

async function handle(update, host) {
  const cb = update.callback_query;
  const msg = update.message || (cb && cb.message);
  if (!msg) return;
  const chat = msg.chat.id;
  const from = (update.message || cb).from || {};
  let L = await getLang(from.id, /^(ckb|ku)/.test(from.language_code || '') ? 'Kur' : 'Ara');
  const u = () => T[L];
  let data;
  try { data = await content(host); } catch (e) {
    await tg('sendMessage', { chat_id: chat, text: u().err }); return;
  }
  const items = data.slots.items;
  const reply = (text, markup) => (cb
    ? tg('editMessageText', { chat_id: chat, message_id: msg.message_id, text, parse_mode: 'HTML', reply_markup: markup, disable_web_page_preview: true })
    : tg('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', reply_markup: markup, disable_web_page_preview: true }));

  if (cb) {
    tg('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    const d = cb.data || '';
    if (d === 'lang') { L = L === 'Ara' ? 'Kur' : 'Ara'; await setLang(from.id, L); return reply(u().hello, home(L)); }
    if (d === 'home') return reply(u().pickCity, home(L));
    if (d === 'all') { tally('all'); return reply(allText(data, L), kb(links(L, 'home'))); }
    if (d.startsWith('c:')) return reply(u().pickService(u()[d.slice(2)]), services(items, d.slice(2), L));
    if (d.startsWith('s:')) {
      const it = items.find((i) => i.id === d.slice(2));
      if (!it) return reply(u().pickCity, home(L));
      tally(it.id);
      return reply(card(it, L), kb(links(L, 'c:' + cityOf(it.id))));
    }
    return;
  }

  const text = (msg.text || '').trim();
  if (!text || text.startsWith('/start') || text.startsWith('/menu')) return reply(u().hello, home(L));
  if (text.startsWith('/all')) { tally('all'); return reply(allText(data, L), kb(links(L, 'home'))); }
  if (text.startsWith('/lang')) { L = L === 'Ara' ? 'Kur' : 'Ara'; await setLang(from.id, L); return reply(u().hello, home(L)); }
  const m = match(text, items);
  if (m.ids.length === 1) {
    const it = items.find((i) => i.id === m.ids[0]);
    tally(it.id);
    return reply(card(it, L), kb(links(L, 'c:' + cityOf(it.id))));
  }
  if (m.ids.length > 1 && m.kind) {
    const opts = items.filter((i) => m.ids.includes(i.id)).map((i) => [{ text: `${i.place[L]} · ${i.service[L]}`, callback_data: 's:' + i.id }]);
    return reply(u().whichCity(items.find((i) => i.id === m.ids[0]).service[L]), kb([...opts, [{ text: u().back, callback_data: 'home' }]]));
  }
  if (m.city) return reply(u().pickService(u()[m.city]), services(items, m.city, L));
  tally('unknown');
  return reply(u().notFound, home(L));
}

module.exports = async function telegram(req, res) {
  const host = req.headers.host || 'husham-ahmed.vercel.app';
  if (!TOKEN || !SECRET) return send(res, 503, { ok: false, error: 'bot not configured' });

  // One-time: register the webhook and the command list.
  if (req.method === 'GET') {
    const q = new URL(req.url, `https://${host}`).searchParams;
    if (q.get('setup') !== SECRET) return send(res, 404, { ok: false });
    const hook = await tg('setWebhook', { url: `https://${host}/api/telegram`, secret_token: SECRET, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
    const cmds = await tg('setMyCommands', { commands: [
      { command: 'start', description: 'القائمة الرئيسية · سەرەتا' },
      { command: 'all', description: 'كل المواعيد · هەموو ژوانەکان' },
      { command: 'lang', description: 'عربي / کوردی' }] });
    await tg('setMyDescription', { description: 'مواعيد قنصلية فرانكفورت وسفارة برلين، يحدّثها هشام يومياً. مجاني.' });
    return send(res, 200, { ok: true, webhook: hook.ok === true, commands: cmds.ok === true });
  }

  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (req.headers['x-telegram-bot-api-secret-token'] !== SECRET) return send(res, 401, { ok: false });
  try { await handle(await jsonBody(req), host); } catch (e) { console.error('telegram', e && e.message); }
  return send(res, 200, { ok: true }); // always 200, or Telegram keeps retrying
};

module.exports._test = { match, allText, card };
