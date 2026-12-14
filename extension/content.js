/* Nisoro 團購賣場價格核對工具 — 內容腳本 v2.0.0（2027 版）
 * 變更紀錄
 *  v2.0.0 (2026/12/14)
 *    - 2027 版：資料來源改為 team-buy-2027（GitHub Pages 的 data.json）；
 *      比對邏輯沿用 v1.2.10 不變。2027 不含冷凍餐食／燕麥脆片資料。
 *  v1.2.10 (2026/07/03)
 *    - 改為明確規則：只要標題出現「1000+」就直接認定是魚油系列品牌名，
 *      依後面接「綜合」或「EPA」判斷是哪一款，不再用「有沒有空白」猜測。
 *      比 v1.2.9 的通用規則更直接、好維護，且行為完全不受空白影響。
 *      v1.2.9 的「純數字 token 併回旁邊」規則保留作為保險絲，避免未來
 *      出現其他「數字+」品牌名時又壞掉。
 *  v1.2.9 (2026/07/03，核心邏輯已被 v1.2.10 取代)
 *    - 修正：v1.2.8 用「數字+後面接空白才拿掉」來判斷品牌名 vs 組合分隔符，
 *      結果「1000+綜合超臨界魚油」「1000+EPA超臨界魚油」這種賣場標題沒有空白
 *      的品牌名寫法又被誤判成組合分隔符，導致單一品項也被錯拆成「無法比對」。
 *      改成不再事先猜規則，一律先用「+」切開，切完後把「純數字」的 token
 *      （例如「1000」）直接併回旁邊的 token 還原品名。這樣不管品牌名有沒有
 *      空白、組合有幾個品項，都能正確還原每一個品項名稱。
 *  v1.2.8 (2026/07/02，已被 v1.2.9 取代)
 *    - 修正：組合拆解規則誤判 3 品項以上的組合
 *      （原本只要「數字+」就把 + 拿掉，例如「X糖益生菌3.0+緩醣盾褐藻膠囊」的
 *      「0+」被誤刪，導致 3 品項組合被切成 2 個 token，進而錯配到舊的
 *      「鳳梨寡糖消化酵素+X糖益生菌3.0」2 品項組合，官方售價/團購價都算錯）
 *  v1.2.7 (2026/06/16)
 *    - 修正：冷凍綜合組合價改用各品項「單包綠字」加總
 *      （原來：sum(basePrice) × 0.88；現在：sum(Math.round(Math.round(basePrice×qty×disc)/qty))）
 *    - 修正：冷凍綜合官方售價改用固定 $180×品項數，而非 sum(basePrice)
 *  v1.2.6 (2026/06/16)
 *    - 修正：extractBundleQty 新增 *N 寫法解析
 *      （例如「鳳梨寡糖消化酵素飲(7包/盒)*2入」現在能正確辨識為 2 盒組）
 *  v1.2.5 (2026/05/15)
 *    - 修正：品牌名「1000+」中的「+」不再被誤判為「多品項組合」分隔符
 *      （例如「1000+ EPA 超臨界魚油」之前會被切成「1000」+「EPA…」，
 *      錯誤套到「綜合+EPA」組合的價格 2238/官方 3180，導致誤報異常）
 *  v1.2.3 (2026/05/10)
 *    - 單品多盒組比對放寬：允許組合用「1 個 item qty=N」或「N 個 items 各 qty=1」
 *  v1.2.2 (2026/05/10)
 *    - 支援「單品 N 盒體驗組」：tier 對不到時會去 combos 找對應條目
 *    - 對應條目缺時，仍把官方售價（劃線價）算對；團購價標 unknown 並提示
 *    - 修正：官方售價用實際件數計算，不再被 tier.qty 影響
 *  v1.2.1 (2026/05/10)
 *    - 包/入 視為同單位；雙盒/兩盒/對盒/2盒/2件 視為相同
 *    - 規格找不到時不再亂猜，明確顯示「資料庫沒有此規格」
 *    - 下架商品（isOffShelf）仍納入比對候選（可能以組合形式在賣場出現）
 *  v1.2 (2026/05/10)
 *    - 支援同品項多規格（例：極光煥白膠原飲 30包/盒、8包/盒）
 *    - 同時比對「官方售價（劃線價）」與「團購價」，異常時清楚標明是哪一個錯
 *    - 多入組會把「組合官方售價 = 單盒官方售價 × 入數」算給你
 *    - 介面文字統一：牌價 → 官方售價（劃線價）
 *
 * 資料來源優先序：
 *   1. GitHub Raw 線上 JSON
 *   2. 上次成功抓到的 localStorage 快取
 *   3. 內建 data.js
 */
