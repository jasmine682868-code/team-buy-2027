// 由 data/prices.json + data/proposal-defaults.json 產生 dist/proposal.html（開團方案產生器）
// 用法：node scripts/build-proposal.mjs   （要放在 build.mjs 之後跑，因為 build.mjs 會清空 dist）
// 只放「對團主公開的價格」，不含成本、分潤。
import { readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';

const db = JSON.parse(readFileSync('data/prices.json', 'utf8'));
const def = JSON.parse(readFileSync('data/proposal-defaults.json', 'utf8'));

const data = {
  updated: new Date().toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }),
  company: def.company,
  taxId: def.taxId,
  expiryNote: def.expiryNote,
  expiryUpdated: def.expiryUpdated,
  expiry: def.expiry,
  newFlags: def.newFlags,
  defaultMain: db.campaigns[0].main,
  products: db.products
    .filter((p) => p.status === 'on')
    .map((p) => ({ id: p.id, name: p.name, short: p.short || p.name, spec: p.spec, official: p.official, role: p.role, tiers: p.tiers })),
  combos: db.combos
    .filter((c) => c.status === 'on' || c.status === 'special')
    .map((c) => ({ id: c.id, items: c.items, price: c.price, special: c.status === 'special', hold: c.hold || '' })),
  gifts: db.gifts.map((g) => ({ threshold: g.threshold, gift: g.gift, note: g.note || '', options: g.options || [] })),
};

const tpl = readFileSync('proposal/template.html', 'utf8');
if (!tpl.includes('/*__DATA__*/null')) throw new Error('proposal/template.html 缺少 /*__DATA__*/null 標記');
mkdirSync('dist', { recursive: true });
const logo = 'data:image/png;base64,' + readFileSync('proposal/logo.png').toString('base64');
writeFileSync('dist/proposal.html', tpl.replace('/*__DATA__*/null', JSON.stringify(data)).replace('/*__LOGO__*/', logo));
cpSync('proposal/vendor', 'dist/vendor', { recursive: true }); // PDF 下載用的工具（html2canvas、jsPDF，MIT 授權）
console.log(`已產生 dist/proposal.html（單品 ${data.products.length} 個、組合 ${data.combos.length} 個）`);
