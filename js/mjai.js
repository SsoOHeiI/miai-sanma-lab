// 局面 ⇄ MJAI 変換
// 局面情報（河の順序・ツモ切り・リーチ宣言牌・鳴かれた牌・副露の相手）から、局開始からの行動履歴を「推定」で組み立てる。
// 推定が入る箇所は notes に列挙し、UI で不確実性として表示する。
import { kindOf, toMjai, isGold, sortTiles } from './tiles.js';
import { fullHand } from './state.js';

// 自家を MJAI 座席 S に置き、起家が座席 0 になるよう配置する
export function seatMap(state) {
  const ro = state.table.oya; // 相対（0 自家,1 下家,2 上家）
  const oyaAbs = (state.table.kyoku - 1) % 3;
  const S = (oyaAbs - ro + 3) % 3;
  return { self: S, abs: p => (S + p) % 3, rel: a => (a - S + 3) % 3, oyaAbs };
}

function mj(t, notes) {
  if (isGold(t)) notes.add('金ドラはMJAIで表現できないため通常牌としてAIに渡しています');
  return toMjai(t);
}

export function startKyokuEvent(state, map, notes, initialHand) {
  const riichiNow = state.players.map(p => p.riichi);
  const scores = [0, 0, 0];
  state.players.forEach((pl, p) => { scores[map.abs(p)] = (Number(pl.score) || 0) + (riichiNow[p] ? 1000 : 0); });
  const riichiCount = riichiNow.filter(Boolean).length;
  if (riichiCount) notes.add('局開始時の持ち点は「現在の持ち点＋この局のリーチ棒」、供託は「現在の供託−この局のリーチ棒」として逆算しています');
  const tehais = [0, 1, 2].map(a => (a === map.self ? initialHand.map(t => mj(t, notes)) : new Array(13).fill('?')));
  if (!state.table.dora.length) throw new Error('ドラ表示牌（1枚目）を入力してください');
  return {
    type: 'start_kyoku', bakaze: state.table.bakaze, kyoku: state.table.kyoku, honba: state.table.honba,
    kyotaku: Math.max(0, state.table.kyotaku - riichiCount), oya: map.oyaAbs,
    dora_marker: mj(state.table.dora[0], notes), scores, tehais,
  };
}

/**
 * 推定履歴の生成。
 * 返り値: { events, notes:[文字列], self, uncertain:boolean }
 */
