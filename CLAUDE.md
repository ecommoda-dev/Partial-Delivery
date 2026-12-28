<div dir="rtl" style="text-align: right;">

# التسليم الجزئي — Partial Delivery (`Partial-Delivery`)

![version](https://img.shields.io/badge/version-v1.4.0-blue)

**بتعمل إيه:** أوردر `S1 = Shipped` (أو `In-Return`) ومنتجاته **Fulfilled** بالكامل،
واتضح إن منتج (أو أكتر) منه مش هيتسلّم فعليًا. الموظف بيدخل رقم الأوردر أو يسكن
الـ Order ID، بيختار المنتج(ات) المطلوب حذفها، وWorker الأداة بيشيلهم من
الأوردر **من غير ما تلمس الباقي**: الأوردر يفضل `S1=Shipped` وباقي المنتجات
تفضل Fulfilled.

**مين بيستخدمها:** موظفو الشحن والتحصيل — من صفحة `partial-delivery.html`
جوّه هب `Delivery-COD-Operations-Center` (مش من الريبو ده).
**الإصدار:** `v1.10.0` — `WORKER_VERSION` جوّه `index.js` = `1.10.0` · Shopify Admin API `2026-10` (ثابت `SHOPIFY_API_VERSION`).

## 🔴 الريبو ده Worker بس من v1.1.0 — مفيش واجهة هنا

> **قرار أحمد (20-09-2026):** «ادمج الأداة وافتحها داخل مركز الشحن، وامسح
> الرابط الخارجي تمامًا — الريبو المستقل هيكون Worker فقط والواجهة مكانها
> الوحيد داخل مركز الشحن.»

- 🔴 **`index.html` اتشال خالص من الريبو ده** (كان فيه شاشة دخول + الأداة +
  تاب سجل، نسخة قايمة بذاتها). الواجهة دلوقتي **صفحة جوّه هب
  `Delivery-COD-Operations-Center`**:
  `https://ecommoda-dev.github.io/Delivery-COD-Operations-Center/partial-delivery.html`
  — تفاصيل الدمج (الشِل · الجلسة · السر · الفحص الآلي) في `CLAUDE.md` بتاع
  ريبو الهب، قسم «الأدوات المدموجة» (v1.10.0).
- ⛔ **وده مختلف عن نمط order-status.html/cod-payment.html في نفس الهب** —
  هما لسه ليهم نسخة واجهة مستقلة شغّالة في ريبوهم (قرار أحمد القديم: الروابط
  القديمة تفضل شغّالة)، وصفحة الهب بتاعتهم **متولّدة منها** بسكربت
  (`docs/port-standalone.py`). الأداة دي **مالهاش نسخة تانية خالص** — مفيش
  `index.html` هنا يتولّد منه أي حاجة، فمفيش خطر «نسختين بيفترقوا» (درس R1)
  من الأصل.
- ⛔ **وGitHub Pages على الريبو ده بقى بلا فايدة عملية** — مفيش `index.html`
  يتقدّم في `/`. تفعيله أو تعطيله مش بيغيّر حاجة في شغل الأداة (مفيش أي حد
  بيفتح الرابط ده).
- ✅ **ومنطق الحذف نفسه (`index.js`) ما اتلمسش ولا سطر في التمريرة دي** —
  نفس §CONTRACT ونفس endpoints ونفس السجل. اللي اتشال هو **الواجهة بس**.

## الروابط

```
الواجهة : https://ecommoda-dev.github.io/Delivery-COD-Operations-Center/partial-delivery.html   ← 🔴 مش هنا
الـ Worker : https://partial-delivery-worker.ecommoda-dev.workers.dev   ← هنا بس (index.js)
tool في D1 : partial_delivery   ← 🔴 لسه مش مسجّل في ecommoda-constants §7 (حاجز نشر)
```

## ⛔⛔⛔ حاجز التشغيل الوحيد — قيمة `tool` مش مسجّلة

`tool = 'partial_delivery'` بالقيم `type = 'remove_item' · 'remove_failed' ·
'login' · 'logout'` **لسه مش موجودة** في جدول D1 بـ `ecommoda-constants` §7.

> Rule 7 بتقول: التسجيل **قبل** أول `writeLog` — والقاعدة دي اتخرقت **ست مرات**
> في ستاك EcomModa، وكل مرة الادعاء كان مكتوب في `CLAUDE.md` بالظبط زي السطر ده.
> **التحقق الوحيد المقبول `grep` على المهارة نفسها**، مش على الملف ده.

**قبل أي نشر حي أو `writeLog` فعلي:**
1. سجّل `partial_delivery` وقيمه في `ecommoda-constants` §7 (قرار أحمد).
2. راجع الجدول ده وامسح السطر ده لما يتسجّل.

## القرارات المعمارية

### ① الترتيب: إلغاء الفلفلمنت → Order Edit → إعادة الفلفلمنت

Shopify's Order Edit API (`orderEditSetQuantity`) بيعدّل بس الكمية **غير
المُنفَّذة** (`unfulfilledQuantity`) لسطر الأوردر. منتج Fulfilled بالكامل
`unfulfilledQuantity` بتاعه صفر، فمفيش حاجة يتصفّر. الحل — نفس اللي المستخدم
اقترحه بالحرف:

```
① fulfillmentCancel على كل فلفلمنت شغّال في الأوردر
   → يرجّع كل الكميات Unfulfilled (فلفلمنت أوردر جديد OPEN بكل الكمية)
② orderEditBegin → orderEditSetQuantity(quantity: 0) على المنتج(ات) المطلوب حذفها
   → orderEditCommit
③ fulfillmentCreate على كل الباقي (كل الـ fulfillment orders الـ OPEN بعد التعديل)
   → الأوردر يرجع Fulfilled على المنتجات المتبقية
```

- 🔴 **الأوردر يفضل `S1=Shipped`** — الأداة **مش** بتلمس الميتافيلد. الحذف ده
  تصحيح على أوردر شحن، مش دورة استرجاع/استبدال (S2). لو فيه أثر مالي (استرداد
  فلوس تحصيل)، ده شغل أداة تانية (`cod-payment-center-worker`) — الأداة دي
  **مالهاش أي نداء تحصيل**.
- 🔴 **الحذف نفسه `restock` اختياري** — الموظف بيحدد في الشاشة لو الكمية
  ترجع للمخزون ولا لأ. القيمة بتتسجّل في `extra.restock`.
- ⚠️ **الفعل التكميلي (③) فشله `warning` مش `error`** (`worker-builder`
  Step 5A ⑩②) — لو الحذف (② orderEditCommit) نجح والفلفلمنت الجديد فشل، الحالة
  بتتسجّل `warning` والرسالة بتقول للموظف يفلفل الباقي يدويًا. الحذف نفسه لا
  رجعة فيه، فتسجيله `error` كان هيخلّي الصف يفضل يتعاد بلا داعي.

### ② الأهلية — `S1 ∈ {Shipped, In-Return}` و Fulfilled فعلاً

نفس فحص واحد للعرض (`lookup_order`) وللتحقق الطازج قبل الكتابة
(`remove_items`) — `checkEligibility()` في `index.js`. القاعدة ١٢ في
`ecommoda-order-lifecycle`: `In-Return` بيتعامل زي `Shipped` بالظبط.

- 🔴 **الفحص بيتكرر على قراءة طازجة قبل أي فعل لا رجعة فيه** (`worker-builder`
  Step 5A ⑩④) — `lookup_order` وقراءة العرض ممكن تكون قديمة (موظف تاني عدّل
  في نفس اللحظة)، فـ`remove_items` بتعمل `fetchOrderById` تاني وتفحص عليه هو،
  مش على اللي الواجهة باعتته.
- 🔴 **Idempotent** — لو المنتج(ات) المطلوبة اتشالت بالفعل (`currentQuantity
  === 0`)، الرد `already` (محايد) مش `error` — نفس عائلة `already` في
  `worker-builder` Step 5A ④.

### ③ الأربع حالات — `success` / `warning` / `error` / `already`

نفس العقد الرسمي في `ecommoda-constants` §12. الواجهة بتلوّن كل حالة بلونها
(أخضر/أصفر/أحمر/محايد) ومفيش لون تحذير أو فشل على `already`.

## 🔴 v1.0.1 — إصلاح `calculatedOrder_lookup` (بلاغ أحمد على #55619 · 20-09-2026)

**البلاغ:** «شيل المنتجات المحددة» بيفشل دايمًا بعد ما `fulfillmentCancel`
تنجح، برسالة:

```
calculatedOrder_lookup: Field 'calculatedOrder' doesn't exist on type
'QueryRoot' | Variable $id is declared by CalcOrder but not used
[undefinedField,variableNotUsed]
```

**السبب — خطوة ② في `editRemoveLineItems` كانت بتنادي:**

```graphql
query CalcOrder($id: ID!) {
  calculatedOrder(id: $id) { id lineItems(first: 50) { nodes { id quantity lineItem { id } } } }
}
```

**التشخيص (اتأكّد بالاستقصاء الحي على سكيما `2026-01`/`2026-07`، مش بالتخمين):**

1. **`calculatedOrder(id:)` مش موجودة كـ query field على `QueryRoot` أصلاً** —
   `QueryRoot` فيه `orderEditSession(id:)` بس من عيلة order-edit، ومفيش
   `calculatedOrder` جنبها. الوصول لـ `CalculatedOrder` بعد `orderEditBegin`
   بيبقى عن طريق **`node(id:)` العام** + `... on CalculatedOrder { ... }`.
2. **وحتى لو الاستعلام كان صح، السطر التاني كان هيفشل برضه:** `CalculatedLineItem`
   **مالوش أي حقل بيرجع لـ `LineItem` الأصلي** — مفيش `lineItem { id }` في
   النوع ده خالص (اتأكّد من الـ schema). يعني المطابقة المكتوبة أصلاً كانت
   هتطلّع «مالقتش calculated line item» حتى بعد تصليح الاستعلام.

**الحل — نفس نمط `Order-Item-Remover/index.js` §SHOPIFY::removeLineItem بالحرف:**

```graphql
query GetCalcLineItems($id: ID!) {
  node(id: $id) { ... on CalculatedOrder { id lineItems(first: 50) { nodes { id sku quantity } } } }
}
```

والمطابقة بالرقم العددي للـ ID: شوبيفاي بتدّي الـ `CalculatedLineItem` بتاع
عنصر موجود قبل التعديل **نفس الرقم بالظبط** اللي كان لـ `LineItem` الأصلي —
بس النوع في الـ `gid` بيتغيّر (`gid://shopify/LineItem/123` →
`gid://shopify/CalculatedLineItem/123`). **مقيس حيًا على #55619 (20-09-2026)**
بعد استقصاء مباشر على شوبيفاي، ونفس الملاحظة موجودة بالحرف في
`Order-Item-Remover` على #47101 (26-08-2026) — سلوك ثابت في الـ API مش صدفة.

> ⛔ **لو الأداة دي كانت مبنية بمراجعة `shopify-graphql-helper` الأول**، البند
> ده كان هيتمسك قبل النشر — المهارة الحالية (v2.3.0) **صفر ذكر** لـ Order
> Editing API أو `CalculatedOrder`/`CalculatedLineItem` خالص. التفاصيل اللي
> اتأكّدت هنا مرشحة تتضاف كبند جديد في المهارة (راجع رسالة الجلسة).

### ⚠️ الأثر على الأوردرات اللي اتمسّت بالمحاولات الفاشلة

الترتيب في `remove_items` هو: ① `fulfillmentCancel` (بترجع كل الكميات
Unfulfilled) **قبل** ② Order Edit (`worker-builder` Step 5A ⑩①). يعني أي
محاولة حذف وقعت في البند ده كانت بتنفّذ ① بنجاح **وبعدين ترمي الاستثناء في
②** — فالأوردر بيفضل `UNFULFILLED` (الفلفلمنت الأصلي اتلغى) من غير إعادة
فلفلمنت أبدًا، لحد ما حد يتدخّل يدويًا.

- 🔴 **مقيس فعليًا على #55619**: بعد المحاولات الفاشلة في الشاشة، الأوردر
  رجع `displayFulfillmentStatus = UNFULFILLED` بالكامل (الفلفلمنت الوحيد
  عليه `CANCELLED`) — بينما شوبيفاي لسه بتقول `tags: [Shipped]` والميتافيلد
  `manual_status` لسه `Shipped` (الأداة دي مش بتلمسه أصلاً، فده متوقع).
- ⛔ **أي أوردر لمسته الأداة قبل نشر v1.0.1 محتاج مراجعة يدوية** — إما إعادة
  فلفلمنت المنتجات كلها من شوبيفاي مباشرة، أو إعادة محاولة الحذف من الأداة
  بعد الترقية (لو المنتج المطلوب حذفه لسه هو نفسه، خطوة ③ هتفلفل الباقي
  تلقائيًا زي ما المفروض من الأول).
- 🟡 **مفيش تعويض تلقائي لهذا السيناريو في الكود** — الفعل التكميلي (③) مصمَّم
  يرجع `warning` لو فشل *بعد* commit ناجح (Step 5A ⑩②)، لكن هنا الفشل كان
  *قبل* أي commit، فالكود بيرمي `error` صح ومفيش صف `remove_item` اتكتب —
  لكن الأثر الحقيقي على شوبيفاي (fulfillment cancelled) فضل قايم برضه لأنه
  خطوة منفصلة لا رجعة فيها. هل تستاهل الأداة قفل تراجعي (auto re-fulfill) لو
  ② فشلت بعد ما ① نجحت؟ قرار مفتوح لأحمد — مش مطبَّق دلوقتي.

## 🟡 v1.9.0 (Worker) — Shopify Admin API `2026-01` → `2026-10` (27-12-2026)

- الرابط الوحيد المثبّت (`shopifyGQL`) بقى `/admin/api/2026-10/graphql.json`. كل مستندات الـ GraphQL (١٥)
  اتفحصت على schema `2026-10` بالـ probe — صفر خطأ (`refundCreate` اتراجع بالـ schema لأن أداة الفحص
  بتمنعه بسياسة أمان). الإصلاحات المطلوبة نزلت قبلها في v1.8.0.
- 🟡 **حقل deprecated متساب مكانه:** `variant { barcode }` في `ORDER_FIELDS` (`index.js` ~400) — لسه شغّال على
  `2026-10` بس بيرجّع **أول** باركود بس (`shopify-graphql-helper` §1B-د). بيتكتب في دفتر الرجوع للمخزن
  (`warehouse_return_items.barcode`) — الهجرة لـ `barcodes(first: 20) { nodes { value } }` لازمة قبل أي إصدار يشيله.
- 🟡 `orderUpdate` مش مستخدم هنا — مفيش أثر لإعادة حساب الضرايب.

## 🔴 v1.8.0 (Worker) — `@idempotent(key:)` على `refundCreate` (تحضير Admin API 2026-10 · 27-12-2026)

- 🔴 **ليه:** من `2026-04` (يعني `2026-10` والـ fall-forward بعد 16-01-2027) `refundCreate` من غير
  `@idempotent(key:)` = top-level `BAD_REQUEST` ومفيش استرداد بيتعمل (`shopify-graphql-helper` v3.4.0 §1B-ب).
  الـ directive مقبول على `2026-01`، فالنسخة دي تتنشر وتتختبر **قبل** تغيير الإصدار (v1.9.0).
- ✅ **المفتاح** (`preRegRefundKey`): `pd-prereg-refund:{order}:{sha256[0..32]}` من أوردر + معاملة الـ SALE الأم +
  سطور الاسترداد (السطر × الكمية × `restockType` × اللوكيشن) + المبلغ + حالة `PRE_REG_KV` قبل التصحيح
  (`amount` + عدد `correctedItems`). بيتحسب مرة واحدة قبل نداء `shopifyGQL` (اللي بيعيد على 429/5xx بنفس المفتاح).
  ⛔ مفيش timestamp ولا randomUUID. الـ note (الموظف/السبب) برّه المفتاح عن قصد → ضغطتين من موظفين على نفس
  العملية = MISMATCH مش استردادين. حذف قطعة تانية من نفس الـ SKU بعدين = KV اتغيّر → مفتاح جديد.
  إعادة المحاولة بـ `NO_RESTOCK` = input مختلف → مفتاح مختلف. الدالة بترمي لو المفتاح فاضي.
- ✅ **«Order is temporarily unavailable to be modified.»** (طلب تاني على نفس الأوردر) مش فشل نهائي: بنعيد
  **قراءة** حالة الأوردر (`reconcilePreRegRefund`) بعد 1.5 ث و3 ث. لو الفلوس ظهرت = **الطلب الموازي هو اللي نفّذ**
  (الميوتيشن بتاعتنا اترفضت بـ «مشغول») → الطلب ده يقف بـ `status: 'already'` + `concurrentDone` ورسالة «اتنفّذ من طلب
  موازي»: صفر كتابة على `PRE_REG_KV`/الدفتر/orderEdit/الفلفلمنت (ولا rollback)، وصف سجل `remove_item` بـ `result: 'already'`
  بس (مش نجاح — الطلب التاني هو اللي بيكتب صفه). لو لسه لأ =
  `error` برسالة «طلب تاني شغّال» + `uncertain` (لا rollback ولا دفتر ولا KV) **ومفيش downgrade لـ `NO_RESTOCK`**.
  **MISMATCH** («different request payload» — بالنص، `userErrors` مفيهوش `code`) نفس المعاملة.
- ✅ `prereg-check.mjs` بقى 71 بند (⑪–⑮ جداد: الـ directive · ثبات المفتاح · busy · busyDone/busyLate = «اتنفّذ من طلب موازي» · mismatch) — بيفشل على v1.7.0.
- ⚠️ ده بيقفل جزء من «لسه مفتوح» بتاع v1.7.0 تحت: retry الـ mutation جوّه `shopifyGQL` بقى بنفس المفتاح = replay مش استرداد مضاعف.
- 🟢 **مراجعة `FULFILLMENT_NOT_REQUIRED` (2026-10):** شرط `s1_ready` (`displayFulfillmentStatus !== 'UNFULFILLED'`)
  **ماتغيّرش عن قصد** — FNR بيظهر بس على أوردر ملغي (بيترفض بـ `cancelledAt` قبلها) أو أوردر اتشالت كل بنوده
  (مفيش حاجة تتحذف أصلاً، والأداة بتمنع حذف آخر منتج)، ومسار `already` بيتفحص **قبل** الشرط ده. الرفض صح في الحالتين.

## 🔴 v1.7.0 (Worker) — إصلاح فشل الاسترداد التصحيحي + مسار الإصلاح (#69516 · 09-12-2026)

- 🔴 **الحادثة (#69516):** تسليم جزئي على أوردر مسجّل مسبقًا (8,075) بحذف TL1 (2,800). الأداة قالت «فشل: `refundCreate: Restock type is not included in the list · Location can't be blank`»
  والموظف أعاد المحاولة، لكن **الفلوس كانت خرجت فعلاً**: استرداد 2,800 على الـ SALE، سطر TL1 `restocked=false · location=null`. النتيجة: `PRE_REG_KV` لسه 8,075 (أداة التحصيل عرضت 8,000) ·
  دفتر الرجوع للمخزن فاضي · المخزون ما اتزادش · الفلفلمنت اتلغى وما اتعادش · والمحاولة التانية ردّت `already` ومحدش صلّح حاجة.
- 🔴 **السبب الجذري:** `LEGACY_RESTOCK` مش مقبول لاسترداد جديد (توثيق شوبيفاي: «Deprecated… not accepted when creating new refunds»). النوع الصح لقطعة Unfulfilled = `CANCEL`، ولقطعة مفلفلة `RETURN` (+ `locationId`).
  تجربة 30-11 («مُجرَّب حيًا») على الأغلب كانت بـ`NO_RESTOCK` فالمسار ده ما اتجرّبش أبدًا بـ restock.
  **والأخطر:** `refundCreate` **ممكن ينفّذ الفلوس ويرجّع `userErrors` على جزء الـ restock** — الكود كان بيفترض إن `userErrors` = «ولا حاجة اتغيّرت».
- ✅ **التعديلات (كلها مغطّاة بـ `prereg-check.mjs` — 45 بند، بيفشل على v1.6.0):**
  1. `restockType` = `CANCEL` (+ `locationId` من الـ FulfillmentOrder) بدل `LEGACY_RESTOCK`؛ قطعة لسه مفلفلة → `NO_RESTOCK` + تحذير.
  2. **الحكم من حالة الأوردر مش من رد الـ mutation** (`reconcilePreRegRefund`): المدفوع الصافي نزل بالمبلغ = نجح (`done`) · ما اتغيّرش = ما حصلش (`none`) · نزل بمبلغ تاني = **مش عارفين** (`unknown` — لا rollback ولا دفتر ولا KV) · فرق استرداد = `discrepancy`.
  3. restock اترفض ولسه ما حصلش حاجة → **إعادة محاولة بدون restock** (الفلوس أهم) + تحذير «زوّد الـ Available يدويًا».
  4. فلوس اتحركت ثم خطوة وقعت → **`warning` مش `error`**، والصف في D1 `remove_item` + `extra.moneyMoved`/`restockFailed`/`uncertain`.
  5. فشل **نضيف** بعد `fulfillmentCancel` (مفيش فلوس اتحركت) → **rollback**: `refulfillRemaining` على سطور الفلفلمنت الملغي.
  6. **`PRE_REG_KV` بيتصحّح فورًا بعد التحقق** (قبل تعديل الأوردر للباقي وإعادة الفلفلمنت) — هو اللي بتعتمد عليه أداة التحصيل.
  7. **دفتر الرجوع بيتكتب لـ«اللي اتشال فعلاً»** (`removedIdsDone`) حتى لو خطوة بعده وقعت (كان بيتخطّى على `error`).
  8. **`already` = مسار إصلاح** (`repairAlreadyRemoved`): لو المنتج اتشال باسترداد معلّم بـ`(تصحيح تسجيل مسبق — Partial-Delivery)` ولسه KV شايفه → يكمّل KV + الدفتر + إعادة فلفلمنت الباقي. بيتحقق قبل الكتابة (نفس السطر والكمية ومجموع الاسترداد == قيمة KV وصفر فرق استرداد)، وأي شك = التحذير القديم بس. Idempotent.
  9. `checkEligibility`: «اتشال بالفعل» بقى بيعدّي **قبل** شرط «Fulfilled فعلاً» (S1/Ready) — وإلا الأوردر اللي الفلفلمنت اتلغى منه كان هيتحجب من الإصلاح.
- ⚠️ **لسه مفتوح:** `shopifyGQL` بيعيد محاولة الـ mutation على أخطاء الشبكة/5xx (حد 3) — `allowOverRefunding:false` بيحمي من استرداد مضاعف، لكن مش مجرَّب. · `CANCEL` بدون/مع `locationId` ما اتجرّبش على شوبيفاي حقيقية (الفحص على Worker وهمي) —
  لو اترفض، التراجع لـ`NO_RESTOCK` شغّال والتحذير بيظهر. · الأوردرات اللي اتمسّت قبل النشر محتاجة إصلاح يدوي (راجع #69516).
- `ECO_WORKERS.partialDelivery.min` **ما اترفعش** (الصفحة ما اعتمدتش على حقل جديد؛ `warnings`/`status` موجودين).

## 🔴 v1.6.0 (Worker) — تصحيح التسجيل المسبق لحظة الحذف (طلب أحمد 30-11-2026 · #67763)

- 🔴 **العطل (#67763):** أوردر اتسجّل عليه تحصيل مسبق بسعر منتجين قبل ما المندوب يرجّع (S1 لسه `Shipped`)، واتضح إن منتج منهم
  ما اتسلّمش. التسليم الجزئي شاله بالمسار القديم (تعديل أوردر + استرداد منفصل بقيمته) — وده خلّى شوبيفاي يسجّل الفرق كـ
  «فرق استرداد» (`refundDiscrepancySet`) ويقفل `canMarkAsPaid`، فأي مبلغ باقي على الأوردر (رسوم استبدال S2 مثلاً) بقى
  **مستحيل تحصيله من أي أداة**، ومبلغ التسجيل المسبق في `PRE_REG_KV` فضل القديم (كامل القطعتين).
- ✅ **الحل (مُجرَّب حيًا 30-11-2026 على ٣ أوردرات تجريبية — اتلغوا بعد التجربة):** لو المنتج المحذوف كان جزء من التسجيل
  المسبق (مطابقة بالـ SKU + الكمية ≤ المسجّلة)، بيتشال **باسترداد على نفسه** (`refundCreate` بـ`refundLineItems` على
  معاملة الـ SALE بتاعة التسجيل المسبق نفسها) بدل تعديل أوردر — خطوة واحدة بتصفّر الكمية وتصحّح الفلوس مع بعض. اتأكّد
  حيًا: صفر فرق استرداد، والمتبقي (لو فيه) بيفضل قابل للتحصيل (`canMarkAsPaid=true`)، ودورة
  `fulfillmentCancel→[الاسترداد]→fulfillmentCreate` اشتغلت نضيف من غير أي تعديل في `refulfillRemaining`.
- 🔴 **الترتيب: التحقق قبل أي حاجة تانية (Step 5A ⑩①④).** الاسترداد أول حاجة، وبعده تحقق إلزامي (المدفوع الصافي نزل
  بالظبط + صفر فرق استرداد) — لو التحقق فشل، العملية كلها بتقف (`error`) **قبل** أي تعديل أوردر أو إعادة فلفلمنت.
  `PRE_REG_KV` **مايتلمسش إلا بعد التحقق الناجح** — لو الاسترداد نجح على شوبيفاي والتحقق فشل، المفتاح يفضل بالمبلغ
  القديم عن قصد (أمان: رقم قديم معروف أحسن من رقم اتأكدناش منه)، وصف السجل بيسمّي السبب بوضوح.
- ⚠️ **تحديث KV نفسه تكميلي** — فشله `warning` مش `error` (الفلوس اتصحّحت فعلاً على شوبيفاي، ده بكوكينج بس). المفتاح
  بياخد `originalAmount` (أول مرة بس) و`correctedItems`/`correctedBy`/`correctedAt` (تراكمي) فوق الحقول القديمة.
- 🆕 **شبكة أمان في `elig.already`:** لو المنتج اتشال قبل كده لكن `PRE_REG_KV` لسه شايفه ضمن المبلغ (تحديث فشل بصمت في
  محاولة سابقة)، الرد بيرجّع `warning` بدل «تمام» في صمت.
- 🔴 **الباقي المحذوف اللي مش جزء من التسجيل المسبق** (أو مفيش تسجيل مسبق أصلًا) بيتشال بالمسار القديم بالظبط (Order Edit) —
  صفر تغيير سلوك على الحالة العادية.
- 🔴 **Binding جديد: `PRE_REG_KV`** (نفس namespace بتاع `cod-pre-register-payment-worker` و`cod-payment-center-worker` —
  `pre-register-payment-cod-KV`) — **لازم يتضاف يدويًا من داشبورد كلاودفلير قبل النشر** (اتضاف في `wrangler.toml` هنا، بس
  الـ binding الفعلي على الـ Worker المنشور بيتعمل من الداشبورد — راجع قسم «النشر»). غيابه = الأداة بتكمّل بالمسار
  القديم بلا تصحيح (صفر خطأ، `?action=diag` بيقول السبب بالاسم).
- 🔴 **عقد `PRE_REG_KV` اتوسّع** — `partial-delivery-worker` بقى كاتب تالت على المفتاح (بعد `cod-pre-register-payment-worker`
  الكاتب الأصلي، و`cod-payment-center-worker` اللي بيمسحه بعد التحصيل). التفاصيل الكاملة والسلوك المؤكَّد حيًا (الفرق بين
  Order Edit واسترداد مباشر، وتوافق الاسترداد المباشر مع `remainingQuantity`) في ملف منفصل مُعَدّ لتحديث
  `ecommoda-constants`/`shopify-graphql-helper` — راجع أحمد.
- ✅ **عقد `cod-payment-center-worker` ≥ 3.30.0:** شبكة أمان قراءة بس (`checkPartialDeliveryMismatch`) — لو التصحيح هنا
  فشل بعد ما الاسترداد نجح، أداة التحصيل بتمنع التحصيل بدل ما تقبل الرقم القديم. **صفر اعتماد من الصفحة** (`Partial-Delivery.html`
  في الهب ما اتعدّلش) — `ECO_WORKERS.partialDelivery.min` **ما اترفعش** (صفحة قديمة شغّالة عادي على Worker أقدم، نفس
  استجابات الـ API القديمة زي ما هي).
- ⚠️ **ما اتجرّبش على أوردر حقيقي فيه تسجيل مسبق** — التجربة اتعملت على أوردرات تجريبية (`test`-tagged) بتحاكي نفس
  الشكل (أوردر مدفوع بالكامل + فلفلمنت واحد لمنتجين + إلغاء + استرداد على منتج واحد + إعادة فلفلمنت المتبقي). #67763 نفسه
  **اتصحّح يدويًا من شوبيفاي مباشرة** (استرداد تصحيحي + تعديل KV يدوي) قبل ما الكود ده يتكتب، فمش هيستفيد من الإصلاح
  رجعيًا. أول استخدام حي للمسار الجديد هو الاختبار الفعلي.
- ⚠️ **مفيش فحص آلي مخصّص** (الريبو مفيهوش ملفات `.mjs` تانية غير `check-log-values.mjs`) — التحقق كله حي، مش Worker وهمي.

## 🔴 v1.5.0 (Worker) — حذف كمية معيّنة من المنتج + منع حذف آخر منتج (طلب أحمد 25-11-2026)

- `remove_items` بيقبل `quantities: { [lineItemId]: n }` **اختياري** — غيابه = الكمية كلها (متوافق مع الصفحات القديمة). `orderEditSetQuantity` بيتضبط على `الحالية − n` بدل `0`، والتحقق بعد النداء على الكمية المتوقعة.
- `n` عدد صحيح `1 ≤ n ≤ maxRemovable`: S1/Ready = الكمية الحالية · S2 = اللي اتفلفل من السطر بعد آخر Return (بحد الكمية الحالية). `lookup_order` بيرجّع `maxRemovable` لكل سطر.
- 🔴 **ممنوع حذف كل محتوى الأوردر** (`resolveRemoveQuantities`) — لازم يتبقى قطعة واحدة على الأقل، غير كده `rejected` برسالة «استخدم إلغاء الأوردر».
- الدفتر `warehouse_return_items` وصف الـ Reason وسجل `notes` بياخدوا **الكمية المحذوفة** (`unit_index` من 1 لـ n). `removedItems[].remainingQuantity` اتضاف على `extra`.
- إعادة الفلفلمنت (S2): السطر المحذوف منه جزء بس بيتفلفل تاني بالباقي (`fullyRemoved` بس بيتستبعد).
- ⚠️ ما اتجرّبش على شوبيفاي حقيقية. 🔴 **انشر الـ Worker قبل الصفحة** — `ECO_WORKERS.partialDelivery.min` في الهب بقى `1.5.0`.

## 🔴 v1.4.0 (Worker) — التسليم الجزئي على أوردر Ready/Showroom (طلب أحمد 25-11-2026)

**الفكرة:** أوردر `S1 = Ready` · `custom.zone` و`custom.courier` الاتنين ∈ {`Show_Room`, `Showroom`} (تطبيع: بلا مسافات/شرطات/underscore/حروف كبيرة) · فلفلمنت `UNFULFILLED` ← ماكينة جديدة `machine = 's1_ready'` (`pickMachine`).

- 🔴 **الشرطين مع بعض** (Zone وCourier) — غير كده رفض بالقيم الحرفية. **S1 فقط** (S2 = Ready خارج النطاق). `S1 = Ready` مع S2 Shipped/In-Return = رفض.
- 🔴 **الفلفلمنت لازم `UNFULFILLED`** (الطرد في المكتب). كل سطر `currentQuantity > 0` قابل للحذف.
- ✅ **الكتابة:** الإلغاء بيعدّي لوحده (مفيش فلفلمنت) ← Order Edit ← **إعادة الفلفلمنت بتتخطى** (الأوردر لسه Ready). `restock` زي باقي الحالات (قرار أحمد: بلا تغيير).
- 🔴 **الدفتر `warehouse_return_items` بيتكتب عادي** (`machine='S1'` · `cycle_key='partial'`): القطعة هتفضل في المكتب لحد ما مندوب المخزن ياخدها، والأوردر مش هيظهر في أي طابور استلام — الدفتر هو الأثر الوحيد. فشله `warning` زي ما هو.
- نص الـ Reason: `تسليم جزئي شو روم` / سطر لكل `(SKU ×الكمية)` / `تم الحذف من الأوردر بواسطة <الموظف>` / `ملاحظة: …`.
- اللوج: صفر `type` جديد — `extra.flow='ready_showroom'` + `extra.zone` + `extra.courier` على `remove_item`.
- ⚠️ **ما اتجرّبش على شوبيفاي حقيقية** — أول أوردر Ready/Showroom حقيقي هو الاختبار الفعلي. مفاتيح الميتافيلد `custom.zone`/`custom.courier` (أكّدها أحمد).
- 🔴 **انشر الـ Worker قبل الصفحة** — `ECO_WORKERS.partialDelivery.min` في الهب بقى `1.4.0`.

## 🔴 v1.2.0 (Worker) — التسليم الجزئي على أوردرات الاستبدال S2 (طلب أحمد 29-10-2026)

**الفكرة:** أوردر استبدال `S1 = Delivered` و`S2 ∈ {Shipped, In-Return}` والعميل رفض قطعة من قطع الاستبدال الخارجة. قبل كده الأداة كانت بترفضه (`S1 = Delivered`).

| القرار (أحمد) | التنفيذ |
|---|---|
| المتاح للحذف = قطع الاستبدال الخارجة بس | القطع `currentQuantity > 0` اللي اتفلفلت **بعد** `createdAt` بتاع آخر Return مش ملغي/مرفوض (`removableLineIds`). القطع الأصلية المتسلّمة قبل كده → رفض بسبب |
| الأداة ملهاش دعوة بالـ Return ولا بالفلوس | `fetchCycleStart` **قراءة بس** (`createdAt`) — مفيش تعديل ولا تنبيه عن الـ Return. محتاجة `read_returns` (`diag` بيفحصها). ⚠️ `exchangeLineItems` **مش** مصدر القطع (Rule 8 — على #62160 رجّع قطعة واحدة من اتنين) |
| S1 و S2 معًا Shipped/In-Return | **رفض** بسبب مكتوب بالقيم (`pickMachine`) |
| الدفتر | `machine = 'S2'` · `cycle_key = 'partial'` (نفس عقد S1، بلا علاقة بالـ Return GID) |
| نص الـ Reason | صفوف تحت بعض: تسليم جزئي / العميل لم يستلم المنتج (SKU ×الكمية) / والقطعة رجعت مع المندوب / تم استلام المنتجات المرتجعة من الأوردر بواسطة … (+ «ملاحظة:») |

- 🔴 **الإلغاء وإعادة الفلفلمنت في S2 مقصورين على الفلفلمنت اللي فيه القطعة المحذوفة** — مش «كل الفلفلمنتات» زي S1. على #62160 فيه فلفلمنتين: الأصلي (25-10) واستبدال (28-10)، ولو اتلغى الأصلي كان هيتفلفل تاني بعد التعديل. S1 ما اتغيّرش.
- ✅ **اتقاس على Shopify وهمي بالبيانات الحقيقية لـ #62160** (إلغاء F2 بس · إعادة فلفلمنت القطعة التانية بس · رفض الأصلي · رفض S1+S2 · غياب `read_returns` · غياب Return). ⚠️ **ما اتجرّبش كتابة على شوبيفاي حقيقية** — أول أوردر S2 حقيقي هو الاختبار الفعلي، وكمان لازم تتأكد بالعين إن تايم لاين شوبيفاي بيعرض سطور الـ Reason منفصلة (الكود بيبعتها بـ `\n`).
- 🔴 **قبل أول استخدام على S2:** صلاحية `read_returns` على Custom App → Release. من غيرها أوردرات S2 بترفض برسالة بتسمّيها.

## 🔴 v1.0.3 — نص «Reason» في Order Edit (طلب أحمد 14-10-2026)

`buildStaffNote()` في `index.js` بتبني نص الـ staff note اللي بيظهر في تايم لاين الأوردر على شوبيفاي:

```
تسليم جزئي — العميل لم يستلم المنتج <SKU> ×<الكمية> ورجع مع المندوب
وقام باستلام المنتجات المرتجعة والحذف من الأوردر بواسطة <الموظف>
```

- أكتر من منتج: `...المنتجات التالية ورجعت مع المندوب:` وبعدها سطر لكل `SKU ×الكمية` (بلا ترقيم).
- **SKU فاضي ← `title`** بدله. الكمية = `currentQuantity` للسطر (اللي بيتصفّر).
- سبب الموظف الحر (لو اتكتب) سطر `ملاحظة: …` في الآخر — كان `— ${reason}` في نفس السطر.
- ⚠️ النص ده مش بيتقرا من أي أداة تانية (متأكَّد بـ`grep`)، فتغييره مالوش أثر على عقد D1.
> ⚠️ **الصيغة دي اتبدّلت في v1.2.0** (صفوف تحت بعض — الجدول فوق). الوصف تحت تاريخي.

## 🔴 v1.1.0 (Worker) — دفتر القطع الراجعة للمخزن (طلب أحمد 22-10-2026)

**الفكرة:** القطعة اللي اتشالت بالتسليم الجزئي **فعليًا رجعت مع المندوب للمكتب** —
والأوردر بيفضل `S1 = Shipped`، فمحطة استلام المرتجعات (`Package-Transfer-To-Warehouse`)
ماكانتش شايفاها خالص. دلوقتي بعد كل حذف **اتأكد** (`success`/`warning`) الأداة
بتكتب سطر `pending` **لكل وحدة** اتشالت في جدول D1 المشترك:

```
warehouse_return_items   ← المخطط في ريبو Package-Transfer-To-Warehouse: schema/warehouse_return_items.sql
source = 'partial_delivery' · cycle_key = 'partial' · machine = 'S1' · status = 'pending'
```

- 🔴 **الكاتب الوحيد لسطور `pending`** — قطع الأوردر المرتجع/الملغي **مابتتكتبش
  مسبقًا**؛ بتتحسب من شوبيفاي لحظة السكان في محطة المخزن.
- 🔴 **`INSERT OR IGNORE` على `UNIQUE (source, order_id, cycle_key, line_item_id, unit_index)`**
  — إعادة نفس الحذف مابتكرّرش سطور. وحدة لكل صف (`unit_index` من ١ للكمية).
- 🔴 **فشل الدفتر مابيلغيش الحذف** (فعل تكميلي · `worker-builder` Step 5A ⑩②) —
  النتيجة بتبقى `warning` برسالة «الحذف تم، لكن القطع ما اتسجّلتش في دفتر الرجوع
  للمخزن … بلّغ المخزن»، و`extra.ledger = { error }`. الحذف نفسه لا رجعة فيه.
- ⚠️ **قطعة مالهاش `variant.barcode`** بتتسجّل برضه (بلا باركود) وبيتقال ده سطر
  معلومة في `actions` — في المخزن بتتقفل بـ«استلام يدوي».
- ⚠️ **صفر قيمة `type` جديدة** — `extra.ledger = { units, inserted }` على صف
  `remove_item` الموجود، والرد فيه `ledger`. `check-log-values.mjs` عدّى.
- 🔴 **الجدول لازم يتعمل قبل نشر الـ Worker** — من غيره كل حذف بيرجع `warning`
  (الحذف بيتم والقطع مابتتسجّلش). `?action=diag` فيه بند «جدول دفتر القطع
  الراجعة» بيقول ده بالاسم.
- ⚠️ **التتبّع بيبدأ من يوم النشر** (قرار أحمد) — مفيش backfill لحذوفات قديمة.

## 🟡 v1.10.0 (Worker) — مواءمة `worker-builder` v4.6.1 (28-12-2026)

صفر تغيير في مسار الحذف/الاسترداد/الدفتر (`remove_items` · `lookup_order` · `§PREREG` · `§LEDGER` زي ما هم).

- `get_logs` بياخد `sortBy`/`sortDir` (اختياري) — قايمة بيضاء: `date` · `time` · `employee` · `orderName` · `type` · `machine` · `result` (الاتنين الأخيرين `json_extract` محمي بـ `json_valid`). أي قيمة بره القايمة = الافتراضي. **الافتراضي من غير باراميتر = `timestamp DESC, id DESC`** (نفس ترتيب ما قبل كده + كاسر تعادل). `get_logs_count`/`get_logs_export` ماتغيّروش.
- `get_logs`: `limit`/`offset` بحارس `Number.isFinite` + clamp (نفس الافتراضي 100/0 والحد 100) — قيمة مش رقم كانت بتوصل D1 كـ `NaN`.
- `?action=diag`: سطرين `تطبيق شوبيفاي (Custom App)` و`شوبيفاي API version` (المطلوب · الفعلي من هيدر `X-Shopify-API-Version`) من ثابت واحد `SHOPIFY_API_VERSION` بيستخدمه `shopifyGQL` كمان. `آخر throttleStatus`/`آخر actualQueryCost` بقوا سطور معلومة ℹ️ من غير `ok`، والحكم الكلي `ok` = مفيش سطر `ok:false`. نفس شكل المصفوفة.
- `check-log-values.mjs` → النسخة القانونية `v3.2` (exit 0).

## 🔴 v1.3.0 (Worker) — فلتر `results` على السجل (طلب أحمد 08-11-2026)

`get_logs` · `get_logs_count` · `get_logs_export` بقوا بياخدوا `results=success,warning,error,rejected,already` (اختياري، مفصولة بفاصلة) من `buildLogFilterSQL`:

```sql
CASE WHEN json_valid(extra) THEN json_extract(extra, '$.result') END IN (?,?)
```

- 🔴 **`json_valid` إلزامي** — `json_extract` بترمي على JSON باظ، وصف قديم واحد كان هيوقّع الاستعلام كله. صف `extra` بتاعه `NULL`/باظ مابيطلعش مع أي قيمة مختارة. اتجرّب على SQLite حقيقي.
- ⚠️ **الواجهة** (`Partial-Delivery.html` في هب `Delivery-COD-Operations-Center` v1.80.0) رافعة `ECO_WORKERS.partialDelivery.min` لـ `1.3.0`: على Worker أقدم الفلتر بيتجاهَل في صمت. **انشر الـ Worker قبل الصفحة.**
- صفر قيمة `type` جديدة · صفر تغيير في الكتابة · `extra.warnings` كان بيتكتب أصلًا (الواجهة بقت بتعرضه في عمود «تفاصيل التحذير»).

## CORS

```
ALLOWED_ORIGINS = ['https://ecommoda-dev.github.io']   ← Option B صارمة
```

نفس سبب أدوات التحصيل: الرد بيحمل اسم عميل ومنتجات أوردر، ومستهلكه واحد
معروف. مفيش wildcard.

> ✅ **ومحتاجتش تعديل مع دمج الواجهة في الهب (v1.1.0)** — القيمة أصلاً
> **domain-level** (`https://ecommoda-dev.github.io`)، والمسار مش جزء من
> الـ Origin. صفحة الريبو المستقل القديمة
> (`/Partial-Delivery/`) وصفحة الهب الجديدة
> (`/Delivery-COD-Operations-Center/partial-delivery.html`) **نفس الـ
> Origin بالظبط**.

## D1

```
tool  : partial_delivery
type  : remove_item · remove_failed · login · logout
```

`remove_item` بتتسجّل حتى لو الحالة `warning`/`already` — الفرق يبان في
`extra.result`. `remove_failed` بس لو `③` (الإلغاء أو التعديل نفسه) رمى
استثناء. استعلام خط الأساس لازم يفلتر على `extra.result` مش على `type` لوحده
(`ecommoda-constants` §12).

## النشر — قائمة التحقق (`ecommoda-tool-migration-playbook` §9 و§11)

```
[ ] الريبو دُفع على main
[ ] Worker متعمل ومربوط من أول لحظة (Project name = partial-delivery-worker)
[ ] Build watch paths = index.js + wrangler.toml (chip لكل واحد)
[ ] WORKER_SECRET ← قيمة مجموعة delivery_cod_ops (بعد v1.1.0 — مش سر مستقل)
    → Promote
[ ] CLIENT_ID / CLIENT_SECRET (Shopify Custom App) → Promote
[ ] tool/type مسجّلين في ecommoda-constants §7 (حاجز — راجع القسم فوق)
[ ] صلاحيات التطبيق فيها write_order_edits + read_order_edits (Order Edit — مش
    write_orders، اتأكّد بالاستقصاء الحي 20-09-2026) + صلاحية fulfillment
    orders مناسبة (Fulfillment Cancel/Create)
```

> ⛔ **بندان اتشالوا من القايمة مع v1.1.0 — ومش سهو:**
> `GitHub Pages مفعّل` و`بطاقة على الشاشة الرئيسية لهب Delivery-COD-Operations-Center
> بترجع للرابط ده`. الاتنين كانوا خاصين بالواجهة المستقلة اللي اتشالت —
> الصفحة دلوقتي جوّه ريبو الهب نفسه (`partial-delivery.html`)، وGitHub
> Pages بتاعة **ريبو الهب** هي اللي بتنشرها، مش الريبو ده.
> 🔴 **وبند `WORKER_SECRET` اتغيّر معناه مش بس نصّه** — كان «فريد للأداة
> دي، مش عضو في أي مجموعة سر»، وبقى لازم يتدوّر **لقيمة مجموعة
> `delivery_cod_ops`** المشتركة مع باقي أدوات الهب. قبل التدوير،
> `partial-delivery.html` هيرجّع `401` على كل نداء (نفس الفخ اللي حصل مع
> order-status/cod-payment وقت دمجهم في v1.5.0).

## بصمة المهارات

| المهارة | الإصدار وقت آخر تعديل |
|---|---|
| ecommoda-worker-builder | **v4.6.1** |
| ecommoda-html-builder | **v10.7.0** — الواجهة في ريبو `Delivery-COD-Operations-Center` (28-12-2026 · الهب v2.39.0 · «سجل العمليات» على `EcoTable` v1.0.0 وترتيبه من `LOG_SORT_COLUMNS` هنا) |
| ecommoda-constants | **v6.5.0** (§1 API Version فقط — باقي البنود ماتراجعتش) |
| ecommoda-order-lifecycle | **v1.8.0** |
| shopify-graphql-helper | **v3.4.0** (§1B-ب/ج/د/هـ ترقية 2026-10 فقط — باقي البنود ماتراجعتش) |
| ecommoda-tool-migration-playbook | §9 (أداة جديدة من الصفر) |

آخر مطابقة: 28-12-2026 · `index.js` v1.10.0 — worker-builder كامل لحد v4.6.1؛ باقي المهارات على بنود ترقية Admin API `2026-10` بس (الريبو مافيهوش HTML).

## مسائل مفتوحة

- 🔴 **(v1.6.0) `PRE_REG_KV` binding جديد مطلوب يدويًا قبل النشر** — نفس
  namespace بتاع `cod-pre-register-payment-worker` (`pre-register-payment-cod-KV`
  · `aaeff3d84e2c4e87bc7cce6bfd83ce6b`)، موجود في `wrangler.toml` هنا بس
  الـ binding الفعلي على الداشبورد محتاج يتعمل يدويًا (نفس نمط `Bindings` في
  قسم «النشر»). غيابه = الأداة بتكمّل بالمسار القديم بلا تصحيح (صفر خطأ).
- 🔴 **(v1.6.0) تسجيل `ecommoda-constants`/`shopify-graphql-helper`** —
  ملف مُعَدّ منفصل فيه عقد `PRE_REG_KV` الموسّع والسلوك المؤكَّد حيًا (الفرق
  بين Order Edit واسترداد مباشر). راجع أحمد.
- 🔴 **(v1.1.0) إنشاء جدول `warehouse_return_items` في D1 Console قبل النشر** —
  المخطط في `Package-Transfer-To-Warehouse/schema/warehouse_return_items.sql`.

### ✅ اتقفلت في v1.0.1 (بلاغ #55619 · 20-09-2026)

- ~~`editRemoveLineItems` بترمي `calculatedOrder_lookup: Field 'calculatedOrder'
  doesn't exist on type 'QueryRoot'` — الحذف بيفشل دايمًا بعد ما
  `fulfillmentCancel` تنجح~~ — بقت بتستخدم `node(id:)` + المطابقة بالرقم
  العددي (القسم فوق).
- 🔴 **مراجعة يدوية مطلوبة على أي أوردر لمسته الأداة قبل v1.0.1** — تحديدًا
  `#55619`: فضل `UNFULFILLED` من غير إعادة فلفلمنت. راجع القسم فوق قبل أي
  استخدام حي للأداة.
- 🟡 **مرشّح لتحديث `shopify-graphql-helper`** — المهارة (v2.3.0 وقت الكتابة)
  صفر ذكر لـ Order Editing API. التفاصيل المؤكَّدة حيًا (لا يوجد
  `calculatedOrder(id:)` على `QueryRoot` · `CalculatedLineItem` مالوش
  `lineItem{id}` · تطابق الرقم العددي بين `LineItem`/`CalculatedLineItem`)
  اتبعتت لأحمد في نفس الجلسة عشان تتضاف كبند رسمي.

### ✅ اتقفلت في v1.1.0 (دمج الواجهة في الهب · طلب أحمد 20-09-2026)

- ~~الأداة مستقلة بريبو ووركر وواجهة، وبطاقتها في هب
  `Delivery-COD-Operations-Center` رابط خارجي~~ — الواجهة اتشالت خالص من
  الريبو ده، وبقت صفحة (`partial-delivery.html`) جوّه ريبو الهب. راجع
  القسم فوق.
- ~~«إضافة بطاقة الأداة على الشاشة الرئيسية لهب
  Delivery-COD-Operations-Center — بطاقة رابط خارجي بس»~~ — اتعملت
  بشكل مختلف عن اللي كان متوقّع: بطاقة بتفتح صفحة **مدموجة** جوّه الهب،
  مش رابط خارجي. التعديل في ريبو الهب مش هنا.

### 🔴 حاجز تشغيل جديد من v1.1.0 — تدوير `WORKER_SECRET`

- 🔴 **`WORKER_SECRET` لازم يتدوّر لقيمة مجموعة `delivery_cod_ops`** من
  داشبورد كلاودفلير — كان سر مستقل تمامًا (فريد للأداة دي)، وبقى لازم
  يبقى نفس قيمة باقي أدوات الهب. قبل الخطوة دي `partial-delivery.html`
  هيرجّع `401` على كل نداء. راجع قسم «النشر» فوق.

### لسه مفتوحة

- 🔴 **تسجيل `tool=partial_delivery` في `ecommoda-constants` §7** — حاجز
  النشر الوحيد المستقل عن الدمج. راجع القسم فوق.
- 🔴 **إنشاء الـ Worker + الأسرار + Build watch paths** — خطوات يدوية في
  داشبورد كلاودفلير (`ecommoda-tool-migration-playbook` §9)، ولسه ما
  اتعملتش. ⛔ **وبند GitHub Pages اتشال من هنا** — راجع قسم «النشر» فوق.
- 🟡 **صلاحية `write_order_edits` + `read_order_edits`** (مش `write_orders` —
  القيمة القديمة كانت غلط، اتصلّحت في `?action=diag` v1.0.1 بعد استقصاء حي
  أثبت إن `write_orders` مش من صلاحيات `orderEditBegin`/`SetQuantity`/`Commit`
  المقبولة أصلاً) لازم تتأكد فعليًا بعد أول نشر. `fulfillmentCancel`/`Create`
  محتاجين صلاحية fulfillment orders منفصلة (على الأغلب
  `write_merchant_managed_fulfillment_orders`) — الاسم بالظبط بيتوقف على
  إعداد التطبيق ومش متأكَّد هنا، فالفحص في `diag` بيقتصر على `order_edits`.

</div>

آخر تحديث: 20-09-2026 — v1.1.0 (**الريبو ده بقى Worker بس · طلب أحمد**:
🔴 **`index.html` اتشال خالص** — الواجهة بقت صفحة (`partial-delivery.html`)
جوّه ريبو `Delivery-COD-Operations-Center`، بدخول وسر وشِل المركز بدل شاشة
دخول وسر مستقلين. ⛔ **وعكس order-status.html/cod-payment.html في نفس
الهب، مفيش نسخة قديمة تفضل شغّالة** — الريبو ده بقى بلا واجهة خالص، فمفيش
مولّد (`port-standalone.py`) ومفيش خطر افتراق نسختين. `WORKER_VERSION` في
`index.js` ما اتغيّرش (لسه `1.0.1`) — اللي اتغيّر هو شكل الريبو بس. 🔴
**وحاجز تشغيل جديد:** `WORKER_SECRET` لازم يتدوّر لقيمة مجموعة
`delivery_cod_ops` بدل ما يفضل سر مستقل)

v1.0.1 (إصلاح `calculatedOrder_lookup` — بلاغ #55619:
`calculatedOrder(id:)` مش موجودة على `QueryRoot`، والمطابقة بقت بـ`node(id:)`
+ الرقم العددي للـ ID، نفس نمط `Order-Item-Remover`. ⚠️ أوردرات اتمسّت
بمحاولات فاشلة قبل النشرة دي محتاجة مراجعة يدوية)

آخر تحديث: 22-10-2026 — Worker v1.1.0 (دفتر القطع الراجعة للمخزن: سطر `pending`
لكل قطعة اتشالت في `warehouse_return_items` · فشله `warning` مش `error`)

آخر تحديث: 29-10-2026 — Worker v1.2.0 (التسليم الجزئي على أوردرات الاستبدال S2 · نص الـ Reason في صفوف). ما اتجرّبش على شوبيفاي حقيقية.

آخر تحديث: 08-11-2026 — Worker v1.3.0 (فلتر `results` على `get_logs*` — الشرح فوق). السابق: 31-10-2026 — Worker v1.2.1 (توحيد الألفاظ: نص السجل `notes` بقى «حذف …» بدل «شيل …» — تغيير نص بس، صفر تغيير في العقد ولا `extra`؛ `min` في الهب فضل `1.2.0`).

آخر تحديث: 25-11-2026 — Worker v1.4.0 (التسليم الجزئي على أوردر Ready/Showroom · S1 فقط · الدفتر بيتكتب · بلا إعادة فلفلمنت). ما اتجرّبش على شوبيفاي حقيقية.

آخر تحديث: 25-11-2026 — Worker v1.5.0 (حذف كمية معيّنة + منع حذف آخر منتج). ما اتجرّبش على شوبيفاي حقيقية.

آخر تحديث: 30-11-2026 — Worker v1.6.0 (تصحيح التسجيل المسبق لحظة الحذف — استرداد على المنتج بدل تعديل أوردر، #67763). محتاج `PRE_REG_KV` binding يدوي + تسجيل `ecommoda-constants`/`shopify-graphql-helper` (ملف منفصل مُعَدّ). ما اتجرّبش على أوردر حقيقي عليه تسجيل مسبق.

آخر تحديث: 27-12-2026 — Worker v1.9.0 (Shopify Admin API `2026-01` → `2026-10`). قبلها في نفس اليوم: Worker v1.8.0 (`@idempotent(key:)` على `refundCreate` + معالجة «Order is temporarily unavailable» وMISMATCH — تحضير Admin API 2026-10). ما اتجرّبش على شوبيفاي حقيقية.

آخر تحديث: 28-12-2026 — Worker v1.10.0 (مواءمة worker-builder v4.6.1: سطرين شوبيفاي في diag + الرصيد/التكلفة سطور معلومة · get_logs بحارس parseInt و`sortBy`/`sortDir` · التشيك v3.2 — صفر تغيير في مسار الحذف/الاسترداد).

آخر تحديث: 09-12-2026 — Worker v1.7.0 (إصلاح فشل الاسترداد التصحيحي: `CANCEL` بدل `LEGACY_RESTOCK` · الحكم من حالة الأوردر · rollback · دفتر · مسار إصلاح لـ`already` — #69516). ما اتجرّبش على شوبيفاي حقيقية.
