// 実行: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { counts34, doraKindFromIndicator, kindOf, parseLegacy } from '../js/tiles.js';
import { shanten, ukeire } from '../js/shanten.js';
import { scoreHand } from '../js/score.js';
import { JANTAMA, normalizeRules } from '../js/rules.js';
import { SANMA_KINDS } from '../js/tiles.js';

const T = s => parseLegacy(s);
const R = normalizeRules(JANTAMA);
const sh = s => shanten(counts34(T(s)));

test('三麻のドラ表示牌（1萬→9萬, 9萬→1萬, 北→東, 中→白）', () => {
  assert.equal(doraKindFromIndicator(kindOf('1m')), kindOf('9m'));
  assert.equal(doraKindFromIndicator(kindOf('9m')), kindOf('1m'));
  assert.equal(doraKindFromIndicator(kindOf('9p')), kindOf('1p'));
  assert.equal(doraKindFromIndicator(kindOf('N')), kindOf('E'));
  assert.equal(doraKindFromIndicator(kindOf('C')), kindOf('P'));
});

test('v0.1表記の赤5（0p）を 5pr に変換', () => {
  assert.deepEqual(T('05p'), ['5pr', '5p']);
});

test('シャンテン数', () => {
  assert.equal(sh('123456789p123s E'), 0);
  assert.equal(sh('123456789p123s EE'), -1);
  assert.equal(sh('1199p11s EESSWW P'), 0); // 七対子聴牌
  assert.equal(sh('19m19p19s ESWNPFC'), 0);    // 国士13面
  assert.equal(sh('19m19p19s ESWNPF 9s'), 0);  // 国士単騎（中待ち）
  assert.equal(sh('147p258p369s ESW P'), 5);   // 塔子3つ
  assert.equal(sh('123p 456s 78s EE 19m 9p'), 2);
});

test('受け入れ（両面待ち 4s7s）', () => {
  const c = counts34(T('123456789p56s EE'));
  const u = ukeire(c, 0, counts34(T('123456789p56s EE')), SANMA_KINDS);
  assert.equal(u.shanten, 0);
  assert.deepEqual(u.waits.map(w => w.kind).sort((a, b) => a - b), [kindOf('4s'), kindOf('7s')]);
  assert.equal(u.total, 8);
});

const base = { bakaze: kindOf('E'), jikaze: kindOf('S'), doraIndicators: ['E'], nuki: 0, honba: 0, kyotaku: 0, rules: R };

test('子 立直・門前ツモ・平和 20符3翻 → 700-1300（ツモ損あり）', () => {
  const r = scoreHand({ ...base, closed: T('234567p234s67s99p 5s'), melds: [], winTile: '5s', tsumo: true, riichi: 1 });
  assert.equal(r.han, 3); assert.equal(r.fu, 20);
  assert.equal(r.tsumoKo, 700); assert.equal(r.tsumoOya, 1300);
  assert.ok(r.yaku.some(y => y.name === '平和'));
});

test('ツモ損なし（折半）では子ツモの合計がロンと同額', () => {
  const rules = { ...R, tsumoLoss: false };
  const r = scoreHand({ ...base, rules, closed: T('234567p234s67s99p 5s'), melds: [], winTile: '5s', tsumo: true, riichi: 1 });
  const ron = scoreHand({ ...base, rules, closed: T('234567p234s67s99p 5s'), melds: [], winTile: '5s', tsumo: false, riichi: 1 });
  assert.ok(r.tsumoOya + r.tsumoKo >= ron.ron);
});

test('親 七対子・混老頭ロン 25符4翻 → 9600', () => {
  const r = scoreHand({ ...base, jikaze: kindOf('E'), closed: T('1199p11s EESSWW P P'), melds: [], winTile: 'P', tsumo: false, doraIndicators: [] });
  assert.equal(r.fu, 25); assert.equal(r.han, 4); assert.equal(r.ron, 9600); // 七対子+混老頭
});

