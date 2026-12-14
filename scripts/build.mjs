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

const camp = db.campaigns[0];
const now = new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false });
const shownCombos = db.combos.filter((c) => previewAll || c.status === 'on');

// ── 價目表網頁：沿用 2026 版的版型（template/page.html），只把資料換成 2027 ──
const imgUrl = (id) => {
  const f = `images/products/${id}.png`;
  if (!existsSync(f)) return '';
  const v = createHash('md5').update(readFileSync(f)).digest('hex').slice(0, 8);
  return `${f}?v=${v}`;
};
const unitOf = (spec) => { const m = String(spec).match(/^(\d+)\s*([^\/]+)/); return m ? { unit: Number(m[1]), unitLabel: m[2] } : { unit: 1, unitLabel: '' }; };
const fullName = (id) => byId.get(id).name;
const tiersOf = (p) => ['1', '3', '5'].map((q) => ({ qty: Number(q), price: p.tiers[q], note: '', giftCount: 0, giftValue: 0 }));

const pageProducts = db.products.filter((p) => p.status === 'on').map((p) => ({
  unitLabel: unitOf(p.spec).unitLabel, bgColor: '', img: imgUrl(p.id), remark: '', isOffShelf: false, onOfficial: false,
  name: p.name, spec: p.spec, unit: unitOf(p.spec).unit, official: p.official,
  tag: camp.main.includes(p.id) ? '主推' : '', tiers: tiersOf(p),
}));
const pageCombos = shownCombos.map((c) => ({
  remark: c.status === 'on' ? '' : '⚠ 待確認（預覽用，尚未正式公開）', comboGift: '', comboGiftValue: 0, img: '', isOffShelf: false, onOfficial: false,
  name: c.name || c.items.map((i) => `${byId.get(i.id).short}${i.qty > 1 ? '×' + i.qty : ''}`).join('+'),
  items: c.items.map((i) => ({ productName: fullName(i.id), productSpec: byId.get(i.id).spec, qty: i.qty })),
  price: c.price,
}));
const pageSamples = db.samples.filter((s) => s.status === 'on').map((s) => ({ name: s.name, spec: s.spec, official: s.official }));
const dataJs = `const products=${JSON.stringify(pageProducts)};const combos=${JSON.stringify(pageCombos)};const frozen=[];const oats={"flavors":[],"packages":[]};const gifts=${JSON.stringify(db.gifts)};const samples=${JSON.stringify(pageSamples)};`;
const updated = now + ' 更新';
const draft = previewAll ? '<div class="draft-banner">⚠ 預覽模式：「組合包」包含尚未確認的 2026 匯入組合，僅供看排版，不是正式價目。</div>' : '';
const html = readFileSync('template/page.html', 'utf8')
  .replace('/*__DATA__*/', () => dataJs)
  .replaceAll('__UPDATED__', updated)
  .replace('__DRAFT__', draft);
writeFileSync(`${OUT}/index.html`, html);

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
console.log(`已產生 ${OUT}/index.html、${OUT}/data.json、${OUT}/data.js（組合 ${shownCombos.length} 個${previewAll ? '，預覽含待確認' : ''}）`);
