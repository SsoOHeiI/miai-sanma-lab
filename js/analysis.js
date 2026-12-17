// 簡易分析：牌効率・鳴き比較・聴牌時の打点（AI推論ではない）
import { kindOf, counts34, SANMA_KINDS, kindToTile, label, sortTiles, isRed, isGold } from './tiles.js';
import { shanten, ukeire } from './shanten.js';
import { scoreHand } from './score.js';
import { fullHand, visibleTiles, seatWind, windKind } from './state.js';

function removeOne(hand, tile) {
  const h = hand.slice();
  let i = h.indexOf(tile);
  if (i < 0) i = h.findIndex(x => kindOf(x) === kindOf(tile));
  if (i < 0) throw new Error('手牌に ' + tile + ' がありません');
  h.splice(i, 1);
  return h;
}

export function removeKind(hand, kind, n, prefer = 'normal') {
  let h = hand.slice();
  for (let j = 0; j < n; j++) {
    // 赤・金はなるべく残す（prefer=normal）
    let idx = h.findIndex(x => kindOf(x) === kind && !(prefer === 'normal' && (isRed(x) || isGold(x))));
    if (idx < 0) idx = h.findIndex(x => kindOf(x) === kind);
    if (idx < 0) throw new Error('牌が足りません');
    h.splice(idx, 1);
  }
  return h;
}

function ctxFor(state, rules) {
  const me = state.players[0];
  return {
    bakaze: kindOf(state.table.bakaze),
    jikaze: windKind(seatWind(state, 0)),
    doraIndicators: state.table.dora,
    nuki: rules.nukiEnabled ? me.nuki : 0,
    honba: state.table.honba,
    kyotaku: state.table.kyotaku,
    rules,
  };
}

// 13枚（副露考慮）の聴牌形について、待ちごとの和了点を計算
export function tenpaiValues(state, rules, hand13, melds, { riichiFlag, furitenKinds }) {
  const ctx = ctxFor(state, rules);
  const c = counts34(hand13);
  const open = melds.length;
  if (shanten(c, open) !== 0) return [];
  const out = [];
  const exposed = visibleTiles(state);
  const vis = counts34(exposed);
  for (const k of SANMA_KINDS) {
    if (c[k] >= 4) continue;
    c[k]++;
    const s = shanten(c, open);
    c[k]--;
    if (s !== -1) continue;
    const base = kindToTile(k);
    const red=base==='5p'?rules.redPin:base==='5s'?rules.redSou:0;
    const gold=base==='5p'?rules.goldPin:base==='5s'?rules.goldSou:0;
    for (const [win,limit] of [[base,4-red-gold],[base+'r',red],[base+'g',gold]]) {
    const left = limit-exposed.filter(x=>x===win).length;
    if (!limit || (left<=0 && (vis[k]<4 || win!==base))) continue;
    const closed = [...hand13, win];
    const common = { closed, melds, winTile: win, bakaze: ctx.bakaze, jikaze: ctx.jikaze, doraIndicators: ctx.doraIndicators, nuki: ctx.nuki, honba: ctx.honba, kyotaku: ctx.kyotaku, rules };
    const ron = scoreHand({ ...common, tsumo: false, riichi: riichiFlag ? 1 : 0 });
    const tsumo = scoreHand({ ...common, tsumo: true, riichi: riichiFlag ? 1 : 0 });
    out.push({ kind: k, tile: win, left:Math.max(0,left), ron, tsumo, furiten:furitenKinds.has(k) });
    }
  }
  if(out.some(v=>v.furiten)) for (const v of out) v.furiten=true;
  return out;
}

export function ownFuritenKinds(state) {
  return new Set(state.players[0].river.map(r => kindOf(r.t)));
}

// 打牌候補ランキング
export function discardOptions(state, rules) {
  const hand = fullHand(state);
  const me = state.players[0];
  const melds = me.melds;
  const open = melds.length;
  const expected = 14 - 3 * open;
  if (hand.length !== expected) throw new Error('打牌前の手牌は ' + expected + ' 枚必要です（現在 ' + hand.length + ' 枚、副露 ' + open + ' 組）');
  const vis = counts34(visibleTiles(state));
  const furiten = ownFuritenKinds(state);
  const menzen = melds.every(m => m.type === 'ankan');
  const base = shanten(counts34(hand), open);
  const seen = new Set();
  const rows = [];
  if (me.riichi && !state.tsumo) throw Error('リーチ中はツモ牌を分けて入力してください');
  for (const t of me.riichi ? [state.tsumo] : sortTiles(hand)) {
    if (seen.has(t)) continue;
    seen.add(t);
    const h = removeOne(hand, t);
    const c = counts34(h);
    const u = ukeire(c, open, vis, SANMA_KINDS);
    const row = { tile: t, shanten: u.shanten, total: u.total, waits: u.waits, values: null };
    if (u.shanten === 0) {
      const f = new Set(furiten); f.add(kindOf(t));
      row.values = {
        dama: tenpaiValues(state, rules, h, melds, { riichiFlag: me.riichi, furitenKinds: f }),
        riichi: menzen && !me.riichi && me.score>=1000 && (state.table.remaining??55)>=4 ? tenpaiValues(state, rules, h, melds, { riichiFlag: true, furitenKinds: f }) : null,
      };
      row.furiten = row.values.dama.some(v => v.furiten);
    }
    rows.push(row);
  }
  rows.sort((a, b) => a.shanten - b.shanten || b.total - a.total || kindOf(a.tile) - kindOf(b.tile));
  const extras = [];
  if (rules.nukiEnabled && (!me.riichi || state.tsumo==='N') && hand.includes('N')) {
    const h = removeKind(hand, 30, 1);
    const u = ukeire(counts34(h), open, vis, SANMA_KINDS);
    extras.push({ label: '北抜き（嶺上ツモ前）', shanten: u.shanten, total: u.total, waits: u.waits });
  }
  const c14 = counts34(hand);
  for (const k of SANMA_KINDS) {
    if (!me.riichi && c14[k] === 4 && open < 4) {
      const h = removeKind(hand, k, 4);
      const u = ukeire(counts34(h), open + 1, vis, SANMA_KINDS);
      extras.push({ label: '暗槓 ' + kindToTile(k) + '（嶺上ツモ前）', shanten: u.shanten, total: u.total, waits: u.waits });
    }
  }
  for (const m of melds) if (m.type === 'pon' && hand.some(t => kindOf(t) === kindOf(m.tiles[0]))) {
    const k = kindOf(m.tiles[0]);
    const h = removeKind(hand, k, 1);
    const u = ukeire(counts34(h), open, vis, SANMA_KINDS);
    extras.push({ label: '加槓 ' + kindToTile(k) + '（嶺上ツモ前）', shanten: u.shanten, total: u.total, waits: u.waits });
  }
  // 和了判定（ツモ和了）
  let agari = null;
  if (base === -1) {
    const ctx = ctxFor(state, rules);
    agari = scoreHand({ closed: hand, melds, winTile: state.tsumo || hand.at(-1), tsumo: true, riichi: me.riichi ? 1 : 0, bakaze: ctx.bakaze, jikaze: ctx.jikaze, doraIndicators: ctx.doraIndicators, uraIndicators: state.agari.ura, nuki: ctx.nuki, honba: ctx.honba, kyotaku: ctx.kyotaku, ippatsu: state.agari.ippatsu, haitei: state.agari.haitei, rinshan: state.agari.rinshan, rules });
  }
  return { base, rows, extras, agari };
}

