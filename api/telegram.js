// Telegram bot: answers questions about consulate appointments.
// It only READS /content.json (the single source of truth, written by hand); it never writes it,
// never watches the booking site and never books anything.
//
// Env: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET (Telegram sends it back in a header),
//      TELEGRAM_ADMIN_CHAT_ID (optional, for later broadcasts).
// One-time setup after the env vars are set: open /api/telegram?setup=<TELEGRAM_WEBHOOK_SECRET>
const lib = require('./_lib');
const { send, jsonBody, configured } = lib;
const r1 = (...a) => lib.r1(...a);
const cast = require('./_tgcast');
let waitUntil = (p) => p;
try { ({ waitUntil } = require('@vercel/functions')); } catch (e) { /* local tests */ }

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || '';
const ADMIN = String(process.env.TELEGRAM_ADMIN_CHAT_ID || '');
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
    sub: '🔔 نبّهني بالإعلانات', unsub: '🔕 وكّف التنبيهات',
    subOk: '✅ تمام! أول ما ينزل إعلان مهم (مثل انفتاح الجوازات أو عطلة) يوصلك هنا.',
    unsubOk: '🔕 وكّفنا التنبيهات. تكدر ترجعها بأي وكت.',
    bcFoot: 'وصلتك هالرسالة لأنك ضغطت «نبّهني» ببوت هشام للمعاملات.',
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
    sub: '🔔 ئاگادارم بکەرەوە', unsub: '🔕 ئاگادارکردنەوە ڕابگرە',
    subOk: '✅ باشە! هەر ڕاگەیاندنێکی گرنگ (وەک کرانەوەی پاسپۆرت یان پشوو) لێرە پێت دەگات.',
    unsubOk: '🔕 ئاگادارکردنەوە ڕاگیرا. هەر کاتێک دەتوانیت بیگەڕێنیتەوە.',
    bcFoot: '',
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
  confirm: ['تاييد', 'تايد', 'تأييد', 'تایید', 'پشتراستكردنهوه', 'confirm'],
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
const home = (L, subbed) => kb([[{ text: T[L].fr, callback_data: 'c:fr' }, { text: T[L].be, callback_data: 'c:be' }],
  [{ text: T[L].all, callback_data: 'all' }],
  [{ text: subbed ? T[L].unsub : T[L].sub, callback_data: subbed ? 'unsub' : 'sub' }],
  [{ text: T[L].lang, callback_data: 'lang' }]]);
async function isSub(chat) {
  if (!configured()) return false;
  try { return (await r1('SISMEMBER', cast.K.subs, String(chat))) === 1; } catch (e) { return false; }
}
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
  // Count people without keeping a list: HyperLogLog (all-time, and per day).
  if (configured()) {
    const day = today();
    lib.redis([['PFADD', 'tg:users', String(chat)], ['PFADD', `tg:users:${day}`, String(chat)], ['EXPIRE', `tg:users:${day}`, 60 * 60 * 24 * 40]]).catch(() => {});
  }
  const subbed = msg.chat.type === 'private' ? await isSub(chat) : false;
  const isAdm = String(chat) === ADMIN;
  const homeKb = (on = subbed) => {
    const k = home(L, on);
    if (isAdm) k.inline_keyboard.push([{ text: '⚙️ لوحة التحكم (إلك بس)', callback_data: 'adm' }]);
    return k;
  };
  const reply = (text, markup) => (cb
    ? tg('editMessageText', { chat_id: chat, message_id: msg.message_id, text, parse_mode: 'HTML', reply_markup: markup, disable_web_page_preview: true })
    : tg('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', reply_markup: markup, disable_web_page_preview: true }));

  if (cb) {
    tg('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    const d = cb.data || '';
    if (d === 'lang') { L = L === 'Ara' ? 'Kur' : 'Ara'; await setLang(from.id, L); return reply(u().hello, homeKb()); }
    if (d === 'home') return reply(u().pickCity, homeKb());
    if (d === 'sub' || d === 'unsub') {
      if (configured()) await r1(d === 'sub' ? 'SADD' : 'SREM', cast.K.subs, String(chat));
      tally(d);
      return reply(d === 'sub' ? u().subOk : u().unsubOk, homeKb(d === 'sub'));
    }
    if ((d.startsWith('bc:') || d.startsWith('adm')) && isAdm) return adminCb(d, chat, msg, reply);
    if (d === 'all') { tally('all'); return reply(allText(data, L), kb(links(L, 'home'))); }
    if (d.startsWith('c:')) return reply(u().pickService(u()[d.slice(2)]), services(items, d.slice(2), L));
    if (d.startsWith('s:')) {
      const it = items.find((i) => i.id === d.slice(2));
      if (!it) return reply(u().pickCity, homeKb());
      tally(it.id);
      return reply(card(it, L), kb(links(L, 'c:' + cityOf(it.id))));
    }
    return;
  }

  const text = (msg.text || '').trim();
  if (isAdm && /^\/(broadcast|bc|stats|cancel|bctest|admin)\b/.test(text)) return adminCmd(text, chat, reply, host);
  if (isAdm && text && !text.startsWith('/') && configured() && (await r1('GET', `tg:adm:wait:${chat}`))) {
    await r1('DEL', `tg:adm:wait:${chat}`);
    return adminCmd('/broadcast ' + text, chat, reply, host);
  }
  if (!text || text.startsWith('/start') || text.startsWith('/menu')) return reply(u().hello, homeKb());
  if (text.startsWith('/all')) { tally('all'); return reply(allText(data, L), kb(links(L, 'home'))); }
  if (text.startsWith('/lang')) { L = L === 'Ara' ? 'Kur' : 'Ara'; await setLang(from.id, L); return reply(u().hello, homeKb()); }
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
  return reply(u().notFound, homeKb());
}

