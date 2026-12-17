// Miai（Mikiri SDK）による推論
// SDK は vendor/mikiri に同梱（MIT）。学習済みモデルは同梱せず、端末のファイルまたはURLから読み込む。
import { RELEASE, downloadRelease, verifyRelease, sha256 } from './model.js';
export { sha256, RELEASE };
import { label as tileLabel } from './tiles.js';

const SDK_URL = new URL('../vendor/mikiri/dist/index.js', import.meta.url).href;
const WASM_URL = new URL('../vendor/mikiri/dist/mikiri.mjs', import.meta.url).href;

// 三麻 A/B/C の順位ボーナス（Mikiri README 記載値、素点調整前）
export const BOT_INFO = {
  A: '1位+50 / 2位−10 / 3位−40 pt（トップ重視）',
  B: '1位+40 / 2位±0 / 3位−40 pt（標準）',
  C: '1位+40 / 2位+10 / 3位−50 pt（ラス回避重視）',
};

// ---------- モデルのキャッシュ（IndexedDB） ----------
const DB = 'sanmalab-models', STORE = 'models';
function idb() {
  return new Promise((res, rej) => {
    if (!globalThis.indexedDB) { rej(new Error('IndexedDBが使えません')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error || new Error('IndexedDBを開けません'));
  });
}
async function tx(mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(out.result); };
    t.onerror = t.onabort = () => { db.close(); rej(t.error || new Error('IndexedDBの操作に失敗しました')); };
  });
}
async function saveBytes(bytes, meta) {
  // Safari can reject File/Blob in IndexedDB. Store one ArrayBuffer, with metadata
  // in the same transaction so a quota failure leaves the old model intact.
  await tx('readwrite', s=>{
    s.put(meta,'info');
    return s.put({meta,bytes:bytes.buffer},'current');
  });
  return meta;
}
export async function cacheModel(file) {
  return saveBytes(new Uint8Array(await file.arrayBuffer()),{name:file.name,size:file.size,savedAt:new Date().toISOString()});
}
export async function cachedModelMeta() {
  try {
    const m=await tx('readonly',s=>s.get('info'));
    if(m?.name) return m;
    return (await tx('readonly',s=>s.get('current')))?.meta ?? null;
  } catch {return null;}
}
export async function clearCachedModel() {
  await tx('readwrite',s=>{s.delete('info');return s.delete('current');});
}

export async function storageEstimate() {
  try { return await navigator.storage?.estimate?.(); } catch { return null; }
}

export async function installOfficial(file, report, signal) {
  const bytes = file ? await verifyRelease(new Uint8Array(await file.arrayBuffer())) : await downloadRelease(report,signal);
  if (signal?.aborted) throw new Error('中止しました');
  report?.('検証済みモデルを端末に保存中…', 1);
  await closeClient();
  return saveBytes(bytes,{name:RELEASE.name,size:bytes.length,digest:RELEASE.digest,savedAt:new Date().toISOString()});
}

// ---------- 推論クライアント ----------
let activeFile = null;
let client = null, clientKey = '', sdkPromise = null;

export function environmentInfo() {
  return {
    webgpu: Boolean(globalThis.navigator?.gpu),
    wasmSimd: typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])),
    deviceMemory: globalThis.navigator?.deviceMemory ?? null,
    ios: /iPhone|iPad|iPod/.test(globalThis.navigator?.userAgent || '') || (globalThis.navigator?.platform === 'MacIntel' && globalThis.navigator?.maxTouchPoints > 1),
    secure: globalThis.isSecureContext,
  };
}

async function loadSdk() {
  if (!sdkPromise) sdkPromise = import(SDK_URL);
  return sdkPromise;
}

export async function closeClient() {
  if (client) { try { await client.close(); } catch { /* 終了済み */ } }
  client = null; clientKey = ''; activeFile = null;
}

/**
 * opts: { source:'cache'|'file'|'url', file, url, sha, seat, bot, eastOnly, backend, onProgress(text, ratio) }
 */
