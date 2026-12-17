// 三麻研究室 v0.2 — メイン UI
import { kindOf, label, sortTiles, isRed, isGold, baseOf, counts34, SANMA_KINDS, kindToTile, parseLegacy, HONOR_JA } from './tiles.js';
import { el, tileEl, backTile, toast, choose, confirmDlg, fmtPct, setChildren } from './ui.js';
import {
  emptyState, sanitizeState, migrateV1, validate, visibleTiles, fullHand, ranks, seatWind, estimateRemaining,
  SEAT_NAMES, WIND_JA, STATE_KEY, SLOTS_KEY, LEGACY_KEY,
} from './state.js';
import { settlement, RULE_FIELDS, AI_SUPPORT_TEXT, JANTAMA, loadRuleStore, saveRuleStore, allPresets, activeRules, normalizeRules, aiRuleWarnings, tileLimits } from './rules.js';
import { discardOptions, callOptions, genbutsu } from './analysis.js';
import { reconstruct, seatMap, parseEventsText, lastKyoku } from './mjai.js';
import * as rec from './recorder.js';
import * as ai from './ai.js';

import { privateLog, responseAt, matchesMove, practiceLog } from './review.js';
export const VERSION = '0.2.1';

// ---------------- 状態 ----------------
let state = loadState();
let ruleStore = loadRuleStore();
let rules = activeRules(ruleStore);
let target = { kind: 'hand' };
const mods = { tsumogiri: false, riichi: false, calledBy: null, meldType: 'pon', meldFrom: null };
const undoStack = [];
let currentTab = 'board';
let paletteCollapsed = false;

const aiState = {
  agreed: localStorage.getItem('sanmalab-ai-agreed') === '1',
  source: 'cache', file: null, url: localStorage.getItem('sanmalab-model-url') || '', sha: localStorage.getItem('sanmalab-model-sha') || '',
  backend: 'auto', bot: localStorage.getItem('sanmalab-bot') || 'B', saveToCache: true,
  mode: 'record', installing: false, mjaiText: '', mjaiSeat: 0, recording: loadRecording(), recordingHaipai: [], recMods: { tsumogiri: false, reach: false },
  estimate: null, cachedMeta: null, running: false,
};

function loadState() {
  try {
    const s = localStorage.getItem(STATE_KEY);
    if (s) return sanitizeState(JSON.parse(s));
    const old = localStorage.getItem(LEGACY_KEY);
    if (old) { const m = migrateV1(JSON.parse(old)); setTimeout(() => toast('v0.1 の保存データを読み込みました'), 300); return m; }
  } catch (e) { console.warn(e); }
  return emptyState();
}
function saveState() { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch (e) { toast('保存できません: ' + e.message); } }
function loadRecording() { try { const r = JSON.parse(localStorage.getItem('sanmalab-recording') || 'null'); return Array.isArray(r) ? r : null; } catch { return null; } }
function saveRecording() { try { localStorage.setItem('sanmalab-recording', JSON.stringify(aiState.recording)); } catch { /* 容量不足など */ } }

function commit(fn) {
  undoStack.push(JSON.stringify(state));
  if (undoStack.length > 100) undoStack.shift();
  fn();
  saveState();
  renderBoardTab();
}
function undo() {
  const s = undoStack.pop();
  if (!s) { toast('取り消せる操作がありません'); return; }
  state = sanitizeState(JSON.parse(s));
  saveState();
  renderBoardTab();
}

// ---------------- 牌の残り枚数 ----------------
function limitOf(t) {
  const lim = tileLimits(rules);
  if (lim[t] != null) return lim[t];
  if (t === '5p') return 4 - rules.redPin - rules.goldPin;
  if (t === '5s') return 4 - rules.redSou - rules.goldSou;
  return 4;
}
function remainingInfo(extraTiles = []) {
  const vis = [...visibleTiles(state), ...extraTiles];
  const kindCount = counts34(vis);
  return t => {
    const k = kindOf(t);
    const same = vis.filter(x => x === t).length;
    return Math.max(0, Math.min(4 - kindCount[k], limitOf(t) - same));
  };
}
function paletteTiles() {
  const rows = [
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => n + 'p'),
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => n + 's'),
    ['1m', '9m', 'E', 'S', 'W', 'N', 'P', 'F', 'C'],
  ];
  const special = [];
  if (rules.redPin) special.push('5pr');
  if (rules.redSou) special.push('5sr');
  if (rules.goldPin) special.push('5pg');
  if (rules.goldSou) special.push('5sg');
  if (special.length) rows.push(special);
  return rows;
}

// ---------------- 入力先 ----------------
function targetName(t = target) {
  switch (t.kind) {
    case 'hand': return '自家の手牌';
    case 'tsumo': return '自家のツモ牌';
    case 'dora': return 'ドラ表示牌';
    case 'ura': return '裏ドラ表示牌';
    case 'river': return SEAT_NAMES[t.p] + 'の捨牌';
    case 'meld': return SEAT_NAMES[t.p] + 'の副露';
    default: return '';
  }
}
function setTarget(t) {
  target = t;
  if (t.kind === 'meld' && mods.meldFrom == null) mods.meldFrom = (t.p + 2) % 3;
  if (t.kind === 'meld' && mods.meldFrom === t.p) mods.meldFrom = (t.p + 2) % 3;
  if (t.kind === 'river' && mods.calledBy === t.p) mods.calledBy = null;
  renderBoardTab();
}

function sourceDiscard(t) {
  if(target.kind!=='meld' || mods.meldType==='ankan' || mods.meldFrom==null) return null;
  const pool=state.players[mods.meldFrom].river.filter(r=>kindOf(r.t)===kindOf(t));
  return pool.find(r=>r.calledBy===target.p) ?? pool.reverse().find(r=>r.calledBy==null);
}
function inputRemaining(t) {
  if(target.kind==='river' && mods.calledBy!=null && state.players[mods.calledBy].melds.some(m=>m.from===target.p && m.tiles.includes(t)) &&
    !state.players[target.p].river.some(r=>r.calledBy===mods.calledBy && kindOf(r.t)===kindOf(t))) return 1;
  const left=remainingInfo(state.agari.ura)(t);
  return left + Number(sourceDiscard(t)?.t===t && !(mods.meldType==='kakan' && target.kind==='meld' && state.players[target.p].melds.some(m=>m.type==='pon'&&kindOf(m.tiles[0])===kindOf(t))));
}
function addTile(t) {
  const left = inputRemaining(t);
  if (left <= 0) { toast(label(t) + ' はもう残っていません'); return; }
  const me = state.players[0];
  commit(() => {
    switch (target.kind) {
      case 'hand': {
        const cap = 13 - 3 * me.melds.length;
        if (state.hand.length < cap) state.hand.push(t);
        else if (!state.tsumo) { state.tsumo = t; toast('13枚を超えたのでツモ牌に入れました'); }
        else toast('手牌がいっぱいです');
        break;
      }
      case 'tsumo': state.tsumo = t; break;
      case 'dora': if (state.table.dora.length < 5) state.table.dora.push(t); else toast('ドラ表示牌は5枚まで'); break;
      case 'ura': if (state.agari.ura.length < 5) state.agari.ura.push(t); break;
      case 'river': {
        const pl = state.players[target.p];
        pl.river.push({ t, tsumogiri: mods.tsumogiri, riichi: mods.riichi, calledBy: mods.calledBy });
        if (mods.riichi) { pl.riichi = true; pl.river.forEach((r, i) => { if (i < pl.river.length - 1) r.riichi = false; }); }
        mods.riichi = false; mods.calledBy = null;
        break;
      }
      case 'meld': addMeld(t); break;
      default: break;
    }
  });
}

function addMeld(t) {
  const p=target.p, pl=state.players[p], type=mods.meldType;
  const base=baseOf(t), from=type==='ankan'?null:mods.meldFrom;
  const prior=pl.melds.find(m=>m.type==='pon' && baseOf(m.tiles[0])===base);
  if(type==='kakan' && prior) {
    prior.type='kakan'; prior.tiles.push(t);
    return;
  }
  if (pl.melds.length>=4) return toast('副露は4組まで');
  const source=sourceDiscard(t);
  const variants=/^5[ps]$/.test(base)?[base,base+'r',base+'g']:[base];
  const vis=[...visibleTiles(state),...state.agari.ura];
  if(source) vis.splice(vis.indexOf(source.t),1);
  const tiles=source?[source.t]:[];
  if (!source || source.t!==t) tiles.push(t);
  const available=x=>limitOf(x)-vis.filter(y=>y===x).length-tiles.filter(y=>y===x).length;
  while(tiles.length<(type==='pon'?3:4)) {
    const next=variants.find(x=>available(x)>0);
    if(!next) return toast(label(t)+' が足りません。鳴き元と残り枚数を確認してください');
    tiles.push(next);
  }
  if(variants.some(x=>available(x)<0)) return toast('牌の残り枚数を確認してください');
  pl.melds.push({type,tiles,from});
  if(source) source.calledBy=p;
  else if(from!=null) toast(SEAT_NAMES[from]+'の河にも「鳴かれた牌」を入力してください');
}

function unlinkMeld(m,p) {
  if(m?.from==null) return;
  const r=state.players[m.from].river.find(r=>r.calledBy===p && m.tiles.includes(r.t));
  if(r) r.calledBy=null;
}

function removeLast() {
  commit(() => {
    switch (target.kind) {
      case 'hand': if (state.tsumo) state.tsumo = null; else state.hand.pop(); break;
      case 'tsumo': state.tsumo = null; break;
      case 'dora': state.table.dora.pop(); break;
      case 'ura': state.agari.ura.pop(); break;
      case 'river': { const pl = state.players[target.p]; const r = pl.river.pop(); if (r?.riichi) pl.riichi = false; break; }
      case 'meld': unlinkMeld(state.players[target.p].melds.pop(),target.p); break;
      default: break;
    }
  });
}
function clearTarget() {
  commit(() => {
    switch (target.kind) {
      case 'hand': state.hand = []; state.tsumo = null; break;
      case 'tsumo': state.tsumo = null; break;
      case 'dora': state.table.dora = []; break;
      case 'ura': state.agari.ura = []; break;
      case 'river': state.players[target.p].river = []; state.players[target.p].riichi = false; break;
      case 'meld': state.players[target.p].melds.forEach(m=>unlinkMeld(m,target.p)); state.players[target.p].melds = []; break;
      default: break;
    }
  });
}

