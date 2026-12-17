// 局面データ構造・検証・v0.1 互換読み込み
import { kindOf, baseOf, isValidTile, parseLegacy, counts34, isRed, isGold, label, kindToTile } from './tiles.js';
import { tileLimits } from './rules.js';

export const SEAT_NAMES = ['自家', '下家', '上家'];
export const WIND_JA = ['東', '南', '西'];
export const STATE_KEY = 'sanmalab-state-v2';
export const SLOTS_KEY = 'sanmalab-slots-v2';
export const LEGACY_KEY = 'sanmalab-v1';

export function emptyPlayer(score = 35000) {
  return { score, riichi: false, nuki: 0, river: [], melds: [] };
}

export function emptyState(startPoints = 35000) {
  return {
    version: 2,
    table: { bakaze: 'E', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, dora: [], remaining: null },
    hand: [],          // 自家の手牌（ツモ牌を除く）
    tsumo: null,       // 自家のツモ牌（打牌前の分析時）
    players: [emptyPlayer(startPoints), emptyPlayer(startPoints), emptyPlayer(startPoints)],
    analysis: { phase: 'discard', callTile: null, callFrom: 2 },
    agari: { tsumo: false, ippatsu: false, haitei: false, rinshan: false, chankan: false, ura: [] },
  };
}

// 席 p の自風（0=東, 1=南, 2=西）。手番順は 自家→下家→上家。
export const seatWind = (state, p) => (p - state.table.oya + 3) % 3;
export const windKind = w => 27 + w;

export function playerLabel(state, p) {
  return SEAT_NAMES[p] + '（' + WIND_JA[seatWind(state, p)] + '家）';
}

export function ranks(state) {
  const scores = state.players.map((pl, i) => ({ i, s: Number(pl.score) || 0 }));
  // 同点は起家に近い順（起家 = 東1局の親。ここでは現在の局から逆算）
  const startOya = ((state.table.oya - (state.table.kyoku - 1)) % 3 + 3) % 3;
  scores.sort((a, b) => b.s - a.s || ((a.i - startOya + 3) % 3) - ((b.i - startOya + 3) % 3));
  const r = [0, 0, 0];
  scores.forEach((x, idx) => { r[x.i] = idx + 1; });
  return r;
}

// 自家の手牌（ツモ含む）
export const fullHand = s => (s.tsumo ? [...s.hand, s.tsumo] : s.hand.slice());

// 見えている牌（自家視点）
export function visibleTiles(s) {
  const out = [...fullHand(s), ...s.table.dora];
  s.players.forEach((pl, p) => {
    for (const r of pl.river) if (r.calledBy == null || !s.players[r.calledBy]?.melds.some(m=>m.from===p && m.type!=='ankan' && m.tiles.includes(r.t))) out.push(r.t);
    for (const m of pl.melds) out.push(...m.tiles);
    for (let i = 0; i < pl.nuki; i++) out.push('N');
  });
  return out;
}

