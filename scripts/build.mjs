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
    tiers: camp.main.includes(p.id) ? tiersOf(p) : tiersOf(p).slice(0, 1),
    // 若某團主把它當主推，顯示 3/5 盒價（摺疊）
    ...(!camp.main.includes(p.id) ? { special: { names: ['若為團主主推'], tiers: tiersOf(p) } } : {}),
  }));
  const pageCombos = shownCombos.map((c) => ({
    remark: [c.status === 'on' ? '' : c.status === 'special' ? '⚠ 特殊情況才使用（預覽用，不公開）' : '⚠ 待確認（預覽用，尚未正式公開）', c.remark && c.status !== 'on' ? c.remark : '', c.price2026 && c.price2026 !== c.price ? `2026 年同組合價 $${c.price2026.toLocaleString()}（今年 $${c.price.toLocaleString()}，${c.price > c.price2026 ? '調高' : '調低'} ${Math.abs(((c.price - c.price2026) / c.price2026) * 100).toFixed(1)}%）` : ''].filter(Boolean).join('\n'),
    p26: c.price2026 && c.price2026 !== c.price ? c.price2026 : 0, comboGift: '', comboGiftValue: 0, img: '', isOffShelf: false, onOfficial: false,
    name: c.name || c.items.map((i) => `${byId.get(i.id).short}${i.qty > 1 ? '×' + i.qty : ''}`).join('+'),
    items: c.items.map((i) => ({ productName: fullName(i.id), productSpec: byId.get(i.id).spec, qty: i.qty })),
    price: c.price,
  }));
  const pageSamples = db.samples.filter((s) => s.status === 'on').map((s) => ({ name: s.name, spec: s.spec, official: s.official }));
  const dataJs = `const products=${JSON.stringify(pageProducts)};const combos=${JSON.stringify(pageCombos)};const frozen=[];const oats={"flavors":[],"packages":[]};const gifts=${JSON.stringify(db.gifts)};const notices=${JSON.stringify(db.notices || [])};const samples=${JSON.stringify(pageSamples)};`;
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