async function editRiverTile(p, i) {
  const pl = state.players[p], r = pl.river[i];
  const others = [0, 1, 2].filter(q => q !== p);
  const v = await choose(SEAT_NAMES[p] + 'の ' + (i + 1) + '枚目：' + label(r.t), [
    { label: r.tsumogiri ? 'ツモ切り → 手出し' : '手出し → ツモ切り', value: 'tg' },
    { label: r.riichi ? 'リーチ宣言牌を解除' : 'リーチ宣言牌にする', value: 'riichi' },
    ...others.map(q => ({ label: r.calledBy === q ? SEAT_NAMES[q] + 'の鳴きを解除' : SEAT_NAMES[q] + 'に鳴かれた', value: 'call' + q })),
    { label: '← 前へ移動', value: 'left' }, { label: '後ろへ移動 →', value: 'right' },
    { label: 'この位置に挿入（次の牌）', value: 'insert' },
    { label: '削除', value: 'del', class: 'danger' },
  ]);
  if (!v) return;
  if (v === 'insert') { insertAt = { p, i }; toast('次にパレットで選んだ牌をこの牌の前に挿入します'); return; }
  commit(() => {
    if (v === 'tg') r.tsumogiri = !r.tsumogiri;
    if (v === 'riichi') { const on = !r.riichi; pl.river.forEach(x => { x.riichi = false; }); r.riichi = on; pl.riichi = on; }
    if (v.startsWith('call')) { delete r.legacyCalled; const q = Number(v.slice(4)); r.calledBy = r.calledBy === q ? null : q; }
    if (v === 'left' && i > 0) [pl.river[i - 1], pl.river[i]] = [pl.river[i], pl.river[i - 1]];
    if (v === 'right' && i < pl.river.length - 1) [pl.river[i + 1], pl.river[i]] = [pl.river[i], pl.river[i + 1]];
    if (v === 'del') { if (r.riichi) pl.riichi = false; pl.river.splice(i, 1); }
  });
}
let insertAt = null;

async function editMeld(p, i) {
  const m = state.players[p].melds[i];
  const names = { pon: 'ポン', minkan: '明槓', ankan: '暗槓', kakan: '加槓' };
  const others = [0, 1, 2].filter(q => q !== p);
  const v = await choose(SEAT_NAMES[p] + 'の副露：' + names[m.type] + ' ' + label(m.tiles[0]), [
    ...(m.type !== 'ankan' ? others.map(q => ({ label: SEAT_NAMES[q] + 'から鳴いた', value: 'from' + q, class: m.from === q ? 'on' : '' })) : []),
    ...(m.type === 'pon' ? [{ label: '加槓にする', value: 'kakan' }] : []),
    { label: '削除', value: 'del', class: 'danger' },
  ]);
  if (!v) return;
  commit(() => {
    const pl = state.players[p];
    if (v.startsWith('from')) {
      unlinkMeld(m,p); m.from=Number(v.slice(4));
      const r=[...state.players[m.from].river].reverse().find(r=>r.calledBy==null && m.tiles.includes(r.t));
      if(r) r.calledBy=p;
    }
    if (v === 'kakan') {
      const rem = remainingInfo();
      const b=baseOf(m.tiles[0]);
      const add = (/^5[ps]$/.test(b)?[b,b+'r',b+'g']:[b]).find(x => limitOf(x) > 0 && rem(x) > 0);
      if (!add) { toast('4枚目が残っていません'); return; }
      m.type = 'kakan'; m.tiles.push(add);
    }
    if (v === 'del') {unlinkMeld(m,p); pl.melds.splice(i, 1);}
  });
}

async function editScore(p) {
  const input = el('input', { type: 'number', inputmode: 'numeric', step: '100', value: state.players[p].score });
  const ok = await choose(SEAT_NAMES[p] + 'の持ち点', [{ label: '決定', value: true, class: 'primary' }], el('div', {}, input, el('p', { class: 'notice' }, 'リーチ棒を出した後の現在の点数を入力します。')));
  if (!ok) return;
  const v = Number(input.value);
  if (!Number.isFinite(v)) return;
  commit(() => { state.players[p].score = v; });
}

// ---------------- 描画：局面タブ ----------------
function renderBoardTab() {
  renderSettings();
  renderBoard();
  renderHand();
  renderValidation();
  renderPalette();
  if (currentTab === 'simple') renderSimple();
}

function renderSettings() {
  const box = document.getElementById('table-settings');
  const t = state.table;
  const sel = (key, options, val, onchange) => el('select', { onchange: e => onchange(e.target.value) }, options.map(([v, l]) => el('option', { value: v, selected: String(v) === String(val) }, l)));
  const num = (val, min, max, onchange, ph) => el('input', { type: 'number', inputmode: 'numeric', min, max, value: val ?? '', placeholder: ph || '', onchange: e => onchange(e.target.value) });
  setChildren(box, 
    el('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(92px, 1fr))' } },
      el('label', { class: 'field' }, '場風', sel('bakaze', [['E', '東'], ['S', '南'], ['W', '西']], t.bakaze, v => commit(() => { t.bakaze = v; }))),
      el('label', { class: 'field' }, '局', sel('kyoku', [[1, '1局'], [2, '2局'], [3, '3局']], t.kyoku, v => commit(() => { t.kyoku = Number(v); }))),
      el('label', { class: 'field' }, '親', sel('oya', [[0, '自家'], [1, '下家'], [2, '上家']], t.oya, v => commit(() => { t.oya = Number(v); }))),
      el('label', { class: 'field' }, '本場', num(t.honba, 0, 99, v => commit(() => { t.honba = Math.max(0, Number(v) || 0); }))),
      el('label', { class: 'field' }, '供託', num(t.kyotaku, 0, 99, v => commit(() => { t.kyotaku = Math.max(0, Number(v) || 0); }))),
      el('label', { class: 'field' }, '残り牌（空欄=推定）', num(t.remaining, 0, 55, v => commit(() => { t.remaining = v === '' ? null : Math.min(55, Math.max(0, Number(v))); }), '推定')),
    ),
    el('p', { class: 'notice' }, 'ルール：', el('b', {}, rules.name), '（「ルール」タブで変更）　自風は親の位置から自動で決まります。'),
  );
}

function zone(kind, p, label_, content) {
  const isT = target.kind === kind && (p == null || target.p === p);
  return el('div', { class: 'zone' + (isT ? ' target' : ''), onclick: () => setTarget({ kind, p }) }, el('span', { class: 'lbl' }, label_ + (isT ? '（入力中）' : '')), content);
}

function renderSeat(p) {
  const pl = state.players[p];
  const rk = ranks(state)[p];
  const wind = WIND_JA[seatWind(state, p)];
  const area = p === 0 ? 'self' : p === 1 ? 'shimo' : 'kami';
  const river = el('div', { class: 'river' }, pl.river.map((r, i) => tileEl(r.t, {
    tg: r.tsumogiri, called: r.calledBy != null, side: r.riichi,
    mark: r.riichi ? '立' : r.calledBy != null ? '鳴' + SEAT_NAMES[r.calledBy][0] : r.tsumogiri ? 'ツ' : null,
    markClass: r.riichi ? '' : r.calledBy != null ? 'call' : 'tgm',
    title: label(r.t) + (r.tsumogiri ? '（ツモ切り）' : '（手出し）') + (r.riichi ? '・リーチ宣言' : '') + (r.calledBy != null ? '・' + SEAT_NAMES[r.calledBy] + 'が鳴いた' : ''),
    onclick: e => { e.stopPropagation(); editRiverTile(p, i); },
  })));
  const melds = el('div', { class: 'melds' }, pl.melds.map((m, i) => el('span', { class: 'meld', onclick: e => { e.stopPropagation(); editMeld(p, i); }, title: 'タップで編集' },
    m.type === 'ankan' ? [backTile(), tileEl(m.tiles[1]), tileEl(m.tiles[2]), backTile()] : m.tiles.map(t => tileEl(t)),
    el('span', { class: 'from' }, { pon: 'ポン', minkan: '明槓', ankan: '暗槓', kakan: '加槓' }[m.type] + (m.from != null ? '←' + SEAT_NAMES[m.from][0] : '')),
  )));
  const nuki = rules.nukiEnabled ? el('span', { class: 'nuki' }, '北', el('b', {}, pl.nuki),
    el('button', { type: 'button', 'aria-label': '北抜きを減らす', onclick: e => { e.stopPropagation(); commit(() => { pl.nuki = Math.max(0, pl.nuki - 1); }); } }, '−'),
    el('button', { type: 'button', 'aria-label': '北抜きを増やす', onclick: e => { e.stopPropagation(); if (remainingInfo()('N') <= 0) { toast('北が残っていません'); return; } commit(() => { pl.nuki = Math.min(4, pl.nuki + 1); }); } }, '+')) : null;
  return el('div', { class: 'seat ' + area },
    el('div', { class: 'head' },
      el('span', { class: 'name' }, SEAT_NAMES[p]), el('span', {}, wind + '家'),
      state.table.oya === p ? el('span', { class: 'oya' }, '親') : null,
      el('span', { class: 'rank' }, rk + '位'),
      el('button', { class: 'chip', type: 'button', style: { minHeight: '24px', padding: '1px 8px', background: 'rgba(255,255,255,.12)', color: '#fff', borderColor: 'rgba(255,255,255,.35)' }, onclick: () => editScore(p) }, el('span', { class: 'score' }, pl.score)),
      el('button', { class: 'chip' + (pl.riichi ? ' on' : ''), type: 'button', style: { minHeight: '24px', padding: '1px 8px', color: pl.riichi ? '#fff' : 'var(--ink)' }, onclick: () => commit(() => { pl.riichi = !pl.riichi; if (!pl.riichi) pl.river.forEach(r => { r.riichi = false; }); }) }, pl.riichi ? el('span', { class: 'riichi-stick' }) : 'リーチ'),
      nuki,
    ),
    zone('river', p, '河', river),
    zone('meld', p, '副露', melds),
  );
}