// ---------- admin: broadcast, stats ----------
// Only TELEGRAM_ADMIN_CHAT_ID. /broadcast <text> shows a preview with a confirm button; nothing is
// sent before the confirm. /cancel stops a running broadcast. /stats shows question counts.
// /bctest N sends N messages to the admin chat through the same sender, to see real 429 handling.
const bcPayload = (text) => ({
  text: `📢 ${esc(text)}\n\n<i>${T.Ara.bcFoot}</i>`, parse_mode: 'HTML', disable_web_page_preview: true,
  reply_markup: kb([[{ text: T.Ara.app, url: `${SITE}/?g=slots` }, { text: T.Ara.book, url: BOOK }], [{ text: T.Ara.unsub, callback_data: 'unsub' }]]),
});
let workUrl = '';
const kick = () => workUrl && waitUntil(fetch(workUrl, { headers: { 'x-tg-work': SECRET } }).catch(() => {}));

const panelText = '⚙️ <b>لوحة التحكم</b>\nهاي الأزرار تطلعلك انته بس.\n\n📢 <b>إرسال إعلان</b>: رسالة توصل لكل المشتركين بالتنبيهات.\n📊 <b>الإحصائيات</b>: كم مشترك، وشنو الناس تسأل.\n⏹️ <b>إيقاف إعلان</b>: إذا أرسلت إعلان بالغلط وبعده ديوصل.';
const panelKb = () => kb([[{ text: '📢 إرسال إعلان', callback_data: 'adm:bc' }], [{ text: '📊 الإحصائيات', callback_data: 'adm:st' }, { text: '⏹️ إيقاف إعلان', callback_data: 'adm:stop' }], [{ text: '🔙 القائمة الرئيسية', callback_data: 'home' }]]);
const backKb = () => kb([[{ text: '🔙 لوحة التحكم', callback_data: 'adm' }]]);
const NAMES = { all: 'كل المواعيد', unknown: 'أسئلة ما فهمها البوت', sub: 'ضغطوا نبّهني', unsub: 'وكّفوا التنبيهات' };
async function statsText() {
  const d0 = today(); const week = [...Array(7)].map((_, i) => `tg:users:${new Date(Date.parse(d0) - i * 864e5).toISOString().slice(0, 10)}`);
  const [subs, flat, job, data, users, usersToday, usersWeek] = await Promise.all([r1('SCARD', cast.K.subs), r1('HGETALL', 'tg:asks'), cast.getJob(), content('husham-ahmed.vercel.app').catch(() => null),
    r1('PFCOUNT', 'tg:users'), r1('PFCOUNT', `tg:users:${d0}`), r1('PFCOUNT', ...week)]);
  const svc = {}; ((data && data.slots && data.slots.items) || []).forEach((i) => { svc[i.id] = `${i.service.Ara} (${cityOf(i.id) === 'be' ? 'برلين' : 'فرانكفورت'})`; });
  const rows = [];
  for (let i = 0; i < (flat || []).length; i += 2) rows.push([flat[i], Number(flat[i + 1])]);
  rows.sort((a, b) => b[1] - a[1]);
  const st = { running: '⏳ ديوصل هسه', done: '✅ خلص', cancelled: '⏹️ انوكف' };
  const jobLine = job ? `\n\n<b>آخر إعلان</b>: ${st[job.status] || job.status}\nوصل لـ ${job.ok} من ${job.total} · فشل ${job.fail} · حاظرين البوت ${job.gone}` : '';
  return `📊 <b>الإحصائيات</b>\n\n👥 كل اللي استخدموا البوت: <b>${users}</b>\n📅 اليوم: <b>${usersToday}</b> · آخر 7 أيام: <b>${usersWeek}</b>\n🔔 المشتركين بالتنبيهات: <b>${subs}</b>\n\n<b>شنو الناس تسأل عنه:</b>\n${rows.map(([k, n]) => `• ${esc(NAMES[k] || svc[k] || k)}: ${n}`).join('\n') || 'بعد ماكو أسئلة'}${jobLine}`;
}

