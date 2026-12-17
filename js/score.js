// 和了形の役・符・点数計算（三人麻雀）
import { kindOf, counts34, isRed, isGold, isHonor, isTerminal, isYaochu, doraKindFromIndicator } from './tiles.js';

const DRAGONS = [31, 32, 33];
const WINDS = [27, 28, 29, 30];
const GREEN = new Set([19, 20, 21, 23, 25, 32]); // 2,3,4,6,8索 + 發

const ceil100 = x => Math.ceil(x / 100) * 100;

// 雀頭＋面子分解（閉じた部分のみ）。返り値: [{pair, sets:[{type:'seq'|'tri', kind}]}]
export function decompose(c, needSets) {
  const out = [];
  const a = c.slice();
  const sets = [];
  const rec = (i) => {
    while (i < 34 && a[i] === 0) i++;
    if (i >= 34) { if (sets.length === needSets) out.push(sets.slice()); return; }
    if (sets.length >= needSets) return;
    if (a[i] >= 3) { a[i] -= 3; sets.push({ type: 'tri', kind: i }); rec(i); sets.pop(); a[i] += 3; }
    if (i < 27 && i % 9 <= 6 && a[i + 1] && a[i + 2]) {
      a[i]--; a[i + 1]--; a[i + 2]--; sets.push({ type: 'seq', kind: i }); rec(i); sets.pop(); a[i]++; a[i + 1]++; a[i + 2]++;
    }
  };
  for (let p = 0; p < 34; p++) {
    if (a[p] < 2) continue;
    a[p] -= 2;
    const before = out.length;
    rec(0);
    for (let j = before; j < out.length; j++) out[j] = { pair: p, sets: out[j] };
    a[p] += 2;
  }
  // 重複除去
  const seen = new Set();
  return out.filter(d => { const k = d.pair + ':' + d.sets.map(s => s.type + s.kind).sort().join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}

export function isAgariShape(c, openSets) {
  if (decompose(c, 4 - openSets).length) return true;
  if (openSets === 0) {
    let pairs = 0; for (let i = 0; i < 34; i++) { if (c[i] === 2) pairs++; else if (c[i] !== 0) { pairs = -99; break; } }
    if (pairs === 7) return true;
    if (kokushiMatch(c)) return true;
  }
  return false;
}

function kokushiMatch(c) {
  let pair = false;
  for (let i = 0; i < 34; i++) {
    if (isYaochu(i)) { if (!c[i]) return false; if (c[i] === 2) pair = true; else if (c[i] !== 1) return false; }
    else if (c[i]) return false;
  }
  return pair;
}

function yakuhaiValue(kind, ctx) {
  let v = 0;
  if (DRAGONS.includes(kind)) v++;
  if (kind === ctx.bakaze) v++;
  if (kind === ctx.jikaze) v++;
  if (kind === 30 && ctx.rules.kitaYakuhai && ctx.bakaze !== 30 && ctx.jikaze !== 30) v++;
  return v;
}

function countDora(allTiles, ctx) {
  const r = { dora: 0, aka: 0, gold: 0, ura: 0, nuki: 0 };
  const kinds = allTiles.map(kindOf);
  const nukiKinds = new Array(ctx.nuki).fill(30);
  for (const ind of ctx.doraIndicators) {
    const d = doraKindFromIndicator(kindOf(ind));
    r.dora += kinds.filter(k => k === d).length + nukiKinds.filter(k => k === d).length;
  }
  if (ctx.riichi) for (const ind of ctx.uraIndicators) {
    const d = doraKindFromIndicator(kindOf(ind));
    r.ura += kinds.filter(k => k === d).length + nukiKinds.filter(k => k === d).length;
  }
  r.aka = allTiles.filter(isRed).length;
  r.gold = allTiles.filter(isGold).length * ctx.rules.goldHan;
  r.nuki = ctx.rules.nukiEnabled ? ctx.nuki * ctx.rules.nukiHan : 0;
  return r;
}

/**
 * 和了点の計算。
 * input: { closed:[牌…和了牌を含む], melds:[{type:'pon'|'minkan'|'ankan'|'kakan', tiles:[…]}], winTile, tsumo,
 *   riichi:0|1|2, ippatsu, haitei, rinshan, chankan, tenhou, chiihou, bakaze(kind), jikaze(kind),
 *   doraIndicators, uraIndicators, nuki, honba, kyotaku, rules }
 */
export function scoreHand(input) {
  const rules = input.rules;
  const ctx = {
    rules, bakaze: input.bakaze, jikaze: input.jikaze, nuki: input.nuki || 0,
    doraIndicators: input.doraIndicators || [], uraIndicators: input.uraIndicators || [],
    riichi: input.riichi || 0,
  };
  const melds = input.melds || [];
  const openSets = melds.length;
  const menzen = melds.every(m => m.type === 'ankan');
  const c = counts34(input.closed);
  const w = kindOf(input.winTile);
  if (input.closed.length + 3 * openSets !== 14) return { error: '和了形の枚数が不正です' };
  if (ctx.riichi && !menzen) return { error: '副露中はリーチできません' };
  if (input.haitei && (input.rinshan || input.chankan)) return {error:'海底・河底と嶺上・槍槓は同時に指定できません'};
  const meldSets = melds.map(m => ({ type: 'tri', kind: kindOf(m.tiles[0]), open: m.type !== 'ankan', kan: m.type !== 'pon', meld: true }));
  const allTiles = [...input.closed, ...melds.flatMap(m => m.tiles)];
  const dora = countDora(allTiles, ctx);
  const doraHan = dora.dora + dora.aka + dora.gold + dora.ura + dora.nuki;

  const candidates = [];
  const situational = [];
  if (ctx.riichi === 2) situational.push(['ダブル立直', 2]); else if (ctx.riichi === 1) situational.push(['立直', 1]);
  if (ctx.riichi && input.ippatsu) situational.push(['一発', 1]);
  if (menzen && input.tsumo) situational.push(['門前清自摸和', 1]);
  if (input.haitei) situational.push([input.tsumo ? '海底摸月' : '河底撈魚', 1]);
  if (input.rinshan && input.tsumo) situational.push(['嶺上開花', 1]);
  if (input.chankan && !input.tsumo) situational.push(['槍槓', 1]);

  const situationalYakuman = [];
  if (input.tenhou) situationalYakuman.push(['天和', 1]);
  if (input.chiihou) situationalYakuman.push(['地和', 1]);

  const allKinds = allTiles.map(kindOf);
  const tsuuiisou = allKinds.every(isHonor);
  const chinroutou = allKinds.every(isTerminal);
  const ryuuiisou = allKinds.every(k => GREEN.has(k));
  const dbl = rules.doubleYakuman ? 2 : 1;

  // 国士無双
  if (openSets === 0 && kokushiMatch(c)) {
    const ym = [...situationalYakuman, c[w] === 2 ? ['国士無双十三面', dbl] : ['国士無双', 1]];
    candidates.push(finishYakuman(ym, input, rules));
  }
  // 七対子
  let pairCount = 0, chiitoi = openSets === 0;
  for (let i = 0; i < 34; i++) { if (c[i] === 2) pairCount++; else if (c[i]) chiitoi = false; }
  chiitoi = chiitoi && pairCount === 7;
  if (chiitoi) {
    const ym = [...situationalYakuman];
    if (tsuuiisou) ym.push(['字一色', 1]);
    if (ym.length) candidates.push(finishYakuman(ym, input, rules));
    else {
      const yaku = [...situational, ['七対子', 2]];
      addColorYaku(yaku, allKinds, true);
      if (allKinds.every(k => !isYaochu(k))) yaku.push(['断幺九', 1]);
      if (allKinds.every(isYaochu)) yaku.push(['混老頭', 2]);
      candidates.push(finishNormal(yaku, 25, dora, doraHan, input, rules));
    }
  }

  for (const d of decompose(c, 4 - openSets)) {
    // 和了牌の位置（どのブロックで和了したか）ごとに評価
    const closedSets = d.sets.map(s => ({ ...s, open: false, kan: false }));
    const placements = [];
    if (d.pair === w) placements.push({ wait: 'tanki', idx: -1 });
    closedSets.forEach((s, idx) => {
      if (s.type === 'tri' && s.kind === w) placements.push({ wait: 'shanpon', idx });
      if (s.type === 'seq' && w >= s.kind && w <= s.kind + 2) {
        const pos = w - s.kind, n = s.kind % 9;
        let wait = 'ryanmen';
        if (pos === 1) wait = 'kanchan';
        else if ((pos === 2 && n === 0) || (pos === 0 && n === 6)) wait = 'penchan';
        placements.push({ wait, idx });
      }
    });
    for (const pl of placements) {
      const sets = closedSets.map((s, i) => (i === pl.idx && pl.wait === 'shanpon' && !input.tsumo ? { ...s, open: true, ronTri: true } : s));
      const full = [...sets, ...meldSets];
      candidates.push(evaluate(d.pair, full, pl.wait, { input, ctx, menzen, situational, situationalYakuman, dora, doraHan, allKinds, tsuuiisou, chinroutou, ryuuiisou, dbl, c, w, rules }));
    }
  }
  if (candidates.length && !candidates.some(r=>r?.yakuman || r?.yaku?.length)) return {error:'役なし',noYaku:true,dora};
  const valid = candidates.filter(r=>r?.yakuman || r?.yaku?.length);
  if (!valid.length) return { error: '和了形ではありません' };
  valid.sort((a, b) => (b.total - a.total) || (b.han - a.han) || (b.fu - a.fu));
  const best = valid[0];
  if (!best.yakuman && !best.yaku.length) return { error: '役なし', noYaku: true, dora };
  return best;
}

function addColorYaku(yaku, kinds, closed) {
  const suits = new Set(kinds.filter(k => k < 27).map(k => Math.floor(k / 9)));
  const hasHonor = kinds.some(isHonor);
  if (suits.size === 1 && !hasHonor) yaku.push(['清一色', closed ? 6 : 5]);
  else if (suits.size === 1 && hasHonor) yaku.push(['混一色', closed ? 3 : 2]);
}

function evaluate(pair, sets, wait, env) {
  const { input, ctx, menzen, situational, situationalYakuman, dora, doraHan, allKinds, dbl, rules } = env;
  const tri = sets.filter(s => s.type === 'tri');
  const seq = sets.filter(s => s.type === 'seq');
  const concealedTri = tri.filter(s => !s.open).length;
  const kans = sets.filter(s => s.kan).length;

  // 役満
  const ym = [...situationalYakuman];
  const dragonsTri = DRAGONS.filter(k => tri.some(s => s.kind === k)).length;
  const windsTri = WINDS.filter(k => tri.some(s => s.kind === k)).length;
  if (concealedTri === 4) ym.push(wait === 'tanki' ? ['四暗刻単騎', dbl] : ['四暗刻', 1]);
  if (dragonsTri === 3) ym.push(['大三元', 1]);
  if (windsTri === 4) ym.push(['大四喜', dbl]);
  else if (windsTri === 3 && WINDS.includes(pair)) ym.push(['小四喜', 1]);
  if (env.tsuuiisou) ym.push(['字一色', 1]);
  if (env.chinroutou) ym.push(['清老頭', 1]);
  if (env.ryuuiisou) ym.push(['緑一色', 1]);
  if (kans === 4) ym.push(['四槓子', 1]);
  if (menzen && sets.every(s => !s.meld)) {
    const suit = allKinds[0] < 27 ? Math.floor(allKinds[0] / 9) : -1;
    if (suit >= 0 && allKinds.every(k => k < 27 && Math.floor(k / 9) === suit)) {
      const cc = env.c.slice(suit * 9, suit * 9 + 9);
      const base = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      if (cc.every((v, i) => v >= base[i])) {
        const extra = cc.findIndex((v, i) => v > base[i]);
        ym.push(extra === (env.w - suit * 9) ? ['純正九蓮宝燈', dbl] : ['九蓮宝燈', 1]);
      }
    }
  }
  if (ym.length) return finishYakuman(ym, input, rules);

  // 通常役
  const yaku = [...situational];
  const pairValue = yakuhaiValue(pair, ctx);
  const pinfu = menzen && seq.length === 4 && wait === 'ryanmen' && pairValue === 0;
  if (pinfu) yaku.push(['平和', 1]);
  const tanyao = allKinds.every(k => !isYaochu(k));
  if (tanyao && (menzen || rules.kuitan)) yaku.push(['断幺九', 1]);
  if (menzen) {
    const seqKinds = seq.map(s => s.kind).sort((a, b) => a - b);
    let peiko = 0; const used = new Array(seqKinds.length).fill(false);
    for (let i = 0; i < seqKinds.length; i++) for (let j = i + 1; j < seqKinds.length; j++) {
      if (!used[i] && !used[j] && seqKinds[i] === seqKinds[j]) { used[i] = used[j] = true; peiko++; }
    }
    if (peiko === 2) yaku.push(['二盃口', 3]); else if (peiko === 1) yaku.push(['一盃口', 1]);
  }
  for (const s of tri) {
    if (DRAGONS.includes(s.kind)) yaku.push(['役牌 ' + ['白', '發', '中'][s.kind - 31], 1]);
    if (s.kind === ctx.bakaze) yaku.push(['場風 ' + '東南西北'[s.kind - 27], 1]);
    if (s.kind === ctx.jikaze) yaku.push(['自風 ' + '東南西北'[s.kind - 27], 1]);
    if (s.kind === 30 && rules.kitaYakuhai && ctx.bakaze !== 30 && ctx.jikaze !== 30) yaku.push(['役牌 北', 1]);
  }
  // 三色同順・一気通貫
  for (let n = 0; n < 7; n++) if ([0, 9, 18].every(o => seq.some(s => s.kind === o + n))) { yaku.push(['三色同順', menzen ? 2 : 1]); break; }
  for (const o of [0, 9, 18]) if ([0, 3, 6].every(x => seq.some(s => s.kind === o + x))) { yaku.push(['一気通貫', menzen ? 2 : 1]); break; }
  // 三色同刻
  for (let n = 0; n < 9; n++) if ([0, 9, 18].every(o => tri.some(s => s.kind === o + n))) { yaku.push(['三色同刻', 2]); break; }
  const blockHasYaochu = s => (s.type === 'seq' ? (s.kind % 9 === 0 || s.kind % 9 === 6) : isYaochu(s.kind));
  const allBlocksYaochu = sets.every(blockHasYaochu) && isYaochu(pair);
  const honroutou = allKinds.every(isYaochu);
  if (honroutou) yaku.push(['混老頭', 2]);
  else if (allBlocksYaochu && seq.length) {
    if (allKinds.some(isHonor)) yaku.push(['混全帯幺九', menzen ? 2 : 1]);
    else yaku.push(['純全帯幺九', menzen ? 3 : 2]);
  }
  if (tri.length === 4) yaku.push(['対々和', 2]);
  if (concealedTri === 3) yaku.push(['三暗刻', 2]);
  if (kans === 3) yaku.push(['三槓子', 2]);
  if (dragonsTri === 2 && DRAGONS.includes(pair)) yaku.push(['小三元', 2]);
  addColorYaku(yaku, allKinds, menzen);
  // 清一色と混一色の重複除去
  if (yaku.some(y => y[0] === '清一色')) for (let i = yaku.length - 1; i >= 0; i--) if (yaku[i][0] === '混一色') yaku.splice(i, 1);

  // 符
  let fu;
  if (pinfu) fu = input.tsumo ? 20 : 30;
  else {
    fu = 20;
    if (menzen && !input.tsumo) fu += 10;
    if (input.tsumo) fu += 2;
    if (wait === 'kanchan' || wait === 'penchan' || wait === 'tanki') fu += 2;
    fu += 2 * pairValue;
    for (const s of tri) {
      let f = 2;
      if (isYaochu(s.kind)) f *= 2;
      if (!s.open) f *= 2;
      if (s.kan) f *= 4;
      fu += f;
    }
    if (!menzen && fu === 20) fu = 30; // 喰い平和形
    fu = Math.ceil(fu / 10) * 10;
  }
  return finishNormal(yaku, fu, dora, doraHan, input, rules, wait);
}

function finishNormal(yaku, fu, dora, doraHan, input, rules, wait) {
  const yakuHan = yaku.reduce((a, y) => a + y[1], 0);
  if (!yakuHan) return { yaku: [], han: 0, fu, total: -1, dora };
  const han = yakuHan + doraHan;
  let base, limit = '';
  if (han >= 13 && rules.kazoe) { base = 8000; limit = '数え役満'; }
  else if (han >= 11) { base = 6000; limit = '三倍満'; }
  else if (han >= 8) { base = 4000; limit = '倍満'; }
  else if (han >= 6) { base = 3000; limit = '跳満'; }
  else {
    base = fu * Math.pow(2, han + 2);
    if (han >= 5 || base >= 2000) { base = 2000; limit = '満貫'; }
    else if (rules.kiriage && ((han === 4 && fu === 30) || (han === 3 && fu === 60))) { base = 2000; limit = '満貫（切り上げ）'; }
  }
  const pay = payments(base, input, rules);
  const doraList = [];
  if (dora.dora) doraList.push(['ドラ', dora.dora]);
  if (dora.aka) doraList.push(['赤ドラ', dora.aka]);
  if (dora.gold) doraList.push(['金ドラ', dora.gold]);
  if (dora.ura) doraList.push(['裏ドラ', dora.ura]);
  if (dora.nuki) doraList.push(['抜きドラ', dora.nuki]);
  return { yaku: yaku.map(([name, h]) => ({ name, han: h })), dora: doraList.map(([name, h]) => ({ name, han: h })), han, fu, base, limit, wait, ...pay };
}

function finishYakuman(list, input, rules) {
  let mult = list.reduce((a, y) => a + y[1], 0);
  if (!rules.multiYakuman) mult = Math.max(...list.map(y => y[1]));
  const base = 8000 * mult;
  const pay = payments(base, input, rules);
  return { yakuman: true, yaku: list.map(([name, m]) => ({ name, han: m === 1 ? '役満' : m + '倍役満', mult: m })), dora: [], han: 13 * mult, fu: 0, base, limit: mult > 1 ? mult + '倍役満' : '役満', ...pay };
}

// 支払い計算（三人麻雀）
export function payments(base, input, rules) {
  const oya = input.jikaze === 27;
  const honba = input.honba || 0, kyotaku = input.kyotaku || 0;
  if (!input.tsumo) {
    const ron = ceil100(base * (oya ? 6 : 4));
    const total = ron + honba * rules.honbaRon + kyotaku * 1000;
    return { ron, total, text: (oya ? '親 ' : '子 ') + ron + '点' };
  }
  let fromOya = 0, fromKo = 0, each = 0;
  if (rules.tsumoLoss) {
    if (oya) each = ceil100(base * 2);
    else { fromOya = ceil100(base * 2); fromKo = ceil100(base); }
  } else {
    // ツモ損なし：不在の北家分を2人で折半
    if (oya) each = ceil100(base * 3);
    else { fromOya = ceil100(base * 2.5); fromKo = ceil100(base * 1.5); }
  }
  if (oya) {
    const total = 2 * (each + honba * rules.honbaTsumo) + kyotaku * 1000;
    return { tsumoEach: each, total, text: each + '点オール' };
  }
  const total = fromOya + fromKo + 2 * honba * rules.honbaTsumo + kyotaku * 1000;
  return { tsumoOya: fromOya, tsumoKo: fromKo, total, text: fromKo + '-' + fromOya + '点' };
}