export function reconstruct(state, rules) {
  const notes = new Set();
  const map = seatMap(state);
  const phase = state.analysis.phase;
  const P = state.players;
  // 河のキュー
  const queues = P.map(pl => pl.river.map(r => ({ ...r })));
  const ponPending = P.map(pl => pl.melds.filter(m => m.type === 'pon' || m.type === 'minkan' || m.type === 'kakan').map(m => ({ ...m, used: false })));
  const closedKans = P.map(pl => pl.melds.filter(m => m.type === 'ankan'));
  const kakans = P.map(pl => pl.melds.filter(m => m.type === 'kakan'));
  const kitaLeft = P.map(pl => (rules.nukiEnabled ? pl.nuki : 0));
  const doraQueue = state.table.dora.slice(1);
  if (P.some(pl => pl.nuki) && !rules.nukiEnabled) notes.add('ルールで北抜きなしのため北抜きは履歴に含めていません');

  const selfDiscards = queues[0];
  const handNow = fullHand(state);
  let endedAfterPon = false;

  const events = [{ type: 'start_game', id: map.self }];
  const pendingDora = []; // 次の打牌後にめくるドラ（明槓・加槓）
  const flushDora = () => { while (pendingDora.length) events.push(pendingDora.shift()); };
  const nextDora = () => {
    const d = doraQueue.shift();
    if (!d) { notes.add('カンの回数に対してドラ表示牌が不足しているため、カンドラのイベントを省略しました'); return null; }
    return { type: 'dora', dora_marker: mj(d, notes) };
  };

  // 自家の未知ツモを後で埋めるためのプレースホルダー
  const selfDrawSlots = [];
  let p = state.table.oya;
  let afterCall = null; // 'pon' | 'kan'
  let guard = 0;
  let stopped = false;
  const turnsTaken = [0, 0, 0];
  let finalTsumoEv = null;
  const emitTsumo = (rel) => {
    const ev = { type: 'tsumo', actor: map.abs(rel), pai: '?' };
    if (rel === 0) selfDrawSlots.push(ev);
    events.push(ev);
    return ev;
  };

  while (!stopped && guard++ < 400) {
    const q = queues[p];
    // 停止判定：打牌前分析で自家の手番、河が尽きた
    if (phase === 'discard' && p === 0 && q.length === 0) {
      if (afterCall === 'pon') endedAfterPon = true;
      else { finalTsumoEv = emitTsumo(0); selfDrawSlots.pop(); }
      stopped = true; break;
    }
    if (q.length === 0) {
      throw new Error(['自家', '下家', '上家'][p] + 'の手番ですが河の牌が足りません。河の順序・鳴かれた牌・親の設定を確認してください');
    }
    // ツモ
    const drewThisTurn = afterCall !== 'pon';
    if (drewThisTurn) { emitTsumo(p); turnsTaken[p]++; }
    afterCall = null;
    // 北抜き：最初の手番から順に配置（推定）
    while (kitaLeft[p] > 0 && turnsTaken[p] >= 1) {
      kitaLeft[p]--;
      events.push({ type: 'kita', actor: map.abs(p), pai: 'N' });
      notes.add('北抜きのタイミングは不明なため、各プレイヤーの序盤の手番に置いています');
      emitTsumo(p);
      break;
    }
    // 暗槓・加槓：河の残りが1枚になった手番に置く（推定）
    if (q.length === 1 && (closedKans[p].length || kakans[p].length)) {
      for (const m of closedKans[p].splice(0)) {
        events.push({ type: 'ankan', actor: map.abs(p), consumed: m.tiles.map(t => mj(t, notes)) });
        const d = nextDora(); if (d) events.push(d);
        emitTsumo(p);
        notes.add('暗槓のタイミングは不明なため、その人の最後の手番に置いています');
      }
      for (const m of kakans[p].splice(0)) {
        const added = m.tiles[3];
        events.push({ type: 'kakan', actor: map.abs(p), pai: mj(added, notes), consumed: m.tiles.slice(0, 3).map(t => mj(t, notes)) });
        const d = nextDora(); if (d) pendingDora.push(d);
        emitTsumo(p);
        notes.add('加槓のタイミングは不明なため、その人の最後の手番に置いています');
      }
    }
    // 打牌
    const r = q.shift();
    if (r.riichi) events.push({ type: 'reach', actor: map.abs(p) });
    let tsumogiri = Boolean(r.tsumogiri);
    if (tsumogiri && !drewThisTurn && events.at(-1)?.type !== 'tsumo') { tsumogiri = false; notes.add('鳴いた直後の打牌はツモ切りにできないため手出しとして扱っています'); }
    events.push({ type: 'dahai', actor: map.abs(p), pai: mj(r.t, notes), tsumogiri });
    flushDora();
    // 鳴き判断分析：対象の他家が最後の牌を捨てたところで停止
    if (phase === 'call' && p === state.analysis.callFrom && q.length === 0 && r.calledBy == null) {
      if (r.riichi) notes.add('リーチ宣言牌への鳴き判断です（reach_accepted 前で停止）');
      stopped = true; break;
    }
    if (r.riichi) events.push({ type: 'reach_accepted', actor: map.abs(p) });
    if (r.calledBy != null) {
      const caller = r.calledBy;
      const m = ponPending[caller].find(x => !x.used && x.from === p && kindOf(x.tiles[0]) === kindOf(r.t));
      if (!m) throw new Error(['自家', '下家', '上家'][p] + 'の河の ' + r.t + ' は鳴かれた牌ですが、対応する副露（' + ['自家', '下家', '上家'][caller] + '・' + ['自家', '下家', '上家'][p] + 'から）がありません');
      m.used = true;
      const consumedTiles = removeCalled(m.type === 'kakan' ? m.tiles.slice(0, 3) : m.tiles, r.t);
      if (m.type === 'minkan') {
        events.push({ type: 'daiminkan', actor: map.abs(caller), target: map.abs(p), pai: mj(r.t, notes), consumed: consumedTiles.slice(0, 3).map(t => mj(t, notes)) });
        const d = nextDora(); if (d) pendingDora.push(d);
        afterCall = 'kan';
      } else {
        events.push({ type: 'pon', actor: map.abs(caller), target: map.abs(p), pai: mj(r.t, notes), consumed: consumedTiles.slice(0, 2).map(t => mj(t, notes)) });
        afterCall = 'pon';
      }
      p = caller;
      if (phase === 'discard' && caller === 0 && queues[0].length === 0 && afterCall === 'pon') { endedAfterPon = true; stopped = true; break; }
      continue;
    }
    p = (p + 1) % 3;
  }
  if (!stopped) throw new Error('履歴の再構成に失敗しました（手番の整合性を確認してください）');
  for (let rel = 0; rel < 3; rel++) {
    if (queues[rel].length) throw new Error(['自家', '下家', '上家'][rel] + 'の河に、分析時点より後と判定された牌が ' + queues[rel].length + ' 枚残っています。親・河の順序・鳴きの指定を確認してください');
    if (kitaLeft[rel]) notes.add(['自家', '下家', '上家'][rel] + 'の北抜き ' + kitaLeft[rel] + ' 枚を配置できませんでした');
    if (closedKans[rel].length || kakans[rel].length) notes.add(['自家', '下家', '上家'][rel] + 'の暗槓・加槓を配置できませんでした');
  }
  for (const [rel, list] of ponPending.entries()) for (const m of list) if (!m.used) {
    throw new Error(['自家', '下家', '上家'][rel] + 'の副露 ' + m.tiles.join('') + ' に対応する鳴かれた牌が河にありません（鳴かれた牌に「鳴かれ」の印を付けてください）');
  }

  // 自家の配牌と未知ツモを決める
  // 今回のツモ牌（打牌前分析）
  const handRest = handNow.slice();
  if (finalTsumoEv) {
    if (!state.tsumo) notes.add('ツモ牌が未指定のため、手牌の最後の牌を今回のツモ牌とみなしています');
    const last = state.tsumo || handNow.at(-1);
    if (!last) throw new Error('手牌を入力してください');
    finalTsumoEv.pai = mj(last, notes);
    handRest.splice(handRest.lastIndexOf(last), 1);
  }
  const init = solveSelfTiles(events, map, selfDrawSlots, handRest, notes);
  events.splice(1, 0, startKyokuEvent(state, map, notes, init));
  const opp = state.players.slice(1).some(pl => pl.river.some(r => r.tsumogiri)) ? '' : '他家のツモ切り情報が未入力のため、全て手出しとして扱っています';
  if (opp) notes.add(opp);
  if (selfDiscards.length && !state.players[0].river.some(r => r.tsumogiri)) notes.add('自家のツモ切り情報が未入力のため、全て手出しとして扱っています');
  return { events, notes: [...notes], self: map.self, map };
}