async function adminCmd(text, chat, reply, host) {
  workUrl = `https://${host}/api/telegram?work=1`;
  if (!configured()) return reply('Redis مو مربوط.');
  if (text.startsWith('/admin')) return reply(panelText, panelKb());
  if (text.startsWith('/stats')) return reply(await statsText(), backKb());
  if (text.startsWith('/cancel')) {
    await r1('HSET', cast.K.job, 'status', 'cancelled');
    return reply('⏹️ وكّفت البث.');
  }
  if (text.startsWith('/bctest')) {
    const n = Math.min(60, Math.max(1, parseInt(text.split(/\s+/)[1], 10) || 40));
    const tgx = cast.api(TOKEN); const stats = { r429: 0 }; let ok = 0; const t0 = Date.now();
    for (let i = 1; i <= n; i++) if ((await cast.sendOne(tgx, chat, { text: `اختبار ${i}/${n}` }, Date.now() + 50000, stats)) === 'ok') ok++;
    return reply(`🧪 اختبار: وصل ${ok}/${n} · مرات 429: ${stats.r429} · ${Math.round((Date.now() - t0) / 1000)} ثانية`);
  }
  const body = text.replace(/^\/(broadcast|bc)(@\w+)?\s*/, '').trim();
  if (!body) return reply('اكتب: /broadcast ونص الإعلان بعدها.');
  await r1('SET', cast.K.draft(chat), body, 'EX', 3600);
  const n = await r1('SCARD', cast.K.subs);
  await tg('sendMessage', { chat_id: chat, text: '👀 هيچ راح توصل للناس 👇' });
  await tg('sendMessage', { chat_id: chat, ...bcPayload(body) });
  return tg('sendMessage', { chat_id: chat, text: `ترسلها لـ ${n} مشترك؟`, reply_markup: kb([[{ text: `✅ إي، أرسلها لـ ${n}`, callback_data: 'bc:go' }], [{ text: '✏️ أكتبها من جديد', callback_data: 'adm:bc' }, { text: '❌ إلغاء', callback_data: 'bc:no' }]]) });
}
async function adminCb(d, chat, msg, reply) {
  if (d === 'adm') { await r1('DEL', `tg:adm:wait:${chat}`); return reply(panelText, panelKb()); }
  if (d === 'adm:st') return reply(await statsText(), backKb());
  if (d === 'adm:stop') {
    const job = await cast.getJob();
    if (!job || job.status !== 'running') return reply('ماكو إعلان ديوصل هسه 👍', backKb());
    await r1('HSET', cast.K.job, 'status', 'cancelled');
    return reply(`⏹️ وكّفت الإعلان. وصل لـ ${job.ok} من ${job.total} قبل الإيقاف.`, backKb());
  }
  if (d === 'adm:bc') {
    await r1('SET', `tg:adm:wait:${chat}`, '1', 'EX', 900);
    return reply('✍️ اكتب نص الإعلان هسه ودزه هنا كرسالة عادية.\nبعدها أطلعلك معاينة، وما ينرسل شي قبل ما تأكد.', kb([[{ text: '❌ إلغاء', callback_data: 'adm' }]]));
  }
  if (d === 'bc:no') { await r1('DEL', cast.K.draft(chat)); return reply('❌ انلغى، ما انرسل شي.', backKb()); }
  const body = await r1('GET', cast.K.draft(chat));
  if (!body) return reply('المعاينة انتهت، ارسل /broadcast من جديد.');
  const r = await cast.start({ text: body, admin: chat, payload: bcPayload(body) });
  if (r.error === 'busy') return reply(`⏳ أكو بث شغال (${r.job.pos}/${r.job.total}). انتظره يخلص، أو /cancel.`);
  await r1('DEL', cast.K.draft(chat));
  kick();
  return reply(`🚀 بدأ الإرسال لـ ${r.total} مشترك. يوصلك تقرير لمن يخلص.`, backKb());
}