function renderBoard() {
  const t = state.table;
  const remaining = t.remaining ?? estimateRemaining(state);
  const doraZone = zone('dora', null, 'ドラ表示', el('div', { class: 'tiles dora' }, t.dora.length ? t.dora.map((d, i) => tileEl(d, { onclick: e => { e.stopPropagation(); commit(() => { t.dora.splice(i, 1); }); } })) : el('span', { class: 'sub' }, 'タップして入力')));
  const uraZone = state.players[0].riichi ? zone('ura', null, '裏ドラ（和了計算用）', el('div', { class: 'tiles dora' }, state.agari.ura.map((d, i) => tileEl(d, { onclick: e => { e.stopPropagation(); commit(() => { state.agari.ura.splice(i, 1); }); } })))) : null;
  const center = el('div', { class: 'center' },
    el('div', { class: 'kyoku' }, HONOR_JA[t.bakaze] + t.kyoku + '局'),
    el('div', { class: 'sub' }, t.honba + '本場・供託' + t.kyotaku),
    doraZone, uraZone,
    el('div', { class: 'sub' }, '残り ' + remaining + ' 枚' + (t.remaining == null ? '（推定）' : '')),
  );
  setChildren(document.getElementById('board'), el('div', { class: 'board' }, renderSeat(2), center, renderSeat(1), renderSeat(0)));
}

function renderHand() {
  const me = state.players[0];
  const cap = 13 - 3 * me.melds.length;
  const handTiles = state.hand.map((t, i) => tileEl(t, { onclick: e => { e.stopPropagation(); commit(() => { state.hand.splice(i, 1); }); }, title: label(t) + '（タップで削除）' }));
  const tsumo = state.tsumo ? tileEl(state.tsumo, { onclick: e => { e.stopPropagation(); commit(() => { state.tsumo = null; }); }, title: 'ツモ牌（タップで削除）' }) : null;
  const isHandT = target.kind === 'hand', isTsumoT = target.kind === 'tsumo';
  setChildren(document.getElementById('hand'), el('div', { class: 'hand-area' },
    el('div', { class: 'hand-head' },
      el('b', {}, '自家の手牌 ', el('span', { class: 'pill' }, state.hand.length + '/' + cap + (state.tsumo ? '＋ツモ' : ''))),
      el('span', { class: 'row' },
        el('button', { class: 'btn small' + (isHandT ? ' on' : ''), type: 'button', onclick: () => setTarget({ kind: 'hand' }) }, '手牌に入力'),
        el('button', { class: 'btn small' + (isTsumoT ? ' on' : ''), type: 'button', onclick: () => setTarget({ kind: 'tsumo' }) }, 'ツモ牌に入力'),
        el('button', { class: 'btn small', type: 'button', onclick: () => commit(() => { state.hand = sortTiles(state.hand); }) }, '理牌')),
    ),
    el('div', { class: 'tiles zone' + (isHandT || isTsumoT ? ' target' : ''), onclick: () => setTarget({ kind: 'hand' }) }, handTiles, el('span', { class: 'tsumo-gap' }), tsumo),
  ));
}

function renderValidation() {
  const v = validate(state, rules);
  const box = document.getElementById('validation');
  const legacy = state.players.some(pl => pl.river.some(r => r.legacyCalled));
  setChildren(box, 
    ...v.errors.map(e => el('p', { class: 'error' }, '⚠ ' + e)),
    ...v.warnings.map(w => el('p', { class: 'warn' }, '△ ' + w)),
    legacy ? el('p', { class: 'warn' }, 'v0.1 から読み込んだ「鳴かれた牌（*）」は鳴いた相手が不明です。河の牌をタップして指定してください。') : null,
  );
}

function renderPalette() {
  const wrap = document.getElementById('palette');
  wrap.classList.toggle('collapsed', paletteCollapsed);
  const rem = remainingInfo();
  const modsRow = [];
  if (target.kind === 'river') {
    const others = [0, 1, 2].filter(q => q !== target.p);
    modsRow.push(
      el('button', { class: 'chip' + (mods.tsumogiri ? ' on' : ''), type: 'button', onclick: () => { mods.tsumogiri = !mods.tsumogiri; renderPalette(); } }, 'ツモ切り' + (mods.tsumogiri ? '（継続）' : '')),
      el('button', { class: 'chip' + (mods.riichi ? ' on' : ''), type: 'button', onclick: () => { mods.riichi = !mods.riichi; renderPalette(); } }, 'リーチ宣言牌'),
      ...others.map(q => el('button', { class: 'chip' + (mods.calledBy === q ? ' on' : ''), type: 'button', onclick: () => { mods.calledBy = mods.calledBy === q ? null : q; renderPalette(); } }, SEAT_NAMES[q] + 'が鳴いた')),
    );
  }
  if (target.kind === 'meld') {
    const names = [['pon', 'ポン'], ['minkan', '明槓'], ['ankan', '暗槓'], ['kakan', '加槓']];
    modsRow.push(...names.map(([k, n]) => el('button', { class: 'chip' + (mods.meldType === k ? ' on' : ''), type: 'button', onclick: () => { mods.meldType = k; renderPalette(); } }, n)));
    if (mods.meldType !== 'ankan') {
      modsRow.push(el('span', { class: 'notice' }, '相手:'), ...[0, 1, 2].filter(q => q !== target.p).map(q => el('button', { class: 'chip' + (mods.meldFrom === q ? ' on' : ''), type: 'button', onclick: () => { mods.meldFrom = q; renderPalette(); } }, SEAT_NAMES[q])));
    }
  }
  const rows = paletteTiles();
  const grid = el('div', { class: 'palette' }, rows.flat().map(t => {
    const left = inputRemaining(t);
    return tileEl(t, { onclick: () => onPalette(t), disabled: left <= 0, badge: left < 4 ? left : null, aria: label(t) + ' 残り' + left + '枚' });
  }));
  setChildren(wrap, 
    el('div', { class: 'palette-head' },
      el('span', { class: 'target-name' }, '入力先：' + targetName()),
      insertAt ? el('span', { class: 'pill warn' }, '挿入モード') : null,
      el('span', { style: { flex: '1' } }),
      el('button', { class: 'btn small', type: 'button', onclick: () => { paletteCollapsed = !paletteCollapsed; renderPalette(); } }, paletteCollapsed ? 'パレットを開く' : 'たたむ'),
    ),
    el('div', { class: 'palette-mods' }, modsRow),
    grid,
    el('div', { class: 'palette-ctrl' },
      el('button', { class: 'btn small', type: 'button', onclick: removeLast }, '1枚戻す'),
      el('button', { class: 'btn small', type: 'button', onclick: undo }, '取り消し'),
      el('button', { class: 'btn small', type: 'button', onclick: async () => { if (await confirmDlg('この欄をクリア', targetName() + 'を空にします。', 'クリア')) clearTarget(); } }, 'この欄をクリア'),
      el('button', { class: 'btn small danger', type: 'button', onclick: async () => { if (await confirmDlg('全消去', '局面の入力をすべて消去します（ルールは残ります）。', '全消去')) commit(() => { state = emptyState(rules.startPoints); }); } }, '全消去'),
    ),
  );
}

function onPalette(t) {
  if (insertAt) {
    const { p, i } = insertAt; insertAt = null;
    if (remainingInfo()(t) <= 0) { toast('残っていません'); return; }
    commit(() => { state.players[p].river.splice(i, 0, { t, tsumogiri: false, riichi: false, calledBy: null }); });
    return;
  }
  addTile(t);
}

// ---------------- 簡易分析 ----------------
const SH = s => (s === -1 ? '和了形' : s === 0 ? '聴牌' : s + '向聴');

function waitsEl(waits) {
  return el('span', { class: 'waits' }, waits.length ? waits.map(w => el('span', { class: 'w' }, tileEl(kindToTile(w.kind), { dim: w.left === 0 }), '×' + w.left)) : '—');
}

function valuesEl(vals, title) {
  if (!vals) return null;
  return el('div', { class: 'waits' }, el('b', {}, title), vals.map(v => el('span', { class: 'w' }, tileEl(v.tile, { dim: v.left === 0 }),
    '×'+v.left, v.furiten?'ロン不可':v.ron.error ? (v.ron.noYaku ? '役なし' : v.ron.error) : (v.ron.limit || v.ron.han + '翻' + v.ron.fu + '符') + ' ' + v.ron.ron,
    v.tsumo?.text ? ' ツモ '+v.tsumo.text : null,
    v.furiten ? el('span', { class: 'pill red' }, 'フリテン') : null)));
}