function removeCalled(meldTiles, called) {
  const t = meldTiles.slice();
  let i = t.indexOf(called);
  if (i < 0) i = t.findIndex(x => kindOf(x) === kindOf(called));
  if (i >= 0) t.splice(i, 1);
  return t;
}

// 自家の配牌13枚と、未知のツモ（手出し時のツモ・嶺上ツモ）を、時系列上矛盾しないように割り当てる
function solveSelfTiles(events, map, slots, handRest, notes) {
  const S = map.self;
  const fixed = new Set();
  const need = handRest.map(toMjai);
  const timeline = [];
  let lastSelfTsumo = null;
  for (const ev of events) {
    if (ev.actor !== S) continue;
    if (ev.type === 'tsumo') { lastSelfTsumo = ev; continue; }
    if (ev.type === 'dahai') {
      if (ev.tsumogiri && lastSelfTsumo && slots.includes(lastSelfTsumo) && !fixed.has(lastSelfTsumo)) {
        lastSelfTsumo.pai = ev.pai; fixed.add(lastSelfTsumo);
      } else {
        if (ev.tsumogiri) { ev.tsumogiri = false; notes.add('ツモ切りと矛盾する打牌を手出しに修正しました'); }
        need.push(ev.pai); timeline.push(ev);
      }
    } else if (ev.type === 'pon' || ev.type === 'daiminkan' || ev.type === 'ankan') need.push(...ev.consumed);
    else if (ev.type === 'kakan') need.push(ev.pai);
    else if (ev.type === 'kita') need.push('N');
    lastSelfTsumo = null;
  }
  const open = slots.filter(s => !fixed.has(s));
  const U = open.length;
  if (need.length !== 13 + U) {
    throw new Error('自家の牌の枚数が合いません（配牌13枚＋不明なツモ' + U + '枚＝' + (13 + U) + '枚に対し、手牌・手出し・副露・北抜きの合計が' + need.length + '枚）。自家の手牌・河・副露・北抜き・ツモ切りの印を確認してください');
  }
  const pool = need.slice();
  const keep = handRest.map(toMjai);
  const usedLater = new Set();
  for (const slot of open) {
    let pick = null;
    // ① 最終的に手に残る牌（入力順で後ろから）を「後から引いた牌」とみなす
    for (let j = keep.length - 1; j >= 0; j--) if (keep[j] !== 'N') { pick = keep[j]; keep.splice(j, 1); break; }
    // ② 足りなければ、このツモより後に手出しする牌
    if (pick == null) {
      const at = events.indexOf(slot);
      const later = timeline.find(ev => events.indexOf(ev) > at && !usedLater.has(ev) && ev.pai !== 'N');
      if (later) { pick = later.pai; usedLater.add(later); }
    }
    if (pick == null) pick = pool.find(t => t !== 'N') || pool[0];
    pool.splice(pool.indexOf(pick), 1);
    slot.pai = pick;
  }
  if (U) notes.add('自家の手出し時のツモ牌・嶺上ツモ（' + U + '枚）は不明なため、現在の手牌の一部を「後から引いた牌」とみなして配牌を逆算しています');
  return sortTiles(pool);
}

// MJAI 履歴の検証（自家視点の簡易チェック）
export function checkEvents(events) {
  const problems = [];
  if (!Array.isArray(events) || !events.length) return ['履歴が空です'];
  const sk = events.findIndex(e => e.type === 'start_kyoku');
  if (sk < 0) problems.push('start_kyoku がありません');
  for (const [i, e] of events.entries()) {
    if (!e || typeof e.type !== 'string') problems.push((i + 1) + '行目: type がありません');
  }
  return problems;
}

export function parseEventsText(text) {
  const s = String(text || '').trim();
  if (!s) return [];
  const a = s.startsWith('[') ? JSON.parse(s) : s.split(/\n/).filter(x => x.trim()).map(x => JSON.parse(x));
  if (!Array.isArray(a)) throw new Error('JSON配列または1行1イベント形式で入力してください');
  return a;
}

// 牌譜全体から最後の start_kyoku 以降だけを取り出す（Mikiri は局ごとに履歴を持つ）
export function lastKyoku(events) {
  let i = -1;
  events.forEach((e, j) => { if (e.type === 'start_kyoku') i = j; });
  if (i < 0) return events;
  const sg = events.find(e => e.type === 'start_game');
  return [...(sg ? [sg] : []), ...events.slice(i)];
}
