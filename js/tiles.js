// 牌の表記・変換ユーティリティ
// 内部表記は MJAI に準拠: 1m 9m 1p..9p 1s..9s E S W N P F C、赤は 5pr/5sr、金は 5pg/5sg（アプリ独自）。
// kind は 34 種インデックス（0-8 萬子, 9-17 筒子, 18-26 索子, 27-33 東南西北白發中）。

export const HONORS = ['E', 'S', 'W', 'N', 'P', 'F', 'C'];
export const HONOR_JA = { E: '東', S: '南', W: '西', N: '北', P: '白', F: '發', C: '中' };
const SUIT_JA = { m: '萬', p: '筒', s: '索' };
const KANJI_NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

// 三麻で使う 27 種（二萬〜八萬を除く）
export const SANMA_KINDS = [0, 8, ...range(9, 34)];

function range(a, b) { const r = []; for (let i = a; i < b; i++) r.push(i); return r; }

export function kindToTile(k) {
  if (k < 9) return (k + 1) + 'm';
  if (k < 18) return (k - 8) + 'p';
  if (k < 27) return (k - 17) + 's';
  return HONORS[k - 27];
}

export function isValidTile(t) {
  return typeof t === 'string' && /^([1-9][mps]|[1-9][ps][rg]|5m[rg]|[ESWNPFC])$/.test(t) && kindOf(t) >= 0;
}

export function kindOf(t) {
  if (typeof t !== 'string' || !t) return -1;
  const h = HONORS.indexOf(t);
  if (h >= 0) return 27 + h;
  const n = Number(t[0]), s = t[1];
  if (!(n >= 1 && n <= 9)) return -1;
  if (s === 'm') return n - 1;
  if (s === 'p') return 8 + n;
  if (s === 's') return 17 + n;
  return -1;
}

export const baseOf = t => (t && t.length === 3 ? t.slice(0, 2) : t);
export const isRed = t => typeof t === 'string' && t.length === 3 && t[2] === 'r';
export const isGold = t => typeof t === 'string' && t.length === 3 && t[2] === 'g';
export const isHonor = k => k >= 27;
export const isTerminal = k => k < 27 && (k % 9 === 0 || k % 9 === 8);
export const isYaochu = k => isHonor(k) || isTerminal(k);
export const suitOf = k => (k < 27 ? 'mps'[Math.floor(k / 9)] : 'z');
export const numOf = k => (k < 27 ? (k % 9) + 1 : 0);
export const isSanmaKind = k => k === 0 || k >= 8;

export function label(t) {
  if (!t) return '';
  if (HONOR_JA[t]) return HONOR_JA[t];
  const prefix = isRed(t) ? '赤' : isGold(t) ? '金' : '';
  return prefix + t[0] + SUIT_JA[t[1]];
}

// 縦書き用など短い表記
export function shortLabel(t) {
  if (HONOR_JA[t]) return HONOR_JA[t];
  const k = kindOf(t);
  if (k < 9) return KANJI_NUM[k] + (isRed(t) ? '赤' : '');
  return t[0] + SUIT_JA[t[1]];
}

export function sortKey(t) {
  const k = kindOf(t);
  return k * 4 + (isRed(t) ? 1 : isGold(t) ? 2 : 0);
}
export const sortTiles = a => a.slice().sort((x, y) => sortKey(x) - sortKey(y));

// 三麻のドラ表示牌 → ドラ（1萬→9萬, 9萬→1萬）
export function doraKindFromIndicator(k) {
  if (k === 0) return 8;
  if (k === 8) return 0;
  if (k < 27) { const s = Math.floor(k / 9) * 9; return s + ((k - s + 1) % 9); }
  if (k <= 30) return 27 + ((k - 27 + 1) % 4);
  return 31 + ((k - 31 + 1) % 3);
}

// アプリ表記 → MJAI 表記（金は MJAI に存在しないので通常牌へ。呼び出し側で警告を出す）
export function toMjai(t) {
  if (isGold(t)) return baseOf(t);
  return t;
}
export function fromMjai(t) {
  if (t === '?' || t == null) return null;
  if (!isValidTile(t)) throw new Error('MJAI牌表記が不正: ' + t);
  return t;
}

// v0.1 の表記（0p/0s、"123p 4s E" 形式）を読み込むための互換パーサー
export function parseLegacy(str) {
  const out = [];
  const s = String(str || '').replace(/　/g, ' ').trim();
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[\s,]/.test(c)) { i++; continue; }
    const m = s.slice(i).match(/^([0-9]+)([mps])/);
    if (m) {
      for (const d of m[1]) out.push(d === '0' ? '5' + m[2] + 'r' : d + m[2]);
      i += m[0].length;
    } else if (/[ESWNPFC]/.test(c)) {
      let t = c; i++;
      out.push(t);
    } else if (c === '*') {
      if (out.length) out[out.length - 1] = { tile: out[out.length - 1], called: true };
      i++;
    } else throw new Error('不明な牌表記: ' + s.slice(i));
  }
  return out;
}

export function counts34(tiles) {
  const c = new Array(34).fill(0);
  for (const t of tiles) { const k = kindOf(t); if (k >= 0) c[k]++; }
  return c;
}

// 画像ファイル名（FluffyStuff/riichi-mahjong-tiles, CC0）
const FACE = { E: 'Ton', S: 'Nan', W: 'Shaa', N: 'Pei', P: 'Haku', F: 'Hatsu', C: 'Chun' };
export function faceFile(t) {
  if (FACE[t]) return FACE[t];
  const suit = { m: 'Man', p: 'Pin', s: 'Sou' }[t[1]];
  return suit + t[0] + (isRed(t) ? '-Dora' : '');
}