function renderSimple() {
  const box = document.getElementById('simple-result');
  const ctrl = document.getElementById('phase-ctrl');
  const a = state.analysis;
  setChildren(ctrl, 
    el('button', { class: 'chip' + (a.phase === 'discard' ? ' on' : ''), type: 'button', onclick: () => { commit(() => { a.phase = 'discard'; }); renderSimple(); } }, '自分の打牌前'),
    el('button', { class: 'chip' + (a.phase === 'call' ? ' on' : ''), type: 'button', onclick: () => { commit(() => { a.phase = 'call'; }); renderSimple(); } }, '他家の打牌に対する鳴き'),
    a.phase === 'call' ? el('select', { onchange: e => { commit(() => { a.callFrom = Number(e.target.value); }); renderSimple(); } }, [1, 2].map(q => el('option', { value: q, selected: a.callFrom === q }, SEAT_NAMES[q] + 'の最後の捨牌'))) : null,
  );
  const v = validate(state, rules);
  if (!v.ok) { setChildren(box, el('p', { class: 'error' }, '入力に矛盾があります：\n' + v.errors.join('\n'))); renderAgari(null); return; }
  try {
    if (a.phase === 'discard') {
      const res = discardOptions(state, rules);
      const list = el('div', { class: 'rank-list' }, res.rows.map((r, i) => {
        const g = genbutsu(state, r.tile);
        return el('div', { class: 'cand' + (i === 0 ? ' best' : '') },
          tileEl(r.tile),
          el('div', {}, el('div', { class: 'main' }, '打 ' + label(r.tile) + '　' + SH(r.shanten)), el('div', { class: 'meta' }, '受け入れ ' + r.total + '枚' + (g.length ? '・現物（' + g.map(q => SEAT_NAMES[q]).join('・') + '）' : '') + (r.furiten ? '・フリテン' : ''))),
          el('span', { class: 'pill' }, r.total + '枚'),
          waitsEl(r.waits),
          r.values ? valuesEl(r.values.dama, state.players[0].riichi?'リーチ中（裏なし）':'立直なし') : null,
          r.values?.riichi ? valuesEl(r.values.riichi, 'リーチ（裏なし）') : null,
        );
      }));
      setChildren(box, 
        el('p', {}, '現在：', el('b', {}, SH(res.base)), state.players[0].riichi ? el('span', { class: 'pill warn' }, 'リーチ中（ツモ切りのみ可）') : null),
        list,
        res.extras.length ? el('div', {}, el('h3', {}, '北抜き・カン後の形'), el('div', { class: 'rank-list' }, res.extras.map(x => el('div', { class: 'cand' }, el('span', {}, ''), el('div', { class: 'main' }, x.label + '　' + SH(x.shanten)), el('span', { class: 'pill' }, x.total + '枚'), waitsEl(x.waits))))) : null,
        el('p', { class: 'notice' }, '受け入れ枚数は自家から見えていない枚数（他家の手牌・山の区別なし）。点数は表示中のドラ・抜きドラ・赤を含み、一発・裏ドラ・海底・本場・供託等は含みません。リーチ後の暗槓可否は判定対象外です。'),
      );
      renderAgari(res.agari);
    } else {
      const caller = state.players[a.callFrom];
      const last = caller.river.at(-1);
      if (!last || last.calledBy != null) throw new Error(SEAT_NAMES[a.callFrom] + 'の河の最後に、鳴き判断の対象牌（まだ鳴かれていない牌）を入力してください');
      a.callTile = last.t;
      const res = callOptions(state, rules);
      const ron = res.rows.find(r => r.label === 'ロン');
      setChildren(box, 
        el('p', {}, '対象：', tileEl(last.t), ' ', SEAT_NAMES[a.callFrom] + 'の捨牌'),
        el('div', { class: 'rank-list' }, res.rows.filter(r => r.label !== 'ロン').map((r, i) => el('div', { class: 'cand' + (i === 0 ? ' best' : '') },
          el('span', {}, ''), el('div', { class: 'main' }, r.label + '　' + SH(r.shanten), r.noYaku ? el('span', { class: 'pill red' }, '役なし') : null), el('span', { class: 'pill' }, r.total + '枚'),
          waitsEl(r.waits), r.values ? valuesEl(r.values.dama, '待ち（ロン）:') : null))),
        el('p', { class: 'notice' }, '三麻のためチーはありません。ポン後は最も受け入れが広い打牌を上位5つ表示（喰い替えになる打牌は除外）。役の有無は聴牌形のみ判定します。'),
      );
      renderAgari(ron ? ron.agari : null, ron?.furiten);
    }
  } catch (e) {
    setChildren(box, el('p', { class: 'error' }, e.message));
    renderAgari(null);
  }
}

function renderAgari(r, furiten) {
  const opts = document.getElementById('agari-opts');
  const g = state.agari;
  const chk = (key, text) => el('label', { class: 'chip' + (g[key] ? ' on' : '') }, el('input', { type: 'checkbox', checked: g[key], style: { display: 'none' }, onchange: e => { commit(() => { g[key] = e.target.checked; }); renderSimple(); } }), text);
  setChildren(opts, chk('ippatsu', '一発'), chk('haitei', '海底・河底'), chk('rinshan', '嶺上開花'), chk('chankan', '槍槓'),
    el('span', { class: 'notice' }, '裏ドラは自家リーチ時に局面タブ中央で入力'));
  const box = document.getElementById('agari-result');
  if (!r) { setChildren(box, el('p', { class: 'notice' }, '和了形ではありません。')); return; }
  if (r.error) { setChildren(box, el('p', { class: 'error' }, r.error === '役なし' ? '和了形ですが役がありません（ドラのみでは和了できません）' : r.error)); return; }
  const rows = [...r.yaku, ...(r.dora || [])];
  setChildren(box, 
    furiten ? el('p', { class: 'error' }, 'フリテンの可能性があります（自分の河に待ち牌があります）') : null,
    el('table', { class: 'data' }, el('tbody', {}, rows.map(y => el('tr', {}, el('td', {}, y.name), el('td', {}, typeof y.han === 'number' ? y.han + '翻' : y.han))))),
    el('p', {}, el('b', {}, r.yakuman ? r.limit : (r.limit ? r.limit + '　' : '') + r.han + '翻' + (r.fu ? r.fu + '符' : '')), '　', el('b', {}, r.text), '（本場・供託込み合計 ' + r.total + '点）'),
    el('p', { class: 'notice' }, 'ルール「' + rules.name + '」で計算。ツモ損: ' + (rules.tsumoLoss ? 'あり' : 'なし（北家分を折半）') + '、本場: ロン' + rules.honbaRon + '点／ツモ1人' + rules.honbaTsumo + '点。'),
  );
}

// ---------------- AI 精密分析 ----------------
function aiOpts(seat) {
  return {
    source: aiState.source, file: aiState.file, url: aiState.url, sha: aiState.sha.trim(),
    seat, bot: aiState.bot, eastOnly: rules.length === 'tonpu', backend: aiState.backend,
  };
}

async function installModel(file) {
  if (!aiState.agreed) return toast('利用条件の確認にチェックしてください');
  if (aiState.running || aiState.installing) return toast('処理の完了をお待ちください');
  const box = document.getElementById('install-status');
  const bar = el('progress', { max: 1 });
  const msg = el('p', {}, '公式ファイルを確認しています…');
  const controller = new AbortController();
  setChildren(box, msg, bar, el('button',{type:'button',class:'btn small',onclick:()=>controller.abort()},'中止'));
  aiState.installing = true;
  try {
    if (file && file.size !== ai.RELEASE.size) throw Error('公式の三麻ファイルは50,796,808バイトです。別のファイルが選択されています。');
    await ai.installOfficial(file, (m,r) => {msg.textContent=m;bar.value=r;}, controller.signal);
    aiState.source = 'cache';
    toast('公式モデルを照合し、端末に保存しました');
    await renderAiSetup();
  } catch(e) {
    setChildren(box, el('p',{class:'error'},controller.signal.aborted?'取得を中止しました':e.message+' 公式配布ファイルと空き容量を確認してください。'));
  } finally { aiState.installing=false; }
}

function modelGuide() {
  const official=aiState.cachedMeta?.digest===ai.RELEASE.digest;
  const input=el('input',{type:'file',accept:'.safetensors,application/octet-stream',hidden:true,onchange:e=>{
    const file=e.target.files[0];if(file)installModel(file).finally(()=>{e.target.value='';});
  }});
  return el('details',{class:'model-guide',open:!aiState.cachedMeta},
    el('summary',{},official?'三麻 2612 ・ SHA-256 確認済み':'公式三麻モデルの準備（初回のみ）'),
    el('p',{},'Miai Mahjong by nanomena ・ 未改変 ・ 48.4 MiB'),
    el('p',{class:'notice'},'① 公式ファイルを保存し、② で同じファイルを選びます。iPhoneでは「ファイル」内の「ダウンロード」を確認してください。'),
    el('div',{class:'row'}, el('a',{class:'btn',href:ai.RELEASE.download,rel:'noreferrer',target:'_blank'},'① 公式からダウンロード'),
      input,el('button',{type:'button',class:'btn primary',onclick:()=>aiState.agreed?input.click():toast('利用条件の確認にチェックしてください')},'② 照合して端末に保存')),
    document.querySelector('meta[name="bundled-3p"]') ? el('button',{type:'button',class:'btn primary',onclick:()=>installModel(null)},'同梱モデルを取得・保存') : null,
    el('div',{id:'install-status','aria-live':'polite'}));
}

