// ルール設定・プリセット
// 「計算対応」= このアプリの牌効率・点数計算が設定値どおりに計算するか
// 「AI対応」 = Miai/Mikiri の三麻モデル（riichi-3p-2612）がその設定を入力として受け取れるか

export const RULE_FIELDS = [
  { key: 'redPin', label: '赤5筒の枚数', type: 'number', min: 0, max: 4, calc: true, ai: 'fixed1' },
  { key: 'redSou', label: '赤5索の枚数', type: 'number', min: 0, max: 4, calc: true, ai: 'fixed1' },
  { key: 'goldPin', label: '金5筒の枚数', type: 'number', min: 0, max: 4, calc: true, ai: 'none' },
  { key: 'goldSou', label: '金5索の枚数', type: 'number', min: 0, max: 4, calc: true, ai: 'none' },
  { key: 'goldHan', label: '金ドラ1枚あたりの翻数', type: 'number', min: 1, max: 5, calc: true, ai: 'none' },
  { key: 'nukiEnabled', label: '北抜きあり', type: 'bool', calc: true, ai: 'fixedOn' },
  { key: 'nukiHan', label: '抜き北1枚あたりの翻数', type: 'number', min: 0, max: 3, calc: true, ai: 'fixed1' },
  { key: 'kitaYakuhai', label: '北を役牌として扱う', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'tsumoLoss', label: 'ツモ損あり', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'length', label: '対局の長さ', type: 'select', options: [['hanchan', '半荘戦'], ['tonpu', '東風戦']], calc: false, ai: 'input' },
  { key: 'startPoints', label: '初期持ち点', type: 'number', min: 0, max: 200000, step: 1000, calc: true, ai: 'input' },
  { key: 'returnPoints', label: '返し点', type: 'number', min: 0, max: 200000, step: 1000, calc: true, ai: 'none' },
  { key: 'uma1', label: 'ウマ（1位）', type: 'number', min: -100, max: 100, calc: true, ai: 'bot' },
  { key: 'uma2', label: 'ウマ（2位）', type: 'number', min: -100, max: 100, calc: true, ai: 'bot' },
  { key: 'uma3', label: 'ウマ（3位）', type: 'number', min: -100, max: 100, calc: true, ai: 'bot' },
  { key: 'kuitan', label: '喰いタン', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'atozuke', label: '後付け', type: 'bool', calc: false, ai: 'fixedModel' },
  { key: 'doubleYakuman', label: 'ダブル役満（国士13面・四暗刻単騎・純正九蓮・大四喜）', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'multiYakuman', label: '役満の複合', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'kazoe', label: '数え役満', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'kiriage', label: '切り上げ満貫', type: 'bool', calc: true, ai: 'fixedModel' },
  { key: 'multiRon', label: 'ダブロン', type: 'bool', calc: false, ai: 'fixedModel' },
  { key: 'tobi', label: '飛び終了', type: 'bool', calc: false, ai: 'fixedModel' },
  { key: 'honbaRon', label: '1本場あたりのロン加算', type: 'number', min: 0, max: 3000, step: 100, calc: true, ai: 'fixedModel' },
  { key: 'honbaTsumo', label: '1本場あたりのツモ加算（1人分）', type: 'number', min: 0, max: 1500, step: 100, calc: true, ai: 'fixedModel' },
  { key: 'notes', label: 'メモ（その他の三麻固有ルール）', type: 'text', calc: false, ai: 'none' },
];

export const AI_SUPPORT_TEXT = {
  input: 'AIに入力',
  fixed1: 'モデル固定（各1枚）',
  fixedOn: 'モデル固定（あり）',
  fixedModel: 'モデル内部の固定ルール（変更不可・内容は未公開）',
  bot: 'A/B/Cの報酬設定で近似のみ',
  none: '非対応',
};

export const JANTAMA = Object.freeze({
  id: 'jantama',
  name: '雀魂三麻（標準）',
  builtin: true,
  redPin: 1, redSou: 1, goldPin: 0, goldSou: 0, goldHan: 2,
  nukiEnabled: true, nukiHan: 1, kitaYakuhai: false,
  tsumoLoss: true,
  length: 'hanchan',
  startPoints: 35000, returnPoints: 40000,
  uma1: 15, uma2: 0, uma3: -15,
  kuitan: true, atozuke: true,
  doubleYakuman: true, multiYakuman: true, kazoe: true, kiriage: false,
  multiRon: true, tobi: true,
  honbaRon: 300, honbaTsumo: 100,
  notes: '',
  // 公式資料で確認できなかった値（UIに「要確認」と表示する）
  unverified: ['tsumoLoss', 'kitaYakuhai', 'honbaRon', 'honbaTsumo', 'uma1', 'uma2', 'uma3'],
});

export const RULES_KEY = 'sanmalab-rules-v2';

export function loadRuleStore(storage = globalThis.localStorage) {
  let store = null;
  try { store = JSON.parse(storage?.getItem(RULES_KEY) || 'null'); } catch { store = null; }
  if (!store || !Array.isArray(store.presets)) store = { activeId: 'jantama', presets: [] };
  return store;
}

export function saveRuleStore(store, storage = globalThis.localStorage) {
  storage?.setItem(RULES_KEY, JSON.stringify({ activeId: store.activeId, presets: store.presets.filter(p => !p.builtin) }));
}

export function allPresets(store) { return [JANTAMA, ...store.presets.filter(p => !p.builtin)]; }

export function activeRules(store) {
  return normalizeRules(allPresets(store).find(p => p.id === store.activeId) || JANTAMA);
}

export function normalizeRules(r) {
  const out = { ...JANTAMA, ...r };
  for (const f of RULE_FIELDS) {
    if (f.type === 'number') {
      let v = Number(out[f.key]);
      if (!Number.isFinite(v)) v = JANTAMA[f.key];
      out[f.key] = Math.min(f.max, Math.max(f.min, v));
    } else if (f.type === 'bool') out[f.key] = Boolean(out[f.key]);
  }
  if (!r.builtin) out.unverified = [];
  return out;
}

// AIモデル（三麻 riichi-3p-2612）の前提と異なる設定を列挙
export function aiRuleWarnings(r) {
  const w = [];
  if (r.redPin !== 1 || r.redSou !== 1) w.push('赤ドラ枚数（モデルは赤5筒・赤5索 各1枚の牌セットで符号化）');
  if (r.goldPin || r.goldSou) w.push('金ドラ（MJAIに表現がないため通常牌としてAIに渡します）');
  if (!r.nukiEnabled) w.push('北抜きなし（モデルは北抜きありの三麻）');
  if (r.nukiHan !== 1) w.push('抜き北の翻数');
  w.push('喰いタン・ツモ損・本場・役満の扱いなどはモデル内部の固定ルールで判断され、このアプリの設定は反映されません');
  return w;
}

export function tileLimits(r) {
  // 5p/5s の総数 4 枚のうち、赤・金の枚数
  return {
    '5pr': r.redPin, '5sr': r.redSou, '5pg': r.goldPin, '5sg': r.goldSou,
  };
}
