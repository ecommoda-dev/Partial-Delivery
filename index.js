// ══════════════════════════════════════════════════════════════
// §HEADER
// Worker: partial-delivery-worker — EcomModa
// Tool:   التسليم الجزئي — Partial Delivery
//
// skills: worker-builder v4.6.1 · constants v6.5.0 · html-builder v7.2.0 ·
//         order-lifecycle v1.8.0 · shopify-graphql-helper v3.4.0 — 28-12-2026
//         (v1.10.0: worker-builder v4.6.1 — diag + get_logs بس، صفر تغيير في مسار الحذف/الاسترداد)
//         (v1.9.0: constants/shopify-graphql-helper على بنود ترقية Admin API 2026-10 بس —
//         باقي بنود المهارتين ماتراجعتش · Shopify Admin API = 2026-10)
//         (v1.6.0 نفسها محتاجة تحديث على shopify-graphql-helper و
//         constants — راجع §PREREG تحت ونفس الملف في ecommoda-constants)
//
// 🔴 **بتعمل إيه بالظبط.** الموظف بيدخل رقم أوردر أو يسكن الـ Order ID —
//    الأوردر ده S1 = Shipped (أو In-Return — قاعدة ١٢) والمنتجات فيه
//    Fulfilled بالكامل. الموظف بيختار منتج (أو أكتر) اتضح إنه مش هيتسلّم
//    فعليًا، والأداة بتحذفه من الأوردر بلا ما تلمس باقي المنتجات:
//    ① تلغي الفلفلمنت الحالي (بيرجع الكل Unfulfilled) ·
//    ② Order Edit (`orderEditBegin`→`orderEditSetQuantity`→`orderEditCommit`)
//       بيصفّر كمية المنتج(ات) المطلوب حذفها ·
//    ③ فلفلمنت جديد (`fulfillmentCreate`) لباقي المنتجات — فترجع الحالة
//       Fulfilled زي ما كانت، والأوردر يفضل S1=Shipped زي ما هو.
//    ⛔ **الأداة مالهاش علاقة بالـ Return ولا بالفلوس** — الأثر المالي (لو فيه رد
//    فلوس) شغل أداة تانية (`cod-payment-center-worker`).
// 🔴 **v1.2.0 (29-10-2026) — أوردرات الاستبدال S2:** S1 = Delivered و S2 ∈
//    {Shipped, In-Return}. المنتجات المسموح حذفها = القطع اللي اتفلفلت **بعد**
//    `createdAt` بتاع آخر Return (قراءة بس · محتاجة `read_returns`) — القطع الأصلية
//    اللي اتسلّمت قبل كده مش من نطاق الأداة. وبنلغي ونعيد فلفلمنت الفلفلمنت اللي فيه
//    القطع بس. S1 و S2 مؤهلين مع بعض = رفض بسبب. الدفتر: `machine='S2'` · `cycle_key='partial'`.
//
// 🔴 **الترتيب ده قرار معماري مش تفصيلة تنفيذ** — Shopify's Order Edit API
//    بيقدر يعدّل كمية غير مُنفَّذة بس (`unfulfilledQuantity`). المنتج
//    Fulfilled كامل مالوش `unfulfilledQuantity` يتصفّر، فلازم إلغاء
//    الفلفلمنت الأول يرجّع الكمية unfulfilled قبل أي تعديل (Order Edit
//    نفسه ما بيلمسش حالة الفلفلمنت — Step 5A ⑩ ①: كل تحقق ممكن قبل أول
//    فعل لا رجعة فيه، والإلغاء هنا هو الفعل الأول ومطلوب لغيره).
//
// 🔴 **الأداة دي قطعة مستقلة — نفس شكل الطابورين بالظبط** (قرار ٨ في
//    `ecommoda-tool-migration-playbook`): ريبو واحد + Worker واحد + HTML
//    واحد. مفيش دمج مع هب `Delivery-COD-Operations-Center` — بطاقة بس على
//    الشاشة الرئيسية بتاعته بتفتح رابط الصفحة دي (نفس نمط `ready-orders`/
//    `shipped-orders`)، عشان مولّد الصفحات المدموجة
//    (`docs/port-standalone.py`) مقفول على الأداتين المسجّلتين فيه ولازم
//    قرار أحمد صريح يوسّعه لأداة تالتة.
//
// ⛔⛔⛔ **بند حاجز قبل أول نشر — لازم يُحسم قبل التشغيل.**
//    `tool = 'partial_delivery'` **لسه مش مسجّل** في `ecommoda-constants`
//    §7 (Rule 7: التسجيل قبل أول `writeLog` — القاعدة دي اتخرقت **ست
//    مرات** في ستاك EcomModa، وكل مرة الادعاء كان مكتوب في `CLAUDE.md`).
//    القيم المقترحة هنا (بانتظار تأكيد أحمد):
//      tool = 'partial_delivery'
//      type = 'remove_item' · 'remove_failed' · 'login' · 'logout'
//    ممنوع أي `writeLog` بالقيم دي ينزل `main` قبل ما تتسجّل في المهارة.
//
// 🔴 **v1.0.1 (بلاغ #55619 · 20-09-2026)** — ② كانت بترمي دايمًا:
//    "calculatedOrder_lookup: Field 'calculatedOrder' doesn't exist on
//    type 'QueryRoot'". `calculatedOrder(id:)` **مش موجودة** كـ query
//    field على QueryRoot أصلاً (اتأكّد بالاستقصاء الحي على السكيما)، والوصول
//    ليها بعد `orderEditBegin` لازم يبقى عن طريق `node(id:)` العام + fragment
//    — تفاصيل كاملة فوق `editRemoveLineItems`. **والأثر الحقيقي على
//    #55619:** ① (fulfillmentCancel) نجحت وسابت الأوردر UNFULFILLED، وبعدين
//    ② رمت الاستثناء قبل أي Order Edit — يعني الأوردر فضل واقف UNFULFILLED
//    من غير إعادة فلفلمنت لحد ما التاب اتقفل. أي أوردر لمسته المحاولات
//    الفاشلة قبل النشرة دي محتاج مراجعة يدوية (فلفلمنت جديد أو إعادة محاولة
//    بعد النشر).
//
// 🔴 **v1.0.2 (24-09-2026)** — استبدال `check-log-values.mjs` بنسخة مصلَّحة
//    (كانت بتدوّر على `type:` بنقطتين بس وبتفوّت object shorthand `{ type }`
//    في صمت — الفحص المصلَّح رجّع نفس الخمس قيم بدقة، exit 0). + تنفيذ
//    الحارس الديناميكي (worker-builder Step 7-ج، الطبقة ٥) جوّه `writeLog`
//    — `§LOG-REG`: `LOG_REGISTRY` مبني من `log-values.json`، وأي (tool,type)
//    مش مسجّلة بتتكتب برضه + `extra._unregistered=true` + UPSERT صامت في
//    `log_value_alerts`. مفيش رفض كتابة أبدًا.
//
// 🔴 **v1.1.0 (22-10-2026 · طلب أحمد)** — بعد كل حذف اتأكد (success/warning)
//    بيتكتب سطر `pending` لكل قطعة اتحذفت في جدول D1 المشترك
//    `warehouse_return_items` (§LEDGER تحت) — عشان محطة استلام المخزن
//    (`package-transfer-to-warehouse-worker`) تعرف إن القطعة في المكتب ومستنية
//    ترجع، وتقفل السطر لما القطعة تتسكن. الاستعلام بقى بيجيب `variant { id barcode }`.
//    ⚠️ فشل الدفتر **مابيلغيش الحذف** — بيتحوّل `warning`. وصفر قيمة `type` جديدة.
//
// 🔴 **v1.3.0 (08-11-2026 · طلب أحمد)** — فلتر `results` (قايمة مفصولة بفاصلة من
//    `success,warning,error,rejected,already`) على `get_logs` و`get_logs_count` و
//    `get_logs_export` من `buildLogFilterSQL` — بيفلتر على `extra.result` جوّه الـ SQL
//    مش في المتصفح (صفحة الـ١٠٠ صف + العدّاد + التصدير لازم يشوفوا نفس الفلتر).
//    `json_valid` حارس: صف قديم `extra` بتاعه باظ مايوقّعش الاستعلام كله (`json_extract`
//    بترمي على JSON غلط). صفر قيمة `type` جديدة · صفر تغيير في الكتابة.
//
// 🟡 **v1.10.0 (28-12-2026 · worker-builder v4.6.1)** — صفر تغيير في مسار الحذف/الاسترداد/الدفتر:
//    ثابت واحد `SHOPIFY_API_VERSION` لـ shopifyGQL و diag · diag فيه سطرين `تطبيق شوبيفاي (Custom App)`
//    و`شوبيفاي API version` (المطلوب · الفعلي من هيدر X-Shopify-API-Version) · الرصيد والتكلفة بقوا
//    سطور معلومة ℹ️ (من غير ok) والحكم الكلي `ok !== false` · get_logs: حارس parseInt (Number.isFinite +
//    clamp بنفس الافتراضي 100/0 والحد 100) + `sortBy`/`sortDir` بقايمة بيضاء (الافتراضي من غير باراميتر =
//    timestamp DESC ثم id DESC) · check-log-values.mjs → v3.2.
// ══════════════════════════════════════════════════════════════
const TOOL_NAME      = 'partial_delivery';
const WORKER_VERSION = '1.10.0';
const SHOPIFY_API_VERSION = '2026-10'; // ← ecommoda-constants §1 · مصدر واحد للنداء ولـ diag

// ══════════════════════════════════════════════════════════════
// §CORS — Option B (قايمة صارمة)
// ══════════════════════════════════════════════════════════════
// ⚠️ أداة كتابة على أوردر حقيقي (Order Edit + Fulfillment) — نفس انحراف
//    `worker-builder` Step 3 الموثّق في أدوات التحصيل: الرد بيحمل اسم
//    عميل ومنتجات، ومستهلكه واحد معروف.
const ALLOWED_ORIGINS = ['https://ecommoda-dev.github.io'];
function getCORS(request) {
  const origin  = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin':  allowed,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
}

// ══════════════════════════════════════════════════════════════
// §HELPERS
// ══════════════════════════════════════════════════════════════
function json(data, status = 200, request = null) {
  const headers = { 'Content-Type': 'application/json' };
  Object.assign(headers, request ? getCORS(request) : { 'Access-Control-Allow-Origin': ALLOWED_ORIGINS[0] });
  return new Response(JSON.stringify(data), { status, headers });
}

function assertEnv(env) {
  const missing = [];
  if (!env.DB)            missing.push('DB (d1_databases binding)');
  if (!env.SHOP_DOMAIN)   missing.push('SHOP_DOMAIN');
  if (!env.CLIENT_ID)     missing.push('CLIENT_ID');
  if (!env.CLIENT_SECRET) missing.push('CLIENT_SECRET');
  if (missing.length) {
    throw new Error(`متغيّرات ناقصة: ${missing.join(' · ')} — شغّل ?action=diag`);
  }
}

// ─── §HELPERS::time — توقيت القاهرة يتحسب مايتكتبش ثابت (constants §13) ───
const CAIRO_TZ = 'Africa/Cairo';
const _cairoFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function cairoParts(d) {
  try {
    const o = {};
    for (const p of _cairoFmt.formatToParts(d)) if (p.type !== 'literal') o[p.type] = p.value;
    if (o.hour === '24') o.hour = '00';
    return o;
  } catch { return null; }
}
function cairoDate() { const p = cairoParts(new Date()); return p ? `${p.year}-${p.month}-${p.day}` : null; }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ══════════════════════════════════════════════════════════════
// §LOG-REG — الحارس الديناميكي لقيم اللوج (الطبقة ٥ · worker-builder Step 7-ج)
// ══════════════════════════════════════════════════════════════
// قطعة الأداة دي بس من log-values.json اللي جنبها — بتتحدّث معاه في نفس
// الـ commit. الأداة دي بتكتب تحت tool واحد بس (partial_delivery)، مفيش
// كاتب تاني ولا سجل مشترك.
const LOG_REGISTRY = {
  partial_delivery: new Set(['login', 'logout', 'rejected', 'remove_failed', 'remove_item']),
};

const isRegisteredLogValue = (tool, type) => !!LOG_REGISTRY[tool]?.has(type);

// UPSERT على (source_tool, tool, type) — صف واحد لكل قيمة، hits بيعدّ.
// الحدث الكامل مش بيضيع: الصف الأصلي موجود في logs وعليه _unregistered،
// والجدول ده فهرس مش سجل تاني — عشان كده dedupe مش صف لكل حدث.
const LOG_ALERT_SQL = `
  INSERT INTO log_value_alerts
    (source_tool, tool, type, first_seen, last_seen, hits,
     worker_version, sample_order_name, sample_employee, sample_notes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(source_tool, tool, type) DO UPDATE SET
    last_seen         = excluded.last_seen,
    hits              = log_value_alerts.hits + excluded.hits,
    worker_version    = excluded.worker_version,
    sample_order_name = excluded.sample_order_name,
    sample_employee   = excluded.sample_employee,
    sample_notes      = excluded.sample_notes,
    status            = CASE WHEN log_value_alerts.status = 'ignored'
                             THEN 'ignored' ELSE 'open' END
`;

// فشل التنبيه ممنوع يأثر على أي حاجة — try/catch صامت. بتجمّع التكرار
// جوّه نفس الدفعة في صف واحد (hits) قبل ما تكتب.
async function noteUnregisteredLogValues(db, entries) {
  const byPair = new Map();
  for (const e of entries) {
    const key = `${e.tool}\u0000${e.type}`;
    const acc = byPair.get(key);
    if (acc) { acc.hits++; continue; }
    byPair.set(key, { entry: e, hits: 1 });
  }
  const now = new Date().toISOString();
  for (const { entry, hits } of byPair.values()) {
    try {
      await db.prepare(LOG_ALERT_SQL).bind(
        TOOL_NAME, entry.tool ?? '(بدون tool)', entry.type ?? '(بدون type)',
        now, now, hits, WORKER_VERSION ?? null,
        entry.orderName ?? null, entry.employee ?? null,
        entry.notes ? String(entry.notes).slice(0, 200) : null,
      ).run();
    } catch (e) { /* متعمّد: التنبيه فهرس، وفشله أهون من تعطيل الأداة */ }
  }
}

// ══════════════════════════════════════════════════════════════
// §SHARED — copy verbatim from references/shared-functions.md — never modify
// ══════════════════════════════════════════════════════════════
async function verifyEmployee(db, username, pin) {
  const row = await db.prepare(
    'SELECT display_name, is_active FROM employees WHERE username = ? AND pin = ?'
  ).bind(username, pin).first();
  if (!row) return null;
  if (!row.is_active) throw new Error('الحساب موقوف — تواصل مع المسؤول');
  db.prepare('UPDATE employees SET last_login = ? WHERE username = ?')
    .bind(new Date().toISOString(), username).run().catch(() => {});
  return row.display_name;
}