// 牌の枚数整合性チェック。errors は計算を止める、warnings は表示のみ。
export function validate(s, rules) {
  const errors = [], warnings = [];
  const tiles = visibleTiles(s);
  const c = counts34(tiles);
  for (let k = 0; k < 34; k++) {
    if (c[k] > 4) errors.push(label(kindToTile(k)) + ' が ' + c[k] + ' 枚あります（最大4枚）');
    if (k > 0 && k < 8 && c[k]) errors.push(label(kindToTile(k)) + ' は三麻では使いません');
  }
  const lim = tileLimits(rules);
  for (const t of Object.keys(lim)) {
    const n = tiles.filter(x => x === t).length;
    if (n > lim[t]) errors.push(label(t) + ' が ' + n + ' 枚（ルール上 ' + lim[t] + ' 枚）');
  }
  for (const base of ['5p', '5s']) {
    const special = (lim[base + 'r'] || 0) + (lim[base + 'g'] || 0);
    if (tiles.filter(t=>t===base).length > 4-special) errors.push('通常の'+label(base)+'は'+(4-special)+'枚までです');
    if (special > 4) errors.push(label(base) + ' の赤・金の合計が4枚を超えています');
  }
  s.players.forEach((pl, p) => {
    if (pl.melds.length > 4) errors.push(SEAT_NAMES[p] + ' の副露が4組を超えています');
    if (pl.nuki > 4) errors.push(SEAT_NAMES[p] + ' の北抜きが4枚を超えています');
    const calledCount = pl.river.filter(r => r.calledBy != null).length;
    for (const [q, other] of s.players.entries()) {
      if (q === p) continue;
      const fromP = other.melds.filter(m => m.from === p && (m.type === 'pon' || m.type === 'minkan' || m.type === 'kakan')).length;
      const marked = pl.river.filter(r => r.calledBy === q).length;
      if (marked !== fromP) warnings.push(SEAT_NAMES[p] + 'の河で' + SEAT_NAMES[q] + 'に鳴かれた牌（' + marked + '枚）と、' + SEAT_NAMES[q] + 'の副露（' + SEAT_NAMES[p] + 'から' + fromP + '組）が一致しません');
    }
    if (pl.nuki && !rules.nukiEnabled) errors.push('北抜きなしの設定です。北抜き数かルールを変更してください');
    for (const m of pl.melds) {
      if (!m.tiles.every(x=>kindOf(x)===kindOf(m.tiles[0])) || m.from===p) errors.push(SEAT_NAMES[p]+'の副露の構成・相手を確認してください');
    }
    for(const r of pl.river) if(r.calledBy!=null && !s.players[r.calledBy]?.melds.some(m=>m.from===p && m.type!=='ankan' && m.tiles.includes(r.t))) warnings.push(SEAT_NAMES[p]+'の鳴かれた'+label(r.t)+'に対応する副露がありません');
    if (calledCount > 8) errors.push(SEAT_NAMES[p] + ' の鳴かれた牌が多すぎます');
    const riichiMarks = pl.river.filter(r => r.riichi).length;
    if (riichiMarks > 1) errors.push(SEAT_NAMES[p] + ' のリーチ宣言牌が複数あります');
    if (pl.riichi && riichiMarks === 0) warnings.push(SEAT_NAMES[p] + ' はリーチ中ですが宣言牌が未指定です');
    if (!pl.riichi && riichiMarks) warnings.push(SEAT_NAMES[p] + ' に宣言牌がありますがリーチがオフです');
    if (pl.riichi && pl.melds.some(m => m.type !== 'ankan')) errors.push(SEAT_NAMES[p] + ' は副露中なのにリーチになっています');
  });
  const handCount = fullHand(s).length + 3 * s.players[0].melds.length;
  if (s.hand.length && handCount > 14) errors.push('自家の手牌が多すぎます（' + handCount + '枚相当）');
  if (s.table.dora.length > 5) errors.push('ドラ表示牌は5枚まで');
  const kans = s.players.reduce((a, pl) => a + pl.melds.filter(m => m.type !== 'pon').length, 0);
  if (s.table.dora.length && s.table.dora.length !== 1 + kans) warnings.push('ドラ表示牌 ' + s.table.dora.length + ' 枚 / カン ' + kans + ' 回（通常は 1+カン数 枚）');
  return { errors, warnings, ok: errors.length === 0 };
}

// 公開情報から推定した残りツモ枚数（三麻の山 55 枚想定）
export function estimateRemaining(s) {
  let draws = 0;
  s.players.forEach((pl, p) => {
    // 打牌数 ≒ ツモ数（鳴いた後の打牌はツモなし）。北抜き・カンの嶺上ツモも山を減らす。
    const calls = pl.melds.filter(m => m.type === 'pon' || m.type === 'minkan' || m.type === 'kakan').length;
    draws += pl.river.length - calls + pl.nuki + pl.melds.filter(m => m.type !== 'pon').length;
  });
  if (s.tsumo) draws += 1;
  return Math.min(55,Math.max(0, 55 - draws));
}

function migrateTiles(str) {
  return parseLegacy(str).map(x => (typeof x === 'string' ? x : x.tile));
}

