// Validate a single private MJAI hand. Do not pass other seats' hidden tiles to the model.
const valid = t => /^(?:[19]m|[1-9][ps]|5[ps]r|[ESWNPFC])$/.test(t);
const seatOK = p => [0,1,2].includes(p);
export function privateLog(events, seat) {
  if (!seatOK(seat)) throw Error('自家の座席を指定してください');
  const start = events.find(e => e?.type === 'start_kyoku');
  if (!start || !seatOK(start.oya) || !valid(start.dora_marker) ||
      start.tehais?.length !== 3 || start.scores?.length !== 3 ||
      !Array.isArray(start.tehais[seat]) || start.tehais[seat].length !== 13 ||
      !start.tehais[seat].every(valid)) throw Error('三麻の局開始情報と自家の配牌13枚を確認してください');
  const log = [{type:'start_game',id:seat}];
  const known = new Map();
  const hand = start.tehais[seat].slice();
  const see = t => {
    if (!valid(t)) throw Error('三麻で使えない牌です ' + t);
    const count = (known.get(t) || 0) + 1;
    if (count > (t.endsWith('r') ? 1 : /^5[ps]$/.test(t) ? 3 : 4))
      throw Error(t + ' の枚数がモデルの上限を超えています（赤五は各1枚）');
    known.set(t,count);
  };
  const spend = (p,t) => {
    if (p !== seat) return see(t);
    const i = hand.indexOf(t);
    if (i < 0) throw Error('自家にない牌が使われています ' + t);
    hand.splice(i,1);
  };
  hand.forEach(see);
  see(start.dora_marker);
  log.push({...start,tehais:[0,1,2].map(i=> i===seat ? hand.slice() : Array(13).fill('?'))});
  let last = null, drawn = null;
  for (const e of events.slice(events.indexOf(start)+1)) {
    const p = e?.actor;
    if (['hora','ryukyoku','end_kyoku','end_game'].includes(e?.type)) {
      // Retain a terminal decision for comparison only. The caller trims it for inference.
      log.push(e); break;
    }
    if (e?.type==='dora') { see(e.dora_marker); log.push(e); continue; }
    if (!seatOK(p)) throw Error('行動者が不正です（イベント '+(log.length+1)+'）');
    if (e.type==='tsumo') {
      last=null;
      if (p===seat) { see(e.pai); hand.push(e.pai); drawn=e.pai; }
      log.push({...e,pai:p===seat?e.pai:'?'});
      continue;
    }
    if (e.type==='dahai') {
      if(typeof e.tsumogiri!=='boolean') throw Error('打牌の手出し・ツモ切りが不明です');
      if(p===seat && e.tsumogiri && drawn!==e.pai) throw Error('ツモ切りの牌が直前のツモと異なります');
      spend(p,e.pai); last=e; drawn=null;
    } else if (['pon','daiminkan','ankan'].includes(e.type)) {
      const n={pon:2,daiminkan:3,ankan:4}[e.type];
      const called = e.type!=='ankan';
      if (called && (!last || last.actor!==e.target || last.pai!==e.pai || p===e.target))
        throw Error('鳴き元と直前の捨牌が一致しません');
      if (!Array.isArray(e.consumed) || e.consumed.length!==n ||
          !e.consumed.every(t=>valid(t) && t.replace(/r$/,'')===(called?e.pai:e.consumed[0]).replace(/r$/,'')))
        throw Error('副露の消費牌を確認してください');
      e.consumed.forEach(t=>spend(p,t)); last=null; drawn=null;
    } else if(e.type==='kita'||e.type==='kakan') {
      spend(p,e.type==='kita'?'N':e.pai); last=null; drawn=null;
    } else if(!['reach','reach_accepted'].includes(e.type)) throw Error('未対応のイベント '+e.type);
    log.push(e);
  }
  return log;
}

// Only the response window immediately following this event belongs to the decision.
export function responseAt(events,i,seat) {
  const current=events[i];
  let j=i+1;
  while (['dora','reach_accepted'].includes(events[j]?.type)) j++;
  const next=events[j];
  if (!next) return null;
  if (next.actor===seat && next.type==='reach') {
    const d=events[j+1];
    return d?.type==='dahai' && d.actor===seat ? {...d,type:'reach_dahai'} : null;
  }
  if (next.actor===seat && ['dahai','pon','daiminkan','ankan','kakan','kita','hora'].includes(next.type)) return next;
  if (current.actor!==seat && ['dahai','kakan','kita','ankan'].includes(current.type) && next.type==='tsumo') return {type:'none'};
  return null;
}
export function matchesMove(a,b) {
  if (!a || !b || a.type!==b.type) return false;
  if (a.type==='none') return true;
  if ((a.pai??b.pai)!==b.pai && b.type!=='hora') return false;
  if (a.target!=null && b.target!=null && a.target!==b.target) return false;
  if (a.consumed && b.consumed && [...a.consumed].sort().join()!==[...b.consumed].sort().join()) return false;
  if (a.tsumogiri!=null && b.tsumogiri!=null && a.tsumogiri!==b.tsumogiri) return false;
  return true;
}
export function practiceLog() {
  const hand='1p 2p 3p 4p 5p 6p 7p 8p 2s 3s 4s 7s 7s'.split(' ');
  return [{type:'start_game',id:0},{type:'start_kyoku',bakaze:'E',kyoku:1,honba:0,kyotaku:0,oya:0,dora_marker:'4s',scores:[35000,35000,35000],tehais:[hand,Array(13).fill('?'),Array(13).fill('?')]},{type:'tsumo',actor:0,pai:'N'}];
}