// 他家の打牌に対する鳴き比較
export function callOptions(state, rules) {
  const hand = fullHand(state);
  const me = state.players[0];
  const open = me.melds.length;
  const expected = 13 - 3 * open;
  if (hand.length !== expected) throw new Error('鳴き判断時の手牌は ' + expected + ' 枚必要です（現在 ' + hand.length + ' 枚）');
  const t = state.analysis.callTile;
  if (!t) throw new Error('鳴き判断の対象牌を入力してください');
  const k = kindOf(t);
  const vis = counts34(visibleTiles(state));
  const rows = [];
  const skip = ukeire(counts34(hand), open, vis, SANMA_KINDS);
  rows.push({ label: 'スルー', shanten: skip.shanten, total: skip.total, waits: skip.waits });
  // ロン判定
  const cAll = counts34([...hand, t]);
  if (shanten(cAll, open) === -1) {
    const ctx = ctxFor(state, rules);
    const r = scoreHand({ closed: [...hand, t], melds: me.melds, winTile: t, tsumo: false, riichi: me.riichi ? 1 : 0, bakaze: ctx.bakaze, jikaze: ctx.jikaze, doraIndicators: ctx.doraIndicators, uraIndicators: state.agari.ura, nuki: ctx.nuki, honba: ctx.honba, kyotaku: ctx.kyotaku, ippatsu: state.agari.ippatsu, chankan: state.agari.chankan, haitei: state.agari.haitei, rules });
    const furiten = ownFuritenKinds(state);
    const waitsFuriten = [...furiten].some(fk => { const c = counts34(hand); c[fk]++; const s = shanten(c, open); return s === -1; });
    rows.unshift({ label: 'ロン', agari: r, furiten: waitsFuriten });
  }
  const n = hand.filter(x => kindOf(x) === k).length;
  if (!me.riichi && open < 4 && n >= 2) {
    const after = removeKind(hand, k, 2);
    const used=hand.slice();
    for (const x of after) used.splice(used.indexOf(x),1);
    const newMelds = [...me.melds, { type: 'pon', tiles: [t,...used], from: state.analysis.callFrom }];
    const opts = [];
    const seen = new Set();
    for (const d of sortTiles(after)) {
      if (seen.has(d) || kindOf(d) === k) continue; // 喰い替え禁止
      seen.add(d);
      const h = removeOne(after, d);
      const u = ukeire(counts34(h), open + 1, vis, SANMA_KINDS);
      opts.push({ discard: d, shanten: u.shanten, total: u.total, waits: u.waits, hand13: h });
    }
    opts.sort((a, b) => a.shanten - b.shanten || b.total - a.total);
    for (const o of opts.slice(0, 5)) {
      const row = { label: 'ポン → 打' + label(o.discard), shanten: o.shanten, total: o.total, waits: o.waits };
      if (o.shanten === 0) {
        const vals = tenpaiValues(state, rules, o.hand13, newMelds, { riichiFlag: false, furitenKinds: new Set([...ownFuritenKinds(state),kindOf(o.discard)]) });
        row.values = { dama: vals };
        row.noYaku = vals.length && vals.every(v => v.ron.noYaku);
      }
      rows.push(row);
    }
  }
  if (!me.riichi && open < 4 && n >= 3) {
    const after = removeKind(hand, k, 3);
    const u = ukeire(counts34(after), open + 1, vis, SANMA_KINDS);
    rows.push({ label: '明槓（嶺上ツモ前）', shanten: u.shanten, total: u.total, waits: u.waits });
  }
  return { rows };
}

// 現物（各他家の河・リーチ後の他家の打牌は未考慮）
export function genbutsu(state, tile) {
  const k = kindOf(tile);
  return [1, 2].filter(p => state.players[p].river.some(r => kindOf(r.t) === k));
}
