// 發布前紅燈檢查。有「錯誤」就 exit 1（不給發布）；「提醒」只列出不擋。
// 用法：node scripts/validate.mjs [data/prices.json]
import { readFileSync, existsSync } from 'node:fs';

const file = process.argv[2] || 'data/prices.json';
const db = JSON.parse(readFileSync(file, 'utf8'));
const errors = [];
const warns = [];
const reviews = []; // 待確認組合的問題（不擋發布，但要你決定）
const yen = (n) => n.toLocaleString('en-US');

const byId = new Map();
for (const p of db.products) byId.set(p.id, { ...p, kind: 'product' });
for (const s of db.samples) byId.set(s.id, { ...s, kind: 'sample' });
const label = (id) => byId.get(id)?.short || byId.get(id)?.name || id;

// 1. 商品
const seen = new Set();
for (const p of db.products) {
  const who = `${p.short}`;
  if (seen.has(p.id)) errors.push(`商品代號重複：${p.id}`);
  seen.add(p.id);
  if (p.status !== 'on') continue;
  const t = p.tiers;
  for (const q of ['1', '3', '5']) {
    if (!Number.isInteger(t[q]) || t[q] <= 0) errors.push(`${who}：缺少 ${q} 盒價`);
  }
  if (errors.length && [1, 3, 5].some((q) => !(t[q] > 0))) continue;
  if (t['1'] >= p.official) warns.push(`${who}：1盒團購價 ${yen(t['1'])} 不低於官方價 ${yen(p.official)}`);
  const per = (q) => t[q] / Number(q);
  if (per('3') > per('1')) errors.push(`${who}：3盒單盒價 ${yen(per('3'))} 比1盒單盒價 ${yen(per('1'))} 還貴`);
  if (per('5') > per('3')) errors.push(`${who}：5盒單盒價 ${yen(per('5'))} 比3盒單盒價 ${yen(per('3'))} 還貴`);
  if (p.role === 'main' && p.floor && per('5') < p.floor) {
    errors.push(`${who}：5盒單盒價 ${yen(per('5'))} 低於地板價 ${yen(p.floor)}`);
  }
  if (p.note?.includes('待確認')) warns.push(`${who}：${p.note}`);
}

// 2. 團主方案的主推品必須存在
const campaigns = new Map();
for (const c of db.campaigns) {
  campaigns.set(c.id, c);
  for (const id of c.main) {
    const p = byId.get(id);
    if (!p || p.kind !== 'product') errors.push(`團主方案「${c.name}」的主推品 ${id} 不存在`);
  }
}

// 3. 組合包
for (const c of db.combos) {
  const title = c.name || c.items.map((i) => `${label(i.id)}${i.qty > 1 ? '×' + i.qty : ''}`).join('＋');
  const bucket = c.status === 'on' ? errors : reviews;
  const add = (msg) => bucket.push(`組合「${title}」（${yen(c.price)}）：${msg}`);

  let sumTrial = 0; // 各品團購1盒價相加（不比單買貴）
  let official = 0;
  let missing = false;
  let hasSample = false;
  let hasOff = false;
  for (const it of c.items) {
    const p = byId.get(it.id);
    if (!p) { add(`找不到品項 ${it.id}`); missing = true; continue; }
    if (p.kind === 'sample') { hasSample = true; official += p.official * it.qty; continue; }
    if (p.status !== 'on') hasOff = true;
    sumTrial += p.tiers['1'] * it.qty;
    official += p.official * it.qty;
  }
  if (missing) continue;
  if (hasSample) add('含體驗包（2027 不販售體驗包）');
  if (hasOff) add('含已下架品項');
  if (!hasSample) {
    if (c.price > sumTrial) add(`比單買還貴：組合價 ${yen(c.price)} > 各品1盒價相加 ${yen(sumTrial)}（貴 ${yen(c.price - sumTrial)}）`);
    // 組合規則：依團主方案的主推清單
    const camp = campaigns.get(c.campaign);
    if (!camp) add(`團主方案 ${c.campaign} 不存在`);
    else {
      const items = c.items.filter((i) => byId.get(i.id)?.kind === 'product');
      const mainQty = items.filter((i) => camp.main.includes(i.id)).reduce((a, i) => a + i.qty, 0);
      const trialQty = items.filter((i) => !camp.main.includes(i.id)).reduce((a, i) => a + i.qty, 0);
      // 組合搭配規則屬於「人工判斷」，只提醒（黃燈），不擋發布
      const soft = (msg) => (c.status === 'on' ? warns : reviews).push(`組合「${title}」（${yen(c.price)}）：${msg}`);
      if (mainQty === 0) soft(`沒有「${camp.name}」的主推品（試用＋試用，特殊團主請改指定團主方案）`);
      else if (trialQty >= 2) soft(`含 ${trialQty} 支試用品，請確認是否合理`);
    }
  }
  c._official = official;
}

// 4. 贈品門檻要遞增
const th = db.gifts.map((g) => g.threshold);
for (let i = 1; i < th.length; i++) if (th[i] <= th[i - 1]) errors.push(`贈品門檻必須遞增：${th[i - 1]} → ${th[i]}`);

// 5. 圖片（目前為提醒；圖片匯入完成後改為錯誤）
for (const p of db.products) {
  if (p.status === 'on' && !existsSync(`images/products/${p.id}.png`)) warns.push(`${p.short}：還沒有去背圖 images/products/${p.id}.png`);
}

const on = db.combos.filter((c) => c.status === 'on').length;
console.log(`檢查檔案：${file}`);
console.log(`商品 ${db.products.length}　體驗包 ${db.samples.length}　組合 ${db.combos.length}（上架 ${on}、待確認 ${db.combos.length - on}）\n`);
if (errors.length) { console.log(`🔴 錯誤 ${errors.length} 項（不給發布）`); errors.forEach((e) => console.log('  ✗ ' + e)); console.log(); }
if (reviews.length) { console.log(`🟡 待確認組合的問題 ${reviews.length} 項（不擋發布，但上架前要處理）`); reviews.forEach((e) => console.log('  ? ' + e)); console.log(); }
if (warns.length) { console.log(`⚪ 提醒 ${warns.length} 項`); warns.forEach((e) => console.log('  · ' + e)); console.log(); }
if (!errors.length) console.log('✅ 沒有錯誤，可以發布');
process.exit(errors.length ? 1 : 0);
