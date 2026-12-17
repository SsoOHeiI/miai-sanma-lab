// DOM ヘルパー・牌の描画
import { faceFile, isRed, isGold, label } from './tiles.js';

const TILE_BASE = new URL('../assets/tiles/', import.meta.url).href;

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

export function tileEl(t, opts = {}) {
  const tag = opts.onclick ? 'button' : 'span';
  const cls = ['tile'];
  if (isGold(t)) cls.push('gold');
  if (opts.side) cls.push('side');
  if (opts.tg) cls.push('tg');
  if (opts.called) cls.push('called');
  if (opts.dim) cls.push('dim');
  if (opts.extraClass) cls.push(opts.extraClass);
  const e = el(tag, { class: cls.join(' '), title: opts.title || label(t), 'aria-label': opts.aria || label(t), type: tag === 'button' ? 'button' : null, onclick: opts.onclick, disabled: opts.disabled });
  e.style.backgroundImage = `url("${TILE_BASE}${faceFile(t)}.svg")`;
  if (opts.badge != null) e.append(el('span', { class: 'badge' }, opts.badge));
  if (opts.mark) e.append(el('span', { class: 'mark ' + (opts.markClass || '') }, opts.mark));
  return e;
}

export function backTile() { return el('span', { class: 'tile back', 'aria-label': '裏' }); }

// null/false を除いて子要素を置き換える
export function setChildren(node, ...children) {
  node.replaceChildren(...children.flat(Infinity).filter(c => c != null && c !== false));
}

export function toast(msg, ms = 2200) {
  const t = el('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

// 選択肢ダイアログ。choices: [{label, value, class}] → Promise<value|null>
export function choose(title, choices, body) {
  const dlg = document.getElementById('dlg');
  setChildren(dlg,
    el('h2', {}, title),
    body || null,
    el('div', { class: 'actions' }, choices.map(c => el('button', { class: 'btn ' + (c.class || ''), type: 'button', onclick: () => { dlg.close(); res(c.value); } }, c.label)),
      el('button', { class: 'btn', type: 'button', onclick: () => { dlg.close(); res(null); } }, '閉じる')),
  );
  let res;
  const p = new Promise(r => { res = r; });
  dlg.showModal();
  dlg.onclose = () => res(null);
  return p;
}

export function confirmDlg(title, text, okLabel = 'OK') {
  return choose(title, [{ label: okLabel, value: true, class: 'primary' }], el('p', {}, text));
}

export function fmtPct(p) { return (100 * p).toFixed(p >= 0.1 ? 1 : 2) + '%'; }
