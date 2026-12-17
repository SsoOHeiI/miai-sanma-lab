// シャンテン数・受け入れ計算（34種カウント配列）
import { isYaochu } from './tiles.js';

const memo = new Map();

// 一般形シャンテン（open = 副露・暗槓の面子数）
export function normalShanten(c, open = 0) {
  const key = c.join('') + '|' + open;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const need = 4 - open;
  const a = c.slice();
  let best = 8;
  // 雀頭候補を先に決めてから面子・塔子を最大化
  const evalBlocks = (pair) => {
    let m = 0, t = 0, bestLocal = -1;
    const rec = (i) => {
      while (i < 34 && a[i] === 0) i++;
      if (i >= 34) {
        const mm = Math.min(m, need);
        const tt = Math.min(t, need - mm);
        const v = 2 * mm + tt;
        if (v > bestLocal) bestLocal = v;
        return;
      }
      const suitEnd = i < 27 ? Math.floor(i / 9) * 9 + 8 : -1;
      // 刻子
      if (a[i] >= 3) { a[i] -= 3; m++; rec(i); m--; a[i] += 3; }
      // 順子
      if (i < 27 && i + 2 <= suitEnd && a[i + 1] && a[i + 2]) { a[i]--; a[i + 1]--; a[i + 2]--; m++; rec(i); m--; a[i]++; a[i + 1]++; a[i + 2]++; }
      // 対子（塔子として）
      if (a[i] >= 2) { a[i] -= 2; t++; rec(i); t--; a[i] += 2; }
      // 両面・辺張
      if (i < 27 && i + 1 <= suitEnd && a[i + 1]) { a[i]--; a[i + 1]--; t++; rec(i); t--; a[i]++; a[i + 1]++; }
      // 嵌張
      if (i < 27 && i + 2 <= suitEnd && a[i + 2]) { a[i]--; a[i + 2]--; t++; rec(i); t--; a[i]++; a[i + 2]++; }
      // 孤立牌として外す
      const save = a[i]; a[i] = 0; rec(i + 1); a[i] = save;
    };
    rec(0);
    return 8 - 2 * open - bestLocal - (pair ? 1 : 0);
  };
  best = Math.min(best, evalBlocks(false));
  for (let i = 0; i < 34; i++) {
    if (a[i] >= 2) { a[i] -= 2; best = Math.min(best, evalBlocks(true)); a[i] += 2; }
  }
  if (memo.size > 200000) memo.clear();
  memo.set(key, best);
  return best;
}

export function chiitoiShanten(c) {
  let pairs = 0, kinds = 0;
  for (let i = 0; i < 34; i++) { if (c[i] >= 1) kinds++; if (c[i] >= 2) pairs++; }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

export function kokushiShanten(c) {
  let kinds = 0, pair = 0;
  for (let i = 0; i < 34; i++) if (isYaochu(i) && c[i]) { kinds++; if (c[i] >= 2) pair = 1; }
  return 13 - kinds - pair;
}

export function shanten(c, open = 0) {
  let s = normalShanten(c, open);
  if (open === 0) s = Math.min(s, chiitoiShanten(c), kokushiShanten(c));
  return s;
}

// 受け入れ：手牌（13 - 3*open 枚想定）に対し、引いてシャンテンが下がる牌種と残り枚数
export function ukeire(c, open, visible, kinds) {
  const s = shanten(c, open);
  const waits = [];
  let total = 0;
  for (const k of kinds) {
    if (c[k] >= 4) continue;
    c[k]++;
    const ns = shanten(c, open);
    c[k]--;
    if (ns < s) {
      const left = Math.max(0, 4 - visible[k]);
      waits.push({ kind: k, left });
      total += left;
    }
  }
  return { shanten: s, waits, total };
}