async function renderAiSetup() {
  const box = document.getElementById('ai-setup');
  aiState.cachedMeta = await ai.cachedModelMeta();
  const env = ai.environmentInfo();
  const est = await ai.storageEstimate();
  const warn = aiRuleWarnings(rules);
  const radio = (v, text) => el('label', { class: 'chip' + (aiState.source === v ? ' on' : '') }, el('input', { type: 'radio', name: 'src', style: { display: 'none' }, checked: aiState.source === v, onchange: () => { aiState.source = v; renderAiSetup(); } }), text);
  setChildren(box, 
    el('h2', {}, 'Miai 三麻モデル'),
    el('p',{class:'notice'},'対局後の検討専用。局面・履歴は端末内で処理します。',el('a',{href:'vendor/mikiri/LICENSE',target:'_blank'},'Mikiri SDK（MIT）'),' ／ ',el('a',{href:'models/MODEL-LICENSE.txt',target:'_blank'},'Miai Model License 1.0'),' ／ ',el('a',{href:'https://riichi.miai.moe/',target:'_blank',rel:'noreferrer'},'Miai Mahjong by nanomena')),
    el('label', { class: 'row', style: { margin: '6px 0' } }, el('input', { type: 'checkbox', checked: aiState.agreed, onchange: e => { aiState.agreed = e.target.checked; localStorage.setItem('sanmalab-ai-agreed', e.target.checked ? '1' : '0'); } }),
      el('span', { class: 'notice', style: { flex: '1', minWidth: '0' } }, 'Mikiri の MIT ライセンスと、モデル重みの配布元が定める利用条件（重みは SDK とは別の条件で配布）を確認し、それに従って使用します。')),
    modelGuide(),
    el('div', { class: 'row' }, radio('cache', '保存済みモデル'), radio('file', '端末のファイル'), radio('url', 'URL')),
    aiState.source === 'cache' ? el('p', {}, aiState.cachedMeta ? ['保存済み：', el('b', {}, aiState.cachedMeta.name), '（' + (aiState.cachedMeta.size / 1048576).toFixed(1) + ' MB、' + aiState.cachedMeta.savedAt.slice(0, 10) + '）',
      el('button', { class: 'btn small danger', type: 'button', style: { marginLeft: '6px' }, onclick: async () => { await ai.clearCachedModel(); await ai.closeClient(); toast('保存済みモデルを削除しました'); renderAiSetup(); } }, '削除')] : el('span', { class: 'warn' }, '未保存です。上の手順で公式モデルを準備してください。')) : null,
    aiState.source === 'file' ? el('div', {},
      el('input', { type: 'file', accept: '.mikiri,.safetensors,application/octet-stream', onchange: e => { aiState.file = e.target.files[0] || null; } }),
      el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: aiState.saveToCache, onchange: e => { aiState.saveToCache = e.target.checked; } }), '読み込んだモデルをこの端末に保存（次回から選択不要）')) : null,
    aiState.source === 'url' ? el('label', { class: 'field' }, 'モデルURL（同じサイト内、またはCORS許可されたURL）', el('input', { type: 'url', value: aiState.url, placeholder: './models/sanma.mikiri', onchange: e => { aiState.url = e.target.value.trim(); localStorage.setItem('sanmalab-model-url', aiState.url); } })) : null,
    el('details', {}, el('summary', {}, '詳細設定'),
      el('div', { class: 'grid' },
        el('label', { class: 'field' }, '推論方式', el('select', { onchange: e => { aiState.backend = e.target.value; } }, [['auto', '自動（WebGPU→WASM）'], ['wasm', 'WebAssembly'], ['webgpu', 'WebGPU']].map(([v, l]) => el('option', { value: v, selected: aiState.backend === v }, l)))),
        el('label', { class: 'field' }, 'SHA-256（任意）', el('input', { value: aiState.sha, placeholder: '64桁の16進数', onchange: e => { aiState.sha = e.target.value.trim(); localStorage.setItem('sanmalab-model-sha', aiState.sha); } })),
      ),
      el('p', { class: 'notice' }, '環境：WebGPU ' + (env.webgpu ? 'あり' : 'なし') + '／WASM SIMD ' + (env.wasmSimd ? 'あり' : 'なし') + (env.secure ? '' : '／安全なコンテキストではありません（HTTPSで開いてください）') + (est?.quota ? '／保存領域 ' + (est.usage / 1048576).toFixed(0) + ' / ' + (est.quota / 1048576).toFixed(0) + ' MB' : '')),
      env.ios ? el('p', { class: 'warn' }, 'iPhone/iPad：Safari のタブのメモリ上限により、大きなモデルは読み込めない場合があります。失敗する場合は他のアプリを閉じて再試行するか、PCで実行してください。読み込み中はモデルとそのコピーで一時的にモデルサイズの約2倍のメモリを使います。') : null,
    ),
    el('h3', {}, '報酬設定（順位ボーナス）'),
    el('div', { class: 'row' }, ['A', 'B', 'C'].map(b => el('button', { class: 'chip' + (aiState.bot === b ? ' on' : ''), type: 'button', onclick: () => { aiState.bot = b; localStorage.setItem('sanmalab-bot', b); renderAiSetup(); } }, b))),
    el('p', { class: 'notice' }, aiState.bot + '：' + ai.BOT_INFO[aiState.bot] + '。対局形式：' + (rules.length === 'tonpu' ? '東風戦' : '半荘戦') + '（ルール設定から）'),
    el('details', {}, el('summary', { class: 'warn' }, 'このルール設定でAIに反映されない項目（' + warn.length + '）'), el('ul', {}, warn.map(w => el('li', { class: 'notice' }, w)))),
  );
}

function renderAiHistory() {
  const box = document.getElementById('ai-history');
  const m = aiState.mode;
  const chip = (v, text) => el('button', { class: 'chip' + (m === v ? ' on' : ''), type: 'button', onclick: () => { aiState.mode = v; renderAiHistory(); } }, text);
  const body = [];
  if (m === 'estimate') {
    let est = null, err = null;
    try { est = reconstruct(state, rules); } catch (e) { err = e.message; }
    aiState.estimate = est;
    body.push(el('p', { class: 'notice' }, '局面タブの入力（河の順序・ツモ切り・リーチ宣言牌・鳴かれた牌・副露の相手・北抜き）から、局開始からの行動履歴を推定します。他家の手牌・ツモ、自家の手出し時のツモは不明なため、結果は近似です。'));
    if (err) body.push(el('p', { class: 'error' }, '履歴を組み立てられません：' + err));
    else {
      body.push(el('p', {}, el('span', { class: 'pill warn' }, '推定'), ' イベント ' + est.events.length + ' 件・', state.analysis.phase === 'discard' ? '自家の打牌判断' : SEAT_NAMES[state.analysis.callFrom] + 'の打牌に対する判断', '（簡易分析タブの「場面」と連動）'));
      if (est.notes.length) body.push(el('ul', {}, est.notes.map(n => el('li', { class: 'warn' }, n))));
      body.push(el('details', {}, el('summary', {}, '推定履歴（MJAI）を表示'), el('pre', {}, est.events.map(e => JSON.stringify(e)).join('\n')),
        el('button', { class: 'btn small', type: 'button', onclick: () => { aiState.mjaiText = est.events.map(e => JSON.stringify(e)).join('\n'); aiState.mjaiSeat = est.self; aiState.mode = 'mjai'; renderAiHistory(); } }, 'MJAI編集モードにコピー')));
      body.push(runButtons(() => est.events, est.self, false));
    }
  } else if (m === 'record') {
    body.push(...recorderUi());
  } else if (m === 'mjai') {
    body.push(
      el('p', { class: 'notice' }, 'MJAI 形式（JSON配列または1行1イベント）。自家以外の配牌・ツモは "?"。複数局を含む場合は最後の局だけを使います。北抜きは {"type":"kita","actor":n,"pai":"N"}。'),
      el('div', { class: 'grid' },
        el('label', { class: 'field' }, '自家の座席（MJAI）', el('select', { onchange: e => { aiState.mjaiSeat = Number(e.target.value); } }, [0, 1, 2].map(s => el('option', { value: s, selected: aiState.mjaiSeat === s }, '座席 ' + s)))),
        el('label', { class: 'field' }, 'ファイルから読み込む', el('input', { type: 'file', accept: '.json,.jsonl,.mjai,.txt', onchange: async e => { const f = e.target.files[0]; if (f) { aiState.mjaiText = await f.text(); renderAiHistory(); } } })),
      ),
      el('textarea', { rows: 10, oninput: e => { aiState.mjaiText = e.target.value; } }, aiState.mjaiText),
      runButtons(() => lastKyoku(parseEventsText(aiState.mjaiText)), () => aiState.mjaiSeat, true),
    );
  } else if (m === 'paifu') {
    body.push(el('p', {}, '雀魂の牌譜読み込みは未実装です（v0.3 以降で検討）。'), el('p', { class: 'notice' }, '現時点では、牌譜を MJAI 形式に変換したものを「MJAI」モードに貼り付けてください。雀魂のアカウントや対局サーバーには接続しません。'));
  }
  setChildren(box, 
    el('h2', {}, '行動履歴'),
    el('button',{class:'btn small',type:'button',onclick:()=>{ aiState.mode='practice'; renderAiHistory(); }},'練習用の履歴で試す'),
    m==='practice'?el('div',{},el('p',{},'東1局・親の第一ツモ。北を抜くか、打牌するかを検討します。'),
      el('div',{class:'tiles'},[...practiceLog()[1].tehais[0], 'N'].map(t=>tileEl(t))),
      runButtons(practiceLog,0,true)):null,
    el('div', { class: 'row' }, chip('estimate', '局面から推定'), chip('record', '配牌から記録'), chip('mjai', 'MJAI'), chip('paifu', '雀魂牌譜')),
    ...body,
  );
}

function runButtons(getEvents, seat, allowFull) {
  const seatOf = () => (typeof seat === 'function' ? seat() : seat);
  return el('div', { class: 'row', style: { marginTop: '8px' } },
    el('button', { class: 'btn primary', type: 'button', disabled: aiState.running, onclick: () => runAi(getEvents, seatOf(), false) }, 'この時点の判断を分析'),
    allowFull ? el('button', { class: 'btn', type: 'button', disabled: aiState.running, onclick: () => runAi(getEvents, seatOf(), true) }, '局全体の自家の判断を分析') : null,
  );
}