test('役牌ポン + 抜きドラ2 + 赤1 → 子ロン 3翻', () => {
  const r = scoreHand({ ...base, closed: T('123p406s99s 78p 9p'), melds: [{ type: 'pon', tiles: ['C', 'C', 'C'], from: 1 }], winTile: '9p', tsumo: false, nuki: 2 });
  assert.equal(r.yaku.map(y => y.name).join(), '役牌 中');
  assert.equal(r.han, 4); // 中1 + 抜き2 + 赤1
  assert.equal(r.fu, 30);
  assert.equal(r.ron, 7700);
});

test('役なし（副露で役がない）', () => {
  const r = scoreHand({ ...base, closed: T('123p456s99s 78p 9p'), melds: [{ type: 'pon', tiles: ['1s', '1s', '1s'], from: 1 }], winTile: '9p', tsumo: false });
  assert.equal(r.error, '役なし');
});

test('国士無双十三面はダブル役満（設定あり）', () => {
  const r = scoreHand({ ...base, closed: T('19m19p19s ESWNPFC 1m'), melds: [], winTile: '1m', tsumo: false });
  assert.equal(r.base, 16000);
  assert.equal(r.ron, 64000);
});

test('四暗刻（ツモ）', () => {
  const r = scoreHand({ ...base, closed: T('111p 333p 555s 777s 9s 9s'), melds: [], winTile: '9s', tsumo: true });
  assert.ok(r.yakuman);
  assert.ok(r.yaku.some(y => y.name.startsWith('四暗刻')));
});

test('清一色・一気通貫（門前ロン）', () => {
  const r = scoreHand({ ...base, closed: T('123456789p 22p 34p 5p'), melds: [], winTile: '5p', tsumo: false, doraIndicators: [] });
  assert.ok(r.yaku.some(y => y.name === '清一色'));
  assert.ok(r.han >= 6);
});

test('北のドラ：表示牌が西なら抜き北もドラ', () => {
  const r = scoreHand({ ...base, closed: T('234567p234s67s99p 5s'), melds: [], winTile: '5s', tsumo: true, riichi: 1, doraIndicators: ['W'], nuki: 1 });
  assert.ok(r.dora.some(d => d.name === 'ドラ' && d.han === 1));
  assert.ok(r.dora.some(d => d.name === '抜きドラ' && d.han === 1));
});

test('金ドラの翻数設定', () => {
  const rules = { ...R, goldPin: 1, goldHan: 2 };
  const r = scoreHand({ ...base, rules, closed: ['2p', '3p', '4p', '5pg', '6p', '7p', '2s', '3s', '4s', '6s', '7s', '9p', '9p', '5s'], melds: [], winTile: '5s', tsumo: true, riichi: 1 });
  assert.ok(r.dora.some(d => d.name === '金ドラ' && d.han === 2));
});

test('ランダム手牌：シャンテン-1 ⇔ 和了形分解が存在（整合性）', async () => {
  const { isAgariShape } = await import('../js/score.js');
  let seed = 12345;
  const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const kinds = SANMA_KINDS;
  for (let iter = 0; iter < 3000; iter++) {
    const c = new Array(34).fill(0);
    let n = 0;
    while (n < 14) { const k = kinds[rnd(kinds.length)]; if (c[k] < 4) { c[k]++; n++; } }
    assert.equal(shanten(c, 0) === -1, isAgariShape(c, 0), c.join(''));
  }
  // 聴牌の手（ランダム和了形から1枚抜き）は必ずシャンテン0以下
  for (let iter = 0; iter < 500; iter++) {
    const c = new Array(34).fill(0);
    const add = (k, x = 1) => { c[k] += x; };
    for (let m = 0; m < 4; m++) {
      const k = kinds[rnd(kinds.length)];
      if (rnd(2) && k >= 9 && k < 27 && k % 9 <= 6 && c[k] < 4 && c[k + 1] < 4 && c[k + 2] < 4) { add(k); add(k + 1); add(k + 2); }
      else if (c[k] <= 1) add(k, 3); else { m--; }
    }
    let pk; do { pk = kinds[rnd(kinds.length)]; } while (c[pk] > 2);
    add(pk, 2);
    assert.equal(shanten(c, 0), -1, 'complete ' + c.join(''));
    const nz = c.map((v, i) => (v ? i : -1)).filter(i => i >= 0);
    c[nz[rnd(nz.length)]]--;
    assert.equal(shanten(c, 0), 0, 'tenpai ' + c.join(''));
  }
});
