"""テスト用：Mikiri 公式テストの packages.py を使い、ダミー重みの三麻パッケージを作る。
推論結果に意味はありません（SDK と履歴変換の動作確認専用）。

使い方:
  git clone https://github.com/nanomena/mikiri.git /tmp/mikiri
  python3 tools/make_dummy_model.py /tmp/mikiri/tests /tmp/dummy3p.mikiri
  MIKIRI_DUMMY_MODEL=/tmp/dummy3p.mikiri node --test tests/*.test.mjs
"""
import sys
sys.path.insert(0, sys.argv[1])
import packages  # noqa: E402

profile = packages.manifest(3, matrix_dtype="bf16", outcome=True)
with open(sys.argv[2], "wb") as f:
    f.write(packages.package(profile))
print("wrote", sys.argv[2])
