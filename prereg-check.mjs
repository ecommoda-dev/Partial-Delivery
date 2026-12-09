// prereg-check.mjs — Worker v1.7.0 (#69516): تصحيح التسجيل المسبق لحظة الحذف — فشل جزئي · restock · rollback · مسار الإصلاح.
// تشغيل: node prereg-check.mjs   (شوبيفاي وD1 وKV وهمية — صفر شبكة)
import w from './index.js';
let ok = 0, bad = 0;
const eq = (name, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) ok++; else { bad++; console.log('❌', name, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } };
const yes = (name, v) => eq(name, !!v, true);

const OID = '19207131627842', GID = `gid://shopify/Order/${OID}`;
const LI = { A: 'gid://shopify/LineItem/1', B: 'gid://shopify/LineItem/2', C: 'gid://shopify/LineItem/3' };
const M = v => ({ shopMoney: { amount: String(v) } });
const kvValue = () => ({ orderId: OID, orderName: '#69516', amount: '8075.00', subtotal: '8000.00', shippingAmount: '75.00', courier: 'Abdelrahman',
  lineItems: [
    { sku: 'KMA/B', quantity: 1, name: 'a', unitPrice: '2600.00', totalPrice: '2600.00' },
    { sku: 'KMA/G', quantity: 1, name: 'b', unitPrice: '2600.00', totalPrice: '2600.00' },
    { sku: 'TL1', quantity: 1, name: 'c', unitPrice: '2800.00', totalPrice: '2800.00' }],
  preRegisteredAt: '2026-12-08T08:28:41.389Z', transactionId: 21158025691458 });

// mode: ok | partial (فلوس خرجت + userErrors — اللي حصل فعلاً) | restockReject | fail | concurrent | discrepancy
function world(mode) {
  const W = { mode, net: 8075, disc: 0, refunds: [], calls: [], fCounter: 1, kv: new Map(), ledger: [], logs: [] };
  W.lines = {
    A: { id: LI.A, sku: 'KMA/B', title: 'a', cur: 1, qty: 1, unf: 0, rem: 0 },
    B: { id: LI.B, sku: 'KMA/G', title: 'b', cur: 1, qty: 1, unf: 0, rem: 0 },
    C: { id: LI.C, sku: 'TL1',   title: 'c', cur: 1, qty: 1, unf: 0, rem: 0 },
  };
  W.fulfs = [{ id: 'gid://shopify/Fulfillment/1', status: 'SUCCESS', lines: ['A', 'B', 'C'] }];
  W.kv.set(`preReg:${OID}`, JSON.stringify(kvValue()));
  return W;
}
const fStatus = W => { const open = W.fulfs.filter(f => f.status === 'SUCCESS').flatMap(f => f.lines); const live = Object.entries(W.lines).filter(([, l]) => l.cur > 0).map(([k]) => k);
  return live.every(k => open.includes(k)) ? 'FULFILLED' : open.length ? 'PARTIALLY_FULFILLED' : 'UNFULFILLED'; };