(function () {
  'use strict';

  if (window.__nisoroCheckerLoaded) return;
  window.__nisoroCheckerLoaded = true;

  const REMOTE_URL = 'https://jasmine682868-code.github.io/team-buy-2027/data.json';
  const CACHE_KEY = 'nisoroPriceDB_2027';
  const CACHE_TS_KEY = 'nisoroPriceDB_2027_ts';

  let DB = null;
  let dbSource = 'unknown';
  let dbFetchedAt = null;

  function normalizeData(raw) {
    return {
      supplements: raw.products || raw.supplements || [],
      combos: raw.combos || [],
      frozen: raw.frozen || [],
      oats_flavors: (raw.oats && raw.oats.flavors) || raw.oats_flavors || [],
      oats_packages: (raw.oats && raw.oats.packages) || raw.oats_packages || [],
      frozen_default_discount: raw.frozen_default_discount || 0.88,
      updated: (raw.cfg && raw.cfg.updated) || raw.updated || ''
    };
  }

  async function loadDB() {
    try {
      const res = await fetch(REMOTE_URL + '?_=' + Date.now(), { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        const normalized = normalizeData(json);
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify(normalized));
          localStorage.setItem(CACHE_TS_KEY, String(Date.now()));
        } catch (e) {}
        return { source: 'github', data: normalized, ts: Date.now() };
      }
    } catch (e) {
      console.warn('[Nisoro] 線上資料抓取失敗，改用快取', e);
    }
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      const ts = localStorage.getItem(CACHE_TS_KEY);
      if (cached) {
        return { source: 'cache', data: JSON.parse(cached), ts: ts ? parseInt(ts, 10) : null };
      }
    } catch (e) {}
    if (window.NISORO_PRICE_DB) {
      return { source: 'bundled', data: normalizeData(window.NISORO_PRICE_DB), ts: null };
    }
    return null;
  }

  // 容差規則
  const TOLERANCE_FROZEN_SALE = 3;   // 冷凍：團購價 ±3 元仍視為微差
  const TOLERANCE_OFFICIAL = 0;      // 官方售價：必須完全相符
  function getDefaultDiscount() {
    return (DB && DB.frozen_default_discount) || 0.88;
  }

  // ================ 工具函式 ================

  function cleanTitle(title) {
    return title
      .replace(/【[^】]*】/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/⭐[^⭐\s]*/g, ' ')
      .replace(/[（(][^)）]*[)）]/g, ' ')
      .replace(/售完不補！?/g, ' ')
      .replace(/季節限定/g, ' ')
      .replace(/限定/g, ' ')
      .replace(/新品上市/g, ' ')
      .replace(/蔬食系列/g, ' ')
      .replace(/[!！]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalize(s) {
    return s.replace(/\s+/g, '').toLowerCase();
  }

  function parsePrice(text) {
    if (!text) return null;
    const m = String(text).replace(/[,，]/g, '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  function roundN(n) { return Math.round(n); }

  /** 把單位正規化：包≡入；其他保留原樣 */
  function normalizeUnit(u) {
    if (u === '入') return '包';
    return u;
  }

  /** 抓出標題中的規格提示，例如「30包/盒」「7入/盒」「60顆/瓶」 */
  function extractSpecHint(title) {
    if (!title) return null;
    // 嚴格：N(包|入|顆|瓶)/(盒|瓶|袋|包)
    let m = title.match(/(\d+)\s*([包入顆瓶])\s*\/\s*[盒瓶袋包]/);
    if (m) return { qty: parseInt(m[1], 10), unit: normalizeUnit(m[2]) };
    // 寬鬆：括號內的「(N包)」「(N入)」「(N顆)」
    m = title.match(/[（(]\s*(\d+)\s*([包入顆瓶])\s*[)）]/);
    if (m) return { qty: parseInt(m[1], 10), unit: normalizeUnit(m[2]) };
    return null;
  }

  /** 抓出標題中的「件數」（多盒組數量）。雙盒/兩盒/對盒 = 2盒 = 2件 */
  function extractBundleQty(title) {
    if (!title) return 1;
    // 先把規格描述拿掉，避免「30包/盒」「7入/盒」被當成件數
    let s = title.replace(/\d+\s*[包入顆瓶]\s*\/\s*[盒瓶袋包]/g, ' ');
    s = s.replace(/[（(]\s*\d+\s*[包入顆瓶]\s*[)）]/g, ' ');
    // 中文數字寫法的「雙盒/兩盒/對盒」= 2 件
    if (/雙盒|兩盒|對盒/.test(s)) return 2;
    if (/三盒/.test(s)) return 3;
    // 一般「N件組／N入組／N盒組／N件／N盒」
    const m = s.match(/(\d+)\s*(?:件組|入組|盒組|件|盒(?![瓶袋包]))/);
    if (m) return parseInt(m[1], 10);
    // *N 寫法（例如「*2入」「*3入」）
    const mStar = s.match(/\*\s*(\d+)/);
    if (mStar) return parseInt(mStar[1], 10);
    return 1;
  }

  function specMatchesHint(specStr, hint) {
    if (!hint || !specStr) return false;
    const m = specStr.match(/(\d+)\s*([包入顆瓶])/);
    if (!m) return false;
    return parseInt(m[1], 10) === hint.qty && normalizeUnit(m[2]) === hint.unit;
  }

  function nameMatches(shortName, fullName) {
    const a = normalize(shortName);
    const b = normalize(fullName);
    if (!a || !b) return false;
    if (b.includes(a)) return true;
    if (a.includes(b)) return true;
    let hit = 0;
    for (const ch of a) if (b.includes(ch)) hit++;
    return hit / a.length >= 0.8 && a.length >= 2;
  }

  function getContextHints(title) {
    const hints = [];
    if (/花椰米|花椰菜米/.test(title)) hints.push('花椰');
    else if (/飯食/.test(title)) hints.push('炊飯', '燉飯', '拌飯', '菜飯');
    if (/麵捲/.test(title)) hints.push('麵捲');
    if (/燕麥|脆片/.test(title)) hints.push('燕麥');
    return hints;
  }

  function similarityScore(a, b) {
    const na = normalize(a);
    const nb = normalize(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (nb.includes(na)) return 0.95;
    if (na.includes(nb)) return 0.85;
    const [shortS, longS] = na.length <= nb.length ? [na, nb] : [nb, na];
    let hit = 0;
    for (const ch of shortS) if (longS.includes(ch)) hit++;
    const coverage = hit / shortS.length;
    if (coverage === 1) return 0.8;
    return coverage * 0.7;
  }

  function findFrozenItem(shortName, contextHints) {
    if (!shortName) return null;
    contextHints = contextHints || [];
    let best = null, bestScore = 0;
    for (const item of DB.frozen) {
      const dbCleaned = cleanTitle(item.name);
      let score = similarityScore(shortName, dbCleaned);
      if (contextHints.length && contextHints.some(h => item.name.includes(h))) {
        score *= 1.20;
      }
      // 下架的（只用於組合）分數略降，但仍可匹配
      if (item.isOffShelf) score *= 0.95;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    return bestScore >= 0.5 ? best : null;
  }

  /** 找常溫保健品；若同品名有多規格，依標題中的規格提示挑選正確的那一個。
   *  下架商品（isOffShelf）也會納入候選，因為可能仍以「組合形式」在賣場出現。
   *  回傳：{ product, specMatched, hint, allCandidates }；找不到名稱對應時回傳 null
   */
  function findSupplement(title) {
    if (!title) return null;
    const cleaned = cleanTitle(title);
    const hint = extractSpecHint(title);

    const candidates = [];
    for (const p of DB.supplements) {
      let score = similarityScore(cleaned, p.name);
      // 下架商品：分數略降。同名上架版同分時優先；但若只有下架版對得到，仍能匹配
      if (p.isOffShelf) score *= 0.95;
      if (score >= 0.5) candidates.push({ p, score });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);

    if (hint) {
      const specMatched = candidates.filter(c => specMatchesHint(c.p.spec, hint));
      if (specMatched.length > 0) {
        // 規格相符時：上架優先，再依分數
        specMatched.sort((a, b) => {
          const offDiff = (a.p.isOffShelf ? 1 : 0) - (b.p.isOffShelf ? 1 : 0);
          if (offDiff !== 0) return offDiff;
          return b.score - a.score;
        });
        return { product: specMatched[0].p, specMatched: true };
      }
      // 名字對得到、但連下架版都沒這個規格 → 標 unknown
      return {
        product: candidates[0].p,
        specMatched: false,
        hint,
        allCandidates: candidates.map(c => c.p)
      };
    }
    return { product: candidates[0].p, specMatched: true };
  }

  function isOatProduct(title) {
    if (/燕麥|脆片|膠原燕麥|頂級膠原/.test(title)) return true;
    return DB.oats_flavors.some(f => {
      const core = f.name.replace(/^[（(][^)）]*[)）]/, '').trim();
      return core.length >= 2 && title.includes(core);
    });
  }

  function findOatsPackage(title) {
    const m = title.match(/(\d+)\s*[包入]/);
    if (m) {
      const qty = parseInt(m[1], 10);
      const pkg = DB.oats_packages.find(p => p.qty === qty);
      if (pkg) return pkg;
    }
    const aliases = [
      { keywords: ['歡享自由配'], qty: 12 },
      { keywords: ['豪華自由配'], qty: 20 }
    ];
    for (const a of aliases) {
      if (a.keywords.some(k => title.includes(k))) {
        const pkg = DB.oats_packages.find(p => p.qty === a.qty);
        if (pkg) return pkg;
      }
    }
    return null;
  }

  /** 「1000+」是魚油系列的品牌名，不是組合分隔符：只要標題出現「1000+」，
   *  就直接認定是魚油系列，再看後面接的是「綜合」還是「EPA」判斷是哪一款
   *  ——不管賣場標題「1000+」後面有沒有空白。
   *  做法：先把這段品牌名裡的「+」換成一個不會出現在正常文字裡的佔位字串，
   *  這樣後面用「+」切多品項組合時就不會誤切到它；每個 token 切出來後
   *  再把佔位字串換回「+」。
   */
  const PLUS_PLACEHOLDER = '\u0000PLUS\u0000';
  function protectFishOilBrand(str) {
    return str
      .replace(/1000\+\s*綜合[^+＋、,，]*/g, m => m.replace('+', PLUS_PLACEHOLDER))
      .replace(/1000\+\s*EPA\s*[^+＋、,，]*/g, m => m.replace('+', PLUS_PLACEHOLDER));
  }
  function restoreFishOilBrand(tok) {
    return tok.split(PLUS_PLACEHOLDER).join('+');
  }

  // ================ 核心：分析單個商品 ================
  /**
   * 回傳 {
   *   status, category, matched, spec, qty,
   *   expectedOfficial, expectedSale,        // 應為的官方售價／團購價
   *   actualOfficial,   actualSale,          // 賣場上抓到的數字
   *   officialOk,       saleOk,              // 各別是否相符
   *   officialDiff,     saleDiff,            // 差異（賣場 - 應為）
   *   formula
   * }
   */
  function checkProduct(title, salePrice, officialPrice) {
    // —— 1. 燕麥脆片 ——
    if (isOatProduct(title)) {
      const pkg = findOatsPackage(title);
      if (pkg) {
        // 燕麥目前 data 沒有單獨「官方售價」，先以 pkg.price 作為團購價基準
        return buildResult({
          category: '燕麥',
          matched: pkg.name,
          spec: `${pkg.qty}包`,
          qty: 1,
          expectedSale: pkg.price,
          actualSale: salePrice,
          actualOfficial: officialPrice,
          formula: `燕麥脆片 ${pkg.name}（${pkg.qty}包）團購價 NT$${pkg.price}`,
          isFrozen: false
        });
      }
      for (const f of DB.oats_flavors) {
        if (title.includes(f.name)) {
          return buildResult({
            category: '燕麥',
            matched: f.name,
            spec: f.spec || '單包',
            qty: 1,
            expectedSale: f.price,
            actualSale: salePrice,
            actualOfficial: officialPrice,
            formula: `${f.name} 單包團購價 NT$${f.price}`,
            isFrozen: false
          });
        }
      }
    }

    const cleanedTitle = cleanTitle(title);

    // —— 2. 多品項組合 ——
    // 先用「1000+」魚油品牌規則保護：只要看到「1000+」，不管後面有沒有空白，
    // 都先認定成「1000+ 綜合超臨界魚油」或「1000+ EPA超臨界魚油」其中一款，
    // 把裡面那個「+」暫時換掉，這樣接下來用「+」切多品項組合時就不會誤切到它。
    const protectedTitle = protectFishOilBrand(cleanedTitle);
    if (/嚐鮮組|綜合組|經典組|人氣組|熱銷組/.test(title) || /\+/.test(protectedTitle)) {
      const rawTokens = protectedTitle
        .split(/[\+＋、,，]/g)
        .map(s => restoreFishOilBrand(s.trim()))
        .filter(s => s.length > 0);

      // 保險絲：萬一標題裡還有其他「數字+文字」的品牌名沒被上面的規則覆蓋到，
      // 任何「純數字」的 token（不可能是完整品名）一律併回旁邊的 token。
      const flavorTokens = [];
      for (let i = 0; i < rawTokens.length; i++) {
        const tok = rawTokens[i];
        if (/^\d+$/.test(tok)) {
          if (i + 1 < rawTokens.length) {
            rawTokens[i + 1] = tok + '+' + rawTokens[i + 1]; // 併到下一個 token
            continue;
          } else if (flavorTokens.length > 0) {
            flavorTokens[flavorTokens.length - 1] += '+' + tok; // 沒有下一個就併回前一個
            continue;
          }
          // 極端狀況（整段只有數字）：沒得併，維持原樣
        }
        if (tok.length >= 2) flavorTokens.push(tok);
      }

      if (flavorTokens.length >= 2) {
        // 2A. 冷凍綜合組
        const frozenItems = [];
        let frozenAllFound = true;
        const hints = getContextHints(title);
        for (const tok of flavorTokens) {
          const item = findFrozenItem(tok, hints);
          if (item) { frozenItems.push(item); }
          else { frozenAllFound = false; break; }
        }
        if (frozenAllFound && frozenItems.length >= 2) {
          // 官方售價：各品項 basePrice 加總
          const expectedOfficial = frozenItems.reduce((s, i) => s + i.basePrice, 0);
          // 組合團購價 = 各品項「單包綠字」加總
          // 單包綠字 = Math.round(Math.round(basePrice × qty × discount) / qty)
          let expectedSale = 0;
          const greenPrices = [];
          for (const item of frozenItems) {
            const disc = item.discount || getDefaultDiscount();
            const qty = item.qty || 3;
            const perPackGreen = Math.round(Math.round(item.basePrice * qty * disc) / qty);
            expectedSale += perPackGreen;
            greenPrices.push({ name: item.name.replace(/\([^)]*\)/g, ''), green: perPackGreen });
          }
          return buildResult({
            category: '冷凍綜合',
            matched: frozenItems.map(i => i.name).join(' + '),
            spec: `${frozenItems.length} 樣綜合`,
            qty: 1,
            expectedOfficial,
            expectedSale,
            actualSale: salePrice,
            actualOfficial: officialPrice,
            formula: `(${greenPrices.map(g => `${g.name}${g.green}`).join(' + ')}) = 單包綠字合計 ${expectedSale}（官方售價合計 ${expectedOfficial}）`,
            isFrozen: true
          });
        }

        // 2B. 常溫商品組合
        const tokenSupps = [];
        let suppAllFound = true;
        for (const tok of flavorTokens) {
          const r = findSupplement(tok);
          if (r && r.product) tokenSupps.push(r.product);
          else { suppAllFound = false; break; }
        }
        if (suppAllFound && tokenSupps.length >= 2) {
          const tokenNames = tokenSupps.map(s => s.name).sort();
          const matchedCombo = (DB.combos || []).find(c => {
            if (c.isOffShelf) return false;
            if (!c.items || c.items.length !== tokenNames.length) return false;
            const comboNames = c.items.map(it => it.productName).sort();
            return comboNames.every((n, i) => n === tokenNames[i]);
          });
          if (matchedCombo) {
            // 從 items 對應到具體規格的 product entry，加總官方售價
            let expectedOfficial = 0;
            const breakdown = [];
            for (const it of matchedCombo.items) {
              const entry =
                DB.supplements.find(p => p.name === it.productName && p.spec === it.productSpec) ||
                DB.supplements.find(p => p.name === it.productName);
              const itemQty = it.qty || 1;
              const itemOfficial = entry ? (entry.official || 0) : 0;
              expectedOfficial += itemOfficial * itemQty;
              breakdown.push(`${it.productName}${itemQty > 1 ? ` ×${itemQty}` : ''} 官方 ${itemOfficial}`);
            }
            return buildResult({
              category: '常溫組合',
              matched: matchedCombo.name,
              spec: `組合（${matchedCombo.items.length} 項）`,
              qty: 1,
              expectedOfficial,
              expectedSale: matchedCombo.price,
              actualSale: salePrice,
              actualOfficial: officialPrice,
              formula: `常溫組合「${matchedCombo.name}」：${breakdown.join(' + ')} = 官方售價合計 ${expectedOfficial}　團購價 ${matchedCombo.price}` + (matchedCombo.comboGift ? `（贈：${matchedCombo.comboGift}）` : ''),
              isFrozen: false
            });
          }
          // 找不到對應組合
          let officialSum = 0, tier1Sum = 0;
          tokenSupps.forEach(s => {
            officialSum += (s.official || 0);
            const t1 = (s.tiers || []).find(t => t.qty === 1) || (s.tiers || [])[0];
            if (t1) tier1Sum += t1.price;
          });
          return {
            status: 'unknown',
            category: '常溫組合（未對到）',
            matched: tokenSupps.map(s => s.name).join(' + '),
            spec: '',
            qty: 1,
            expectedOfficial: null,
            expectedSale: null,
            actualOfficial: officialPrice,
            actualSale: salePrice,
            officialOk: false, saleOk: false,
            officialDiff: null, saleDiff: null,
            formula: `常溫組合表中找不到 [${tokenSupps.map(s => s.name).join(' + ')}]　參考：1件團購價加總 NT$${tier1Sum}　官方售價加總 NT$${officialSum}`
          };
        }
      }
    }

    // —— 3. 冷凍 N 入組（含 3 入組）——
    const mFrozenN = title.match(/(\d+)\s*入組/) || (/3入組|三入組/.test(title) ? { 1: '3' } : null);
    if (mFrozenN) {
      const qty = parseInt(mFrozenN[1], 10);
      const item = findFrozenItem(cleanedTitle);
      if (item) {
        const disc = item.discount || getDefaultDiscount();
        const expectedOfficial = item.basePrice * qty;
        const expectedSale = roundN(item.basePrice * qty * disc);
        return buildResult({
          category: '冷凍',
          matched: item.name,
          spec: `${qty} 入組`,
          qty,
          expectedOfficial,
          expectedSale,
          actualSale: salePrice,
          actualOfficial: officialPrice,
          formula: `${item.name.replace(/\([^)]*\)/g, '')}：單盒官方售價 ${item.basePrice} × ${qty} = ${expectedOfficial}　× ${disc} → 團購價 ${expectedSale}`,
          isFrozen: true
        });
      }
    }

    // —— 4. 常溫保健品（依規格 + 件數階梯比對）——
    const suppResult = findSupplement(title);
    if (suppResult) {
      // 4a. 規格在資料庫找不到 → 直接標 unknown，給明確指示
      if (!suppResult.specMatched) {
        const dbSpecs = [...new Set(suppResult.allCandidates.map(c => c.spec).filter(Boolean))];
        const hintTxt = `${suppResult.hint.qty}${suppResult.hint.unit}/盒`;
        return {
          status: 'unknown',
          category: '常溫（規格未建檔）',
          matched: suppResult.product.name,
          spec: hintTxt,
          qty: extractBundleQty(title),
          expectedOfficial: null, expectedSale: null,
          actualOfficial: officialPrice, actualSale: salePrice,
          officialOk: false, saleOk: false,
          officialDiff: null, saleDiff: null,
          formula: `品名「${suppResult.product.name}」找到，但資料庫沒有規格「${hintTxt}」。資料庫已有：${dbSpecs.join('、') || '（無）'}。請到「團購價管理」頁面新增此規格、按「☁ 一鍵同步至線上」後再來核對。`
        };
      }
      const supp = suppResult.product;
      const chosenQty = extractBundleQty(title);

      // 4b. 直接對到 tier（標準的 1/3/5 件階梯）
      const tier = (supp.tiers || []).find(t => t.qty === chosenQty);
      if (tier && tier.price > 0) {
        const expectedOfficial = (supp.official || 0) * tier.qty;
        const expectedSale = tier.price;
        const officialPart = tier.qty > 1
          ? `單盒官方售價 ${supp.official} × ${tier.qty} = ${expectedOfficial}`
          : `單盒官方售價 ${supp.official}`;
        return buildResult({
          category: '常溫',
          matched: `${supp.name}（${supp.spec || ''}）`,
          spec: supp.spec || '',
          qty: tier.qty,
          expectedOfficial,
          expectedSale,
          actualSale: salePrice,
          actualOfficial: officialPrice,
          formula: `${supp.name} ${supp.spec || ''}：${officialPart}　${tier.qty} 件團購價 ${expectedSale}` + (tier.note ? `（${tier.note}）` : ''),
          isFrozen: false
        });
      }

      // 4c. tier 對不到（例如賣場是 2 盒組，但 tier 只有 1/3/5 件）
      //     → 到 combos 表找「單品 × N 盒」這種體驗組
      //     允許兩種寫法：① 1 個 item 設 qty=N　② N 個 items 各 qty=1
      if (chosenQty > 1) {
        const matchedCombo = (DB.combos || []).find(c => {
          if (c.isOffShelf) return false;
          if (!c.items || c.items.length === 0) return false;
          // 所有 items 必須是同一品名（規格若有也要相符）
          const allSame = c.items.every(it =>
            it.productName === supp.name &&
            (!supp.spec || !it.productSpec || it.productSpec === supp.spec)
          );
          if (!allSame) return false;
          // 累計件數要等於 chosenQty
          const totalQty = c.items.reduce((sum, it) => sum + (it.qty || 1), 0);
          return totalQty === chosenQty;
        });
        if (matchedCombo) {
          const expectedOfficial = (supp.official || 0) * chosenQty;
          return buildResult({
            category: '常溫單品多盒組',
            matched: matchedCombo.name,
            spec: `${supp.spec || ''} × ${chosenQty} 盒`,
            qty: chosenQty,
            expectedOfficial,
            expectedSale: matchedCombo.price,
            actualSale: salePrice,
            actualOfficial: officialPrice,
            formula: `${matchedCombo.name}：單盒官方售價 ${supp.official} × ${chosenQty} = ${expectedOfficial}　${chosenQty} 盒團購價 ${matchedCombo.price}` + (matchedCombo.comboGift ? `（贈：${matchedCombo.comboGift}）` : ''),
            isFrozen: false
          });
        }
        // 4d. 連 combos 表都沒對應條目 → 至少把官方售價算給你看，團購價標 unknown
        const expectedOfficial = (supp.official || 0) * chosenQty;
        const officialDiff = officialPrice != null ? officialPrice - expectedOfficial : null;
        return {
          status: 'unknown',
          category: '常溫單品多盒組（未建檔）',
          matched: supp.name,
          spec: `${supp.spec || ''} × ${chosenQty} 盒`,
          qty: chosenQty,
          expectedOfficial,
          expectedSale: null,
          actualOfficial: officialPrice,
          actualSale: salePrice,
          officialOk: officialDiff === 0,
          saleOk: false,
          officialDiff,
          saleDiff: null,
          formula: `${supp.name}（${supp.spec || ''}）${chosenQty} 盒：官方售價合計應為 ${supp.official} × ${chosenQty} = ${expectedOfficial}。團購價未建檔——請到「常溫商品組合」分頁新增「${supp.name} ${supp.spec || ''} ${chosenQty}盒組」並填入團購價。`
        };
      }

      // 4e. chosenQty=1 但連 1件 tier 都沒有（例如僅供組合用的隱藏單品）
      const fallbackTier = (supp.tiers || [])[0];
      if (fallbackTier && fallbackTier.price > 0) {
        const expectedOfficial = (supp.official || 0) * fallbackTier.qty;
        return buildResult({
          category: '常溫',
          matched: `${supp.name}（${supp.spec || ''}）`,
          spec: supp.spec || '',
          qty: fallbackTier.qty,
          expectedOfficial,
          expectedSale: fallbackTier.price,
          actualSale: salePrice,
          actualOfficial: officialPrice,
          formula: `${supp.name} ${supp.spec || ''}：${fallbackTier.qty} 件團購價 ${fallbackTier.price}`,
          isFrozen: false
        });
      }
      // 此規格只用於組合 → 標 unknown 但官方售價可比
      const expectedOfficial = (supp.official || 0);
      const officialDiff = officialPrice != null ? officialPrice - expectedOfficial : null;
      return {
        status: 'unknown',
        category: '常溫（僅供組合使用）',
        matched: supp.name,
        spec: supp.spec || '',
        qty: 1,
        expectedOfficial,
        expectedSale: null,
        actualOfficial: officialPrice,
        actualSale: salePrice,
        officialOk: officialDiff === 0,
        saleOk: false,
        officialDiff,
        saleDiff: null,
        formula: `${supp.name}（${supp.spec || ''}）此規格在資料庫中只供組合使用，無單品團購價。官方售價應為 ${expectedOfficial}。`
      };
    }

    return {
      status: 'unknown',
      category: '',
      matched: null,
      spec: '',
      qty: 1,
      expectedOfficial: null, expectedSale: null,
      actualOfficial: officialPrice, actualSale: salePrice,
      officialOk: false, saleOk: false,
      officialDiff: null, saleDiff: null,
      formula: '無法比對：未在資料庫找到對應品項'
    };
  }

  /** 統一打包結果 + 依容差規則決定 status */
  function buildResult(o) {
    const { isFrozen, expectedSale, expectedOfficial, actualSale, actualOfficial } = o;

    let saleOk = true, officialOk = true;
    let saleDiff = null, officialDiff = null;

    if (expectedSale != null && actualSale != null) {
      saleDiff = actualSale - expectedSale;
      if (isFrozen) {
        saleOk = Math.abs(saleDiff) <= TOLERANCE_FROZEN_SALE && saleDiff !== 0
          ? 'tolerated'
          : saleDiff === 0;
      } else {
        saleOk = saleDiff === 0;
      }
    } else if (expectedSale != null && actualSale == null) {
      saleOk = false; // 應該有團購價但賣場沒抓到
    }

    if (expectedOfficial != null && actualOfficial != null) {
      officialDiff = actualOfficial - expectedOfficial;
      officialOk = officialDiff === 0;
    } else if (expectedOfficial != null && actualOfficial == null) {
      // 賣場可能沒貼劃線價（無折扣）→ 不視為錯，但會在 formula 註記
      officialOk = true;
    }

    let status;
    if (saleOk === true && officialOk === true) status = 'ok';
    else if (saleOk === 'tolerated' && officialOk === true) status = 'warn';
    else if (saleOk === true && !officialOk) status = 'warn';   // 只有劃線價錯，買家結帳金額仍對
    else status = 'mismatch';

    return {
      status,
      category: o.category,
      matched: o.matched,
      spec: o.spec,
      qty: o.qty,
      expectedOfficial, expectedSale,
      actualOfficial, actualSale,
      officialOk: officialOk === true,
      saleOk: saleOk === true,
      officialDiff, saleDiff,
      formula: o.formula
    };
  }

  // ================ DOM 操作 ================

  function findProductCards() {
    return Array.from(document.querySelectorAll('.product-list__product'));
  }

  function getCardData(card) {
    const titleEl = card.querySelector('.title.text-primary-color, .quick-cart-item .title');
    const saleEl = card.querySelector('.price__sale, .price-sale');
    const crossedEl = card.querySelector('.price-crossed');
    const title = titleEl ? titleEl.textContent.trim() : '';
    const salePrice = saleEl ? parsePrice(saleEl.textContent) : null;
    const officialPrice = crossedEl ? parsePrice(crossedEl.textContent) : null;
    return { titleEl, saleEl, crossedEl, title, salePrice, officialPrice };
  }

  function makeBadge(status, text) {
    const span = document.createElement('div');
    span.className = `nisoro-badge nisoro-badge--${status}`;
    span.textContent = text;
    return span;
  }

  let summary = { total: 0, ok: 0, warn: 0, mismatch: 0, unknown: 0, items: [] };
  let summaryPanel = null;

  function fmtDiff(d) {
    if (d == null) return '';
    return `${d > 0 ? '+' : ''}${d}`;
  }

  function buildDetailHtml(result) {
    let html = '';
    if (result.spec || (result.qty && result.qty > 1)) {
      const parts = [];
      if (result.spec) parts.push(`規格 <b>${escapeHtml(result.spec)}</b>`);
      if (result.qty && result.qty > 1) parts.push(`數量 <b>${result.qty} 件</b>`);
      if (parts.length) html += `<div class="ns-line">${parts.join('　')}</div>`;
    }

    // 官方售價（劃線價）
    if (result.expectedOfficial != null) {
      const cls = result.officialOk ? 'ns-pass' : 'ns-fail';
      const icon = result.officialOk ? '✓' : '✗';
      const actualText = result.actualOfficial != null
        ? `現顯示 <b>NT$${result.actualOfficial}</b>`
        : `<span class="ns-muted">賣場未顯示劃線價</span>`;
      let diffText = '';
      if (result.actualOfficial != null && !result.officialOk) {
        diffText = `　<span class="${cls}">劃線價錯（差${fmtDiff(result.officialDiff)} 元）</span>`;
      }
      html += `<div class="ns-line">${icon} 官方售價（劃線價）：應為 <b>NT$${result.expectedOfficial}</b>　${actualText}${diffText}</div>`;
    }

    // 團購價
    if (result.expectedSale != null) {
      const cls = result.saleOk ? 'ns-pass' : (result.status === 'warn' ? 'ns-warn' : 'ns-fail');
      const icon = result.saleOk ? '✓' : (result.status === 'warn' ? '⚠' : '✗');
      const actualText = result.actualSale != null
        ? `現顯示 <b>NT$${result.actualSale}</b>`
        : `<span class="ns-muted">賣場未抓到售價</span>`;
      let diffText = '';
      if (result.actualSale != null && !result.saleOk) {
        diffText = `　<span class="${cls}">團購價錯（差${fmtDiff(result.saleDiff)} 元）</span>`;
      } else if (result.actualSale != null && result.saleDiff !== 0 && result.saleDiff != null && result.status === 'warn') {
        diffText = `　<span class="${cls}">團購價微差${fmtDiff(result.saleDiff)} 元（在容差內）</span>`;
      }
      html += `<div class="ns-line">${icon} 團購價：應為 <b>NT$${result.expectedSale}</b>　${actualText}${diffText}</div>`;
    }

    // 異常摘要（一行話）
    if (result.status === 'mismatch') {
      const probs = [];
      if (result.expectedOfficial != null && !result.officialOk && result.actualOfficial != null)
        probs.push(`官方售價錯（差${fmtDiff(result.officialDiff)}）`);
      if (result.expectedSale != null && !result.saleOk && result.actualSale != null)
        probs.push(`團購價錯（差${fmtDiff(result.saleDiff)}）`);
      if (probs.length) {
        html += `<div class="ns-problem">⚠ 異常項目：${probs.join('、')}</div>`;
      }
    } else if (result.status === 'warn') {
      const probs = [];
      if (result.expectedOfficial != null && !result.officialOk && result.actualOfficial != null)
        probs.push(`劃線價錯（差${fmtDiff(result.officialDiff)}，但結帳金額正確）`);
      if (probs.length) {
        html += `<div class="ns-problem ns-warn-bg">⚠ ${probs.join('、')}</div>`;
      }
    }

    if (result.formula) {
      html += `<div class="nisoro-formula">${escapeHtml(result.formula)}</div>`;
    }
    return html;
  }

  function checkAll() {
    summary = { total: 0, ok: 0, warn: 0, mismatch: 0, unknown: 0, items: [] };
    const cards = findProductCards();

    cards.forEach(card => {
      card.querySelectorAll('.nisoro-badge, .nisoro-detail').forEach(n => n.remove());
      card.classList.remove('nisoro-card--ok', 'nisoro-card--warn', 'nisoro-card--mismatch', 'nisoro-card--unknown');

      const { title, salePrice, officialPrice } = getCardData(card);
      if (!title || (salePrice == null && officialPrice == null)) return;

      const result = checkProduct(title, salePrice, officialPrice);
      summary.total++;
      summary[result.status]++;
      summary.items.push({ title, salePrice, officialPrice, ...result });

      const labelMap = {
        ok: '✓ 價格正確',
        warn: '⚠ 微差或劃線價需修正',
        mismatch: '✗ 價格異常',
        unknown: '? 無法核對'
      };
      const badge = makeBadge(result.status, labelMap[result.status]);
      const infoBox = card.querySelector('.info-box-inner-wrapper') || card.querySelector('.info-box') || card;
      infoBox.insertBefore(badge, infoBox.firstChild);

      const detail = document.createElement('div');
      detail.className = `nisoro-detail nisoro-detail--${result.status}`;
      detail.innerHTML = buildDetailHtml(result);
      infoBox.appendChild(detail);

      card.classList.add(`nisoro-card--${result.status}`);
    });

    renderSummary();
  }

  // ================ 右下角總覽面板 ================

  function renderSummary() {
    if (!summaryPanel) {
      summaryPanel = document.createElement('div');
      summaryPanel.id = 'nisoro-summary';
      summaryPanel.innerHTML = `
        <div class="ns-head">
          <span class="ns-title">🛒 Nisoro 團購價格核對</span>
          <button class="ns-min" title="收合">＿</button>
        </div>
        <div class="ns-body">
          <div class="ns-stats"></div>
          <div class="ns-list"></div>
          <div class="ns-actions">
            <button class="ns-recheck">重新核對</button>
            <button class="ns-refetch" title="重新抓取線上最新資料">🔄 同步資料</button>
            <button class="ns-export">匯出 CSV</button>
            <button class="ns-only-bad">只看異常</button>
          </div>
          <div class="ns-tip">
            冷凍團購價 ±${TOLERANCE_FROZEN_SALE} 元仍標微差　其他類別 0 容差<br>
            <span class="ns-source"></span>
          </div>
        </div>`;
      document.body.appendChild(summaryPanel);

      summaryPanel.querySelector('.ns-min').addEventListener('click', () => {
        summaryPanel.classList.toggle('is-min');
      });
      summaryPanel.querySelector('.ns-recheck').addEventListener('click', checkAll);
      summaryPanel.querySelector('.ns-refetch').addEventListener('click', refetchAndRecheck);
      summaryPanel.querySelector('.ns-export').addEventListener('click', exportCsv);
      summaryPanel.querySelector('.ns-only-bad').addEventListener('click', toggleOnlyBad);
    }

    const sourceEl = summaryPanel.querySelector('.ns-source');
    if (sourceEl) {
      const sourceText = { github: '線上即時', cache: '本地快取（沒網路？）', bundled: '內建（首次無網）' }[dbSource] || '?';
      const updatedText = (DB && DB.updated) ? `價目更新：${DB.updated}　` : '';
      const fetchTimeText = dbFetchedAt ? `同步：${new Date(dbFetchedAt).toLocaleString('zh-TW', { hour12: false })}` : '';
      sourceEl.innerHTML = `${updatedText}資料來源：<b>${sourceText}</b>　${fetchTimeText}`;
    }

    const stats = summaryPanel.querySelector('.ns-stats');
    stats.innerHTML = `
      <span class="ns-stat ns-stat-total">共 ${summary.total} 項</span>
      <span class="ns-stat ns-stat-ok">✓ ${summary.ok} 正確</span>
      <span class="ns-stat ns-stat-warn">⚠ ${summary.warn} 微差/劃線</span>
      <span class="ns-stat ns-stat-mismatch">✗ ${summary.mismatch} 異常</span>
      <span class="ns-stat ns-stat-unknown">? ${summary.unknown} 未對</span>`;

    const list = summaryPanel.querySelector('.ns-list');
    const bad = summary.items.filter(it => it.status !== 'ok');
    if (bad.length === 0) {
      list.innerHTML = '<div class="ns-empty">🎉 全部商品價格都正確！</div>';
    } else {
      const iconMap = { warn: '⚠', mismatch: '✗', unknown: '?' };
      list.innerHTML = bad.map(it => {
        const lines = [];
        if (it.expectedOfficial != null) {
          const ok = it.officialOk;
          const dot = ok ? '✓' : '✗';
          const cls = ok ? 'ns-pass' : 'ns-fail';
          lines.push(`<span class="${cls}">${dot} 官方售價 應 NT$${it.expectedOfficial}　現 ${it.actualOfficial != null ? 'NT$'+it.actualOfficial : '—'}${!ok && it.actualOfficial != null ? `（差${fmtDiff(it.officialDiff)}）` : ''}</span>`);
        }
        if (it.expectedSale != null) {
          const ok = it.saleOk;
          const dot = ok ? '✓' : '✗';
          const cls = ok ? 'ns-pass' : 'ns-fail';
          lines.push(`<span class="${cls}">${dot} 團購價 應 NT$${it.expectedSale}　現 ${it.actualSale != null ? 'NT$'+it.actualSale : '—'}${!ok && it.actualSale != null ? `（差${fmtDiff(it.saleDiff)}）` : ''}</span>`);
        }
        return `
          <div class="ns-item ns-item--${it.status}">
            <div class="ns-item-title">${iconMap[it.status] || '?'} ${escapeHtml(it.title)}</div>
            <div class="ns-item-detail">${lines.join('<br>')}</div>
            <div class="ns-item-formula">${escapeHtml(it.formula)}</div>
          </div>`;
      }).join('');
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function exportCsv() {
    const header = ['狀態', '類別', '商品名稱', '規格', '件數', '賣場團購價', '應為團購價', '團購價差', '賣場劃線價', '應為官方售價', '劃線價差', '判斷依據'];
    const statusLabel = { ok: '正確', warn: '微差/劃線', mismatch: '異常', unknown: '未對' };
    const rows = summary.items.map(it => [
      statusLabel[it.status] || it.status,
      it.category || '',
      it.title,
      it.spec || '',
      it.qty || 1,
      it.actualSale ?? '',
      it.expectedSale ?? '',
      it.saleDiff ?? '',
      it.actualOfficial ?? '',
      it.expectedOfficial ?? '',
      it.officialDiff ?? '',
      it.formula
    ]);
    const csv = [header, ...rows].map(row =>
      row.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')
    ).join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nisoro_price_check_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function toggleOnlyBad() {
    document.body.classList.toggle('nisoro-only-bad');
  }

  async function refetchAndRecheck() {
    const btn = summaryPanel && summaryPanel.querySelector('.ns-refetch');
    if (btn) { btn.textContent = '⏳ 同步中…'; btn.disabled = true; }
    const result = await loadDB();
    if (result && result.data) {
      DB = result.data;
      dbSource = result.source;
      dbFetchedAt = result.ts;
    }
    if (btn) { btn.textContent = '🔄 同步資料'; btn.disabled = false; }
    checkAll();
  }

  // ================ 啟動 ================

  async function init() {
    const result = await loadDB();
    if (!result || !result.data) {
      console.error('[Nisoro] 無法載入價目資料庫');
      return;
    }
    DB = result.data;
    dbSource = result.source;
    dbFetchedAt = result.ts;
    console.log(`[Nisoro v1.2.10] 資料來源：${dbSource}　常溫${DB.supplements.length} / 組合${DB.combos.length} / 冷凍${DB.frozen.length} / 燕麥${DB.oats_flavors.length}味${DB.oats_packages.length}組`);

    checkAll();
    const target = document.body;
    let timer = null;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const cards = findProductCards();
        if (cards.length > summary.total || cards.some(c => !c.querySelector('.nisoro-badge'))) {
          checkAll();
        }
      }, 500);
    }).observe(target, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    setTimeout(init, 600);
  }
})();
