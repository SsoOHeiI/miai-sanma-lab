// Official release only. No player data is included in this request.
export const RELEASE = Object.freeze({
  name: 'riichi-3p-2612.safetensors', size: 50796808,
  digest: 'a5e36dd77e476705a3f0f54f508a3d48d8472cf13945b261e148e90afb12ac24',
  download: 'https://github.com/nanomena/mikiri/releases/download/v2612/riichi-3p-2612.safetensors',
  license: 'https://github.com/nanomena/mikiri/releases/download/v2612/MODEL-LICENSE.txt',
});

export async function sha256(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyRelease(bytes) {
  if (bytes.byteLength !== RELEASE.size || await sha256(bytes) !== RELEASE.digest)
    throw new Error('公式三麻モデルとサイズまたは SHA-256 が一致しません。保存していません。');
  return bytes;
}

export async function downloadRelease(report, signal) {
  const r = await fetch(new URL("../models/" + RELEASE.name, import.meta.url), {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal,

  });
  if (!r.ok || r.headers.get('content-type')?.includes('json'))
    throw new Error('同梱ファイルを取得できません（HTTP ' + r.status + '）。ファイルを選択してください。');
  // Avoid retaining a second complete set of chunks on mobile.
  const reader = r.body?.getReader();
  if (!reader) return verifyRelease(new Uint8Array(await r.arrayBuffer()));
  const bytes = new Uint8Array(RELEASE.size);
  let offset = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    if (offset + value.length > bytes.length) {
      await reader.cancel();
      throw new Error('配布ファイルのサイズが不正です');
    }
    bytes.set(value,offset);
    offset += value.length;
    report?.('公式モデル ' + (offset / 1048576).toFixed(1) + ' / 48.4 MiB',offset / bytes.length);
  }
  if (offset !== bytes.length) throw new Error('ダウンロードが途中で終了しました');
  report?.('SHA-256 を照合中…',1);
  return verifyRelease(bytes);
}