async function checkEmployee(db, username) {
  const row = await db.prepare(
    'SELECT is_active, pin FROM employees WHERE username = ?'
  ).bind(username).first();
  if (!row) return { exists: false, hasPin: false, isActive: false };
  return { exists: true, hasPin: !!row.pin, isActive: !!row.is_active };
}

async function registerPin(db, username, pin) {
  const row = await db.prepare(
    'SELECT pin, is_active FROM employees WHERE username = ?'
  ).bind(username).first();
  if (!row)           throw new Error('اسم المستخدم غير موجود');
  if (!row.is_active) throw new Error('الحساب موقوف — تواصل مع المسؤول');
  if (row.pin)        throw new Error('هذا المستخدم مسجّل بالفعل — تواصل مع المسؤول لإعادة الضبط');
  await db.prepare('UPDATE employees SET pin = ? WHERE username = ?').bind(pin, username).run();
  return true;
}

async function writeLog(db, entry) {
  // ─── §LOG-REG guard (الطبقة ٥) — مفيش رفض كتابة أبدًا ───
  const unregistered = !isRegisteredLogValue(entry.tool, entry.type);
  const extra = unregistered
    ? { ...(entry.extra || {}), _unregistered: true }
    : entry.extra;

  await db.prepare(`
    INSERT INTO logs
      (timestamp, tool, type, employee, order_id, order_name,
       sku, product_title, delta, value_before, value_after, notes, extra)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    entry.timestamp    ?? new Date().toISOString(),
    entry.tool, entry.type,
    entry.employee     ?? null,
    entry.orderId      ?? null,
    entry.orderName    ?? null,
    entry.sku          ?? null,
    entry.productTitle ?? null,
    entry.delta        ?? null,
    entry.valueBefore  ?? null,
    entry.valueAfter   ?? null,
    entry.notes        ?? null,
    extra ? JSON.stringify(extra) : null
  ).run();

  if (unregistered) await noteUnregisteredLogValues(db, [entry]).catch(() => {});
}

// ─── §SHARED::buildLogFilterSQL — قوايم (multi-select) + مدى تاريخ ───
function buildLogFilterSQL({ employees, types, results, search, dateFrom, dateTo }) {
  const where = ['tool = ?', "type NOT IN ('login','logout')"];
  const args  = [TOOL_NAME];
  if (employees && employees.length) {
    where.push(`employee IN (${employees.map(() => '?').join(',')})`);
    args.push(...employees);
  }
  if (types && types.length) {
    where.push(`type IN (${types.map(() => '?').join(',')})`);
    args.push(...types);
  }
  if (results && results.length) {
    // النتيجة مخزّنة في `extra.result` (JSON نص) — json_valid بيحمي من صف extra بتاعه باظ أو NULL
    where.push(`CASE WHEN json_valid(extra) THEN json_extract(extra, '$.result') END IN (${results.map(() => '?').join(',')})`);
    args.push(...results);
  }
  if (search) {
    where.push('(order_name LIKE ? OR notes LIKE ?)');
    args.push(`%${search}%`, `%${search}%`);
  }
  if (dateFrom) { where.push('timestamp >= ?'); args.push(dateFrom); }
  if (dateTo)   { where.push('timestamp <= ?'); args.push(dateTo); }
  return { whereSql: where.join(' AND '), args };
}

// ─── §SHARED::orderByClause — ترتيب server-side بقايمة بيضاء (shared-functions.md) ───
// ⚠️ قائمة **مقفولة** — القيمة جاية من العميل وبتتلزق في نص SQL (ORDER BY مابيقبلش bind).
//    أي قيمة بره القايمة بترجع للافتراضي بدون خطأ.
// ⚠️ json_extract محمي بـ json_valid (نفس فلتر results فوق) — صف extra بتاعه باظ مايوقّعش الاستعلام.
const LOG_SORT_COLUMNS = {
  date: 'timestamp', time: 'timestamp', employee: 'employee', orderName: 'order_name', type: 'type',
  machine: `CASE WHEN json_valid(extra) THEN json_extract(extra, '$.machine') END`,
  result:  `CASE WHEN json_valid(extra) THEN json_extract(extra, '$.result') END`,
};
function orderByClause(sortBy, sortDir) {
  const col = LOG_SORT_COLUMNS[String(sortBy || '')] || 'timestamp';
  const dir = String(sortDir || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  // 🔴 كاسر تعادل إلزامي (id) — من غيره صفوف نفس القيمة بترتيب عشوائي بين الصفحات.
  //    الافتراضي (من غير باراميتر) = timestamp DESC, id DESC — نفس ترتيب ما قبل v1.10.0.
  return col === 'timestamp' ? ` ORDER BY timestamp ${dir}, id ${dir}`
                             : ` ORDER BY ${col} ${dir}, timestamp DESC, id DESC`;
}

// ══════════════════════════════════════════════════════════════
// §SHOPIFY — نسخة قانونية من shopify-graphql-helper Step 1 · Step 1C
// ══════════════════════════════════════════════════════════════
let _lastThrottle = null, _lastQueryCost = [];

// §SHOPIFY::getAccessToken — بانضباط retry+backoff (worker-builder Step 5A ⑯②)
// التوكن مشترك بين كل Workers الستاك، فالفشل العابر لازم يتعافى.
const OAUTH_MAX_ATTEMPTS = 3;
async function getAccessToken(env) {
  let lastErr = null;
  for (let attempt = 1; attempt <= OAUTH_MAX_ATTEMPTS; attempt++) {
    try {
      const resp = await fetch(`https://${env.SHOP_DOMAIN}/admin/oauth/access_token`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, grant_type: 'client_credentials' }),
      });
      if (!resp.ok) {
        const retriable = resp.status === 429 || resp.status >= 500;
        lastErr = new Error(`OAuth failed: ${resp.status}`);
        if (retriable && attempt < OAUTH_MAX_ATTEMPTS) { await sleep(700 * attempt); continue; }
        throw lastErr;
      }
      const data = await resp.json();
      if (!data.access_token) throw new Error('OAuth: No access_token in response');
      return data.access_token;
    } catch (e) {
      lastErr = e;
      if (attempt < OAUTH_MAX_ATTEMPTS) { await sleep(400 * attempt); continue; }
      throw lastErr;
    }
  }
  throw lastErr || new Error('OAuth: unknown failure');
}

// §SHOPIFY::shopifyGQL — النسخة القانونية بالحرف (shopify-graphql-helper Step 1)
async function shopifyGQL(env, token, query, variables = {}, opName = 'shopify', costLog = null) {
  const MAX_ATTEMPTS = 3;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let resp, text;
    try {
      resp = await fetch(`https://${env.SHOP_DOMAIN}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query, variables }),
      });
      text = await resp.text();
    } catch (e) {
      lastErr = new Error(`${opName}: network failure — ${e.message}`);
      if (attempt < MAX_ATTEMPTS) { await sleep(400 * attempt); continue; }
      throw lastErr;
    }
    if (!resp.ok) {
      const retriable = resp.status === 429 || resp.status >= 500;
      lastErr = new Error(`${opName}: Shopify HTTP ${resp.status} — ${text.slice(0, 180)}`);
      if (retriable && attempt < MAX_ATTEMPTS) { await sleep(700 * attempt); continue; }
      throw lastErr;
    }
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error(`${opName}: non-JSON response — ${text.slice(0, 180)}`); }

    if (Array.isArray(data.errors) && data.errors.length) {
      const codes = data.errors.map(e => e?.extensions?.code).filter(Boolean);
      lastErr = new Error(`${opName}: ${data.errors.map(e => e.message).join(' | ')}` + (codes.length ? ` [${codes.join(',')}]` : ''));
      if (codes.includes('THROTTLED') && attempt < MAX_ATTEMPTS) { await sleep(1200 * attempt); continue; }
      throw lastErr;
    }
    if (!data.data) throw new Error(`${opName}: response has no data — ${text.slice(0, 180)}`);

    if (data.extensions?.cost) {
      const c = data.extensions.cost;
      if (c.throttleStatus) _lastThrottle = c.throttleStatus;
      const entry = { op: opName, requested: c.requestedQueryCost ?? null, actual: c.actualQueryCost ?? null };
      _lastQueryCost = [entry];
      if (costLog) costLog.push(entry);
    }
    return data;
  }
  throw lastErr || new Error(`${opName}: unknown failure`);
}

// ─── §DIAG::shopifyApp — سطرين إلزاميين في `?action=diag` (Step 5A ⑨) ───
// ① أنهي Custom App الـ Worker واخد منه صلاحياته ② الإصدار المطلوب ↔ اللي شوبيفاي نفّذت بيه فعلًا.
// مستقلة بنداءها: مابتحتاجش تعديل في `shopifyGQL`، ومابترميش — الفشل سطر أحمر لوحده.
async function diagShopifyApp(env, token, apiVersion) {
  const A = 'تطبيق شوبيفاي (Custom App)', V = 'شوبيفاي API version';
  try {
    const resp = await fetch(`https://${env.SHOP_DOMAIN}/admin/api/${apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query: '{ currentAppInstallation { app { title apiKey } } }' }),
    });
    const served = resp.headers.get('X-Shopify-API-Version');
    const version = {
      ok: served === apiVersion, label: V,
      detail: served
        ? `المطلوب ${apiVersion} · الفعلي ${served}` + (served === apiVersion ? '' : ' — الأداة شغّالة على إصدار غير المكتوب في الكود')
        : `المطلوب ${apiVersion} · شوبيفاي ما رجّعتش الهيدر X-Shopify-API-Version`,
    };
    const data = await resp.json().catch(() => null);
    const app = data?.data?.currentAppInstallation?.app;
    const why = data?.errors?.map?.(e => e.message).join(' | ') || `HTTP ${resp.status}`;
    return [
      { ok: !!app?.title, label: A, detail: app?.title ? `${app.title} · Client ID ${app.apiKey}` : `تعذّر — ${why}` },
      version,
    ];
  } catch (e) {
    return [{ ok: false, label: A, detail: e.message }, { ok: false, label: V, detail: `المطلوب ${apiVersion} · ${e.message}` }];
  }
}

// ─── §SHOPIFY::gidToNumeric / numericToGid ───
function gidToNumeric(gid) { return gid ? String(gid).split('/').pop() : null; }
function orderGid(numericId) { return `gid://shopify/Order/${numericId}`; }

