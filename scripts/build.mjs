// 由 data/prices.json 產生：dist/index.html（價目表網頁）、dist/data.json（給賣場檢查工具）、dist/images/
// 用法：node scripts/build.mjs [--preview-all]   （--preview-all：連「待確認」的組合也畫出來，只供預覽，不可上線）
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';

const previewAll = process.argv.includes('--preview-all');
const db = JSON.parse(readFileSync('data/prices.json', 'utf8'));
const OUT = previewAll ? 'dist-preview' : 'dist';
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/images`, { recursive: true });
if (existsSync('images/products')) cpSync('images/products', `${OUT}/images/products`, { recursive: true });


const byId = new Map();
for (const p of db.products) byId.set(p.id, { ...p, kind: 'product' });
for (const s of db.samples) byId.set(s.id, { ...s, kind: 'sample' });

const now = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });

// ── 價目表網頁：沿用 2026 版的版型（template/page.html），只把資料換成 2027 ──
const imgUrl = (id, prefix) => {
  const f = `images/products/${id}.png`;
  if (!existsSync(f)) return '';
  const v = createHash('md5').update(readFileSync(f)).digest('hex').slice(0, 8);
  return `${prefix}${f}?v=${v}`;
};
const unitOf = (spec) => { const m = String(spec).match(/^(\d+)\s*([^\/]+)/); return m ? { unit: Number(m[1]), unitLabel: m[2] } : { unit: 1, unitLabel: '' }; };
const fullName = (id) => byId.get(id).name;
const tiersOf = (p) => ['1', '3', '5'].map((q) => ({ qty: Number(q), price: p.tiers[q], note: '', giftCount: 0, giftValue: 0 }));

if (existsSync('images')) {}
const bannerFile = ['jpg', 'jpeg', 'png', 'webp'].map((e) => `images/banner.${e}`).find((f) => existsSync(f));
if (bannerFile) cpSync(bannerFile, `${OUT}/${bannerFile}`);

// 規劃頁：A+B 組合定價進度、舊 C+D 組合、比3盒均價便宜的組合（每次建置自動重算）
const mainIds = db.campaigns.find((c) => c.id === 'default').main;
const liveProds = db.products.filter((p) => p.status === 'on');
const pair2 = new Map();
for (const c of db.combos) { const ids = [...new Set(c.items.map((i) => i.id))]; if (ids.length === 2 && c.items.every((i) => i.qty === 1)) pair2.set([...ids].sort().join('|'), c); }
const planPairs = [];
mainIds.forEach((m, mi) => liveProds.forEach((o) => {
  if (o.id === m || (mainIds.includes(o.id) && mainIds.indexOf(o.id) < mi)) return;
  const c = pair2.get([m, o.id].sort().join('|'));
  planPairs.push({ a: byId.get(m).short, b: o.short, st: c ? c.status : 'none', price: c ? c.price : 0, price2026: c ? (c.price2026 || 0) : 0 });
}));

// 官網「熱銷組合專區」組合價對照
const siteList = (db.siteCombos?.list || []);
const siteKey = (ids) => [...ids].sort().join('|');
const siteMap = new Map(siteList.map((s) => [siteKey(s.ids), s]));
const planSite = siteList.map((s) => {
  const c = pair2.get(siteKey(s.ids));
  const names = s.ids.map((id) => byId.get(id).short).join('＋');
  return { t: names, siteName: s.name, site: s.price, orig: s.orig, mine: c && c.status === 'on' ? c.price : 0 };
});

// 滿額贈位階表：名稱與價值一律從商品／體驗包資料帶入（不另打數字）
const glv = db.giftLevels || { levels: [], others: [] };
const planGiftLv = { hist: db.giftHistory || [], levels: glv.levels.map((lv) => ({ threshold: lv.threshold, label: lv.label, hint: lv.hint, items: lv.refs.map((r) => {
  if (r.startsWith('p:')) { const p = byId.get(r.slice(2)); if (!p) throw new Error('滿額贈位階表找不到商品 ' + r); return { name: p.name, spec: '正裝 ' + p.spec, value: p.official }; }
  const s = db.samples.find((x) => x.id === r); if (!s) throw new Error('滿額贈位階表找不到體驗包 ' + r);
  return { name: byId.get(s.of)?.name || s.name, spec: (s.spec.startsWith('40') ? '補充包 ' : '') + s.spec, value: s.official };
}) })), others: glv.others };
const planCD = db.combos.filter((c) => c.status === 'on' && !c.items.some((i) => mainIds.includes(i.id))).filter((c) => c.items.every((i) => byId.get(i.id)?.tiers && i.qty === 1) && c.items.length === 2).map((c) => {
  const a3 = c.items.reduce((s, i) => s + byId.get(i.id).tiers['3'] / 3, 0);
  const f = Math.ceil(a3 / 10 - 1e-9) * 10;
  return { t: c.items.map((i) => byId.get(i.id).short).join('＋'), price: c.price, formula: f, avg3: Math.round(a3), st: c.price < a3 ? 'low' : c.price <= f ? 'ok' : 'high' };
});
const planCheap = db.combos.filter((c) => ['on', 'review'].includes(c.status) && c.items.every((i) => byId.get(i.id)?.tiers && byId.get(i.id).status === 'on' && i.qty === 1) && new Set(c.items.map((i) => i.id)).size === 2).map((c) => {
  const avg3 = c.items.reduce((a, i) => a + byId.get(i.id).tiers['3'] / 3, 0);
  return { t: c.items.map((i) => byId.get(i.id).short).join('＋'), price: c.price, avg3: Math.round(avg3), st: c.status };
}).filter((x) => x.price < x.avg3);
const campaignOf = (c) => c.campaigns || (c.campaign ? [c.campaign] : []);
for (const camp of db.campaigns.filter((c) => c.id === 'default')) {
  const prefix = camp.slug ? '../' : '';
  const shownCombos = db.combos.filter((c) => previewAll || c.status === 'on');
  const pageProducts = [...db.products].filter((p) => p.status === 'on').sort((a, b) => { const ia = camp.main.indexOf(a.id), ib = camp.main.indexOf(b.id); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); }).map((p) => ({
    unitLabel: unitOf(p.spec).unitLabel, bgColor: '', img: imgUrl(p.id, prefix), remark: p.pageRemark || '', isOffShelf: false, onOfficial: false,
    name: p.name, spec: p.spec, unit: unitOf(p.spec).unit, official: p.official,
    launch: p.launch || '',
    tag: camp.main.includes(p.id) ? '主推' : '',
    // 主推品顯示 1/3/5 盒；其他品項只顯示單盒價（熱銷商品單入體驗專區）
    tiers: camp.main.includes(p.id) ? tiersOf(p) : tiersOf(p).map((t) => ({ ...t, label: t.qty === 1 ? '單盒體驗價' : '團主主推才有' })),
  }));
  const pageCombos = shownCombos.map((c) => ({
    remark: [c.status === 'on' ? '' : c.status === 'special' ? '⚠ 特殊情況才使用（預覽用，不公開）' : '⚠ 待確認（預覽用，尚未正式公開）', c.remark && c.status !== 'on' ? c.remark : '', c.price2026 && c.price2026 !== c.price ? `2026：$${c.price2026.toLocaleString()}（2027${c.price < c.price2026 ? '便宜' : '貴'} $${Math.abs(c.price2026 - c.price).toLocaleString()}）${c.gift2026 ? `；2026 年組合有加贈 ${c.gift2026}，2027 不送` : ''}` : ''].filter(Boolean).join('\n'),
    site: (() => { const ids = [...new Set(c.items.map((i) => i.id))]; const s = ids.length === 2 && c.items.every((i) => i.qty === 1) ? siteMap.get(siteKey(ids)) : null; return s ? s.price : 0; })(), siteName: (() => { const ids = [...new Set(c.items.map((i) => i.id))]; const s = ids.length === 2 ? siteMap.get(siteKey(ids)) : null; return s ? s.name : ''; })(),
    hold: c.hold || '',
    p26: c.price2026 && c.price2026 !== c.price ? c.price2026 : 0, g26: c.gift2026 || '', comboGift: '', comboGiftValue: 0, img: '', isOffShelf: false, onOfficial: false,
    name: c.name || c.items.map((i) => `${byId.get(i.id).short}${i.qty > 1 ? '×' + i.qty : ''}`).join('+'),
    items: c.items.map((i) => ({ productName: fullName(i.id), productSpec: byId.get(i.id).spec, qty: i.qty })),
    price: c.price,
  }));
  const pageSamples = db.samples.filter((s) => s.status === 'on').map((s) => ({ name: byId.get(s.of)?.name || s.name, spec: s.spec, days: s.days || '', bonus: s.bonus || '', official: s.official }));
  const dataJs = `const products=${JSON.stringify(pageProducts)};const combos=${JSON.stringify(pageCombos)};const frozen=[];const oats={"flavors":[],"packages":[]};const gifts=${JSON.stringify(db.gifts)};const giftsNote=${JSON.stringify(db.giftsNote || '')};const giftsLimitNote=${JSON.stringify(db.giftsLimitNote || '')};const notices=${JSON.stringify(db.notices || [])};const plan=${JSON.stringify(db.plan || {})};const planPairs=${JSON.stringify(planPairs)};const planCD=${JSON.stringify(planCD)};const planCheap=${JSON.stringify(planCheap)};const planSite=${JSON.stringify(planSite)};const planGiftLv=${JSON.stringify(planGiftLv)};const siteChecked=${JSON.stringify(db.siteCombos?.checked || '')};const samples=${JSON.stringify(pageSamples)};`;
  const updated = now + ' 更新';
  const draft = previewAll ? '<div class="draft-banner">⚠ 預覽模式：「組合包」包含尚未確認的 2026 匯入組合，僅供看排版，不是正式價目。</div>' : '';
  let bannerUrl = '';
  if (bannerFile) {
    const v = createHash('md5').update(readFileSync(bannerFile)).digest('hex').slice(0, 8);
    bannerUrl = `${prefix}${bannerFile}?v=${v}`;
  }
  let html = readFileSync('template/page.html', 'utf8')
    .replace('/*__DATA__*/', () => dataJs)
    .replaceAll('__UPDATED__', updated)
    .replace('__DRAFT__', draft);
  if (bannerUrl) html = html.replaceAll('https://lh3.googleusercontent.com/d/1uRVzESrmK_zFo5Y7QRYGCmn3oYIQiB5b', bannerUrl);
  else html = html.replace('<div class="banner-area"><img src="https://lh3.googleusercontent.com/d/1uRVzESrmK_zFo5Y7QRYGCmn3oYIQiB5b"></div>', '');
  mkdirSync(`${OUT}/${camp.slug}`, { recursive: true });
    writeFileSync(`${OUT}/${camp.slug ? camp.slug + '/' : ''}index.html`, html);
}


// 給賣場檢查工具的資料：沿用 2026 的欄位格式（products / combos），擴充工具的比對邏輯不用重寫
const compatProducts = [
  ...db.products.filter((p) => p.status === 'on').map((p) => ({
    name: p.name, spec: p.spec, ...unitOf(p.spec), official: p.official, isOffShelf: false,
    tiers: ['1', '3', '5'].map((q) => ({ qty: Number(q), price: p.tiers[q], note: '', giftCount: 0, giftValue: 0 })),
  })),
  // 體驗包：2027 不販售，只保留官方價供賣場核對參考
  ...db.samples.filter((s) => s.status === 'on').map((s) => ({
    name: byId.get(s.of).name, spec: s.spec, ...unitOf(s.spec), official: s.official, isOffShelf: false,
    tiers: [{ qty: 1, price: 0, note: '', giftCount: 0, giftValue: 0 }],
  })),
];
const compatCombos = db.combos.filter((c) => c.status === 'on').map((c) => ({
  name: c.name || c.items.map((i) => `${byId.get(i.id).short}${i.qty > 1 ? '×' + i.qty : ''}`).join('+'),
  price: c.price, comboGift: '', comboGiftValue: 0, isOffShelf: false,
  items: c.items.map((i) => ({ productName: fullName(i.id), productSpec: byId.get(i.id).spec, qty: i.qty })),
}));
const out = {
  schema: 2027,
  updated: now.replace(/\//g, '/') + ' 更新',
  products: compatProducts,
  combos: compatCombos,
  frozen: [],
  oats: { flavors: [], packages: [] },
};
writeFileSync(`${OUT}/data.json`, JSON.stringify(out));
writeFileSync(`${OUT}/data.js`, `// NISORO 2027 團購價目資料庫（由 team-buy-2027 自動產生，請勿手動修改）\nwindow.NISORO_PRICE_DB = ${JSON.stringify(out, null, 1)};\n`);
console.log(`已產生 ${OUT}/index.html、${OUT}/data.json、${OUT}/data.js（組合 ${db.combos.filter((c) => previewAll || c.status === 'on').length} 個${previewAll ? '，預覽含待確認' : ''}）`);

// 開團方案產生器（dist/proposal.html）：價格直接取自上面同一份 prices.json
if (!previewAll) await import('./build-proposal.mjs');
