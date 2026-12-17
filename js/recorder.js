// 記録モード：牌パレットのタップだけで局開始からのMJAI履歴を作る
// 履歴（events）を唯一の正とし、状態は毎回リプレイで求める（取り消しが常に正しく動く）。
import { kindOf, toMjai, sortTiles } from './tiles.js';

export function newRecording(state, haipai, map) {
  const scores = [0, 0, 0];
  state.players.forEach((pl, p) => { scores[map.abs(p)] = Number(pl.score) || 0; });
  return [
    { type: 'start_game', id: map.self },
    {
      type: 'start_kyoku', bakaze: state.table.bakaze, kyoku: state.table.kyoku, honba: state.table.honba,
      kyotaku: state.table.kyotaku, oya: map.oyaAbs, dora_marker: toMjai(state.table.dora[0]), scores,
      tehais: [0, 1, 2].map(a => (a === map.self ? haipai.map(toMjai) : new Array(13).fill('?'))),
    },
  ];
}

// 履歴から現在の状況を求める
export function replay(events) {
  const st = { self: 0, hand: [], drawn: null, turn: 0, stage: 'none', lastDahai: null, pendingReach: false, pons: [[], [], []], kita: [0, 0, 0], riichi: [false, false, false], needDora: 0, error: null };
  for (const e of events) {
    switch (e.type) {
      case 'start_game': st.self = e.id ?? 0; break;
      case 'start_kyoku':
        st.hand = (e.tehais?.[st.self] || []).slice(); st.turn = e.oya; st.stage = 'draw'; st.drawn = null; st.lastDahai = null;
        st.pons = [[], [], []]; st.kita = [0, 0, 0]; st.riichi = [false, false, false]; st.needDora = 0;
        break;
      case 'tsumo':
        st.turn = e.actor; st.stage = 'act';
        if (e.actor === st.self) { st.hand.push(e.pai); st.drawn = e.pai; }
        break;
      case 'reach': st.pendingReach = true; break;
      case 'dahai':
        if (e.actor === st.self) remove(st.hand, e.pai);
        st.drawn = null;
        st.lastDahai = { actor: e.actor, pai: e.pai, reach: st.pendingReach };
        if (st.pendingReach) st.riichi[e.actor] = true;
        st.pendingReach = false; st.stage = 'claim';
        break;
      case 'reach_accepted': break;
      case 'pon':
        if (e.actor === st.self) e.consumed.forEach(t => remove(st.hand, t));
        st.pons[e.actor].push(kindOf(e.pai)); st.turn = e.actor; st.stage = 'actAfterCall'; st.lastDahai = null;
        break;
      case 'daiminkan':
        if (e.actor === st.self) e.consumed.forEach(t => remove(st.hand, t));
        st.turn = e.actor; st.stage = 'rinshan'; st.lastDahai = null; st.needDora++;
        break;
      case 'ankan':
        if (e.actor === st.self) e.consumed.forEach(t => remove(st.hand, t));
        st.stage = 'rinshan'; st.needDora++; st.drawn = null;
        break;
      case 'kakan':
        if (e.actor === st.self) remove(st.hand, e.pai);
        st.pons[e.actor] = st.pons[e.actor].filter(k => k !== kindOf(e.pai));
        st.stage = 'rinshan'; st.needDora++; st.drawn = null;
        break;
      case 'kita':
        if (e.actor === st.self) remove(st.hand, 'N');
        st.kita[e.actor]++; st.stage = 'rinshan'; st.drawn = null;
        break;
      case 'dora': st.needDora = Math.max(0, st.needDora - 1); break;
      default: break;
    }
  }
  st.hand = sortTiles(st.hand);
  return st;
}

function remove(hand, t) {
  let i = hand.indexOf(t);
  if (i < 0) i = hand.findIndex(x => kindOf(x) === kindOf(t));
  if (i >= 0) hand.splice(i, 1);
}

// 次に起こせる操作（UI がボタンを出すための情報）
export function nextActions(events) {
  const st = replay(events);
  const selfTurn = st.turn === st.self;
  const a = { st, selfTurn };
  if (st.stage === 'claim') {
    a.claim = true;
    a.canAnalyzeCall = st.lastDahai && st.lastDahai.actor !== st.self;
  }
  if (st.stage === 'act' && selfTurn) a.canAnalyzeDiscard = true;
  if (st.stage === 'actAfterCall' && selfTurn) a.canAnalyzeDiscard = true;
  return a;
}

// 河の打牌後、誰も鳴かずに次の人へ
export function passClaim(events) {
  const st = replay(events);
  const out = events.slice();
  if (st.lastDahai?.reach) out.push({ type: 'reach_accepted', actor: st.lastDahai.actor });
  return { events: out, next: (st.lastDahai.actor + 1) % 3 };
}