module.exports = async function telegram(req, res) {
  const host = req.headers.host || 'husham-ahmed.vercel.app';
  if (!TOKEN || !SECRET) return send(res, 503, { ok: false, error: 'bot not configured' });

  // One-time: register the webhook and the command list.
  const q0 = new URL(req.url, `https://${host}`).searchParams;
  // Broadcast worker: started by the previous run (header) or by the Vercel cron (every minute).
  // It only continues a job the admin already confirmed, and the lock keeps it to one run at a time.
  if (q0.get('work') === '1') {
    const fromCron = /vercel-cron/i.test(req.headers['user-agent'] || '');
    if (!fromCron && req.headers['x-tg-work'] !== SECRET) return send(res, 404, { ok: false });
    if (!configured()) return send(res, 503, { ok: false });
    workUrl = `https://${host}/api/telegram?work=1`;
    const job = await cast.getJob();
    if (!job || job.status !== 'running') return send(res, 200, { ok: true, idle: true });
    if (fromCron && Date.now() - Number(job.touched || 0) < 30000) return send(res, 200, { ok: true, busy: true });
    send(res, 202, { ok: true });
    return waitUntil(cast.runBatch(TOKEN).then((r) => { if (r.more) kick(); }).catch((e) => console.error('bc', e && e.message)));
  }
  if (req.method === 'GET') {
    const q = q0;
    if (q.get('setup') !== SECRET) return send(res, 404, { ok: false });
    const hook = await tg('setWebhook', { url: `https://${host}/api/telegram`, secret_token: SECRET, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true });
    const cmds = await tg('setMyCommands', { commands: [
      { command: 'start', description: 'القائمة الرئيسية · سەرەتا' },
      { command: 'all', description: 'كل المواعيد · هەموو ژوانەکان' },
      { command: 'lang', description: 'عربي / کوردی' }] });
    if (ADMIN) await tg('setMyCommands', { scope: { type: 'chat', chat_id: Number(ADMIN) }, commands: [
      { command: 'start', description: 'القائمة الرئيسية' }, { command: 'admin', description: '⚙️ لوحة التحكم' }] });
    await tg('setMyDescription', { description: 'مواعيد قنصلية فرانكفورت وسفارة برلين، يحدّثها هشام يومياً. مجاني.' });
    return send(res, 200, { ok: true, webhook: hook.ok === true, commands: cmds.ok === true });
  }

  if (req.method !== 'POST') return send(res, 405, { ok: false });
  if (req.headers['x-telegram-bot-api-secret-token'] !== SECRET) return send(res, 401, { ok: false });
  try { await handle(await jsonBody(req), host); } catch (e) { console.error('telegram', e && e.message); }
  return send(res, 200, { ok: true }); // always 200, or Telegram keeps retrying
};

module.exports._test = { match, allText, card, bcPayload };
