// 局面 → 推定MJAI履歴の再構成テスト
// MIKIRI_DUMMY_MODEL に三麻パッケージ（ダミー重み可）のパスを指定すると、同梱SDK（vendor/mikiri）で実際に推論まで通す。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { emptyState } from '../js/state.js';
import { reconstruct } from '../js/mjai.js';
import { JANTAMA, normalizeRules } from '../js/rules.js';
import { parseLegacy } from '../js/tiles.js';

const R = normalizeRules(JANTAMA);
const T = s => parseLegacy(s);
const riv = (s, opts = {}) => T(s).map((t, i) => ({ t, tsumogiri: (opts.tg || []).includes(i), riichi: opts.riichi === i, calledBy: opts.called?.[i] ?? null }));

function stateA() {
  // 自家が親、4巡目のツモ番
  const s = emptyState();
  s.table.oya = 0; s.table.dora = ['4s'];
  s.hand = T('1235p 4577s 99s EE N'); // 13
  s.tsumo = '6p';
  s.players[0].river = riv('1m 9m W', { tg: [1] });
  s.players[1].river = riv('S P 1s', { tg: [2] });
  s.players[2].river = riv('C 9p 2s');
  return s;
}

function stateB() {
  // 上家が親。自家が上家の2打目の發をポン、打牌済み。下家が北抜き1回。現在：自家のツモ番
  const s = emptyState();
  s.table.oya = 2; s.table.kyoku = 3; s.table.dora = ['9m']; s.table.honba = 1;
  s.players[2].river = riv('1m F 9p 3s', { called: { 1: 0 } });
  s.players[0].river = riv('W 1s 9m', { tg: [2] });
  s.players[1].river = riv('E 1p 7s');
  s.players[1].nuki = 1;
  s.players[0].melds = [{ type: 'pon', tiles: ['F', 'F', 'F'], from: 2 }];
  s.hand = T('234p 06s 789s 22p');  // 10
  s.tsumo = '3s';
  return s;
}

function stateC() {
  // 鳴き判断：下家が親、上家が今 5p を捨てた
  const s = emptyState();
  s.table.oya = 1; s.table.kyoku = 2; s.table.dora = ['P'];
  s.players[1].river = riv('E 9m 1s 2s');
  s.players[2].river = riv('S N 3p 5p');
  s.players[0].river = riv('W 1m 9s');
  s.players[2].riichi = true;
  s.players[2].river[2].riichi = true;
  s.hand = T('556p 234s 678s 11p FF');
  s.analysis.phase = 'call'; s.analysis.callTile = '5p'; s.analysis.callFrom = 2;
  return s;
}

const cases = { A: stateA, B: stateB, C: stateC };

for (const [name, make] of Object.entries(cases)) {
  test('推定履歴の再構成 ' + name, () => {
    const r = reconstruct(make(), R);
    assert.equal(r.events[0].type, 'start_game');
    assert.equal(r.events[1].type, 'start_kyoku');
    const tehai = r.events[1].tehais[r.self];
    assert.equal(tehai.length, 13);
    assert.ok(tehai.every(t => t !== '?'));
    const last = r.events.at(-1);
    if (name === 'C') assert.deepEqual([last.type, last.pai], ['dahai', '5p']);
    else assert.equal(last.type, 'tsumo');
  });
}

test('座席の割り当て：起家が座席0', () => {
  const r = reconstruct(stateB(), R);
  const sk = r.events[1];
  assert.equal(sk.oya, 2); // 3局目の親 = 座席2
  assert.equal((sk.oya - (sk.kyoku - 1) + 3) % 3, 0);
});

const model = process.env.MIKIRI_DUMMY_MODEL;
test('同梱SDK＋三麻パッケージで推定履歴を推論（MIKIRI_DUMMY_MODEL 指定時のみ）', { skip: !model || !existsSync(model) }, async () => {
  const dist = fileURLToPath(new URL('../vendor/mikiri/dist/', import.meta.url));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => (String(u).startsWith('file:') ? new Response(readFileSync(fileURLToPath(String(u)))) : realFetch(u, o));
  const sdk = await import(pathToFileURL(dist + 'index.js').href);
  for (const [name, make] of Object.entries(cases)) {
    const r = reconstruct(make(), R);
    let listener = null;
    const ctrl = new sdk.MikiriWorkerController(x => listener?.(x));
    const transport = { postMessage: q => { void ctrl.handle(q); }, onMessage: h => { listener = h; }, terminate: () => ctrl.dispose() };
    const client = await sdk.Riichi3P.create({ modelBytes: new Uint8Array(readFileSync(model)), wasmUrl: pathToFileURL(dist + 'mikiri.mjs').href, seat: r.self, bot: 'B', backend: 'wasm', topK: 20, transport });
    const res = await client.feed(r.events, { withOutcome: true });
    assert.equal(res.acted, true, name + ': 最後のイベントで自家の判断がある');
    assert.ok(res.top_k.length > 0);
    if (name === 'C') assert.ok(res.top_k.some(c => c.mjai === null || c.mjai?.type === 'none' || c.mjai?.type === 'pon' || c.mjai?.type === 'hora'), 'C: 鳴き判断の候補');
    else assert.ok(res.top_k.every(c => c.mjai?.type !== 'pon'));
    await client.close();
  }
  globalThis.fetch = realFetch;
});