async function runAi(getEvents, seat, full) {
  if (aiState.running || aiState.installing) return toast('処理の完了をお待ちください');
  const out = document.getElementById('ai-result');
  if (!aiState.agreed) { toast('利用条件の確認にチェックしてください'); document.getElementById('ai-setup').scrollIntoView({ behavior: 'smooth' }); return; }
  let events;
  try { events = privateLog(getEvents(), seat); } catch (e) { setChildren(out, el('p', { class: 'error' }, '履歴が不正です：' + e.message)); return; }
  if (!events?.some(e => e.type === 'start_kyoku')) { setChildren(out, el('p', { class: 'error' }, 'start_kyoku から始まる履歴が必要です')); return; }
  const last=events.at(-1);
  const inputEvents=['hora','ryukyoku','end_kyoku','end_game'].includes(last.type)?events.slice(0,-1):events;
  const sourceLabel={estimate:'推定履歴による近似',record:'配牌からの記録',mjai:'入力したMJAI',practice:'練習用の履歴'}[aiState.mode];
  const bar = el('i');
  const status = el('p', { class: 'notice' }, '準備中…');
  setChildren(out, status, el('div', { class: 'progress' }, bar));
  aiState.running = true;
  for (const id of ['ai-setup','ai-history']) document.getElementById(id).inert=true;
  document.getElementById('ai-result-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const opts = { ...aiOpts(seat), onProgress: (text, ratio) => { status.textContent = text; if (ratio != null) bar.style.width = (100 * ratio).toFixed(0) + '%'; } };
  try {
    if (full) {
      const r = await ai.analyzeAll(inputEvents, opts);
      setChildren(out, renderFullResults(events, r, seat));
    } else {
      const r = await ai.analyze(inputEvents, opts);
      setChildren(out, renderAiResult(r, seat, inputEvents));
    }
    out.prepend(el('p',{class:'pill'+(sourceLabel.startsWith('推定')?' warn':'')},sourceLabel+' ・ '+inputEvents.length+'件 ・ '+opts.bot));
    if(opts.source==='file' && opts.file && aiState.saveToCache) {
      try {await ai.cacheModel(opts.file); } catch(e) {toast('保存できませんでした '+e.message);}
    }
  } catch (e) {
    console.error(e);
    setChildren(out, el('p', { class: 'error' }, 'Miai の推論に失敗しました：' + (e?.message || e)),
      el('p', { class: 'notice' }, '確認：三麻用モデル（riichi_3p）か／履歴の最後が自家のツモ・他家の打牌か／メモリ不足でないか。iPhone で失敗する場合は推論方式を WebAssembly にして再試行してください。'));
    await ai.closeClient();
  } finally {
    aiState.running = false;
    for (const id of ['ai-setup','ai-history']) document.getElementById(id).inert=false;
    if (ai.environmentInfo().ios) await ai.closeClient();
  }
}

function renderAiResult({ result, backend, manifest, fallbackReason }) {
  const frag = el('div');
  frag.append(el('p', { class: 'notice' }, 'Mikiri ' + backend + '・報酬設定 ' + aiState.bot + '・モデル ' + (manifest?.release || '?') + '（' + (manifest?.game || '?') + '）'));
  if (fallbackReason) frag.append(el('p', { class: 'warn' }, 'WebGPU が使えなかったため WebAssembly で実行しました：' + fallbackReason));
  if (!result.acted) {
    frag.append(el('p', { class: 'warn' }, '最後のイベントの時点で、自家に選択肢がありません（acted=false）。自家のツモ直後、または他家の打牌直後で止まる履歴にしてください。'));
  }
  const top = (result.top_k || []).filter(c=>Number.isFinite(c.prob));
  const maxP = Math.max(...top.map(c => c.prob), 1e-9);
  frag.append(el('div', { class: 'rank-list' }, top.slice(0, 20).map((c, i) => el('div', { class: 'cand' + (i === 0 ? ' best' : '') },
    c.mjai?.pai ? tileEl(c.mjai.pai) : el('span', {}, ''),
    el('div', { class: 'main' }, ai.actionLabel(c.mjai, c.label)),
    el('span', { class: 'pill' }, fmtPct(c.prob)),
    el('div', { class: 'bar' }, el('i', { style: { width: (100 * c.prob / maxP).toFixed(1) + '%' } })),
  ))));
  frag.append(el('p', { class: 'notice' }, '％は Miai の方策確率（その行動を選ぶ確率）です。和了率・放銃率・期待値ではありません。'));
  const er = ai.expectedReward(result, manifest);
  if (er != null) frag.append(el('p', {}, '局面評価（value ヘッドの加重平均）：', el('b', {}, er.toFixed(3)), el('span', { class: 'notice' }, '　モデル内部の報酬単位。pt への換算式は Web SDK では公開されていないため換算していません。')));
  else frag.append(el('p', { class: 'notice' }, 'この判断の局面評価は取得できませんでした。'));
  const danger = ai.dangerRows(result, manifest);
  if (danger) {
    const rows = danger;
    frag.append(el('details', {}, el('summary', {}, '危険度ヘッドの出力（生データ）'),
      el('p', { class: 'notice' }, 'モデルは牌ごと・相手ごとに ' + (result.tile_danger.classes) + ' クラスの確率分布を出力します。クラスの意味と相手の並び順は公式に文書化されていないため、解釈せず数値のみ表示します。'),
      el('div', { class: 'scroll-x' }, el('table', { class: 'data' },
        el('thead', {}, el('tr', {}, el('th', {}, '牌'), el('th', {}, '相手'), ...Array.from({ length: result.tile_danger.classes }, (_, i) => el('th', {}, 'c' + i)))),
        el('tbody', {}, (rows.length ? rows : danger).flatMap(r => r.perOpp.map((d, o) => el('tr', {}, el('td', {}, label(kindToTile(r.kind)) + (r.red ? '(赤)' : '')), el('td', {}, '#' + (o + 1)), ...d.map(x => el('td', {}, (100 * x).toFixed(1))))))),
      ))));
  }
  frag.append(el('details', {}, el('summary', {}, '生の推論結果（JSON）'), el('pre', {}, JSON.stringify({ ...result, tile_danger: result.tile_danger ? '(省略)' : undefined }, null, 1))));
  return frag;
}

function renderFullResults(events, { results, backend, manifest }, seat) {
  const frag = el('div');
  frag.append(el('p', { class: 'notice' }, 'Mikiri ' + backend + '・報酬設定 ' + aiState.bot + '。自家に選択肢があった ' + results.filter(r => r.acted).length + ' か所。'));
  const list = el('div', { class: 'rank-list' });
  results.forEach((r, i) => {
    if (!r.acted || !r.top_k?.length) return;
    const next = responseAt(events,i,seat);
    const ev = events[i];
    const best = r.top_k[0];
    const actual = next ? ai.actionLabel(next) : '（記録なし・判定保留）';
    const same = matchesMove(best.mjai ?? (best.label==='none'?{type:'none'}:null),next);
    list.append(el('div', { class: 'cand' },
      el('span', { class: 'pill' }, '#' + (i + 1)),
      el('div', {}, el('div', { class: 'main' }, describeEvent(ev,seat)),
        el('div', { class: 'meta' }, 'AI1位：' + ai.actionLabel(best.mjai, best.label) + '（' + fmtPct(best.prob) + '）／実際：' + actual)),
      el('span', { class: 'pill ' + (same || !next ? '' : 'warn') }, !next ? '—' : same ? '一致' : '相違'),
    ));
  });
  frag.append(list, el('p', { class: 'notice' }, '「実際」は履歴上の次の自家の行動です（スルーは表示されません）。％は方策確率です。'));
  return frag;
}

// ---- 記録モード UI ----
function recorderUi() {
  const out = [];
  const map = seatMap(state);
  if (!aiState.recording) {
    const hp = aiState.recordingHaipai;
    const rem = t => limitOf(t) - [...hp, ...state.table.dora.slice(0,1)].filter(x => x===t).length;
    out.push(
      el('p', { class: 'notice' }, '局開始時点の情報（局面タブの場風・局・本場・供託・親・持ち点・ドラ表示牌1枚目）と、自家の配牌13枚から記録を始めます。以後は手番に沿って牌をタップするだけで MJAI 履歴ができます。'),
      el('p', {}, '配牌 ' + hp.length + '/13'),
      el('div', { class: 'tiles' }, hp.map((t, i) => tileEl(t, { onclick: () => { hp.splice(i, 1); renderAiHistory(); } }))),
      miniPalette(t => { if (hp.length < 13) { hp.push(t); aiState.recordingHaipai = sortTiles(hp); renderAiHistory(); } }, rem),
      el('div', { class: 'row' },
        el('button', { class: 'btn small', type: 'button', onclick: () => { aiState.recordingHaipai = []; renderAiHistory(); } }, 'クリア'),
        el('button', { class: 'btn primary', type: 'button', disabled: hp.length !== 13 || !state.table.dora.length, onclick: () => { try {aiState.recording = privateLog(rec.newRecording(state, hp, map),map.self);} catch(e){toast(e.message);return;} saveRecording(); renderAiHistory(); } }, 'この配牌で記録開始')),
      !state.table.dora.length ? el('p', { class: 'warn' }, '局面タブでドラ表示牌（1枚目）を入力してください。') : null,
    );
    return out;
  }
  const events = aiState.recording;
  const act = rec.nextActions(events);
  const st = act.st;
  const S = st.self;
  const relName = a => SEAT_NAMES[(a - S + 3) % 3];
  const set = evs => {
    try { if(evs.length>events.length) privateLog(evs,S); }
    catch(e) { toast(e.message); return; }
    aiState.recording = evs;
    aiState.recMods.reach=false;
    aiState.recMods.kan=false;
    saveRecording(); renderAiHistory();
  };
  const guard = fn => { try { fn(); } catch (e) { toast(e.message); } };
  out.push(el('p', {}, el('b', {}, '手番：' + relName(st.turn)), '　', {
    draw: 'ツモ待ち', act: '打牌待ち', actAfterCall: '鳴き後の打牌待ち', rinshan: '嶺上ツモ待ち', claim: relName(st.lastDahai?.actor) + 'の打牌 ' + label(st.lastDahai?.pai) + ' に対する鳴き待ち',
  }[st.stage] || st.stage));
  out.push(el('div', {}, el('span', { class: 'notice' }, '自家の手牌（タップで打牌）'), el('div', { class: 'tiles' }, st.hand.map(t => tileEl(t, {
    onclick: () => guard(() => {
      if (st.turn !== S || !['act', 'actAfterCall'].includes(st.stage)) { toast('自家の打牌の番ではありません'); return; }
      const tsumogiri = st.drawn != null && t === st.drawn && st.hand.filter(x => x === t).length === 1 ? true : (st.drawn === t && aiState.recMods.tsumogiri);
      set(rec.appendDiscard(events, S, t, { tsumogiri, reach: aiState.recMods.reach }));
      aiState.recMods.reach = false;
    }),
    extraClass: st.drawn === t ? 'tg' : '',
  })))));
  if (st.needDora) out.push(el('p', { class: 'warn' }, 'カンが入りました。新しいドラ表示牌をパレットで選んでください。'));
  const selfDraw = st.turn === S && ['draw', 'rinshan'].includes(st.stage);
  const oppTurn = st.turn !== S && st.stage !== 'claim';
  const claimNext = st.stage === 'claim' ? (st.lastDahai.actor + 1) % 3 : null;
  const pick = t => guard(() => {
    if (st.needDora) { set([...events, { type: 'dora', dora_marker: t.replace(/g$/,'') }]); return; }
    if (aiState.recMods.kan) {set(rec.appendKan(events,nextActor,t)); return;}
    if (selfDraw) { set(rec.appendDraw(events, S, t)); return; }
    if (st.stage === 'claim' && claimNext === S) { set(rec.appendDraw(rec.passClaim(events).events, S, t)); return; }
    const actor = st.stage === 'claim' ? claimNext : st.turn;
    if (actor === S) { toast('自家の手番です：手牌の牌をタップして打牌してください'); return; }
    set(rec.appendDiscard(events, actor, t, { tsumogiri: aiState.recMods.tsumogiri, reach: aiState.recMods.reach }));
    aiState.recMods.reach = false;
  });
  const nextActor = st.stage === 'claim' ? claimNext : st.turn;
  out.push(el('p', { class: 'notice' }, st.needDora ? 'パレット：ドラ表示牌' : aiState.recMods.kan ? 'パレット：'+relName(nextActor)+'の暗槓牌' : nextActor === S && (selfDraw || st.stage === 'claim') ? 'パレット：自家のツモ牌' : nextActor !== S ? 'パレット：' + relName(nextActor) + 'の捨て牌' : ''));
  out.push(el('div', { class: 'row' },
    el('button', { class: 'chip' + (aiState.recMods.tsumogiri ? ' on' : ''), type: 'button', onclick: () => { aiState.recMods.tsumogiri = !aiState.recMods.tsumogiri; renderAiHistory(); } }, 'ツモ切り（同牌時も）'),
    el('button', { class: 'chip' + (aiState.recMods.reach ? ' on' : ''), type: 'button', onclick: () => { aiState.recMods.reach = !aiState.recMods.reach; renderAiHistory(); } }, '次の打牌でリーチ'),
  ));
  out.push(miniPalette(pick, () => 4));
  // 鳴き・特殊行動
  const btns = [];
  if (st.stage === 'claim') {
    const from = st.lastDahai.actor, k = kindOf(st.lastDahai.pai);
    for (const a of [0, 1, 2].filter(x => x !== from)) {
      for (const type of ['pon','daiminkan']) {
        const choices=rec.callVariants(events,a,type);
        for (const tiles of choices) {
          const next=rec.appendCall(events,type,a,tiles);
          try { privateLog(next,S); } catch { continue; }
          const detail=choices.length>1 ? (tiles.some(isRed)?'（赤あり）':'（赤なし）') : '';
          btns.push(el('button',{class:'btn small',type:'button',onclick:()=>set(next)},relName(a)+(type==='pon'?'がポン':'が明槓')+detail));
        }
      }
    }
  }
  const actor = st.stage === 'claim' ? claimNext : st.turn;
  const actorCanAct = !st.needDora && st.stage!=='actAfterCall' && (actor!==S || st.stage==='act');
  if (actorCanAct && actor!==S) {
    btns.push(el('button',{class:'chip'+(aiState.recMods.kan?' on':''),type:'button',onclick:()=>{
      aiState.recMods.kan=!aiState.recMods.kan;renderAiHistory();
    }},relName(actor)+'の暗槓牌を選ぶ'));
    for(const k of st.pons[actor]) btns.push(el('button',{class:'btn small',type:'button',
      onclick:()=>guard(()=>set(rec.appendKan(events,actor,kindToTile(k),true)))},relName(actor)+' 加槓 '+label(kindToTile(k))));
  }
  if (rules.nukiEnabled && actorCanAct) {
    if (actor !== S || st.hand.includes('N')) btns.push(el('button', { class: 'btn small', type: 'button', onclick: () => guard(() => {
      let evs = events;
      if (st.stage === 'claim') evs = rec.passClaim(evs).events;
      const s2 = rec.replay(evs);
      if (actor !== S && ['draw', 'claim', 'rinshan'].includes(s2.stage)) evs = rec.appendDraw(evs, actor, null);
      if (actor === S && !['act', 'actAfterCall'].includes(s2.stage)) { toast('先にツモ牌を選んでください'); return; }
      set([...evs, { type: 'kita', actor, pai: 'N' }]);
    }) }, relName(actor) + 'が北抜き'));
  }
  if (actor === S && ['act'].includes(st.stage)) {
    const c = counts34(st.hand);
    SANMA_KINDS.filter(k => c[k] === 4).forEach(k => btns.push(el('button', { class: 'btn small', type: 'button', onclick: () => set([...events, { type: 'ankan', actor: S, consumed: st.hand.filter(x => kindOf(x) === k) }]) }, '自家 暗槓 ' + label(kindToTile(k)))));
    st.pons[S].forEach(k => { const t = st.hand.find(x => kindOf(x) === k); if (t) btns.push(el('button', { class: 'btn small', type: 'button', onclick: () => guard(()=>set(rec.appendKan(events,S,t,true))) }, '自家 加槓 ' + label(t))); });
  }
  if (btns.length) out.push(el('div', { class: 'row', style: { marginTop: '6px' } }, btns));
  out.push(el('div', { class: 'row', style: { marginTop: '6px' } },
    el('button', { class: 'btn small', type: 'button', disabled: events.length <= 2, onclick: () => set(rec.undoAction(events)) }, '1つ戻す'),
    el('button', { class: 'btn small danger', type: 'button', onclick: async () => { if (await confirmDlg('記録を破棄', '記録中の履歴を削除します。', '破棄')) { aiState.recording = null; saveRecording(); renderAiHistory(); } } }, '記録を破棄'),
    el('button',{class:'btn small',type:'button',onclick:()=>{
      const url=URL.createObjectURL(new Blob([events.map(x=>JSON.stringify(x)).join('\n')],{type:'application/x-ndjson'}));
      const link=el('a',{href:url,download:'sanma-hand.jsonl'});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
    }},'MJAIを書き出す'),
    el('button', { class: 'btn small', type: 'button', onclick: () => { aiState.mjaiText = events.map(e => JSON.stringify(e)).join('\n'); aiState.mjaiSeat = S; aiState.mode = 'mjai'; renderAiHistory(); } }, 'MJAIとして編集'),
  ));
  out.push(el('div', { class: 'rec-log' }, events.slice(2).map((e, i) => el('div', {}, (i + 1) + '. ' + describeEvent(e, S)))));
  const canAnalyze = act.canAnalyzeDiscard || act.canAnalyzeCall;
  if (canAnalyze) out.push(runButtons(() => events, S, true));
  else out.push(el('p', { class: 'notice' }, '自家のツモ直後・鳴き後、または他家の打牌直後で「この時点の判断を分析」できます。'),
    el('button', { class: 'btn', type: 'button', disabled: aiState.running, onclick: () => runAi(() => events, S, true) }, '局全体の自家の判断を分析'));
  return out;
}

function describeEvent(e, S) {
  const who = a => SEAT_NAMES[(a - S + 3) % 3];
  switch (e.type) {
    case 'tsumo': return who(e.actor) + ' ツモ ' + (e.pai === '?' ? '' : label(e.pai));
    case 'dahai': return who(e.actor) + ' 打 ' + label(e.pai) + (e.tsumogiri ? '（ツモ切り）' : '');
    case 'reach': return who(e.actor) + ' リーチ';
    case 'reach_accepted': return who(e.actor) + ' リーチ成立';
    case 'pon': return who(e.actor) + ' ポン ' + label(e.pai);
    case 'daiminkan': return who(e.actor) + ' 明槓 ' + label(e.pai);
    case 'ankan': return who(e.actor) + ' 暗槓 ' + label(e.consumed[0]);
    case 'kakan': return who(e.actor) + ' 加槓 ' + label(e.pai);
    case 'kita': return who(e.actor) + ' 北抜き';
    case 'dora': return '新ドラ表示 ' + label(e.dora_marker);
    default: return e.type;
  }
}

function miniPalette(onPick, rem) {
  return el('div', { class: 'palette', style: { margin: '6px 0' } }, paletteTiles().flat().map(t => {
    const left = rem(t);
    return tileEl(t, { onclick: () => onPick(t), disabled: left <= 0 });
  }));
}

// ---------------- ルール ----------------
function settlementView() {
  const {oka,rows,net}=settlement(state.players.map(p=>p.score),ranks(state),rules);
  return el('details',{},el('summary',{},'現在の持ち点で終局した場合の精算'),
    el('p',{class:'notice'},'返し点 '+rules.returnPoints+'点 ・ オカ '+oka+' pt ・ 未回収の供託は除外。1,000点＝1 pt、同点は起家に近い順です。'),
    el('table',{class:'data'},el('thead',{},el('tr',{},['順位','持ち点','ウマ','オカ','合計 pt'].map(x=>el('th',{},x)))),
      el('tbody',{},rows.map((r,i)=>el('tr',{},[SEAT_NAMES[i]+' '+r.rank+'位',r.points,r.uma,r.bonus,r.total.toFixed(1)].map(x=>el('td',{},x)))))),
    Math.abs(net)>.0001?el('p',{class:'warn'},'差し引き '+net.toFixed(1)+' pt。供託、持ち点の合計、ウマ、オカをご確認ください。'):null);
}

function renderRules() {
  const box = document.getElementById('rules-card');
  const presets = allPresets(ruleStore);
  const cur = presets.find(p => p.id === ruleStore.activeId) || JANTAMA;
  const editable = !cur.builtin;
  const draft = { ...cur };
  const fields = RULE_FIELDS.map(f => {
    const unver = cur.builtin && (cur.unverified || []).includes(f.key);
    const badge = el('span', { class: 'row', style: { gap: '3px', marginTop: '2px' } },
      el('span', { class: 'pill' + (f.calc ? '' : ' warn') }, f.calc ? '計算対応' : '計算に未使用'),
      el('span', { class: 'pill' + (f.ai === 'input' ? '' : ' warn') }, 'AI: ' + AI_SUPPORT_TEXT[f.ai]),
      unver ? el('span', { class: 'pill red' }, '要確認') : null);
    let input;
    if (f.type === 'bool') input = el('input', { type: 'checkbox', checked: draft[f.key], disabled: !editable, onchange: e => { draft[f.key] = e.target.checked; } });
    else if (f.type === 'select') input = el('select', { disabled: !editable, onchange: e => { draft[f.key] = e.target.value; } }, f.options.map(([v, l]) => el('option', { value: v, selected: draft[f.key] === v }, l)));
    else if (f.type === 'text') input = el('textarea', { rows: 2, disabled: !editable, style: { minHeight: '48px' }, oninput: e => { draft[f.key] = e.target.value; } }, draft[f.key] || '');
    else input = el('input', { type: 'number', min: f.min, max: f.max, step: f.step || 1, value: draft[f.key], disabled: !editable, onchange: e => { draft[f.key] = Number(e.target.value); } });
    return el('div', { style: { borderBottom: '1px solid var(--line)', padding: '6px 0' } }, el('label', { class: f.type === 'bool' ? 'row' : 'field' }, f.type === 'bool' ? [input, el('span', {}, f.label)] : [f.label, input]), badge);
  });
  setChildren(box, 
    el('h2', {}, 'ルール設定'), settlementView(),
    el('div', { class: 'row' },
      el('select', { onchange: e => { ruleStore.activeId = e.target.value; saveRuleStore(ruleStore); rules = activeRules(ruleStore); renderRules(); renderBoardTab(); } }, presets.map(p => el('option', { value: p.id, selected: p.id === cur.id }, p.name))),
      el('button', { class: 'btn small', type: 'button', onclick: () => {
        try { normalizeRules(draft); } catch(e) { toast(e.message); return; }
        const id = 'p' + Date.now().toString(36);
        ruleStore.presets.push({ ...normalizeRules(draft), id, name: cur.name.replace(/（.*）$/, '') + '（カスタム）', builtin: false, unverified: [] });
        ruleStore.activeId = id; saveRuleStore(ruleStore); rules = activeRules(ruleStore); renderRules(); renderBoardTab(); toast('プリセットを作成しました');
      } }, '複製して新規作成'),
      editable ? el('button', { class: 'btn small danger', type: 'button', onclick: async () => {
        if (!await confirmDlg('プリセット削除', cur.name + ' を削除します。', '削除')) return;
        ruleStore.presets = ruleStore.presets.filter(p => p.id !== cur.id); ruleStore.activeId = 'jantama'; saveRuleStore(ruleStore); rules = activeRules(ruleStore); renderRules(); renderBoardTab();
      } }, '削除') : null,
    ),
    editable ? el('label', { class: 'field' }, 'プリセット名', el('input', { value: draft.name, oninput: e => { draft.name = e.target.value; } })) : el('p', { class: 'notice' }, '標準プリセットは編集できません。「複製して新規作成」で変更できます。「要確認」は雀魂の公式資料で値を確認できなかった項目です。'),
    ...fields,
    editable ? el('button', { class: 'btn primary block', type: 'button', style: { marginTop: '10px' }, onclick: () => {
      try { normalizeRules(draft); } catch(e) { toast(e.message); return; }
      const i = ruleStore.presets.findIndex(p => p.id === cur.id);
      ruleStore.presets[i] = { ...normalizeRules(draft), id: cur.id, name: draft.name || 'カスタム', builtin: false, unverified: [] };
      saveRuleStore(ruleStore); rules = activeRules(ruleStore); renderRules(); renderBoardTab(); toast('保存しました');
    } }, '保存') : null,
    el('p', { class: 'notice', style: { marginTop: '10px' } }, '「計算対応」はこのアプリの牌効率・点数計算への反映、「AI」は Miai 三麻モデルへの反映です。AIは学習時のルールで判断するため、ここで変えた多くの設定はAIの判断に影響しません。'),
  );
}

// ---------------- データ ----------------
function loadSlots() { try { return JSON.parse(localStorage.getItem(SLOTS_KEY) || '[]'); } catch { return []; } }
function saveSlots(s) { localStorage.setItem(SLOTS_KEY, JSON.stringify(s)); }

function renderData() {
  const box = document.getElementById('data-card');
  const slots = loadSlots();
  const name = el('input', { placeholder: '例：南2局 親リーチへの対応', style: { flex: '1' } });
  setChildren(box, 
    el('h2', {}, '局面の保存・読み込み'),
    el('p', { class: 'notice' }, '入力中の局面は自動でこの端末に保存されます。名前を付けて複数保存できます。保存先はこのブラウザ内だけです。'),
    el('div', { class: 'row' }, name, el('button', { class: 'btn primary', type: 'button', onclick: () => {
      slots.unshift({ name: name.value.trim() || new Date().toLocaleString('ja-JP'), savedAt: new Date().toISOString(), state, rulesId: ruleStore.activeId });
      saveSlots(slots.slice(0, 100)); toast('保存しました'); renderData();
    } }, '名前を付けて保存')),
    slots.length ? el('table', { class: 'data' }, el('tbody', {}, slots.map((s, i) => el('tr', {},
      el('td', {}, s.name, el('div', { class: 'notice' }, s.savedAt.slice(0, 16).replace('T', ' '))),
      el('td', {}, el('button', { class: 'btn small', type: 'button', onclick: () => { if(allPresets(ruleStore).some(p=>p.id===s.rulesId)) {ruleStore.activeId=s.rulesId;saveRuleStore(ruleStore);rules=activeRules(ruleStore);}
        commit(() => { state = sanitizeState(s.state); }); toast('読み込みました'); switchTab('board'); } }, '読込')),
      el('td', {}, el('button', { class: 'btn small danger', type: 'button', onclick: async () => { if (await confirmDlg('削除', s.name + ' を削除します。', '削除')) { slots.splice(i, 1); saveSlots(slots); renderData(); } } }, '削除')),
    )))) : el('p', { class: 'notice' }, '保存した局面はありません。'),
    el('h3', {}, 'ファイル'),
    el('div', { class: 'row' },
      el('button', { class: 'btn', type: 'button', onclick: exportJson }, 'JSONを書き出す'),
      el('label', { class: 'btn' }, 'JSONを読み込む', el('input', { type: 'file', accept: '.json', style: { display: 'none' }, onchange: importJson })),
      el('button', { class: 'btn', type: 'button', onclick: loadSample }, 'サンプル局面'),
    ),
    el('p', { class: 'notice' }, 'v0.1 で書き出した JSON も読み込めます（鳴かれた牌の相手は手動で再指定）。'),
  );
  setChildren(document.getElementById('about-card'), 
    el('h2', {}, 'このアプリについて'),
    el('p', {}, '三麻研究室 v' + VERSION + '：対局後の検討・オフライン練習用の非公式ツールです。Miai / Mikiri の開発者とは無関係です。'),
    el('p', { class: 'warn' }, '対人オンライン対局中のリアルタイム補助や自動打牌には使用しないでください。雀魂など対局サービスへの接続機能はありません。'),
    el('ul', { class: 'notice' },
      el('li', {}, '推論エンジン：Mikiri（© 2026 nanomena, MIT License）— vendor/mikiri/LICENSE'),
      el('li', {}, '公式三麻モデル 2612 ・ Miai Mahjong by nanomena（Miai Model License 1.0）'),
      el('li', {}, '牌画像：FluffyStuff/riichi-mahjong-tiles（CC0 1.0）'),
      el('li', {}, 'データ：局面・設定・モデルはこの端末のブラウザ内に保存。外部サーバーへ送信しません'),
    ),
    el('div', { class: 'row' },
      el('button', { class: 'btn small', type: 'button', onclick: async () => { const regs = await navigator.serviceWorker?.getRegistrations?.() || []; for (const r of regs) await r.update(); toast('更新を確認しました。新しい版があれば再読み込みで反映されます'); } }, '更新を確認'),
      el('button', { class: 'btn small danger', type: 'button', onclick: async () => { if (!await confirmDlg('初期化', '局面・保存スロット・ルールプリセット・記録を削除します（モデルのキャッシュは「AI精密分析」から削除）。', '初期化')) return; for (const k of [STATE_KEY, SLOTS_KEY, LEGACY_KEY, 'sanmalab-rules-v2', 'sanmalab-recording']) localStorage.removeItem(k); location.reload(); } }, 'すべて初期化'),
    ),
  );
}

function exportJson() {
  const data = { app: 'miai-sanma-lab', version: VERSION, exportedAt: new Date().toISOString(), state, rules };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = el('a', { href: url, download: 'sanma-position.json' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function importJson(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    let s;
    if (d.app === 'miai-sanma-lab' && d.state) {
      s = sanitizeState(d.state);
      if(d.rules && await confirmDlg('ルールも読み込む','ファイルのルールを新しいプリセットに保存しますか？ 閉じると現在のルールを使います。','読み込む')) {
        const imported=normalizeRules({...d.rules,id:'p'+Date.now().toString(36),name:String(d.rules.name || '読込ルール'),builtin:false});
        ruleStore.presets.push(imported); ruleStore.activeId=imported.id;
        saveRuleStore(ruleStore);rules=activeRules(ruleStore);
      }
    }
    else if (d.version === 2 || d.players) s = sanitizeState(d);
    else s = migrateV1(d);
    commit(() => { state = s; });
    toast('読み込みました');
    switchTab('board');
  } catch (err) { toast('読み込めません：' + err.message); }
}

function loadSample() {
  const T = x => parseLegacy(x);
  const riv = (s, tg = []) => T(s).map((t, i) => ({ t, tsumogiri: tg.includes(i), riichi: false, calledBy: null }));
  const s = emptyState();
  s.table = { bakaze: 'S', kyoku: 2, honba: 0, kyotaku: 0, oya: 1, dora: ['4s'], remaining: null };
  s.hand = T('1234567p 234s 77s N');
  s.tsumo = '8p';
  s.players[0].score = 34500; s.players[1].score = 28500; s.players[2].score = 42000;
  s.players[1].river = riv('9m E 1s 9s', [2]);
  s.players[2].river = riv('S 9s 2p 1m');
  s.players[0].river = riv('1m W 9p', [1]);
  s.players[1].melds = [];
  s.players[2].nuki = 1;
  commit(() => { state = s; });
  switchTab('board');
  toast('サンプル局面を読み込みました');
}

// ---------------- タブ ----------------
function switchTab(name) {
  currentTab = name;
  for (const b of document.querySelectorAll('nav.tabs button')) b.classList.toggle('active', b.dataset.tab === name);
  for (const t of ['board', 'simple', 'ai', 'rules', 'data']) document.getElementById('tab-' + t).hidden = t !== name;
  if (name === 'board') renderBoardTab();
  if (name === 'simple') renderSimple();
  if (name === 'ai' && !aiState.running && !aiState.installing) { renderAiSetup(); renderAiHistory(); }
  if (name === 'rules') renderRules();
  if (name === 'data') renderData();
  window.scrollTo({ top: 0 });
}

document.querySelectorAll('nav.tabs button').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
document.getElementById('ver').textContent = 'v' + VERSION;
renderBoardTab();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost','127.0.0.1'].includes(location.hostname))) {
  navigator.serviceWorker?.register('./sw.js',{updateViaCache:'none'}).then(reg => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) toast('新しいバージョンを取得しました。再読み込みで反映されます', 5000); });
    });
  }).catch(e => console.warn('SW', e));
}