const orderNode = W => ({
  id: GID, name: '#69516', cancelledAt: null, displayFulfillmentStatus: fStatus(W), displayFinancialStatus: 'PARTIALLY_REFUNDED',
  customer: { displayName: 'x' }, manualStatusMf: { value: 'Shipped' }, manualStatus2Mf: null, zoneMf: { value: 'Cairo+Giza' }, courierMf: { value: 'Abdelrahman' },
  lineItems: { nodes: Object.values(W.lines).map(l => ({ id: l.id, title: l.title, sku: l.sku, variantTitle: null, currentQuantity: l.cur, quantity: l.qty, unfulfilledQuantity: l.unf, image: null, variant: { id: 'v' + l.id, barcode: '32404802' } })) },
  fulfillments: W.fulfs.map(f => ({ id: f.id, status: f.status, displayStatus: f.status, createdAt: '2026-12-07T16:47:08Z', fulfillmentLineItems: { nodes: f.lines.map(k => ({ quantity: 1, lineItem: { id: LI[k] } })) } })),
  fulfillmentOrders: { nodes: [{ id: 'fo1', status: 'OPEN', lineItems: { nodes: Object.entries(W.lines).map(([k, l]) => ({ id: 'foli' + k, remainingQuantity: l.rem, totalQuantity: 1, lineItem: { id: l.id } })) } }] },
});
function install(W) {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 't' }), { status: 200 });
    const { query, variables } = JSON.parse(init.body);
    const send = data => new Response(JSON.stringify({ data }), { status: 200 });
    if (query.includes('query OrderLookup')) return send({ order: orderNode(W) });
    if (query.includes('mutation FulfillmentCancel')) {
      const f = W.fulfs.find(x => x.id === variables.id); f.status = 'CANCELLED';
      for (const k of f.lines) { W.lines[k].unf = 1; W.lines[k].rem = 1; }
      W.calls.push('cancel');
      return send({ fulfillmentCancel: { fulfillment: { id: f.id, status: 'CANCELLED' }, userErrors: [] } });
    }
    if (query.includes('query NetBeforePreRegFix')) return send({ order: { netPaymentSet: M(W.net) } });
    if (query.includes('query TxLookupPreReg')) return send({ order: {
      transactions: [{ id: 'gid://shopify/OrderTransaction/21158025691458', kind: 'SALE', status: 'SUCCESS', gateway: 'Cash on Delivery (COD)', amountSet: M(8075) }],
      lineItems: { nodes: Object.values(W.lines).map(l => ({ id: l.id, unfulfilledQuantity: l.unf })) },
      fulfillmentOrders: { nodes: [{ status: 'OPEN', assignedLocation: { location: { id: 'gid://shopify/Location/1' } }, lineItems: { nodes: Object.values(W.lines).map(l => ({ lineItem: { id: l.id } })) } }] } } });
    if (query.includes('mutation RefundPreReg')) {
      const inp = variables.input; W.calls.push({ refund: inp.refundLineItems });
      const types = inp.refundLineItems.map(l => l.restockType);
      const amt = parseFloat(inp.transactions[0].amount);
      const apply = (restocked) => {
        W.net = Math.round((W.net - amt) * 100) / 100;
        for (const l of inp.refundLineItems) { const k = Object.keys(LI).find(x => LI[x] === l.lineItemId); W.lines[k].cur -= l.quantity; W.lines[k].rem = 0; }
        W.refunds.push({ id: 'gid://shopify/Refund/9', note: inp.note, createdAt: new Date().toISOString(), totalRefundedSet: M(amt),
          refundLineItems: { nodes: inp.refundLineItems.map(l => ({ quantity: l.quantity, restocked, restockType: l.restockType, lineItem: { id: l.lineItemId } })) } });
      };
      if (W.mode === 'partial') { apply(false); return send({ refundCreate: { refund: null, userErrors: [{ field: null, message: 'Restock type is not included in the list' }, { field: null, message: "Location can't be blank" }] } }); }
      if (W.mode === 'restockReject' && types.includes('CANCEL')) return send({ refundCreate: { refund: null, userErrors: [{ field: null, message: "Location can't be blank" }] } });
      if (W.mode === 'fail') return send({ refundCreate: { refund: null, userErrors: [{ field: null, message: 'Something else' }] } });
      if (W.mode === 'concurrent') { W.net = 7000; return send({ refundCreate: { refund: { id: 'r' }, userErrors: [] } }); }
      if (W.mode === 'discrepancy') { apply(true); W.disc = 5; return send({ refundCreate: { refund: { id: 'r' }, userErrors: [] } }); }
      apply(!types.includes('NO_RESTOCK'));
      return send({ refundCreate: { refund: { id: 'gid://shopify/Refund/9', totalRefundedSet: M(amt) }, userErrors: [] } });
    }
    if (query.includes('query ReconcilePreReg')) return send({ order: { netPaymentSet: M(W.net), refundDiscrepancySet: M(W.disc), refunds: W.refunds } });
    if (query.includes('query FO(')) return send({ order: { fulfillmentOrders: { nodes: [{ id: 'fo1', status: 'OPEN', lineItems: { nodes: Object.entries(W.lines).map(([k, l]) => ({ id: 'foli' + k, remainingQuantity: l.rem, lineItem: { id: l.id } })) } }] } } });
    if (query.includes('mutation Fulfill')) {
      const ids = variables.input.lineItemsByFulfillmentOrder[0].fulfillmentOrderLineItems.map(x => x.id);
      const keys = ids.map(i => i.replace('foli', ''));
      for (const k of keys) { W.lines[k].rem = 0; W.lines[k].unf = 0; }
      W.fulfs.push({ id: 'gid://shopify/Fulfillment/' + (++W.fCounter), status: 'SUCCESS', lines: keys }); W.calls.push('fulfill:' + keys.join(''));
      return send({ fulfillmentCreate: { fulfillment: { id: 'f', status: 'SUCCESS' }, userErrors: [] } });
    }
    throw new Error('unmocked query: ' + query.slice(0, 80));
  };
}
const db = W => ({
  prepare(sql) { return { bind: (...a) => ({ sql, a, run: async () => { if (/INSERT INTO logs/i.test(sql)) W.logs.push({ type: a[2], notes: a[11], extra: a[12] ? JSON.parse(a[12]) : null }); return { meta: { changes: 1 } }; },
    first: async () => null, all: async () => ({ results: [] }) }) }; },
  batch: async stmts => stmts.map(s => { const key = s.a.slice(0, 5).join('|') + '|' + s.a[5] + '|' + s.a[10]; const dup = W.ledger.some(r => r.key === key); if (!dup) W.ledger.push({ key, sku: s.a[7], status: 'pending' }); return { meta: { changes: dup ? 0 : 1 } }; }),
});
const run = async (W, body = {}) => {
  install(W);
  const env = { WORKER_SECRET: 's', SHOP_DOMAIN: 'x.myshopify.com', CLIENT_ID: 'a', CLIENT_SECRET: 'b', DB: db(W),
    PRE_REG_KV: { get: async k => W.kv.get(k) ?? null, put: async (k, v) => { W.kv.set(k, v); } } };
  const res = await w.fetch(new Request('https://w/?action=remove_items', { method: 'POST', headers: { Authorization: 'Bearer s', 'Content-Type': 'application/json' },
    body: JSON.stringify({ employee: 'Fady', orderId: OID, lineItemIds: [LI.C], restock: true, ...body }) }), env);
  return { status: res.status, j: await res.json() };
};
globalThis.__DBG = false;
const kvNow = W => JSON.parse(W.kv.get(`preReg:${OID}`));