export async function ensureClient(opts) {
  const key = JSON.stringify([opts.source, opts.file?.name, opts.file?.size, opts.sha, opts.url, opts.seat, opts.bot, opts.eastOnly, opts.backend]);
  if (client && clientKey === key && (opts.source !== 'file' || opts.file === activeFile)) return client;
  await closeClient();
  const sdk = await loadSdk();
  if (!sdk.Riichi3P) throw new Error('SDKに Riichi3P がありません');
  const base = { wasmUrl: WASM_URL, seat: opts.seat, bot: opts.bot, eastOnly: opts.eastOnly, topK: 64 };
  const progress = (a, b) => opts.onProgress?.('モデル読込 ' + mb(a) + (b ? ' / ' + mb(b) : ''), b ? a / b : null);
  let modelOpts;
  if (opts.source === 'url') {
    if (!opts.url) throw new Error('モデルURLを入力してください');
    modelOpts = { modelUrl: new URL(opts.url, location.href).href, expectedSha256: opts.sha || undefined, onDownloadProgress: progress };
  } else {
    const saved = opts.source==='cache' ? await tx('readonly',s=>s.get('current')) : null;
    const blob = opts.source==='file' ? opts.file : saved?.blob;
    if (!blob && !saved?.bytes) throw new Error('初回のモデル準備が必要です。公式ファイルを選択してください。');
    opts.onProgress?.('モデル読込 ' + mb(saved?.bytes?.byteLength ?? blob.size),null);
    const bytes=new Uint8Array(saved?.bytes ?? await blob.arrayBuffer());
    const digest=saved?.meta?.digest===RELEASE.digest ? RELEASE.digest : opts.sha;
    if (digest) {
      const h = await sha256(bytes);
      if (h !== digest.toLowerCase()) throw new Error('SHA-256が一致しません（' + h.slice(0, 16) + '…）');
    }
    modelOpts = { modelBytes: bytes };
  }
  const tryCreate = backend => sdk.Riichi3P.create({ ...base, ...modelOpts, backend });
  try {
    client = await tryCreate(opts.backend);
  } catch (e) {
    if (opts.backend === 'wasm') throw e;
    // WebGPU 初期化失敗時は WebAssembly で再試行
    opts.onProgress?.('WebGPUで失敗したため WebAssembly で再試行中…（' + e.message + '）', null);
    client = await tryCreate('wasm');
    client.fallbackReason = e.message;
  }
  activeFile = opts.source === "file" ? opts.file : null;
  clientKey = key;
  return client;
}

function mb(n) { return (n / 1048576).toFixed(1) + ' MB'; }

// GPU initialization and the first submission can fail independently.
async function evaluate(events,opts,all) {
  let c=await ensureClient(opts);
  const run=async()=>{
    await c.resetHand();
    const options={withOutcome:Boolean(c.manifest?.outcome)};
    const data=all
      ? {results:await c.analyzeLog(events,{...options,onProgress:(a,b)=>opts.onProgress?.('履歴を分析中 '+a+'/'+b,b?a/b:null)})}
      : {result:await c.feed(events,options)};
    return {...data,backend:c.backend,manifest:c.manifest,fallbackReason:c.fallbackReason};
  };
  opts.onProgress?.('推論中…',null);
  try {return await run();}
  catch(error) {
    if(c.backend!=='webgpu') throw error;
    opts.onProgress?.('WebGPUで中断。WebAssemblyで再試行中…',null);
    await closeClient();
    c=await ensureClient({...opts,backend:'wasm'});
    return {...await run(),fallbackReason:error.message};
  }
}

export const analyze=(events,opts)=>evaluate(events,opts,false);
export const analyzeAll=(events,opts)=>evaluate(events,opts,true);

// ---------- 表示用の変換 ----------
export function actionLabel(m, rawLabel) {
  if (!m) return rawLabel === 'none' || !rawLabel ? 'スルー（何もしない）' : rawLabel;
  const t = x => (x ? tileLabel(x) : '?');
  switch (m.type) {
    case 'dahai': return '打 ' + t(m.pai) + (m.tsumogiri ? '（ツモ切り）' : '');
    case 'reach_dahai': return 'リーチ 打 ' + t(m.pai) + (m.tsumogiri ? '（ツモ切り）' : '');
    case 'reach': return 'リーチ';
    case 'pon': return 'ポン ' + t(m.pai) + '（' + (m.consumed || []).map(t).join('・') + '）';
    case 'chi': return 'チー ' + t(m.pai);
    case 'daiminkan': return '明槓 ' + t(m.pai);
    case 'ankan': return '暗槓 ' + t(m.consumed?.[0]);
    case 'kakan': return '加槓 ' + t(m.pai);
    case 'kita': return '北抜き';
    case 'hora': return m.actor === m.target ? 'ツモ和了' : 'ロン和了';
    case 'ryukyoku': return '流局（九種九牌）';
    case 'none': return 'スルー（何もしない）';
    default: return rawLabel || JSON.stringify(m);
  }
}

// value_probs の加重平均（spec: 等間隔ビンの加重平均がモデルの予測最終報酬）
export function expectedReward(result, manifest) {
  const vp = result?.value_probs, sup = manifest?.outcome?.value_support;
  if (!vp || !sup || vp.length < 2 || !vp.every(Number.isFinite) || !Number.isFinite(sup[0]) || !Number.isFinite(sup[1])) return null;
  const [lo, hi] = sup;
  let s = 0;
  vp.forEach((p, i) => { s += p * (lo + (hi - lo) * i / (vp.length - 1)); });
  return s;
}

// 危険度ヘッド（クラスの意味は公式未文書化のため、生の分布のみ返す）
export function dangerRows(result, manifest) {
  const td = result?.tile_danger;
  if (!td) return null;
  const types = manifest?.riichi?.tile_types || [];
  const reds = manifest?.riichi?.red_tile_rows || [];
  const rows = [];
  for (let r = 0; r < td.physical_tiles; r++) {
    let kind, red = false;
    if (r < types.length) kind = types[r];
    else { kind = types[reds[r - types.length]]; red = true; }
    const perOpp = [];
    for (let o = 0; o < td.opponents; o++) {
      const off = (r * td.opponents + o) * td.classes;
      perOpp.push(td.probs.slice(off, off + td.classes));
    }
    rows.push({ kind, red, perOpp });
  }
  return rows;
}