export function appendDraw(events, actor, pai) {
  return [...events, { type: 'tsumo', actor, pai: pai ? toMjai(pai) : '?' }];
}

export function appendDiscard(events, actor, pai, { tsumogiri = false, reach = false } = {}) {
  const st = replay(events);
  let out = events;
  if (st.stage === 'claim') out = passClaim(out).events;
  const st2 = replay(out);
  if (st2.stage === 'claim' || st2.stage === 'draw') {
    // 次の手番のツモを補う（他家は ?）
    if (actor !== st2.self) out = appendDraw(out, actor, null);
    else throw new Error('自家のツモ牌を先に選んでください');
  }
  if (st2.stage === 'rinshan') {
    if(actor===st2.self) throw Error('自家の補充牌を先に選んでください');
    out = appendDraw(out, actor, null);
  }
  if (st2.stage==='actAfterCall') tsumogiri=false;
  if (st2.riichi[actor]) {
    if(actor===st2.self && st2.drawn!==pai) throw Error('リーチ後の打牌はツモ切りです');
    tsumogiri=true;
  }
  if(reach && (st2.riichi[actor] || events.some(e=>e.actor===actor && ['pon','daiminkan','kakan'].includes(e.type)))) throw Error('この手番ではリーチできません');
  out = [...out];
  if (reach) out.push({ type: 'reach', actor });
  out.push({ type: 'dahai', actor, pai: toMjai(pai), tsumogiri: Boolean(tsumogiri) });
  return out;
}

export function appendCall(events, type, actor, consumed) {
  const st = replay(events);
  if(st.riichi[actor]) throw Error('リーチ後は鳴けません');
  if (st.stage !== 'claim' || !st.lastDahai) throw new Error('直前の打牌がありません');
  if (st.lastDahai.actor === actor) throw new Error('自分の捨て牌は鳴けません');
  const out = events.slice();
  if (st.lastDahai.reach) out.push({ type: 'reach_accepted', actor: st.lastDahai.actor });
  out.push({ type, actor, target: st.lastDahai.actor, pai: st.lastDahai.pai, consumed: consumed.map(toMjai) });
  return out;
}

// MJAI 3p has exactly one red five per suit.
export function fourOf(t) {
  const base=t.replace(/[rg]$/,'');
  return [base,base,base,/^5[ps]$/.test(base)?base+'r':base];
}

export function callVariants(events, actor, type) {
  const st=replay(events);
  if(st.stage!=='claim'||actor===st.lastDahai.actor||st.riichi[actor]) return [];
  const called=st.lastDahai.pai;
  const pool=fourOf(called);
  pool.splice(pool.indexOf(called),1);
  const options=type==='pon' ? pool.map((_,i)=>pool.filter((_,j)=>j!==i)) : [pool];
  return [...new Map(options.map(a=>[a.join(','),a])).values()].filter(a=>{
    if(actor!==st.self) return true;
    const h=st.hand.slice();
    return a.every(t=>{const i=h.indexOf(t);if(i<0)return false;h.splice(i,1);return true;});
  });
}

export function appendKan(events,actor,tile,added=false) {
  const st=replay(events);
  if(st.needDora || st.stage==='actAfterCall') throw Error('この時点ではカンできません');
  const next=st.stage==='claim'?(st.lastDahai.actor+1)%3:st.turn;
  if(actor!==next) throw Error('手番を確認してください');
  let out=st.stage==='claim'?passClaim(events).events:events.slice();
  if(st.stage!=='act') {
    if(actor===st.self) throw Error('自家のツモを先に入力してください');
    out=appendDraw(out,actor,null);
  }
  const pool=fourOf(tile);
  if(!added) return [...out,{type:'ankan',actor,consumed:pool}];
  const pon=events.find(e=>e.actor===actor && e.type==='pon' && kindOf(e.pai)===kindOf(tile));
  if(!pon || !st.pons[actor].includes(kindOf(tile))) throw Error('対応するポンがありません');
  const consumed=[pon.pai,...pon.consumed];
  for(const t of consumed)pool.splice(pool.indexOf(t),1);
  return [...out,{type:'kakan',actor,pai:pool[0],consumed}];
}

export function undoAction(events) {
  const out=events.slice();
  if(out.length<=2) return out;
  const last=out.pop();
  if(last.type==='dahai' && out.at(-1)?.type==='reach') out.pop();
  if(out.at(-1)?.type==='tsumo' && out.at(-1).pai==='?' && out.at(-1).actor===last.actor) out.pop();
  if(out.at(-1)?.type==='reach_accepted') out.pop();
  return out;
}