// v0.1 の保存データを v0.2 形式に変換
export function migrateV1(v1) {
  const s = emptyState();
  const W = { 東: 'E', 南: 'S', 西: 'W' };
  s.table.bakaze = W[v1.round] || 'E';
  s.table.kyoku = Number(v1.kyoku) || 1;
  s.table.honba = Number(v1.honba) || 0;
  s.table.kyotaku = Number(v1.kyotaku) || 0;
  const selfWind = { 東: 0, 南: 1, 西: 2 }[v1.wind] ?? 0;
  s.table.oya = (3 - selfWind) % 3;
  s.table.remaining = v1.remaining === '' || v1.remaining == null ? null : Number(v1.remaining);
  s.table.dora = migrateTiles(v1.dora);
  const hand = migrateTiles(v1.hand);
  s.hand = hand;
  // v0.1 の players 配列: 0=自家, 1=下家, 2=上家
  for (const p of [0, 1, 2]) {
    const pl = s.players[p];
    pl.score = Number(v1['score' + p] ?? 35000);
    pl.nuki = Number(v1['north' + p]) || 0;
    pl.riichi = Boolean(v1['reach' + p]);
    pl.river = parseLegacy(v1['river' + p] || '').map(x => (typeof x === 'string' ? { t: x, tsumogiri: false, riichi: false, calledBy: null } : { t: x.tile, tsumogiri: false, riichi: false, calledBy: -1 }));
    pl.melds = String(v1['meld' + p] || '').trim().split(/\s+/).filter(Boolean).map(g => {
      const tiles = migrateTiles(g);
      return { type: tiles.length === 4 ? 'ankan' : 'pon', tiles, from: null };
    });
  }
  // v0.1 では鳴いた相手が不明。calledBy=-1（不明）を null に戻し警告で知らせる
  for (const pl of s.players) for (const r of pl.river) if (r.calledBy === -1) r.calledBy = null, r.legacyCalled = true;
  if (s.hand.length === 14 - 3*s.players[0].melds.length) s.tsumo=s.hand.pop();
  if (v1.phase === 'call') {
    s.analysis.phase = 'call';
    s.analysis.callTile = migrateTiles(v1.calltile)[0] || null;
    s.analysis.callFrom = Number(v1.caller) === 1 ? 1 : 2;
  }
  return s;
}

export function sanitizeState(raw) {
  const s = emptyState();
  if (!raw || typeof raw !== 'object') return s;
  const t = raw.table || {};
  s.table.bakaze = ['E', 'S', 'W'].includes(t.bakaze) ? t.bakaze : 'E';
  s.table.kyoku = clampInt(t.kyoku, 1, 3, 1);
  s.table.honba = clampInt(t.honba, 0, 99, 0);
  s.table.kyotaku = clampInt(t.kyotaku, 0, 99, 0);
  s.table.oya = clampInt(t.oya, 0, 2, 0);
  s.table.dora = tileList(t.dora).slice(0, 5);
  s.table.remaining = t.remaining == null || t.remaining === '' ? null : clampInt(t.remaining, 0, 55, null);
  s.hand = tileList(raw.hand).slice(0, 14);
  s.tsumo = isValidTile(raw.tsumo) ? raw.tsumo : null;
  (raw.players || []).slice(0, 3).forEach((pl, p) => {
    const d = s.players[p];
    d.score = Number.isFinite(Number(pl.score)) ? Number(pl.score) : 35000;
    d.riichi = Boolean(pl.riichi);
    d.nuki = clampInt(pl.nuki, 0, 4, 0);
    d.river = (pl.river || []).filter(r => r && isValidTile(r.t)).map(r => ({ t: r.t, legacyCalled:Boolean(r.legacyCalled), tsumogiri: Boolean(r.tsumogiri), riichi: Boolean(r.riichi), calledBy: [0, 1, 2].includes(r.calledBy) ? r.calledBy : null }));
    d.melds = (pl.melds || []).filter(m => m && ['pon', 'minkan', 'ankan', 'kakan'].includes(m.type)).map(m => ({ type: m.type, tiles: tileList(m.tiles), from: [0, 1, 2].includes(m.from) ? m.from : null })).filter(m => m.tiles.length === (m.type === 'pon' ? 3 : 4));
  });
  const a = raw.analysis || {};
  s.analysis.phase = a.phase === 'call' ? 'call' : 'discard';
  s.analysis.callTile = isValidTile(a.callTile) ? a.callTile : null;
  s.analysis.callFrom = [1, 2].includes(a.callFrom) ? a.callFrom : 2;
  const g = raw.agari || {};
  s.agari = { tsumo: !!g.tsumo, ippatsu: !!g.ippatsu, haitei: !!g.haitei, rinshan: !!g.rinshan, chankan: !!g.chankan, ura: tileList(g.ura).slice(0, 5) };
  return s;
}

function tileList(a) { return Array.isArray(a) ? a.filter(isValidTile) : []; }
function clampInt(v, lo, hi, def) { const n = Math.trunc(Number(v)); return Number.isFinite(n) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, n)) : def; }

export function sameKind(a, b) { return kindOf(a) === kindOf(b); }
export { baseOf, isRed, isGold };