// ① المسار السليم: CANCEL + locationId · KV اتصحّح · دفتر · فلفلمنت الباقي بس
{ const W = world('ok'); const { j } = await run(W);
  eq('① status', j.status, 'success');
  eq('① نوع restock = CANCEL مع locationId', W.calls.find(c => c.refund).refund, [{ lineItemId: LI.C, quantity: 1, restockType: 'CANCEL', locationId: 'gid://shopify/Location/1' }]);
  eq('① KV المبلغ', [kvNow(W).amount, kvNow(W).subtotal, kvNow(W).lineItems.map(l => l.sku)], ['5275.00', '5200.00', ['KMA/B', 'KMA/G']]);
  eq('① دفتر القطعة', W.ledger.map(r => r.sku), ['TL1']);
  eq('① إعادة الفلفلمنت للباقي بس', W.calls.filter(c => typeof c === 'string' && c.startsWith('fulfill')), ['fulfill:AB']);
  yes('① مفيش LEGACY_RESTOCK في أي نداء', !JSON.stringify(W.calls).includes('LEGACY')); }

// ② إعادة سيناريو #69516: الفلوس خرجت + userErrors → مش «فشل»
{ const W = world('partial'); const { status, j } = await run(W);
  eq('② HTTP 200 مش 500', status, 200);
  eq('② status = warning مش error', j.status, 'warning');
  eq('② KV اتصحّح', kvNow(W).amount, '5275.00');
  eq('② دفتر القطعة اتكتب', W.ledger.map(r => r.sku), ['TL1']);
  yes('② تحذير المخزون ظاهر', j.warnings.some(x => x.includes('المخزون ما اتزادش')));
  yes('② تحذير userErrors ظاهر', j.warnings.some(x => x.includes("Location can't be blank")));
  eq('② الباقي اتفلفل', W.calls.filter(c => typeof c === 'string' && c.startsWith('fulfill')), ['fulfill:AB']);
  eq('② صف السجل remove_item مش remove_failed', W.logs.at(-1).type, 'remove_item');
  eq('② extra.moneyMoved', W.logs.at(-1).extra.moneyMoved, true); }

// ③ restock اترفض ومفيش فلوس اتحركت → إعادة محاولة بدون restock
{ const W = world('restockReject'); const { j } = await run(W);
  eq('③ status', j.status, 'warning');
  eq('③ المحاولة التانية NO_RESTOCK', W.calls.filter(c => c.refund).map(c => c.refund[0].restockType), ['CANCEL', 'NO_RESTOCK']);
  eq('③ الفلوس اتسجّلت مرة واحدة', W.net, 5275);
  eq('③ KV', kvNow(W).amount, '5275.00');
  yes('③ تحذير المخزون', j.warnings.some(x => x.includes('المخزون'))); }