// ─── §SHOPIFY::normalizeOrderQuery — الباركود الطويل مقابل الاسم ───
// نفس عتبة `dcoScanParse` بالحرف: ID رقمي طويل (≥١٠ خانات) يتفسّر كـ ID،
// وأي حاجة تانية اسم (بعد حذف `#`).
function parseOrderQuery(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return null;
  const digitsOnly = clean.replace(/\D/g, '');
  if (digitsOnly.length >= 10 && digitsOnly === clean.replace(/^#/, ''))
    return { kind: 'id', id: digitsOnly };
  const name = clean.startsWith('#') ? clean : '#' + clean;
  return { kind: 'name', name };
}

// ══════════════════════════════════════════════════════════════
// §ORDER — قراءة أوردر كاملة (نفس الاستعلام للـ lookup وللتحقق الطازج قبل الكتابة)
// ══════════════════════════════════════════════════════════════
const ORDER_FIELDS = `
  id name cancelledAt displayFulfillmentStatus displayFinancialStatus
  customer { displayName }
  manualStatusMf: metafield(namespace: "custom", key: "manual_status") { value }
  manualStatus2Mf: metafield(namespace: "custom", key: "status_2_r_e") { value }
  zoneMf: metafield(namespace: "custom", key: "zone") { value }
  courierMf: metafield(namespace: "custom", key: "courier") { value }
  lineItems(first: 50) {
    nodes { id title sku variantTitle currentQuantity quantity unfulfilledQuantity
             image { url } variant { id barcode } }
  }
  fulfillments(first: 10) {
    id status displayStatus createdAt
    fulfillmentLineItems(first: 50) { nodes { quantity lineItem { id } } }
  }
  fulfillmentOrders(first: 10) {
    nodes {
      id status
      lineItems(first: 50) {
        nodes { id remainingQuantity totalQuantity lineItem { id } }
      }
    }
  }
`;

async function fetchOrderById(env, token, numericId, costLog) {
  const data = await shopifyGQL(env, token,
    `query OrderLookup($id: ID!) { order(id: $id) { ${ORDER_FIELDS} } }`,
    { id: orderGid(numericId) }, 'order_lookup_id', costLog);
  return data?.data?.order || null;
}

// §3.1 shopify-graphql-helper: name: بحث مش قراءة بمفتاح — لازم مطابقة الاسم الراجع
function cleanOrderName(n) { return String(n || '').replace(/^#/, ''); }

async function fetchOrderByName(env, token, name, costLog) {
  const data = await shopifyGQL(env, token,
    `query OrderSearch($q: String!) { orders(first: 1, query: $q) { nodes { ${ORDER_FIELDS} } } }`,
    { q: `name:${name}` }, 'order_lookup_name', costLog);
  const node = data?.data?.orders?.nodes?.[0] || null;
  if (!node) return null;
  if (cleanOrderName(node.name) !== cleanOrderName(name)) return null; // مطابقة إلزامية
  return node;
}

async function resolveOrder(env, token, rawQuery, costLog) {
  const parsed = parseOrderQuery(rawQuery);
  if (!parsed) return { order: null, error: 'قيمة فاضية' };
  const order = parsed.kind === 'id'
    ? await fetchOrderById(env, token, parsed.id, costLog)
    : await fetchOrderByName(env, token, parsed.name, costLog);
  return { order, error: order ? null : 'الأوردر غير موجود' };
}

// ─── §ORDER::eligibility — نفس الفحص للعرض وللتحقق الطازج قبل الكتابة ───
// 🔴 v1.2.0 — الأداة بقت بتشتغل على ماكينتين:
//    · S1 ∈ {Shipped, In-Return} → ماكينة S1 (زي ما كانت بالحرف)
//    · S1 = Delivered و S2 ∈ {Shipped, In-Return} → ماكينة S2 (دورة استبدال/استرجاع)
//    (order-lifecycle Rule 12: In-Return ≡ Shipped في الماكينتين)
//    ⛔ الاتنين مؤهلين مع بعض (S1 و S2 معًا) = رفض بسبب مكتوب — قرار أحمد 29-10-2026.
const ELIGIBLE_STATUS = new Set(['Shipped', 'In-Return']);

// 🔴 v1.4.0 — ماكينة `s1_ready`: أوردر S1 = Ready على Showroom (Zone و Courier الاتنين) وفلفلمنته UNFULFILLED.
//    الطرد ما خرجش من المكتب — فمفيش فلفلمنت يتلغى ولا يتعاد، والقطعة المحذوفة بتتسجّل في دفتر الرجوع
//    للمخزن (هتفضل في المكتب لحد ما مندوب المخزن ياخدها). S2 = Ready خارج النطاق (قرار أحمد 25-11-2026).
const normShowroom = v => String(v || '').trim().toLowerCase().replace(/[\s_-]/g, '');
const isShowroomValue = v => normShowroom(v) === 'showroom';

// بيرجّع { machine: 's1'|'s2'|null, reason }
function pickMachine(order) {
  const s1 = order.manualStatusMf?.value || null;
  const s2 = order.manualStatus2Mf?.value || null;
  const s1Ok = !!s1 && ELIGIBLE_STATUS.has(s1);
  const s2Ok = !!s2 && ELIGIBLE_STATUS.has(s2);
  if (s1 === 'Ready') {
    const zone = order.zoneMf?.value || null;
    const courier = order.courierMf?.value || null;
    if (!isShowroomValue(zone) || !isShowroomValue(courier))
      return { machine: null,
        reason: `S1 = Ready — التسليم الجزئي على أوردر Ready مسموح لـ Showroom بس (Zone = Show_Room و Courier = Showroom). الحالي: Zone = ${zone || '—'} · Courier = ${courier || '—'}` };
    if (s2Ok)
      return { machine: null, reason: `S1 = Ready و S2 = ${s2} معًا — حالة غير متوقعة، الأداة بتوقف عن قصد` };
    return { machine: 's1_ready', reason: null };
  }
  if (s1Ok && s2Ok)
    return { machine: null, reason: `S1 = ${s1} و S2 = ${s2} معًا — الأوردر على الماكينتين في نفس الوقت، والأداة بتوقف عن قصد. لازم واحدة منهم تتقفل الأول وبعدها حاول تاني` };
  if (s1Ok) return { machine: 's1', reason: null };
  if (s2Ok) {
    if (s1 !== 'Delivered')
      return { machine: null, reason: `S1 = ${s1 || '—'} و S2 = ${s2} — دورة الاستبدال بتبدأ بعد S1 = Delivered بس` };
    return { machine: 's2', reason: null };
  }
  return { machine: null,
    reason: `S1 = ${s1 || '—'} · S2 = ${s2 || '—'} — الأداة دي لأوردرات S1 أو S2 = Shipped/In-Return بس` };
}

// ── نص «Reason» في Order Edit (v1.2.0) — صفوف تحت بعض ──
// منتج واحد:  تسليم جزئي / العميل لم يستلم المنتج (SKU ×الكمية) / والقطعة رجعت مع المندوب / تم استلام…
// أكتر من منتج: سطر لكل (SKU ×الكمية). SKU فاضي → title بدله.
// سبب الموظف الحر (لو كُتب) في سطر «ملاحظة:» آخر الرسالة.
function buildStaffNote(items, employee, reason, machine) {
  const label = i => `(${i.sku || i.title} ×${i.quantity})`;
  if (machine === 's1_ready') { // v1.4.0 — Ready/Showroom: القطعة في المكتب مش مع مندوب
    const l = ['تسليم جزئي شو روم', ...items.map(label), `تم الحذف من الأوردر بواسطة ${employee}`];
    if (reason) l.push(`ملاحظة: ${reason}`);
    return l.join('\n');
  }
  const lines = ['تسليم جزئي'];
  if (items.length === 1) {
    lines.push(`العميل لم يستلم المنتج ${label(items[0])}`, 'والقطعة رجعت مع المندوب');
  } else {
    lines.push('العميل لم يستلم المنتجات التالية:', ...items.map(label), 'والقطع رجعت مع المندوب');
  }
  lines.push(`تم استلام المنتجات المرتجعة من الأوردر بواسطة ${employee}`);
  if (reason) lines.push(`ملاحظة: ${reason}`);
  return lines.join('\n');
}

// ─── §ORDER::cycleStart — بداية آخر دورة R/E (S2 بس) ───
// 🔴 قراءة بس — الأداة مابتلمسش الـ Return ولا بتحذّر منه (قرار أحمد). بنقرا
//    `createdAt` عشان نعرف القطع الخارجة في الدورة دي (اللي اتفلفلت بعدها).
//    محتاجة `read_returns` — لو ناقصة shopifyGQL بترمي والمستدعي بيحوّلها لرفض بسبب.
async function fetchCycleStart(env, token, orderGid, costLog) {
  const data = await shopifyGQL(env, token,
    `query OrderReturns($id: ID!) { order(id: $id) { returns(first: 10) { nodes { id status createdAt } } } }`,
    { id: orderGid }, 'order_returns', costLog);
  const live = (data.data?.order?.returns?.nodes || [])
    .filter(r => r.status !== 'CANCELED' && r.status !== 'DECLINED')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return live[0]?.createdAt || null;
}

// أوردر S2 → context الأهلية (بيرمي لو قراءة الـ Return فشلت)
async function loadCycleContext(env, token, order, costLog) {
  if (pickMachine(order).machine !== 's2') return { cycleStart: null, cycleError: null };
  try {
    return { cycleStart: await fetchCycleStart(env, token, order.id, costLog), cycleError: null };
  } catch (e) {
    return { cycleStart: null, cycleError: e.message };
  }
}

// line item ids اللي اتفلفلت بعد بداية الدورة. `includeCancelled` للـ idempotency بس.
function postCycleLineIds(order, cycleStart, includeCancelled) {
  const t0 = Date.parse(cycleStart);
  const ids = new Set();
  for (const f of order.fulfillments || []) {
    if (!includeCancelled && f.status === 'CANCELLED') continue;
    if (!(Date.parse(f.createdAt) > t0)) continue;
    for (const n of f.fulfillmentLineItems?.nodes || []) if (n.lineItem?.id) ids.add(n.lineItem.id);
  }
  return ids;
}

// v1.5.0 — أقصى كمية تتحذف من السطر: S1 = كل الكمية الحالية · S2 = اللي اتفلفل من السطر بعد بداية الدورة (بحد الكمية الحالية)
function maxRemovableQty(order, li, machine, cycleStart) {
  if (machine !== 's2') return li.currentQuantity;
  const t0 = Date.parse(cycleStart);
  let out = 0;
  for (const f of order.fulfillments || []) {
    if (f.status === 'CANCELLED' || !(Date.parse(f.createdAt) > t0)) continue;
    for (const n of f.fulfillmentLineItems?.nodes || []) if (n.lineItem?.id === li.id) out += n.quantity || 0;
  }
  return Math.min(li.currentQuantity, out);
}

// v1.5.0 — كمية الحذف لكل سطر: `quantities[id]` اختياري (غيابه = الكمية كلها). بيرجّع { qtyById } أو { error }
function resolveRemoveQuantities(order, lineItemIds, quantities, machine, cycleStart) {
  const byId = new Map((order.lineItems?.nodes || []).map(li => [li.id, li]));
  const qtyById = {};
  for (const id of lineItemIds) {
    const li = byId.get(id);
    if (!li) continue;
    const max = maxRemovableQty(order, li, machine, cycleStart);
    const raw = quantities && Object.prototype.hasOwnProperty.call(quantities, id) ? quantities[id] : max;
    if (!Number.isInteger(raw) || raw < 1)
      return { error: `كمية الحذف للمنتج ${li.sku || li.title} لازم تكون رقم صحيح ≥ 1` };
    if (raw > max)
      return { error: `كمية الحذف المطلوبة (${raw}) للمنتج ${li.sku || li.title} أكبر من المتاح للحذف (${max})` };
    qtyById[id] = raw;
  }
  // 🔴 ممنوع حذف كل محتوى الأوردر — لازم يتبقى منتج واحد على الأقل
  const remaining = (order.lineItems?.nodes || []).reduce((sum, li) => sum + li.currentQuantity - (qtyById[li.id] || 0), 0);
  if (remaining <= 0)
    return { error: 'ده آخر منتج في الأوردر — حذف كل المحتوى ممنوع (الأوردر لازم يفضل فيه منتج واحد على الأقل). استخدم إلغاء الأوردر بدل التسليم الجزئي' };
  return { qtyById };
}

// المنتجات المسموح حذفها: S1 = أي سطر لسه موجود · S2 = القطع الخارجة في آخر دورة بس
function removableLineIds(order, machine, cycleStart) {
  const live = (order.lineItems?.nodes || []).filter(li => li.currentQuantity > 0);
  if (machine !== 's2') return live.map(li => li.id);
  const out = postCycleLineIds(order, cycleStart, false);
  return live.filter(li => out.has(li.id)).map(li => li.id);
}

function checkEligibility(order, requestedLineItemIds, ctx = {}) {
  if (!order) return { eligible: false, reason: 'الأوردر غير موجود' };
  if (order.cancelledAt) return { eligible: false, reason: 'الأوردر ملغي (cancelledAt) — مفيش تسليم جزئي على أوردر ملغي' };

  const { machine, reason } = pickMachine(order);
  if (!machine) return { eligible: false, reason };

  // 🔴 v1.7.0 — «اتشال بالفعل» مايحتاجش حالة فلفلمنت: بعد فشل جزئي الأوردر ممكن يبقى UNFULFILLED (الفلفلمنت اتلغى)
  //    ومحاولة الإصلاح لازم توصل لمسار `already` بدل ما تتحجب بـ«لازم Fulfilled». S2 بيفضل على قواعده (مش بنلمسه).
  if (machine !== 's2' && requestedLineItemIds && requestedLineItemIds.length) {
    const byIdEarly = new Map((order.lineItems?.nodes || []).map(li => [li.id, li]));
    if (requestedLineItemIds.every(id => byIdEarly.has(id) && byIdEarly.get(id).currentQuantity === 0))
      return { eligible: true, already: true, alreadyItem: requestedLineItemIds[0], machine };
  }

  if (machine === 's1_ready') {
    if (order.displayFulfillmentStatus !== 'UNFULFILLED')
      return { eligible: false, reason: `حالة الفلفلمنت = ${order.displayFulfillmentStatus} — أوردر Ready لازم يبقى UNFULFILLED (الطرد لسه في المكتب)` };
  } else if (!['FULFILLED', 'PARTIALLY_FULFILLED'].includes(order.displayFulfillmentStatus))
    return { eligible: false, reason: `حالة الفلفلمنت = ${order.displayFulfillmentStatus} — الأداة محتاجة أوردر Fulfilled فعلاً` };

  let removable = null;
  if (machine === 's2') {
    if (ctx.cycleError)
      return { eligible: false, reason: `تعذّرت قراءة دورة الاستبدال على شوبيفاي (${ctx.cycleError}) — راجع صلاحية read_returns` };
    if (!ctx.cycleStart)
      return { eligible: false, reason: 'S2 = ' + (order.manualStatus2Mf?.value || '—') + ' بس مفيش دورة استرجاع/استبدال على شوبيفاي — مفيش قطع خارجة نحدّدها' };
    removable = removableLineIds(order, 's2', ctx.cycleStart);
    if (!removable.length && !(requestedLineItemIds && requestedLineItemIds.length))
      return { eligible: false, reason: 'مفيش قطع خارجة في دورة الاستبدال الحالية (اللي اتفلفلت بعد آخر Return) — القطع الأصلية اللي اتسلّمت قبل كده مش من نطاق الأداة' };
  } else {
    removable = removableLineIds(order, 's1', null);
  }

  if (requestedLineItemIds && requestedLineItemIds.length) {
    const byId = new Map((order.lineItems?.nodes || []).map(li => [li.id, li]));
    const everOut = machine === 's2' ? postCycleLineIds(order, ctx.cycleStart, true) : null;
    for (const id of requestedLineItemIds) {
      const li = byId.get(id);
      if (!li) return { eligible: false, reason: `المنتج ${id} مش في الأوردر ده`, itemIssue: id };
      if (li.currentQuantity === 0) {
        // idempotent — بس في S2 لازم يكون من قطع الدورة (الأصلي المرتجع كمية صفر برضه وملوش دعوة بينا)
        if (!everOut || everOut.has(id)) return { eligible: true, already: true, alreadyItem: id, machine };
        return { eligible: false, reason: `المنتج ${li.sku || li.title} قطعة أصلية مش من قطع الاستبدال الخارجة — خارج نطاق التسليم الجزئي`, itemIssue: id };
      }
      if (machine === 's2' && !removable.includes(id))
        return { eligible: false, reason: `المنتج ${li.sku || li.title} قطعة أصلية اتسلّمت قبل دورة الاستبدال — خارج نطاق التسليم الجزئي`, itemIssue: id };
    }
  }
  return { eligible: true, machine, removableLineItemIds: removable };
}

// ══════════════════════════════════════════════════════════════
// §LEDGER — دفتر القطع الراجعة للمخزن (v1.1.0)
// ══════════════════════════════════════════════════════════════
// 🔴 **عقد مع `package-transfer-to-warehouse-worker`** — هو اللي بيقرا السطور
//    دي في محطة الاستلام وبيقفلها (`received`) لما القطعة تتسكن في المخزن.
//    الجدول وتعريفه في ريبو `Package-Transfer-To-Warehouse` →
//    `schema/warehouse_return_items.sql`. أي تغيير في اسم عمود أو قيمة
//    (`source` · `cycle_key` · `status`) يتعمل في الريبوهين في نفس التمريرة —
//    من غيره القايمة في المحطة بتفضل فاضية **بلا أي خطأ**.
// ⚠️ **ليه التسليم الجزئي لازم يكتب هنا:** الأوردر بيفضل `Shipped` بعد الحذف،
//    فعمره ما بيظهر في طابور محطة الاستلام. السطر ده هو الأثر الوحيد إن القطعة
//    في المكتب ومستنية ترجع.
// 🔴 v1.2.0 — `machine` = 'S1' | 'S2' حسب ماكينة الأوردر، و`cycle_key` فاضل `'partial'` (قرار أحمد: الأداة بلا علاقة بالـ Return).
// ⚠️ **قطعة لكل سطر** (`unit_index`) — الكمية ٢ = سطرين، عشان كل سكانة تقفل
//    قطعة واحدة بالظبط.
// ⚠️ **`INSERT OR IGNORE` على المفتاح الفريد** — إعادة نفس العملية مابتكررش
//    السطور. والـ `batch` ذرّي: يا كل السطور يا ولا واحد.
const LEDGER_SOURCE = 'partial_delivery';
const LEDGER_CYCLE  = 'partial';

function ledgerUnits(items) {
  const units = [];
  for (const it of items) {
    const qty = Number.isInteger(it.quantity) && it.quantity > 0 ? it.quantity : 0;
    for (let u = 1; u <= qty; u++) units.push({ ...it, unitIndex: u });
  }
  return units;
}

async function registerPendingReturns(db, { orderId, orderName, items, employee, machine = 'S1' }) {
  const units = ledgerUnits(items);
  if (!units.length) return { units: 0, inserted: 0 };
  const now  = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO warehouse_return_items
      (source, cycle_key, order_id, order_name, machine, line_item_id, variant_id,
       sku, barcode, title, unit_index, status, created_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`);
  const res = await db.batch(units.map(u => stmt.bind(
    LEDGER_SOURCE, LEDGER_CYCLE, String(orderId), orderName || null, machine,
    u.id, u.variantId || null, u.sku || null, u.barcode || null, u.title || null,
    u.unitIndex, now, employee || null,
  )));
  const inserted = res.reduce((s, r) => s + (r?.meta?.changes || 0), 0);
  return { units: units.length, inserted };
}

// ══════════════════════════════════════════════════════════════
// §PREREG — تصحيح تسجيل مسبق لحظة الحذف (v1.6.0 · طلب أحمد 30-11-2026 · #67763)
// ══════════════════════════════════════════════════════════════
// 🔴 **العطل اللي البند ده بيقفله (#67763):** أوردر اتسجّل عليه تحصيل مسبق
//    بسعر قطعتين (4475) والـ S1 لسه Shipped (المندوب لسه برّه). لما المندوب
//    رجع اتضح إنه سلّم قطعة واحدة بس، والتسليم الجزئي شالها بـ**تعديل أوردر**
//    (`editRemoveLineItems`) وبعدها استرداد منفصل بقيمتها. شوبيفاي اعتبر
//    الفرق بين المقترح والمبلغ المدخَل «اتسامح فيه» (`refundDiscrepancySet`)
//    وقفل `canMarkAsPaid` — فأي مبلغ باقي على الأوردر (رسوم استبدال مثلاً)
//    بقى مستحيل تحصيله من أي أداة، ومبلغ التسجيل المسبق فضل زي ما هو (القديم)
//    في `PRE_REG_KV` فأداة التحصيل عرضته كامل.
// ✅ **الحل المجرَّب حيًا (30-11-2026 · ٣ أوردرات تجريبية، اتلغوا بعد التجربة):**
//    المنتج المحذوف اللي كان جزء من التسجيل المسبق بيتشال **باسترداد على
//    المنتج نفسه** (`refundLineItems`) بدل تعديل الأوردر — خطوة واحدة بتصفّر
//    الكمية وتصحّح الفلوس مع بعض. اتأكّد تلات حاجات بالتجربة: ① صفر فرق
//    استرداد (شوبيفاي بياخد الكمية والسعر من `refundLineItems` نفسها مش من
//    فرق عام) ② `FulfillmentOrderLineItem.remainingQuantity` بتتصفّر زي ما لو
//    كان Order Edit هو اللي عملها — فـ`fulfillmentCancel`→`refund`→`fulfillmentCreate`
//    (نفس ترتيب الأداة بالحرف) اشتغل نضيف من غير أي تعديل في `refulfillRemaining`
//    ③ المتبقي (لو فيه) بيفضل ظاهر وقابل للتحصيل على شوبيفاي (`canMarkAsPaid`
//    بيفضل `true`).
// ⛔ **لو الحذف بتعديل أوردر عادي وبعده استرداد منفصل — المشكلة ترجع.** ده
//    مش تفصيلة تنفيذ، ده الفرق اللي بيحدد إمكانية تحصيل أي مبلغ باقي.
// 🔴 **المطابقة بالـ SKU + الكمية بالظبط** (`matchPreRegItems`) — المنتج
//    بيتصحّح بس لو كميته المحذوفة ≤ الكمية المسجّلة ليه في `PRE_REG_KV` بنفس
//    الـ SKU. غير كده بيفضل على المسار العادي (تعديل أوردر) **بلا تصحيح** —
//    تساهل متعمَّد لحالة نادرة (تطابق جزئي) بدل تعقيد تصحيح جزئي على سطر واحد.
// 🔴 **الترتيب: استرداد التصحيح الأول، وبالتحقق قبل أي حاجة تانية** (Step 5A
//    ⑩①④) — لو الاسترداد فشل أو التحقق بعده طلّع فرق، العملية كلها بتقف
//    (`result.status='error'`) **قبل** أي حذف فعلي (مفيش تعديل أوردر ولا
//    فلفلمنت على المنتجات المتبقية لحد ما نتأكد إن الفلوس صحّت).
// ⚠️ **PRE_REG_KV مايتلمسش إلا بعد التأكد** — لو الاسترداد نجح على شوبيفاي
//    بس التحقق بعده فشل، الاستثناء بيتترمى **قبل** تحديث KV: المفتاح بيفضل
//    بالمبلغ القديم عن قصد (أمان — صف السجل بيسمّي السبب والموظف يراجع
//    يدويًا، بدل ما نكتب رقم اتأكدناش منه).
// ⚠️ **تحديث KV نفسه تكميلي** (بعد التحقق الناجح) — فشله `warning` مش
//    `error` (الفلوس اتصحّحت فعلاً على شوبيفاي، ده بس بكوكينج)، والرسالة
//    بتقول «صحّحه يدويًا». أداة التحصيل (`cod-payment-center-worker` ≥
//    3.30.0) عندها شبكة أمان ضد الحالة دي (`checkPartialDeliveryMismatch`).
const PREREG_PREFIX = 'preReg:';

// null = مفيش تسجيل مسبق · binding غايب = null كمان (الأداة بتكمّل بالمسار
// العادي، وده بيتسجّل في actions — نفس تساهل `assertEnv` لحقول تانية هنا)
async function checkPendingPreReg(env, numericId) {
  if (!env.PRE_REG_KV) return null;
  const raw = await env.PRE_REG_KV.get(PREREG_PREFIX + numericId);
  if (!raw) return null;
  try { return JSON.parse(raw); }
  catch { throw new Error(`تسجيل مسبق تالف للأوردر ${numericId} — القيمة في PRE_REG_KV مش JSON صالح`); }
}

// بيحصر المنتجات المحذوفة اللي قيمتها مسجّلة ضمن التسجيل المسبق (بالـ SKU)
function matchPreRegItems(pending, removedItemsMeta) {
  const matched = [], uncovered = [];
  if (!pending || !Array.isArray(pending.lineItems)) return { matched, uncovered: removedItemsMeta, totalAmount: 0 };
  const bySku = new Map();
  for (const li of pending.lineItems) {
    const unit = parseFloat(li?.unitPrice);
    const qty  = Number(li?.quantity);
    if (li?.sku && Number.isFinite(unit) && Number.isInteger(qty) && qty > 0) bySku.set(li.sku, { unit, qty });
  }
  let totalAmount = 0;
  for (const item of removedItemsMeta) {
    const rec = item.sku ? bySku.get(item.sku) : null;
    if (!rec || item.quantity > rec.qty) { uncovered.push(item); continue; }
    const amount = Math.round(rec.unit * item.quantity * 100) / 100;
    matched.push({ ...item, unitPrice: rec.unit, amount });
    totalAmount = Math.round((totalAmount + amount) * 100) / 100;
  }
  return { matched, uncovered, totalAmount };
}

// 🔴 v1.7.0 — علامة الاسترداد التصحيحي في note شوبيفاي: مفتاح إعادة التعرّف عليه (مسار الإصلاح لو الخطوات اللي بعده وقعت)
const PREREG_REFUND_MARK = '(تصحيح تسجيل مسبق — Partial-Delivery)';
const money2 = n => Math.round(n * 100) / 100;
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.01;

// ─── §PREREG::refund idempotency (v1.8.0 · 2026-10 · shopify-graphql-helper v3.4.0 §1B-ب) ───
// 🔴 `refundCreate` من غير `@idempotent(key:)` = top-level BAD_REQUEST من 2026-04 (و2026-10 والـ fall-forward)
//    — مفيش استرداد بيتعمل. الـ directive مقبول على 2026-01، فالإصلاح ده يتنشر ويتختبر قبل تغيير الإصدار.
// 🔴 المفتاح مشتق من الحدث المصدر — مش timestamp ولا randomUUID — وبيتحسب **مرة واحدة قبل** نداء shopifyGQL
//    (اللي بيعيد المحاولة على 429/5xx بنفس الـ body = نفس المفتاح):
//      أوردر + معاملة الـ SALE الأم + سطور الاسترداد (السطر × الكمية × restockType × اللوكيشن) + المبلغ
//      + حالة PRE_REG_KV قبل التصحيح (`amount` + عدد `correctedItems`).
//    · نفس العملية (ضغطة مزدوجة · retry) = نفس المفتاح → refund واحد.
//    · حذف قطعة تانية من نفس الـ SKU بعدين = KV اتغيّر بعد التصحيح الأول → مفتاح جديد (مش replay غلط).
//    · إعادة المحاولة بدون restock (`NO_RESTOCK`) = input مختلف → مفتاح مختلف (والأولى اتأكد إنها ما حصلتش).
//    ⚠️ الـ note (الموظف + السبب) **برّه المفتاح عن قصد**: موظفين بيحذفوا نفس القطعة في نفس اللحظة = نفس المفتاح
//    بـ payload مختلف → MISMATCH بدل استردادين.
// ⚠️ `userErrors` بتاع refundCreate **مفيهوش `code`** (إضافته = الاستعلام كله بيترفض) — التعرّف بنص الرسالة:
//    MISMATCH = «different request payload» · «Order is temporarily unavailable to be modified.» = طلب تاني شغّال
//    على نفس الأوردر (مش فشل نهائي) → بنقرا حالة الأوردر الفعلية (`reconcilePreRegRefund`) قبل أي حكم.
const REFUND_KEY_MISMATCH_RE = /different request payload/i;
const REFUND_ORDER_BUSY_RE   = /temporarily unavailable to be modified/i;
const PREREG_BUSY_RECHECK_MS = [1500, 3000];   // قراءات حالة الأوردر بعد «الأوردر مشغول» (مش إعادة للميوتيشن)

async function preRegRefundKey(orderIdGid, parentId, refundLineItems, totalAmount, pending) {
  const sig = JSON.stringify({
    parent: gidToNumeric(parentId),
    amount: Number(totalAmount).toFixed(2),
    lines: refundLineItems
      .map(l => [gidToNumeric(l.lineItemId), l.quantity, l.restockType, gidToNumeric(l.locationId) || ''].join('×'))
      .sort(),
    preReg: { amount: String(pending?.amount ?? ''), corrected: (pending?.correctedItems || []).length },
  });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sig));
  const hex = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  return `pd-prereg-refund:${gidToNumeric(orderIdGid)}:${hex}`;
}

// استرداد المنتجات المطابقة على معاملة الـ SALE بتاعة التسجيل المسبق نفسها
// 🔴 v1.7.0 (#69516) — ثلاث تغييرات عن v1.6.0:
//  ① `LEGACY_RESTOCK` اتشال: شوبيفاي بتقول عنه حرفيًا «Deprecated … not accepted when creating new refunds».
//     بعد `fulfillmentCancel` القطعة Unfulfilled فالنوع الصح `CANCEL` (مع `locationId` لو معروف). لو القطعة لسه
//     مفلفلة (مش المتوقع) → `NO_RESTOCK` + تحذير، مش `RETURN` (محتاج location ولا نعرفه).
//  ② **مابترميش على `userErrors`** — شوبيفاي ممكن تنفّذ الاسترداد (الفلوس) وترجّع userErrors على جزء الـ restock
//     (ده بالظبط اللي حصل في #69516: الفلوس خرجت 2,800 بـ restocked=false، والكود قال «فشل»). القرار بقى من
//     `reconcilePreRegRefund` اللي بيقرا حالة الأوردر الفعلية.
//  ③ بترجّع نتيجة منظّمة بدل ما ترمي — المنادي هو اللي بيحسم.
// mode: 'restock' = CANCEL (لو ينفع) · 'none' = NO_RESTOCK
async function refundPreRegItems(env, token, orderIdGid, pending, matched, mode, staffNote, costLog) {
  const txData = await shopifyGQL(env, token, `
    query TxLookupPreReg($id: ID!) {
      order(id: $id) {
        transactions(first: 20) { id kind status gateway amountSet { shopMoney { amount } } }
        lineItems(first: 50) { nodes { id unfulfilledQuantity } }
        fulfillmentOrders(first: 10) { nodes { status assignedLocation { location { id } } lineItems(first: 50) { nodes { lineItem { id } } } } }
      }
    }`, { id: orderIdGid }, 'order_transactions_prereg', costLog);
  const o   = txData.data?.order;
  const txs = o?.transactions || [];
  const parent = txs.find(t => t.kind === 'SALE' && t.status === 'SUCCESS' && gidToNumeric(t.id) === String(pending.transactionId));
  if (!parent) throw new Error(`مفيش معاملة SALE ناجحة على شوبيفاي بنفس transactionId (${pending.transactionId}) المسجّل في PRE_REG_KV — التصحيح اتوقف قبل أي كتابة`);

  const unfulfilled = new Map((o?.lineItems?.nodes || []).map(n => [n.id, n.unfulfilledQuantity]));
  const locByLine = new Map();
  for (const fo of o?.fulfillmentOrders?.nodes || [])
    for (const l of fo.lineItems?.nodes || [])
      if (l.lineItem?.id && fo.assignedLocation?.location?.id) locByLine.set(l.lineItem.id, fo.assignedLocation.location.id);

  const notes = [];
  const refundLineItems = matched.map(i => {
    const li = { lineItemId: i.id, quantity: i.quantity, restockType: 'NO_RESTOCK' };
    if (mode === 'restock') {
      if ((unfulfilled.get(i.id) ?? 0) >= i.quantity) {
        li.restockType = 'CANCEL';
        const loc = locByLine.get(i.id);
        if (loc) li.locationId = loc;
      } else notes.push(`${i.sku || i.title}: القطعة لسه مفلفلة على شوبيفاي — restock ما اتطلبش`);
    }
    return li;
  });

  const totalAmount = matched.reduce((s, i) => s + i.amount, 0);
  // v1.8.0 — مفتاح الـ idempotency: مرة واحدة هنا، قبل نداء shopifyGQL (وحلقة الـ retry اللي جوّاه)
  const idemKey = await preRegRefundKey(orderIdGid, parent.id, refundLineItems, totalAmount, pending);
  if (!String(idemKey || '').trim()) throw new Error('refundCreate: مفتاح عدم التكرار فاضي — الاسترداد اتوقف من غير أي كتابة');
  const out = { refundId: null, totalAmount, userErrors: null, thrown: null, restockType: refundLineItems.map(l => l.restockType), notes,
                idemKey, busy: false, keyMismatch: false };
  try {
    const data = await shopifyGQL(env, token, `
      mutation RefundPreReg($input: RefundInput!, $k: String!) {
        refundCreate(input: $input) @idempotent(key: $k) {
          refund { id totalRefundedSet { shopMoney { amount } } }
          userErrors { field message }
        }
      }`, {
      k: idemKey,   // نفس القيمة في كل محاولة جوّه shopifyGQL
      input: {
        orderId: orderIdGid, currency: 'EGP', allowOverRefunding: false, notify: false,
        note: `${staffNote}\n\n${PREREG_REFUND_MARK}`,
        refundLineItems,
        shipping: { amount: '0.0' },
        transactions: [{ orderId: orderIdGid, parentId: parent.id, amount: totalAmount.toFixed(2), kind: 'REFUND', gateway: parent.gateway }],
      },
    }, 'refundCreate_prereg', costLog);
    const payload = data.data?.refundCreate;
    out.refundId = payload?.refund?.id || null;
    if (payload?.userErrors?.length) {
      out.userErrors  = payload.userErrors.map(e => e.message);
      out.busy        = out.userErrors.some(m => REFUND_ORDER_BUSY_RE.test(m));
      out.keyMismatch = out.userErrors.some(m => REFUND_KEY_MISMATCH_RE.test(m));
    }
  } catch (e) {
    // خطأ شبكة/GraphQL بعد الإرسال = حالة «مش عارفين» — المنادي بيقرا الأوردر ويحسم
    out.thrown = e.message;
  }
  return out;
}

const describeRefundAttempt = r => (r.userErrors?.length ? `userErrors: ${r.userErrors.join(' | ')}` : r.thrown ? `خطأ: ${r.thrown}` : 'بلا refund id');

// 🔴 v1.7.0 — الحكم على الاسترداد من حالة الأوردر الفعلية مش من رد الـ mutation (Step 5A ⑩④):
//   done        = المدفوع الصافي نزل بالمبلغ بالظبط (+ صفر فرق استرداد)
//   none        = المدفوع الصافي ما اتغيّرش → الاسترداد ما حصلش
//   discrepancy = نزل بالمبلغ لكن شوبيفاي سجّلت فرق استرداد
//   unknown     = نزل بمبلغ تاني (حد تاني اشتغل على الأوردر في نفس اللحظة) — مفيش تخمين
// ومعاه سطور الاسترداد المعلّمة بـ PREREG_REFUND_MARK (restocked لكل سطر).
const RECONCILE_QUERY = `
  query ReconcilePreReg($id: ID!) {
    order(id: $id) {
      netPaymentSet { shopMoney { amount } }
      refundDiscrepancySet { shopMoney { amount } }
      refunds(first: 20) {
        id note createdAt totalRefundedSet { shopMoney { amount } }
        refundLineItems(first: 20) { nodes { quantity restocked restockType lineItem { id } } }
      }
    }
  }`;
async function readRefundState(env, token, orderIdGid, costLog) {
  const data = await shopifyGQL(env, token, RECONCILE_QUERY, { id: orderIdGid }, 'reconcile_prereg_refund', costLog);
  const o = data.data?.order;
  return {
    net:  parseFloat(o?.netPaymentSet?.shopMoney?.amount ?? 'NaN'),
    disc: parseFloat(o?.refundDiscrepancySet?.shopMoney?.amount ?? 'NaN'),
    marked: (o?.refunds || []).filter(r => String(r.note || '').includes(PREREG_REFUND_MARK)),
  };
}
async function reconcilePreRegRefund(env, token, orderIdGid, beforeNet, totalAmount, costLog) {
  const st = await readRefundState(env, token, orderIdGid, costLog);
  const expectedNet = money2(beforeNet - totalAmount);
  let state;
  if (!Number.isFinite(st.net)) state = 'unknown';
  else if (near(st.net, expectedNet)) state = (Number.isFinite(st.disc) && Math.abs(st.disc) <= 0.01) ? 'done' : 'discrepancy';
  else if (near(st.net, beforeNet)) state = 'none';
  else state = 'unknown';
  return { ...st, state, expectedNet };
}
// هل كل سطر طلبنا له restock اتعمل له restock فعلاً؟ (من سطور الاسترداد المعلّمة)
function restockVerified(rec, matched) {
  const lines = rec.marked.flatMap(r => r.refundLineItems?.nodes || []);
  return matched.every(m => lines.some(l => l.lineItem?.id === m.id && l.restocked === true));
}

async function updatePreRegKV(env, numericId, pending, matched, employee) {
  const matchedSkus = new Set(matched.map(i => i.sku));
  const remainingLineItems = (pending.lineItems || []).filter(li => !matchedSkus.has(li?.sku));
  const corrected = matched.reduce((s, i) => s + i.amount, 0);
  const next = {
    ...pending,
    amount:   (parseFloat(pending.amount) - corrected).toFixed(2),
    subtotal: (parseFloat(pending.subtotal) - corrected).toFixed(2),
    lineItems: remainingLineItems,
    originalAmount: pending.originalAmount || pending.amount,
    correctedItems: [...(pending.correctedItems || []), ...matched.map(i => ({ sku: i.sku, quantity: i.quantity, amount: i.amount.toFixed(2) }))],
    correctedBy: employee || null,
    correctedAt: new Date().toISOString(),
  };
  await env.PRE_REG_KV.put(PREREG_PREFIX + numericId, JSON.stringify(next));
  return next;
}

// ══════════════════════════════════════════════════════════════
// §REMOVE — إلغاء الفلفلمنت → Order Edit → إعادة الفلفلمنت
// ══════════════════════════════════════════════════════════════

// ─── §REMOVE::cancelFulfillments ───
// ══════════════════════════════════════════════════════════════
// §REPAIR (v1.7.0 · #69516) — «already» بقت مسار إصلاح مش بس «تمام»
// ══════════════════════════════════════════════════════════════
// 🔴 العطل: لو الاسترداد نجح وخطوة بعده وقعت (KV · دفتر · فلفلمنت) المحاولة التانية كانت بترد «already» وتسيب
//    الباقي معلّق للأبد. دلوقتي: لو المنتج اتشال **باسترداد تصحيحي معلّم بتاعنا** (PREREG_REFUND_MARK) ولسه
//    PRE_REG_KV شايفه → بنكمّل الناقص (KV · دفتر الرجوع · إعادة فلفلمنت الباقي)، كله Idempotent.
// ⛔ بنتحقق من الاسترداد الفعلي قبل أي كتابة: نفس السطر + نفس الكمية + مجموع الاسترداد == قيمة KV + صفر فرق استرداد.
//    أي شك → بنرجّع null والمنادي بيعرض التحذير القديم (مفيش تخمين على فلوس).
async function repairAlreadyRemoved(env, token, order, orderId, lineItemIds, elig, employee, actions, costLog) {
  if (!env.PRE_REG_KV) return null;
  const pending = await checkPendingPreReg(env, orderId);
  if (!pending) return null;
  const items = (order.lineItems.nodes || [])
    .filter(li => lineItemIds.includes(li.id) && li.currentQuantity === 0 && li.sku)
    .map(li => ({ id: li.id, title: li.title, sku: li.sku, quantity: li.quantity, remainingQuantity: 0,
                  variantId: li.variant?.id || null, barcode: li.variant?.barcode || null }));
  const { matched } = matchPreRegItems(pending, items);
  if (!matched.length) return null;                      // KV مش شايف المنتج → مفيش حاجة تتصلّح

  const st = await readRefundState(env, token, order.id, costLog);
  if (!Number.isFinite(st.disc) || Math.abs(st.disc) > 0.01) return null;
  const lines = st.marked.flatMap(r => r.refundLineItems?.nodes || []);
  const refundedQty = id => lines.filter(l => l.lineItem?.id === id).reduce((s, l) => s + (l.quantity || 0), 0);
  if (!matched.every(m => refundedQty(m.id) === m.quantity)) return null;
  const markedTotal = st.marked.reduce((s, r) => s + parseFloat(r.totalRefundedSet?.shopMoney?.amount || '0'), 0);
  const expected = matched.reduce((s, m) => s + m.amount, 0);
  if (!near(markedTotal, expected)) return null;

  const fixed = [];
  const warnings = [];
  await updatePreRegKV(env, orderId, pending, matched, employee);
  actions.push(`PRE_REG_KV اتصحّح: ${pending.amount} ← ${(parseFloat(pending.amount) - expected).toFixed(2)}`);
  fixed.push('PRE_REG_KV');

  let ledger = null;
  try {
    ledger = await registerPendingReturns(env.DB, {
      orderId: gidToNumeric(order.id), orderName: order.name, items: matched, employee,
      machine: elig.machine === 's2' ? 'S2' : 'S1',
    });
    actions.push(`ledger:pending×${ledger.inserted}`);
    if (ledger.inserted) fixed.push('دفتر الرجوع للمخزن');
  } catch (e) {
    ledger = { error: e.message };
    warnings.push(`القطع ما اتسجّلتش في دفتر الرجوع للمخزن (${e.message}) — بلّغ المخزن يدويًا`);
  }

  // فلفلمنت الباقي: بس لو الأوردر مش FULFILLED وفيه فلفلمنت اتلغى — ومحصور في سطور الفلفلمنت الملغي (غير المحذوفة)
  if (elig.machine !== 's1_ready' && order.displayFulfillmentStatus !== 'FULFILLED') {
    const keep = new Set((order.fulfillments || []).filter(f => f.status === 'CANCELLED')
      .flatMap(f => (f.fulfillmentLineItems?.nodes || []).map(n => n.lineItem?.id))
      .filter(id => id && !matched.some(m => m.id === id)));
    const goneIds = new Set((order.lineItems.nodes || []).filter(li => li.currentQuantity === 0).map(li => li.id));
    for (const id of goneIds) keep.delete(id);
    if (keep.size) {
      try {
        const f = await refulfillRemaining(env, token, order.id, actions, costLog, keep);
        if (f) fixed.push('إعادة فلفلمنت الباقي');
      } catch (e) {
        warnings.push(`إعادة فلفلمنت الباقي فشلت (${e.message}) — فلفله يدويًا`);
      }
    }
  }
  return { fixed, warnings, ledger, matched: matched.map(m => ({ sku: m.sku, quantity: m.quantity, amount: m.amount })) };
}

async function cancelFulfillments(env, token, fulfillments, actions, costLog) {
  const open = (fulfillments || []).filter(f => f.status !== 'CANCELLED');
  for (const f of open) {
    const data = await shopifyGQL(env, token, `
      mutation FulfillmentCancel($id: ID!) {
        fulfillmentCancel(id: $id) {
          fulfillment { id status }
          userErrors { field message }
        }
      }`, { id: f.id }, 'fulfillmentCancel', costLog);
    const res  = data.data?.fulfillmentCancel;
    const errs = res?.userErrors || [];
    if (errs.length) throw new Error('fulfillmentCancel: ' + errs.map(e => e.message).join(' | '));
    if (res?.fulfillment?.status !== 'CANCELLED')
      throw new Error(`fulfillmentCancel: شوبيفاي ما أكدتش الإلغاء (status=${res?.fulfillment?.status})`);
    actions.push(`fulfillmentCancel×1 (${f.id})`);
  }
}

// ─── §REMOVE::editRemoveLineItems ───
// 🔴 v1.0.1 — بلاغ #55619 (20-09-2026): كانت بتنادي `calculatedOrder(id:)`
//    كـ query جوّه QueryRoot — الحقل ده **مش موجود** أصلاً (اتأكّد بالاستقصاء
//    الحي على سكيما 2026-07: `calculatedOrder` مش من فروع QueryRoot، وهو
//    السبب الحرفي في فشل "calculatedOrder_lookup: Field 'calculatedOrder'
//    doesn't exist on type 'QueryRoot'"). الوصول للـ CalculatedOrder بعد
//    `orderEditBegin` بيبقى عن طريق `node(id:)` العام + fragment — نفس نمط
//    `Order-Item-Remover/index.js` §SHOPIFY::removeLineItem بالحرف.
//    ⚠️ ومعاها بند تاني: `CalculatedLineItem` مالوش أي حقل بيرجع لـ
//    `LineItem` الأصلي (مفيش `lineItem { id }` — اتأكّد من الـ schema)،
//    فالكود القديم كان أصلاً هيفشل تاني حتى لو الاستعلام صح. المطابقة
//    الصح بالرقم العددي: شوبيفاي بتدّي الـ CalculatedLineItem بتاع عنصر
//    موجود قبل التعديل **نفس الرقم بالظبط** اللي كان لـ LineItem الأصلي —
//    بس النوع في الـ gid بيتغيّر (مقيس حيًا على #55619 20-09-2026: LineItem
//    /17587028033858 → CalculatedLineItem/17587028033858، ونفس الملاحظة
//    موجودة في Order-Item-Remover على #47101 26-08-2026).
async function editRemoveLineItems(env, token, orderId, lineItemIds, restock, staffNote, actions, costLog, qtyById = {}) {
  // ① orderEditBegin
  const beginData = await shopifyGQL(env, token, `
    mutation OrderEditBegin($id: ID!) {
      orderEditBegin(id: $id) { calculatedOrder { id } userErrors { field message } }
    }`, { id: orderId }, 'orderEditBegin', costLog);
  const beginRes = beginData.data?.orderEditBegin;
  if (beginRes?.userErrors?.length) throw new Error('orderEditBegin: ' + beginRes.userErrors.map(e => e.message).join(' | '));
  const calcOrderId = beginRes?.calculatedOrder?.id;
  if (!calcOrderId) throw new Error('orderEditBegin: شوبيفاي ما رجّعتش calculatedOrder');
  actions.push('orderEditBegin×1');

  // ② هات الـ calculated line items عن طريق node(id:) — ومطابقتها بالـ line
  //    items الأصلية بالرقم العددي (راجع الشرح فوق الدالة)
  const calcData = await shopifyGQL(env, token, `
    query GetCalcLineItems($id: ID!) {
      node(id: $id) { ... on CalculatedOrder { id lineItems(first: 50) { nodes { id sku quantity } } } }
    }`, { id: calcOrderId }, 'calculatedOrder_lookup', costLog);
  const calcNodes = calcData.data?.node?.lineItems?.nodes || [];

  // ③ orderEditSetQuantity(quantity: 0) لكل عنصر مطلوب حذفه
  for (const liId of lineItemIds) {
    const targetNumericId = gidToNumeric(liId);
    const match = calcNodes.find(n => gidToNumeric(n.id) === targetNumericId);
    if (!match) throw new Error(`orderEditSetQuantity: مالقتش calculated line item للمنتج ${liId}`);
    const calcLiId = match.id;
    // v1.5.0 — الكمية الجديدة = الحالية − المحذوف (الغياب = صفر، زي الأول)
    const removeQty = qtyById[liId] || match.quantity;
    const newQty = Math.max(0, match.quantity - removeQty);
    const setData = await shopifyGQL(env, token, `
      mutation SetQty($id: ID!, $lineItemId: ID!, $quantity: Int!, $restock: Boolean) {
        orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: $quantity, restock: $restock) {
          calculatedLineItem { id quantity }
          userErrors { field message }
        }
      }`, { id: calcOrderId, lineItemId: calcLiId, quantity: newQty, restock: !!restock }, 'orderEditSetQuantity', costLog);
    const setRes  = setData.data?.orderEditSetQuantity;
    const setErrs = setRes?.userErrors || [];
    if (setErrs.length) throw new Error('orderEditSetQuantity: ' + setErrs.map(e => e.message).join(' | '));
    if (setRes?.calculatedLineItem?.quantity !== newQty)
      throw new Error(`orderEditSetQuantity: الكمية ما اتضبطتش فعليًا (المتوقع ${newQty} · الفعلي ${setRes?.calculatedLineItem?.quantity})`);
    actions.push(`orderEditSetQuantity(${newQty})×1 (${liId} · حذف ${removeQty})`);
  }

  // ④ orderEditCommit
  const commitData = await shopifyGQL(env, token, `
    mutation Commit($id: ID!, $notify: Boolean!, $note: String) {
      orderEditCommit(id: $id, notifyCustomer: $notify, staffNote: $note) {
        order { id name }
        userErrors { field message }
      }
    }`, { id: calcOrderId, notify: false, note: staffNote }, 'orderEditCommit', costLog);
  const commitRes = commitData.data?.orderEditCommit;
  if (commitRes?.userErrors?.length) throw new Error('orderEditCommit: ' + commitRes.userErrors.map(e => e.message).join(' | '));
  if (!commitRes?.order?.id) throw new Error('orderEditCommit: شوبيفاي ما أكدتش التعديل');
  actions.push('orderEditCommit×1');
  return commitRes.order.id;
}

// ─── §REMOVE::refulfillRemaining — فلفلمنت جديد على الباقي بعد التعديل ───
// onlyLineItemIds: Set أو null — بيحصر إعادة الفلفلمنت على قطع الفلفلمنت(ات) اللي اتلغت بس (مش أي حاجة OPEN في الأوردر).
// 🔴 v1.6.0 — كان بيتبعت `null` لـ S1 (إعادة فلفلمنت **كل** حاجة مفتوحة في الأوردر)، وده بالظبط اللي
//    علّم شحنة استبدال لسه في المخزن (S2=Ready) إنها «اتشحنت» وهي لسه جوّه المكتب (#67763 · Black/43
//    اتفلفلت غلط مع إعادة فلفلمنت S1). دلوقتي S1 وS2 بياخدوا نفس الحصر (الهاندلر تحت).
async function refulfillRemaining(env, token, orderId, actions, costLog, onlyLineItemIds = null) {
  const data = await shopifyGQL(env, token, `
    query FO($id: ID!) {
      order(id: $id) {
        fulfillmentOrders(first: 10) {
          nodes { id status lineItems(first: 50) { nodes { id remainingQuantity lineItem { id } } } }
        }
      }
    }`, { id: orderId }, 'fulfillmentOrders_after_edit', costLog);

  const fos = (data.data?.order?.fulfillmentOrders?.nodes || []).filter(fo => fo.status === 'OPEN');
  const byFO = [];
  for (const fo of fos) {
    const lines = (fo.lineItems?.nodes || [])
      .filter(l => l.remainingQuantity > 0 && (!onlyLineItemIds || onlyLineItemIds.has(l.lineItem?.id)))
      .map(l => ({ id: l.id, quantity: l.remainingQuantity }));
    if (lines.length) byFO.push({ fulfillmentOrderId: fo.id, fulfillmentOrderLineItems: lines });
  }
  if (!byFO.length) { actions.push('fulfillmentCreate×0 (مفيش حاجة متبقية تتفلفل)'); return null; }

  const fcData = await shopifyGQL(env, token, `
    mutation Fulfill($input: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $input) {
        fulfillment { id status }
        userErrors { field message }
      }
    }`, { input: { lineItemsByFulfillmentOrder: byFO, notifyCustomer: false } }, 'fulfillmentCreate', costLog);
  const fcRes  = fcData.data?.fulfillmentCreate;
  const fcErrs = fcRes?.userErrors || [];
  if (fcErrs.length) throw new Error('fulfillmentCreate: ' + fcErrs.map(e => e.message).join(' | '));
  if (!fcRes?.fulfillment?.id) throw new Error('fulfillmentCreate: شوبيفاي ما أكدتش الفلفلمنت الجديد');
  actions.push(`fulfillmentCreate×1 (${fcRes.fulfillment.status})`);
  return fcRes.fulfillment;
}

// ══════════════════════════════════════════════════════════════
// §DIAG
// ══════════════════════════════════════════════════════════════
async function handleDiag(env, request) {
  const checks = [];
  const push = (ok, label, detail, hint) => checks.push({ ok, label, detail, hint });

  const s = env.WORKER_SECRET;
  const hasSecret = typeof s === 'string' && s.trim() !== '';
  push(hasSecret, 'سر الـ Worker', hasSecret ? `WORKER_SECRET=${String(s).length} حرف` : 'WORKER_SECRET=❌ ناقص',
       'Dashboard → Settings → Variables، وبعدها Promote — من غير Promote القيمة بتفضل undefined');

  try {
    assertEnv(env);
    push(true, 'المتغيّرات الأساسية', 'DB · SHOP_DOMAIN · CLIENT_ID · CLIENT_SECRET كلهم موجودين');
  } catch (e) {
    push(false, 'المتغيّرات الأساسية', `FAILED: ${e.message}`);
  }

  try {
    const rows = await env.DB.prepare('SELECT COUNT(*) AS n FROM logs WHERE tool = ?').bind(TOOL_NAME).first();
    push(true, 'D1 — صفوف الأداة', `${rows?.n ?? 0} صف تحت \`${TOOL_NAME}\``,
         'صفر صف مش دليل على عطل (constants §7.0) — ممكن الأداة لسه ما اتنشرتش');
  } catch (e) {
    push(false, 'D1', `FAILED: ${e.message}`, 'binding اسمه DB بالحرف في wrangler.toml');
  }

  // §PREREG (v1.6.0) — binding غياب مايكسرش الأداة، بس التصحيح مايشتغلش
  const hasPreRegKV = !!env.PRE_REG_KV;
  push(hasPreRegKV, 'PRE_REG_KV (تصحيح التسجيل المسبق)',
       hasPreRegKV ? 'الـ binding موجود' : 'غايب — حذف منتج من أوردر مسجّل مسبقًا هيتم بتعديل أوردر عادي بلا تصحيح فلوس (العطل القديم #67763)',
       'Dashboard → Settings → Bindings → KV Namespace: pre-register-payment-cod-KV (نفس id اللي في cod-payment-center-worker)');

  // §LEDGER — الجدول بيتعمل يدوي مرة واحدة من D1 Console (schema/warehouse_return_items.sql
  // في ريبو Package-Transfer-To-Warehouse). من غيره كل حذف ناجح بيرجع warning.
  try {
    const r = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM warehouse_return_items WHERE source = ? AND status = 'pending'`
    ).bind(LEDGER_SOURCE).first();
    push(true, 'دفتر الرجوع للمخزن (warehouse_return_items)', `موجود — ${r?.n ?? 0} قطعة مستنية الاستلام من التسليم الجزئي`);
  } catch (e) {
    push(false, 'دفتر الرجوع للمخزن (warehouse_return_items)', `FAILED: ${e.message}`,
         'شغّل schema/warehouse_return_items.sql (ريبو Package-Transfer-To-Warehouse) مرة واحدة من D1 Console');
  }

  try {
    assertEnv(env);
    const token = await getAccessToken(env);
    const data  = await shopifyGQL(env, token, `{ currentAppInstallation { accessScopes { handle } } }`, {}, 'diag_scopes');
    const scopes = (data.data?.currentAppInstallation?.accessScopes || []).map(s => s.handle);
    // 🔴 v1.0.1 — كانت بتفحص write_orders، وده غلط: اتأكّد بالاستقصاء الحي
    //    على السكيما إن orderEditBegin/SetQuantity/Commit مفيهمش write_orders
    //    في صلاحياتهم المقبولة أصلاً — المطلوب write_order_edits +
    //    read_order_edits (نفس ملاحظة Order-Item-Remover CLAUDE.md بالحرف).
    //    fulfillmentCancel/Create محتاجين واحدة من صلاحيات fulfillment orders
    //    (على الأغلب write_merchant_managed_fulfillment_orders + read_orders
    //    لأداة بتدير الشحن داخليًا زي دي) — الاسم بالظبط بيتوقف على إعداد
    //    التطبيق، فمش بيتفحص هنا؛ راجعه يدويًا لو الحذف رمى خطأ صلاحية رغم
    //    نجاح البند ده.
    const need = ['write_order_edits', 'read_order_edits'];
    const missing = need.filter(n => !scopes.includes(n));
    push(missing.length === 0, 'صلاحيات شوبيفاي',
         `${scopes.join(', ') || '—'}${missing.length ? ` — ناقص: ${missing.join(', ')}` : ''}`,
         'orderEditBegin/SetQuantity/Commit محتاجين write_order_edits+read_order_edits (مش write_orders). fulfillmentCancel/Create محتاجين صلاحية fulfillment orders منفصلة — راجعها يدويًا لو الفحص ده OK والحذف برضه بيرمي خطأ صلاحية');
    // سطرين إلزاميين (worker-builder Step 5A ⑨): اسم الـ Custom App + الإصدار المطلوب ↔ الفعلي
    checks.push(...await diagShopifyApp(env, token, SHOPIFY_API_VERSION));
  } catch (e) {
    push(false, 'شوبيفاي', `FAILED: ${e.message}`);
  }

  try {
    assertEnv(env);
    const token2 = await getAccessToken(env);
    const d2 = await shopifyGQL(env, token2, `{ currentAppInstallation { accessScopes { handle } } }`, {}, 'diag_scopes_returns');
    const sc = (d2.data?.currentAppInstallation?.accessScopes || []).map(x => x.handle);
    push(sc.includes('read_returns'), 'صلاحية read_returns (أوردرات S2)',
         sc.includes('read_returns') ? 'موجودة' : 'ناقصة — أوردرات S2 هتترفض لأن الأداة مش هتعرف تقرا بداية دورة الاستبدال',
         'أضف read_returns لتطبيق Shopify Custom App ثم Release — قراءة بس، الأداة مابتعدّلش على أي Return');
  } catch (e) {
    push(false, 'صلاحية read_returns', `FAILED: ${e.message}`);
  }

  // ℹ️ معلومة (من غير ok) — الرصيد المتبقي وتكلفة آخر نداء كبندين منفصلين (Step 5A ⑮)
  checks.push({ label: 'آخر throttleStatus', detail: _lastThrottle ? JSON.stringify(_lastThrottle) : 'لسه مفيش نداء' });
  checks.push({ label: 'آخر actualQueryCost', detail: _lastQueryCost.length ? JSON.stringify(_lastQueryCost) : 'لسه مفيش نداء' });

  const origin = request.headers.get('Origin') || '(بلا Origin)';
  push(ALLOWED_ORIGINS.includes(origin), 'الـ Origin', `${origin} · المسموح: ${ALLOWED_ORIGINS.join(', ')}`);

  push(true, '🔴 تسجيل D1', 'tool=partial_delivery غير مسجّل في ecommoda-constants §7 لحظة كتابة هذا الكود — بند حاجز قبل أول نشر (راجع CLAUDE.md)');

  return json({ ok: checks.every(c => c.ok !== false), version: WORKER_VERSION, tool: TOOL_NAME, cairoDate: cairoDate(), checks }, 200, request);
}

// ══════════════════════════════════════════════════════════════
// §HANDLER
// ══════════════════════════════════════════════════════════════
const MAX_ITEMS_PER_REQUEST = 10; // مصدر الحالة: أوردر واحد وقت المرة — عدد بنوده محدود بطبيعته

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: getCORS(request) });

    if (typeof env.WORKER_SECRET !== 'string' || !env.WORKER_SECRET.trim())
      return json({ ok: false, error: 'WORKER_SECRET غير مضبوط على الـ Worker', step: 'env' }, 500, request);

    const auth = request.headers.get('Authorization');
    if (!auth || auth !== `Bearer ${env.WORKER_SECRET}`)
      return json({ error: 'Unauthorized' }, 401, request);

    const url    = new URL(request.url);
    const action = url.searchParams.get('action') || '';

    try {
      if (action === 'get_config')
        return json({ ok: true, version: WORKER_VERSION, WORKER_VERSION, tool: TOOL_NAME }, 200, request);

      if (action === 'diag') return await handleDiag(env, request);

      assertEnv(env);

      // ═══════════════════ §AUTH — منسوخة حرفيًا ═══════════════════
      if (action === 'check_employee') {
        const username = url.searchParams.get('username');
        if (!username) return json({ ok: false, error: 'username مطلوب' }, 400, request);
        return json({ ok: true, ...(await checkEmployee(env.DB, username)) }, 200, request);
      }

      if (action === 'register_pin') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        const { username, pin } = await request.json().catch(() => ({}));
        if (!username || !pin) return json({ ok: false, error: 'username و pin مطلوبان' }, 400, request);
        await registerPin(env.DB, username, pin);
        return json({ ok: true }, 200, request);
      }

      if (action === 'verify_employee') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        const { username, pin } = await request.json().catch(() => ({}));
        if (!username || !pin) return json({ ok: false, error: 'username و pin مطلوبان' }, 400, request);
        const displayName = await verifyEmployee(env.DB, username, pin);
        if (!displayName) return json({ ok: false, error: 'PIN خطأ أو المستخدم غير موجود' }, 401, request);
        let logged = true;
        try { await writeLog(env.DB, { tool: TOOL_NAME, type: 'login', employee: username, notes: `دخول: ${displayName}` }); }
        catch { logged = false; }
        return json({ ok: true, displayName, logged }, 200, request);
      }

      if (action === 'log_logout') {
        const username = url.searchParams.get('username');
        let logged = true;
        if (username) {
          try { await writeLog(env.DB, { tool: TOOL_NAME, type: 'logout', employee: username, notes: `خروج: ${username.replace(/_/g, ' ')}` }); }
          catch { logged = false; }
        }
        return json({ ok: true, logged }, 200, request);
      }

      if (action === 'get_employees') {
        const { results } = await env.DB.prepare(
          'SELECT username, display_name FROM employees WHERE is_active = 1 ORDER BY display_name'
        ).all();
        return json({ ok: true, employees: results }, 200, request);
      }
      // ═══════════════════════════════════════════════════════════

      // ─── §LOOKUP — قراءة الأوردر بالاسم أو بالـ ID الطويل ───
      if (action === 'lookup_order') {
        const q = url.searchParams.get('q');
        if (!q) return json({ ok: false, error: 'q (اسم الأوردر أو الـ ID) مطلوب' }, 400, request);
        const token = await getAccessToken(env);
        const costLog = [];
        const { order, error } = await resolveOrder(env, token, q, costLog);
        if (!order) return json({ ok: false, error }, 404, request);
        const cycle = await loadCycleContext(env, token, order, costLog);
        const elig = checkEligibility(order, null, cycle);
        const removableSet = new Set(elig.removableLineItemIds || []);
        return json({
          ok: true,
          order: {
            id: gidToNumeric(order.id), gid: order.id, name: order.name,
            s1: order.manualStatusMf?.value || null,
            s2: order.manualStatus2Mf?.value || null,
            machine: elig.machine || pickMachine(order).machine,
            fulfillmentStatus: order.displayFulfillmentStatus,
            financialStatus: order.displayFinancialStatus,
            customer: order.customer?.displayName || null,
            cancelledAt: order.cancelledAt,
            lineItems: (order.lineItems?.nodes || []).map(li => ({
              id: li.id, title: li.title, sku: li.sku, variantTitle: li.variantTitle,
              currentQuantity: li.currentQuantity, quantity: li.quantity,
              unfulfilledQuantity: li.unfulfilledQuantity, image: li.image?.url || null,
              removed: li.currentQuantity === 0,
              removable: removableSet.has(li.id),
              maxRemovable: removableSet.has(li.id) ? maxRemovableQty(order, li, elig.machine, cycle.cycleStart) : 0,
            })),
          },
          eligibility: elig,
          queryCost: costLog,
        }, 200, request);
      }

      // ─── §REMOVE — الفعل الأساسي: إلغاء → تعديل → إعادة فلفلمنت ───
      if (action === 'remove_items') {
        if (request.method !== 'POST') return json({ error: 'POST required' }, 405, request);
        const body = await request.json().catch(() => ({}));
        const { employee, orderId, lineItemIds, restock, reason, quantities } = body;

        if (!employee)                                    return json({ ok: false, error: 'employee مطلوب' }, 400, request);
        if (!orderId)                                      return json({ ok: false, error: 'orderId مطلوب' }, 400, request);
        if (!Array.isArray(lineItemIds) || !lineItemIds.length)
          return json({ ok: false, error: 'lineItemIds (مصفوفة) مطلوبة' }, 400, request);
        if (lineItemIds.length > MAX_ITEMS_PER_REQUEST)
          return json({ ok: false, error: `عدد كبير (${lineItemIds.length}) — الحد ${MAX_ITEMS_PER_REQUEST} لكل نداء` }, 400, request);
        if (quantities != null && (typeof quantities !== 'object' || Array.isArray(quantities)))
          return json({ ok: false, error: 'quantities لازم تكون object (lineItemId → كمية)' }, 400, request);

        const token   = await getAccessToken(env);
        const costLog = [];
        const actions = [];
        const gid     = orderGid(orderId);

        // ─── Step 5A ⑩④ — الفحص لازم يتعمل على القراءة **الكاملة الطازجة** ───
        const order = await fetchOrderById(env, token, orderId, costLog);
        if (!order) {
          await writeLog(env.DB, { tool: TOOL_NAME, type: 'rejected', employee, orderId,
            notes: 'الأوردر غير موجود', extra: { result: 'rejected', stage: 'lookup' } }).catch(() => {});
          return json({ ok: false, status: 'error', error: 'الأوردر غير موجود' }, 404, request);
        }

        const cycle = await loadCycleContext(env, token, order, costLog);
        const elig = checkEligibility(order, lineItemIds, cycle);
        if (!elig.eligible) {
          await writeLog(env.DB, { tool: TOOL_NAME, type: 'rejected', employee, orderId, orderName: order.name,
            notes: elig.reason, extra: { result: 'rejected', stage: 'lookup', lineItemIds } }).catch(() => {});
          return json({ ok: false, status: 'rejected', error: elig.reason }, 409, request);
        }

        // ③ idempotent — كل اللي اتطلب اتحذف بالفعل
        if (elig.already) {
          // 🔴 v1.7.0 — مسار الإصلاح: لو الحذف اتعمل باسترداد تصحيحي ولسه KV/الدفتر/الفلفلمنت ناقصين → نكمّلهم (Idempotent)
          let repair = null, repairError = null;
          try { repair = await repairAlreadyRemoved(env, token, order, orderId, lineItemIds, elig, employee, actions, costLog); }
          catch (e) { repairError = e.message; }
          if (repair) {
            const msg = `اتكمّل الناقص من حذف سابق: ${repair.fixed.join(' · ') || 'مفيش حاجة كانت ناقصة'}`;
            await writeLog(env.DB, { tool: TOOL_NAME, type: 'remove_item', employee, orderId, orderName: order.name,
              notes: msg, extra: { result: 'warning', stage: 'repair', lineItemIds, repair: { fixed: repair.fixed, matched: repair.matched },
                                   actions, warnings: repair.warnings, ledger: repair.ledger || undefined } }).catch(() => {});
            return json({ ok: true, status: 'warning', message: msg, warnings: repair.warnings, actions, repair: repair.fixed }, 200, request);
          }
          // 🔴 v1.6.0 — شبكة أمان: لو المنتج ده اتشال قبل كده (على شوبيفاي)
          //    لكن PRE_REG_KV لسه شايفه ضمن مبلغ التسجيل المسبق — التصحيح
          //    فشل أو ما اتعملش وقتها. بنحذّر بدل ما نقول «تمام» في صمت.
          let preRegMismatch = null;
          try {
            const pendingNow = await checkPendingPreReg(env, orderId);
            const sku = (order.lineItems.nodes || []).find(li => li.id === elig.alreadyItem)?.sku;
            if (pendingNow && sku && (pendingNow.lineItems || []).some(li => li?.sku === sku)) {
              preRegMismatch = `⚠️ المنتج ده اتشال من الأوردر قبل كده، لكن PRE_REG_KV لسه شايفه ضمن مبلغ التسجيل المسبق (${pendingNow.amount} ج) — صحّح المفتاح يدويًا قبل أي تحصيل.`;
            }
          } catch { /* فحص إضافي بس — فشله ما يوقّفش الرد */ }
          if (repairError) preRegMismatch = (preRegMismatch ? preRegMismatch + ' ' : '') + `(تعذّر الإصلاح التلقائي: ${repairError})`;
          await writeLog(env.DB, { tool: TOOL_NAME, type: 'remove_item', employee, orderId, orderName: order.name,
            notes: 'المنتج(ات) متشالة بالفعل من الأوردر — مفيش حاجة كانت مطلوبة' + (preRegMismatch ? ` — ${preRegMismatch}` : ''),
            extra: { result: preRegMismatch ? 'warning' : 'already', stage: 'lookup', lineItemIds, preRegMismatch: preRegMismatch || undefined } }).catch(() => {});
          return json({ ok: true, status: 'already', message: 'المنتج(ات) دي متشالة من الأوردر بالفعل', ...(preRegMismatch ? { warning: preRegMismatch } : {}) }, 200, request);
        }

        // v1.5.0 — كمية كل سطر + منع حذف آخر منتج في الأوردر
        const rq = resolveRemoveQuantities(order, lineItemIds, quantities, elig.machine, cycle.cycleStart);
        if (rq.error) {
          await writeLog(env.DB, { tool: TOOL_NAME, type: 'rejected', employee, orderId, orderName: order.name,
            notes: rq.error, extra: { result: 'rejected', stage: 'lookup', lineItemIds, quantities: quantities || null } }).catch(() => {});
          return json({ ok: false, status: 'rejected', error: rq.error }, 409, request);
        }
        const qtyById = rq.qtyById;

        const removedItemsMeta = (order.lineItems.nodes || [])
          .filter(li => lineItemIds.includes(li.id))
          .map(li => ({ id: li.id, title: li.title, sku: li.sku, quantity: qtyById[li.id] ?? li.currentQuantity,
                        remainingQuantity: li.currentQuantity - (qtyById[li.id] ?? li.currentQuantity),
                        variantId: li.variant?.id || null, barcode: li.variant?.barcode || null }));

        let result    = { status: 'error', error: null, warnings: [] };
        let preRegFix = null;
        // 🔴 v1.7.0 (#69516) — حالة الكتابة بتتتبّع علشان الـ catch يحسم صح بدل ما يقول «فشل» على عملية الفلوس فيها اتحركت:
        let moneyMoved        = false;          // الاسترداد على شوبيفاي اتأكد فعلاً (المدفوع الصافي نزل)
        let uncertain         = false;          // مش عارفين حالة الفلوس (حد تاني اشتغل على الأوردر) — ممنوع rollback أو دفتر
        let concurrentDone    = null;           // v1.8.0 — «الأوردر مشغول» والاسترداد ظهر = طلب موازي هو اللي نفّذ → الطلب ده يقف من غير أي كتابة
        let cancelledLineIds  = null;           // سطور الفلفلمنت اللي إحنا لغيناه — علشان الـ rollback لو الفشل نضيف
        let restockFailed     = false;
        const removedIdsDone  = new Set();      // اللي اتشال فعلاً — بس دول بيدخلوا دفتر الرجوع للمخزن
        try {
          // ─── §PREREG (v1.6.0) — تصحيح طازج قبل أي كتابة (Step 5A ⑩④) ───
          const freshPending = await checkPendingPreReg(env, orderId);
          const { matched: preRegMatched, uncovered: preRegUncovered } = matchPreRegItems(freshPending, removedItemsMeta);

          // ① إلغاء الفلفلمنت الحالي — إلزامي قبل أي تعديل/استرداد على منتج مفلفل
          //    S2: بنلغي الفلفلمنت اللي فيه القطع المحذوفة بس — الفلفلمنت الأصلي المتسلّم ما بيتلمسش.
          //    S1: زي ما كان (كل الفلفلمنتات الشغّالة).
          const targetSet = new Set(lineItemIds);
          const holding = f => (f.fulfillmentLineItems?.nodes || []).some(n => targetSet.has(n.lineItem?.id));
          const toCancel = elig.machine === 's2'
            ? (order.fulfillments || []).filter(f => f.status !== 'CANCELLED' && holding(f))
            : order.fulfillments;
          const openToCancel = (toCancel || []).filter(f => f.status !== 'CANCELLED');
          await cancelFulfillments(env, token, toCancel, actions, costLog);
          if (openToCancel.length)
            cancelledLineIds = new Set(openToCancel.flatMap(f => (f.fulfillmentLineItems?.nodes || []).map(n => n.lineItem?.id)).filter(Boolean));
          // سطر اتحذف منه جزء بس لسه فيه قطع باقية لازم تتفلفل تاني (v1.5.0)
          const fullyRemoved = new Set(removedItemsMeta.filter(i => i.remainingQuantity === 0).map(i => i.id));
          // 🔴 v1.6.0 — نفس الحصر لـ S1 وS2 مع بعض (كان `null` لـ S1 فكان بيعيد فلفلمنت
          //    أي حاجة OPEN في الأوردر، مش بس اللي خرج من الفلفلمنت اللي اتلغى — #67763).
          const keepLineIds = new Set((toCancel || []).flatMap(f => (f.fulfillmentLineItems?.nodes || []).map(n => n.lineItem?.id))
            .filter(id => id && !fullyRemoved.has(id)));

          // ② — المنتجات المسجّلة مسبقًا بتتشال باسترداد على نفسها (مُجرَّب
          //    حيًا 30-11-2026 — صفر فرق استرداد، والباقي يفضل قابل للتحصيل)؛
          //    الباقي (لو فيه) بتعديل أوردر عادي زي ما كان دايمًا.
          let editedOrderId = null;
          if (preRegMatched.length) {
            const netData = await shopifyGQL(env, token,
              `query NetBeforePreRegFix($id: ID!) { order(id: $id) { netPaymentSet { shopMoney { amount } } } }`,
              { id: gid }, 'net_before_prereg_fix', costLog);
            const beforeNet = parseFloat(netData.data?.order?.netPaymentSet?.shopMoney?.amount ?? 'NaN');
            if (!Number.isFinite(beforeNet)) throw new Error('تعذّر قراءة المدفوع الصافي قبل تصحيح التسجيل المسبق — العملية اتوقفت قبل أي كتابة');

            const preRegNote = buildStaffNote(preRegMatched, employee, reason, elig.machine);
            let refundRes = await refundPreRegItems(env, token, gid, freshPending, preRegMatched, restock ? 'restock' : 'none', preRegNote, costLog);
            // 🔴 v1.8.0 — «الأوردر مشغول» = طلب تاني على نفس الأوردر شغّال (غالبًا نفس العملية من ضغطة مزدوجة) — مش فشل:
            //    نقرا الحالة الفعلية تاني بعد تأخير (قراءة بس، مش إعادة للميوتيشن) قبل أي حكم. ولو لسه مشغول، أو
            //    MISMATCH (نفس العملية اتبعتت بتفاصيل تانية)، والفلوس ما اتحرّكتش → وقفة برسالة واضحة، مفيش إعادة ولا downgrade.
            const settlePreRegRefund = async (res) => {
              let r = await reconcilePreRegRefund(env, token, gid, beforeNet, res.totalAmount, costLog);
              if (r.state === 'none' && res.busy) {
                for (const wait of PREREG_BUSY_RECHECK_MS) {
                  await sleep(wait);
                  r = await reconcilePreRegRefund(env, token, gid, beforeNet, res.totalAmount, costLog);
                  if (r.state !== 'none') break;
                }
              }
              // 🔴 v1.8.0 — «مشغول» يعني الميوتيشن بتاعتنا **ما اتنفّذتش**؛ فلو الاسترداد ظهر (done/discrepancy) يبقى الطلب الموازي
              //    (غالبًا ضغطة مزدوجة) هو اللي عمله — وهو اللي بيكمّل KV + الدفتر + إعادة الفلفلمنت + صف السجل بتاعه.
              //    الطلب ده يقف هنا: صفر كتابة على KV/الدفتر/orderEdit/الفلفلمنت (ولا rollback) وصف سجل نجاح ما يتكتبش (كان بيتعدّ مرتين).
              if (res.busy && (r.state === 'done' || r.state === 'discrepancy')) {
                uncertain = true;
                concurrentDone = { refundId: r.marked.at(-1)?.id || null, state: r.state, net: r.net };
                throw new Error('اتنفّذ من طلب موازي');
              }
              if (r.state === 'none' && (res.busy || res.keyMismatch)) {
                uncertain = true;   // طلب تاني ممكن لسه بيكمّل على نفس الأوردر — ممنوع rollback أو دفتر
                throw new Error(res.busy
                  ? 'refundCreate: فيه طلب تاني على نفس الأوردر شغّال دلوقتي («Order is temporarily unavailable to be modified») والاسترداد لسه ما ظهرش — استنى دقيقة وراجع الأوردر على شوبيفاي قبل أي إعادة محاولة'
                  : `refundCreate: نفس عملية الاسترداد اتبعتت قبل كده بتفاصيل مختلفة (${describeRefundAttempt(res)}) — راجع الأوردر على شوبيفاي قبل أي إعادة محاولة`);
              }
              return r;
            };
            let rec = await settlePreRegRefund(refundRes);
            let restockDowngraded = false;
            // الفلوس أهم من المخزون: لو الاسترداد مع restock اترفض ولسه ما حصلش حاجة → نعيد بدون restock (والموظف يتنبّه)
            // (v1.8.0: الإعادة بـ NO_RESTOCK = input مختلف → مفتاح idempotency مختلف تلقائيًا)
            if (rec.state === 'none' && restock && (refundRes.userErrors || refundRes.thrown)) {
              actions.push(`⚠️ الاسترداد مع restock اترفض (${describeRefundAttempt(refundRes)}) — إعادة المحاولة بدون restock`);
              restockDowngraded = true;
              refundRes = await refundPreRegItems(env, token, gid, freshPending, preRegMatched, 'none', preRegNote, costLog);
              rec = await settlePreRegRefund(refundRes);
            }
            if (rec.state === 'none')
              throw new Error(`refundCreate: ${describeRefundAttempt(refundRes)} — الاسترداد ما اتعملش على شوبيفاي (المدفوع الصافي لسه ${rec.net})`);
            if (rec.state === 'unknown') {
              uncertain = true;
              throw new Error(`المدفوع الصافي بعد محاولة الاسترداد (${rec.net}) مش المتوقع قبل (${money2(beforeNet)}) ولا بعد (${rec.expectedNet}) — حد غيرك اشتغل على الأوردر. راجع الأوردر على شوبيفاي يدويًا قبل أي إعادة محاولة`);
            }

            moneyMoved = true;                      // done | discrepancy — الفلوس خرجت فعلاً
            for (const i of preRegMatched) removedIdsDone.add(i.id);
            actions.push(`refundCreate(تصحيح تسجيل مسبق)×1 (${preRegMatched.map(i => `${i.sku || i.title} ×${i.quantity}`).join(', ')} = ${refundRes.totalAmount.toFixed(2)} ج)`);
            if (refundRes.userErrors || refundRes.thrown)
              result.warnings.push(`شوبيفاي رجّعت تنبيهات على الاسترداد (${describeRefundAttempt(refundRes)}) لكن الفلوس اتسجّلت فعليًا (المدفوع الصافي ${rec.net})`);
            if (rec.state === 'discrepancy')
              throw new Error(`شوبيفاي سجّلت فرق استرداد (${rec.disc}) بدل صفر — التسجيل المسبق ما اتصحّحش، راجع الأوردر يدويًا`);
            actions.push('التحقق بعد الاسترداد: المدفوع الصافي نزل بالمبلغ · صفر فرق استرداد ✓');
            preRegFix = { matched: preRegMatched.map(i => ({ sku: i.sku, quantity: i.quantity, amount: i.amount })), totalAmount: refundRes.totalAmount, refundId: refundRes.refundId || rec.marked[0]?.id || null };

            // المخزون: طلبنا restock وما حصلش (أو اتنزّل لـ NO_RESTOCK) → تحذير صريح، مش صمت
            if (restock && (restockDowngraded || refundRes.notes.length || !restockVerified(rec, preRegMatched))) {
              restockFailed = true;
              result.warnings.push('⚠️ المخزون ما اتزادش على شوبيفاي (الاسترداد اتعمل بدون restock) — زوّد الـ Available يدويًا بنفس الكمية، والقطعة مسجّلة في دفتر الرجوع للمخزن'
                + (refundRes.notes.length ? ` (${refundRes.notes.join(' · ')})` : ''));
            }

            // ④ تحديث PRE_REG_KV — فورًا بعد التحقق (قبل أي خطوة بعده): هو اللي بيحدد اللي أداة التحصيل بتعرضه.
            //    فشله تكميلي (warning): الفلوس اتصحّحت فعلاً على شوبيفاي.
            try {
              await updatePreRegKV(env, orderId, freshPending, preRegMatched, employee);
              actions.push(`PRE_REG_KV اتصحّح: ${freshPending.amount} ← ${(parseFloat(freshPending.amount) - preRegFix.totalAmount).toFixed(2)}`);
            } catch (e4) {
              result.warnings.push(`الاسترداد اتعمل صح، بس PRE_REG_KV ما اتصحّحش (${e4.message}) — صحّحه يدويًا وإلا أداة التحصيل هتعرض مبلغ غلط`);
            }

            if (preRegUncovered.length) {
              const staffNoteRest = buildStaffNote(preRegUncovered, employee, reason, elig.machine);
              editedOrderId = await editRemoveLineItems(env, token, gid, preRegUncovered.map(i => i.id), !!restock, staffNoteRest, actions, costLog, qtyById);
              for (const i of preRegUncovered) removedIdsDone.add(i.id);
            }
          } else {
            const staffNote = buildStaffNote(removedItemsMeta, employee, reason, elig.machine);
            editedOrderId = await editRemoveLineItems(env, token, gid, lineItemIds, !!restock, staffNote, actions, costLog, qtyById);
            for (const i of removedItemsMeta) removedIdsDone.add(i.id);
          }

          // ③ إعادة فلفلمنت الباقي — تكميلي، فشله warning مش error (Step 5A ⑩②)
          try {
            if (elig.machine === 's1_ready') {
              actions.push('fulfillmentCreate×0 (أوردر Ready — الطرد لسه في المكتب، مفيش إعادة فلفلمنت)');
            } else {
              await refulfillRemaining(env, token, editedOrderId || gid, actions, costLog, keepLineIds);
            }
            result.status = 'success';
          } catch (e2) {
            result.status = 'warning';
            result.warnings.push(`الحذف تم، لكن إعادة فلفلمنت الباقي فشلت (${e2.message}) — راجع الأوردر يدويًا وفلفل الباقي بنفسك`);
          }
          if (result.status === 'success' && result.warnings.length) result.status = 'warning';
        } catch (e) {
          if (moneyMoved) {
            // 🔴 v1.7.0 — الفلوس اتحركت: ده مش «فشل» (الموظف كان بيشوف أحمر وهو الاسترداد اتنفّذ — #69516)
            result.status = 'warning';
            result.warnings.push(`الاسترداد نجح على شوبيفاي لكن ${e.message}`);
          } else {
            result.status = 'error';
            result.error  = e.message;
            // 🔴 v1.7.0 — فشل نضيف بعد إلغاء الفلفلمنت = الأوردر بقى UNFULFILLED بلا سبب → نرجّعه (best-effort)
            if (cancelledLineIds?.size && !uncertain) {
              try {
                await refulfillRemaining(env, token, gid, actions, costLog, cancelledLineIds);
                actions.push('↩️ rollback: الفلفلمنت اتعاد بعد الفشل');
              } catch (eRb) {
                result.error += ` — ⚠️ وكمان إعادة الفلفلمنت فشلت (${eRb.message}): الأوردر ممكن يكون UNFULFILLED، فلفله يدويًا`;
              }
            } else if (cancelledLineIds?.size && uncertain) {
              result.error += ' — الفلفلمنت اتلغى ولسه ما اتعادش (مش هنعيده قبل ما تراجع الفلوس)';
            }
          }
        }

        // 🔴 v1.8.0 — الاسترداد اتنفّذ من طلب موازي (نفس الأوردر · «Order is temporarily unavailable») → وقفة نضيفة:
        //    مفيش دفتر ولا صف remove_item ناجح (الطلب التاني بيكتبهم) — صف «already» بس للتتبّع.
        if (concurrentDone) {
          const msg = `اتنفّذ من طلب موازي: الاسترداد ظهر على شوبيفاي${concurrentDone.refundId ? ` (${concurrentDone.refundId})` : ''} من طلب تاني على نفس الأوردر (غالبًا ضغطة مزدوجة) — الطلب ده ما كتبش حاجة. حدّث الصفحة وراجع السجل قبل أي إعادة`;
          await writeLog(env.DB, { tool: TOOL_NAME, type: 'remove_item', employee, orderId, orderName: order.name, notes: msg,
            extra: { result: 'already', stage: 'write', machine: elig.machine, lineItemIds, concurrentDone, actions } }).catch(() => {});
          return json({ ok: true, status: 'already', message: msg, concurrentDone: true, actions, queryCost: costLog }, 200, request);
        }

        // ─── §LEDGER (v1.1.0) — بعد ما الحذف اتأكد فعلاً ───
        // 🔴 v1.7.0 — الشرط بقى «اللي اتشال فعلاً» (`removedIdsDone`) مش «النتيجة مش error»:
        //    الاسترداد ممكن ينجح وخطوة بعده تقع، والقطعة رجعت فعلاً مع المندوب — فالدفتر لازم ياخدها (#69516).
        //    والعكس: لو أوردر فيه قطعتين ونجحت واحدة بس، الدفتر ياخد الناجحة بس.
        // 🔴 فشل الدفتر **مايلغيش الحذف** (اتعمل خلاص ومالوش رجعة) — بيتحوّل
        //    لـ`warning` برسالة بتقول المطلوب، والصف في D1 بيسجّل ده.
        let ledger = null;
        const ledgerItems = removedItemsMeta.filter(i => removedIdsDone.has(i.id));
        if (ledgerItems.length) {
          try {
            ledger = await registerPendingReturns(env.DB, {
              orderId: gidToNumeric(order.id), orderName: order.name,
              items: ledgerItems, employee,
              machine: elig.machine === 's2' ? 'S2' : 'S1',
            });
            actions.push(`ledger:pending×${ledger.inserted}`);
          } catch (e3) {
            ledger = { error: e3.message };
            if (result.status !== 'error') result.status = 'warning';
            result.warnings.push(`الحذف تم، لكن القطع ما اتسجّلتش في دفتر الرجوع للمخزن (${e3.message}) — `
              + 'بلّغ المخزن بالقطع دي يدويًا عشان تتسكن في محطة الاستلام');
          }
          // ℹ️ معلومة مش تحذير — القطعة اتسجّلت عادي، بس المحطة هتستلمها «يدوي».
          const noBarcode = ledgerItems.filter(i => !i.barcode).map(i => i.sku || i.title);
          if (noBarcode.length) {
            actions.push(`ℹ️ مالهاش باركود على شوبيفاي: ${noBarcode.join('، ')} — هتتستلم في المخزن يدوي`);
          }
        }

        let logged = true;
        try {
          await writeLog(env.DB, {
            tool: TOOL_NAME,
            type: result.status === 'error' ? 'remove_failed' : 'remove_item',
            employee, orderId, orderName: order.name,
            notes: result.status === 'error' ? result.error : `حذف ${removedItemsMeta.map(i => `${i.sku || i.title} ×${i.quantity}`).join(', ')}`,
            extra: {
              result: result.status, stage: 'write', machine: elig.machine,
              actions, removedItems: removedItemsMeta, restock: !!restock, reason: reason || null,
              warnings: result.warnings, s1Before: order.manualStatusMf?.value || null,
              s2Before: order.manualStatus2Mf?.value || null,
              fulfillmentStatusBefore: order.displayFulfillmentStatus,
              ledger: ledger || undefined,
              flow: elig.machine === 's1_ready' ? 'ready_showroom' : undefined,
              zone: order.zoneMf?.value || undefined, courier: order.courierMf?.value || undefined,
              preRegFix: preRegFix || undefined,
              moneyMoved: moneyMoved || undefined, restockFailed: restockFailed || undefined,
              uncertain: uncertain || undefined,
            },
          });
        } catch { logged = false; }

        return json({
          ok: result.status !== 'error', status: result.status,
          error: result.error, warnings: result.warnings,
          actions, removedItems: removedItemsMeta, ledger, preRegFix, logged, queryCost: costLog,
        }, result.status === 'error' ? 500 : 200, request);
      }

      // ─── §LOG-ENDPOINTS ───
      if (action === 'get_logs') {
        // 🔴 parseInt('abc') → NaN وبيوصل لـ D1 كـ bind ويرجّع خطأ غامض — الحراسة إلزامية.
        const limitRaw  = parseInt(url.searchParams.get('limit')  || '100', 10);
        const offsetRaw = parseInt(url.searchParams.get('offset') || '0',   10);
        const limit  = Number.isFinite(limitRaw)  ? Math.min(Math.max(limitRaw, 1), 100) : 100;
        const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;
        const sortBy  = url.searchParams.get('sortBy');
        const sortDir = url.searchParams.get('sortDir');
        const employees = (url.searchParams.get('employees') || '').split(',').filter(Boolean);
        const types      = (url.searchParams.get('types') || '').split(',').filter(Boolean);
        const resultFilter = (url.searchParams.get('results') || '').split(',').filter(Boolean);
        const search     = url.searchParams.get('search') || null;
        const dateFrom   = url.searchParams.get('dateFrom') || null;
        const dateTo     = url.searchParams.get('dateTo') || null;
        const { whereSql, args } = buildLogFilterSQL({ employees, types, results: resultFilter, search, dateFrom, dateTo });
        const { results } = await env.DB.prepare(
          `SELECT * FROM logs WHERE ${whereSql}${orderByClause(sortBy, sortDir)} LIMIT ? OFFSET ?`
        ).bind(...args, limit, offset).all();
        return json({ ok: true, entries: results }, 200, request);
      }

      if (action === 'get_logs_count') {
        const employees = (url.searchParams.get('employees') || '').split(',').filter(Boolean);
        const types      = (url.searchParams.get('types') || '').split(',').filter(Boolean);
        const resultFilter = (url.searchParams.get('results') || '').split(',').filter(Boolean);
        const search     = url.searchParams.get('search') || null;
        const dateFrom   = url.searchParams.get('dateFrom') || null;
        const dateTo     = url.searchParams.get('dateTo') || null;
        const { whereSql, args } = buildLogFilterSQL({ employees, types, results: resultFilter, search, dateFrom, dateTo });
        const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM logs WHERE ${whereSql}`).bind(...args).first();
        return json({ ok: true, total: row?.n ?? 0 }, 200, request);
      }

      const LOG_EXPORT_MAX = 2000; // مصدر الحالة: نفس سقف الأدوات المشابهة في الستاك
      if (action === 'get_logs_export') {
        const employees = (url.searchParams.get('employees') || '').split(',').filter(Boolean);
        const types      = (url.searchParams.get('types') || '').split(',').filter(Boolean);
        const resultFilter = (url.searchParams.get('results') || '').split(',').filter(Boolean);
        const search     = url.searchParams.get('search') || null;
        const dateFrom   = url.searchParams.get('dateFrom') || null;
        const dateTo     = url.searchParams.get('dateTo') || null;
        const { whereSql, args } = buildLogFilterSQL({ employees, types, results: resultFilter, search, dateFrom, dateTo });
        const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM logs WHERE ${whereSql}`).bind(...args).first();
        const total = totalRow?.n ?? 0;
        const { results } = await env.DB.prepare(
          `SELECT * FROM logs WHERE ${whereSql} ORDER BY timestamp DESC LIMIT ?`
        ).bind(...args, LOG_EXPORT_MAX).all();
        return json({ ok: true, entries: results, cap: LOG_EXPORT_MAX, total, truncated: total > LOG_EXPORT_MAX }, 200, request);
      }

      return json({ error: `Unknown action: ${action}` }, 404, request);
    } catch (e) {
      return json({ ok: false, error: e.message }, 500, request);
    }
  },
};
