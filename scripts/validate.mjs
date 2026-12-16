// 發布前紅燈檢查。有「錯誤」就 exit 1（不給發布）；「提醒」只列出不擋。
// 用法：node scripts/validate.mjs [data/prices.json]
import { readFileSync, existsSync } from 'node:fs';

const file = process.argv[2] || 'data/prices.json';
const db = JSON.parse(readFileSync(file, 'utf8'));
const errors = [];
const warns = [];
const specials = []; // 特殊情況才使用的組合（A+B+C 以上），價格留存、不公開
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
  const bucket = c.status === 'on' ? errors : c.status === 'special' ? specials : reviews;
  const add = (msg) => bucket.push(`組合「${title}」（${yen(c.price)}）：${msg}`);

  if (c.status === 'on' && !(new Set(c.items.map((i) => i.id)).size === 2 && c.items.every((i) => i.qty === 1))) add('2027 只賣 A+B（2 個不同品項各 1 件）；3 件以上或同品多件請標為「special」（特殊情況才使用）');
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
    // 提醒：和 2026 年同組合價落差太大（超過 10%）
    if (c.price2026 && Math.abs(c.price - c.price2026) / c.price2026 > 0.1) (c.status === 'on' ? warns : c.status === 'special' ? specials : reviews).push(`組合「${title}」（${yen(c.price)}）：和 2026 年同組合價 ${yen(c.price2026)} 差 ${(((c.price - c.price2026) / c.price2026) * 100).toFixed(1)}%，請確認是否刻意`);
    // 提醒：組合每盒平均比成員的「3盒價每盒平均」還便宜 → 可能吸走 3/5 盒的買家（不擋，只提醒主管注意）
    const boxes = c.items.reduce((a, i) => a + i.qty, 0);
    const avg3 = c.items.reduce((a, i) => a + (byId.get(i.id).tiers['3'] / 3) * i.qty, 0);
    if (boxes > 0 && c.price < avg3) (c.status === 'on' ? warns : c.status === 'special' ? specials : reviews).push(`組合「${title}」（${yen(c.price)}）：每盒平均 ${yen(Math.round(c.price / boxes))}，比成員的3盒價每盒平均 ${yen(Math.round(avg3 / boxes))} 還便宜（比單買省 ${(100 - (c.price / sumTrial) * 100).toFixed(1)}%），可能吸走買3盒、5盒的客人，請確認折扣是否刻意`);
    // 「至少 1 個是該團主的主推品」的規則因團主而異，由價目表第二頁的勾選功能呈現，這裡只檢查價格
    const nonMain = c.items.filter((i) => byId.get(i.id)?.kind === 'product' && !campaigns.get('default').main.includes(i.id)).reduce((a, i) => a + i.qty, 0);
    if (c.items.length >= 3 && nonMain >= 2) (c.status === 'on' ? warns : c.status === 'special' ? specials : reviews).push(`組合「${title}」（${yen(c.price)}）：含 ${nonMain} 支非標準主推品，請確認是否合理`);
  }
  c._official = official;
}

// 3b. 官網組合價比團購組合價便宜（或一樣）→ 提醒
for (const s of db.siteCombos?.list || []) {
  const ids = [...s.ids].sort().join('|');
  const c = db.combos.find((x) => x.status === 'on' && x.items.length === 2 && x.items.every((i) => i.qty === 1) && x.items.map((i) => i.id).sort().join('|') === ids);
  if (c && s.price <= c.price) warns.push(`組合「${s.ids.map(label).join('＋')}」：官網「${s.name}」${yen(s.price)} ≤ 團購組合價 ${yen(c.price)}，官網比團購便宜（${db.siteCombos.checked} 查）`);
}

// 4. 贈品門檻要遞增
const th = db.gifts.map((g) => g.threshold);
for (let i = 1; i < th.length; i++) if (th[i] <= th[i - 1]) errors.push(`贈品門檻必須遞增：${th[i - 1]} → ${th[i]}`);

// 5. 圖片（目前為提醒；圖片匯入完成後改為錯誤）
for (const p of db.products) {
  if (p.status === 'on' && !existsSync(`images/products/${p.id}.png`)) warns.push(`${p.short}：還沒有去背圖 images/products/${p.id}.png`);
}

// 開團方案產生器的效期資料：太久沒更新或有空白，提醒（不擋發布）
if (existsSync('data/proposal-defaults.json')) {
  const pd = JSON.parse(readFileSync('data/proposal-defaults.json', 'utf8'));
  const days = Math.floor((Date.now() - new Date(pd.expiryUpdated).getTime()) / 86400000);
  if (!(days <= 30)) warns.push(`開團方案產生器的效期資料更新日是 ${pd.expiryUpdated}（${days} 天前），請確認最新效期後更新 data/proposal-defaults.json`);
  const miss = db.products.filter((p) => p.status === 'on' && !pd.expiry[p.id]).map((p) => p.short);
  if (miss.length) warns.push(`開團方案產生器：這些品項還沒有效期資料（同事要自己填）：${miss.join('、')}`);
}
const on = db.combos.filter((c) => c.status === 'on').length;
console.log(`檢查檔案：${file}`);
console.log(`商品 ${db.products.length}　體驗包 ${db.samples.length}　組合 ${db.combos.length}（上架 ${on}、特殊情況 ${db.combos.filter((c) => c.status === 'special').length}、待確認 ${db.combos.filter((c) => c.status === 'review').length}）\n`);
if (errors.length) { console.log(`🔴 錯誤 ${errors.length} 項（不給發布）`); errors.forEach((e) => console.log('  ✗ ' + e)); console.log(); }
if (reviews.length) { console.log(`🟡 待確認組合的問題 ${reviews.length} 項（不擋發布，但上架前要處理）`); reviews.forEach((e) => console.log('  ? ' + e)); console.log(); }
if (specials.length) { console.log(`⚪ 特殊情況組合 ${specials.length} 項說明（不公開、不擋發布）`); specials.forEach((e) => console.log('  - ' + e)); console.log(); }
if (warns.length) { console.log(`⚪ 提醒 ${warns.length} 項`); warns.forEach((e) => console.log('  · ' + e)); console.log(); }
if (!errors.length) console.log('✅ 沒有錯誤，可以發布');
process.exit(errors.length ? 1 : 0);