// ④ فشل نضيف (مفيش فلوس) → error + rollback للفلفلمنت + KV/الدفتر ما اتلمسوش
{ const W = world('fail'); const { status, j } = await run(W);
  eq('④ status', [status, j.status], [500, 'error']);
  eq('④ KV ما اتغيّرش', kvNow(W).amount, '8075.00');
  eq('④ مفيش دفتر', W.ledger.length, 0);
  eq('④ الفلفلمنت اتعاد (الـ3 قطع)', W.calls.filter(c => typeof c === 'string' && c.startsWith('fulfill')), ['fulfill:ABC']);
  yes('④ الأوردر رجع FULFILLED', fStatus(W) === 'FULFILLED'); }

// ⑤ المدفوع الصافي اتغيّر بمبلغ غير متوقع → مش عارفين: لا rollback ولا دفتر ولا KV
{ const W = world('concurrent'); const { j } = await run(W);
  eq('⑤ status', j.status, 'error');
  eq('⑤ ما فيش rollback', W.calls.filter(c => typeof c === 'string' && c.startsWith('fulfill')), []);
  eq('⑤ KV + دفتر ما اتلمسوش', [kvNow(W).amount, W.ledger.length], ['8075.00', 0]);
  yes('⑤ الرسالة بتقول راجع يدويًا', j.error.includes('راجع الأوردر')); }

// ⑥ فرق استرداد بعد الاسترداد → warning (الفلوس خرجت) · KV ما اتلمسش · الدفتر اتكتب
{ const W = world('discrepancy'); const { j } = await run(W);
  eq('⑥ status', j.status, 'warning');
  eq('⑥ KV لسه القديم (مفيش تخمين)', kvNow(W).amount, '8075.00');
  eq('⑥ دفتر القطعة', W.ledger.length, 1); }

// ⑦ مسار الإصلاح: حالة #69516 بعد الفشل (استرداد معلّم · الفلفلمنت ملغي · KV قديم · بلا دفتر) ← المحاولة التانية تكمّل الناقص
{ const W = world('partial'); await run(W);
  // نرجّع الحالة لما بعد الحادثة: KV قديم + مفيش دفتر + فلفلمنت ملغي والباقي مش متفلفل
  W.kv.set(`preReg:${OID}`, JSON.stringify(kvValue())); W.ledger.length = 0;
  W.fulfs = [{ id: 'gid://shopify/Fulfillment/1', status: 'CANCELLED', lines: ['A', 'B', 'C'] }]; W.lines.A.rem = W.lines.B.rem = 1; W.lines.A.unf = W.lines.B.unf = 1; W.calls.length = 0;
  const { j } = await run(W);
  eq('⑦ status', j.status, 'warning');
  yes('⑦ اتصلّح KV والدفتر والفلفلمنت', ['PRE_REG_KV', 'دفتر الرجوع للمخزن', 'إعادة فلفلمنت الباقي'].every(x => j.repair.includes(x)));
  eq('⑦ KV', [kvNow(W).amount, kvNow(W).subtotal], ['5275.00', '5200.00']);
  eq('⑦ الدفتر', W.ledger.map(r => r.sku), ['TL1']);
  eq('⑦ الفلفلمنت للباقي بس (مش TL1)', W.calls.filter(c => typeof c === 'string' && c.startsWith('fulfill')), ['fulfill:AB']);
  eq('⑦ مفيش استرداد تاني', W.calls.filter(c => c.refund).length, 0);
  // ⑧ نفس النداء تاني = already عادي (Idempotent) ومفيش دفتر مكرر
  const r2 = await run(W);
  eq('⑧ already', r2.j.status, 'already');
  eq('⑧ الدفتر ما اتكررش', W.ledger.length, 1); }

// ⑨ المنتج اتشال بتعديل أوردر عادي (مفيش استرداد معلّم) ولسه KV شايفه ← مفيش تصحيح تلقائي، تحذير بس
{ const W = world('ok'); W.lines.C.cur = 0; const { j } = await run(W);
  eq('⑨ status', j.status, 'already');
  yes('⑨ تحذير KV', (j.warning || '').includes('PRE_REG_KV'));
  eq('⑨ KV ما اتلمسش', kvNow(W).amount, '8075.00'); }

// ⑩ restock:false ← NO_RESTOCK وبلا تحذير مخزون
{ const W = world('ok'); const { j } = await run(W, { restock: false });
  eq('⑩ NO_RESTOCK', W.calls.find(c => c.refund).refund[0].restockType, 'NO_RESTOCK');
  eq('⑩ success بلا تحذيرات', [j.status, j.warnings], ['success', []]); }

console.log(`\n${bad ? '❌' : '✅'} prereg-check: ${ok} عدّى · ${bad} فشل`);
process.exit(bad ? 1 : 0);
