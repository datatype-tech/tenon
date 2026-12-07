<p>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-light.svg#gh-light-mode-only" alt="Tenon Engine" width="40"></a>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-dark.svg#gh-dark-mode-only" alt="Tenon Engine" width="40"></a>
</p>

<div align="center">


# Tenon エンジン

**実時間世界のための継手。**

ゲーム全体はエンティティノードの一本の木で、節点は互いに嵌め込まれ、TenonScript で動かされる。
レンダリングは Vulkan パストレーシングで、ラスタライズへの後退はない。

<a href="https://tenonengine.com"><img alt="Website" src="https://img.shields.io/badge/tenonengine.com-live-8a5a3b?style=flat-square&labelColor=17130f"></a>
<img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-1c1a18?style=flat-square">
<img alt="Vulkan" src="https://img.shields.io/badge/Vulkan-path%20tracing%20only-b03a2e?style=flat-square">
<img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%C2%B7%20Windows-4a4a4a?style=flat-square">
<img alt="License" src="https://img.shields.io/badge/license-MIT-6b7f52?style=flat-square">
<img alt="Status" src="https://img.shields.io/badge/status-in%20development-c9a227?style=flat-square">

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · **日本語** · [한국어](README.ko.md) · [Español](README.es.md)

</div>

> **開発中 · 未リリース。** Tenon は一つの継手ずつ組み上げている。以下の各節は、すでに切り出して嵌め終えた部分と、まだ作業台にある部分を示す。

---

## 二つの部品。釘は使わない。

木栓（テノン）は穴（モルティス）に合わせて削られ、二つは形だけで留まる。Tenon も同じやり方でゲームを組み立てる。エンティティノードが一本の木に嵌まり、それぞれが在るべき位置に座る。

| | | |
| --- | --- | --- |
| **エンティティ** | ノード | 木の基本単位。そのフィールドはプロパティであり、プロパティはノードではない。 |
| **グラフト** | `project.tproj` | あるエンティティを別のノードの付属物として結びつける。TML に書き、スクリプトには決して書かない。 |
| **アタッチ** | 実行時 | その付属物をプロパティ上に実体化し、インスタンスはフィールドが指す位置にちょうど収まる。 |

```tml
project MyGame {
  tree {
    Maps { mount level_01 = levels/level_01.tnm; }
    Scripts { scripts = [scripts/player.tns, scripts/enemy.tns]; }
  }
  embed {
    from scripts/common/health.tns as health;
    onto $enemy_01;
  }
}
```

## 一本の木。緩んだものはない。

根ノードはゲームそのもの。それ以外はすべて嵌め込まれる。木は何が存在し、どう振る舞うかを語る。レンダリング、物理、オーディオは**バックエンド**であり、ノードではなく、木の中に決して現れない。

- **ブロック名は一つ。** 各エンティティは一つのブロック名を持ち、プロジェクト全体で一意。スクリプトは `$BlockName` で参照し、`NodePath` にコンパイルされる。AOT では固定テーブルのスロット、VM ではバージョン付きインラインキャッシュ。
- **ロジックは木に入れない。** `.tns` はゲームロジックだけを保持し、構造は持たない。ゲームの形は `project.tproj`、設定は `project.tconf`。
- **すべてが TML。** プロジェクト、レベル、設定、言語ファイルを、人が読め手で編集できる一つのマークアップ言語で扱う。

| ファイル | 内容 |
| --- | --- |
| `project.tproj` | 木と、すべてのグラフト |
| `project.tconf` | ウィンドウ、レベル、言語、レイトレーシングの予算 |
| `.tnm` | ファイル一つにレベル一つ。ファイル名と `level` ブロック名は固定で結ばれる |
| `*.tml` | 言語パックとパッケージ索引 |
| `.tns` | TenonScript のゲームロジック |

## ビルドはどう走るか

| | |
| --- | --- |
| **TRuntime** | 実行時の入口。`tenon_runtime_initialize` は TNSCoreRuntime と TDeps のスタブを呼び、どちらもフラグを立てるだけ。`tenon_runtime_symbol` は TRuntime モジュールで定義された関数のアドレスを返し、なければ NULL を返す。 |
| **TNSCoreRuntime** | 共有ライブラリ。初期化と終了はフラグを立てるだけ |
| **TNSModRuntime** | `TENON_BUILD_MOD_RUNTIME` が ON のときだけビルドするスタブ（既定は OFF） |
| **TDeps** | すべてのサードパーティ静的ライブラリを一つにまとめた共有ライブラリ |

同梱される実行時バイナリは最大四つ。エンジンは `libtenon_engine`。C ABI が唯一の境界であり、C++ の型、STL コンテナ、例外を一切運ばない。

## いま切り出して嵌め終えた部分

| 領域 | 状態 |
| --- | --- |
| **レンダリング** | `render/` と `mortis/` による GPU パストレーシング：メタルネス-ラフネス PBR、平行/点/スポットライト、角半径付きの柔らかい影、雲の細部を持つプロシージャル空、SSAA、六つの AOV、デバイス側ジョイントバイラテラルデノイズ、拡散一回・鏡面一回のバウンス、IOR 屈折、サブピクセルジッターと深度検証付き時間的再投影。ウィンドウとオフラインキャプチャは同じシェーダ核心を共有し、バイト単位で一致する。 |
| **シーン** | 世代検証付きハンドルのエンティティ/コンポーネントグラフ、階層、glTF 2.0 読み込み、シーンからレンダラへの橋渡し。 |
| **ワールドモデル** | `GameWorld`：ブロック名テーブル、型付き属性、`createStatic` / `spawn` / `destroy` / `setParent`、ワールドのバージョン管理。検証を通った `.tnm` は `GameWorld` に読み込まれる。入れ子の `entity` ブロックは `setParent` で子になり、`pos` はローカルの平行移動を設定し、それ以外のプロパティはすべて属性になる。`embed`、`from`、`onto`、`mount` は読み飛ばされ、エンティティを作らない。 |
| **入力** | 独立したアクションマッピング：キーボード、マウス、第一のゲームパッド、デッドゾーン、エッジ、ランブル。C ABI の上に SDL の型は出ない。 |
| **TML** | パーサ、バリデータ、コメントを保つライタ。 |
| **TenonScript** | 別リポジトリ。このツリーにスクリプトコンパイラも Cranelift の pin もない。 |
| **未完了** | `project.tproj` → ワールド読み込み、物理、オーディオ、アニメーション、ネットワーク、UI、エディタ、インストーラ。 |

ヘッドレステスト 25 件が ABI、入力、CPU と GPU のキャプチャ、AOV、デノイズ、時間状態、シーン、glTF、ウィンドウとオフラインの一致、レベル読み込み、実行時のシンボル検索、そして 300 行のソース上限を覆う。

## レンダリング

Tenon Mortis はエンジンのテノンに対するモルティスだ。光線がこちらから継手に入り、放射輝度が向こうから戻る。純粋なハードウェアレイトレーシングであり、`VK_KHR_acceleration_structure` と `VK_KHR_ray_tracing_pipeline` を持たないデバイスは「非対応」と報告され、黙って降格することはない。

- **ジオメトリ** — メッシュごとの BLAS、インスタンスごとの TLAS、実行時の GLSL → SPIR-V。
- **光** — 円錐サンプリングの半影を持つ解析的太陽、点/スポットライト、太陽円盤と雲の細部を持つグラデーション空、余弦重み付きの間接バウンス一回。
- **画像** — 内部解像度と出力解像度を分けて 1×/2×/4× SSAA、ボックス解決、六つの AOV、GPU 上の `PBR Neutral` トーンマッピングをそのままスワップチェーンへ。
- **再構成** — 決定的なサブピクセルジッター、深度検証付き再投影と 18% の履歴ブレンド、オフラインフレームのデバイス側ジョイントバイラテラルデノイズ。

CPU パストレーサは画風としてではなく、決定的な参照バックエンドとして残る。測光的大気（レイリー/ミー/オゾン）、ボリュメトリッククラウド、テクスチャサンプリング、永続的アクセラレーション構造、ベンダー超解像は計画中。

<div align="center">
<img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/TenonGallery.png" alt="石の回廊。GPU レイトレーシングによる出力 — tenon_sunlit_gallery_sample、1280×720、24 spp、2× SSAA。" width="900">
<br>
<sub>石の回廊。GPU レイトレーシングによる出力 — tenon_sunlit_gallery_sample、1280×720、24 spp、2× SSAA。</sub>
</div>

## ビルド

Linux x86_64 がサポート対象のブートストラップ環境で、Windows は実行時 ABI をビルドし MinGW-w64 でクロスコンパイルする。

```sh
git clone https://github.com/datatype-tech/tenon.git && cd tenon

# 初回：固定版のサードパーティ依存を取得してビルドし、設定・ビルド・全テストを実行
python3 tools/setup_dependencies.py --jobs 2

# 以降
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure

# ギャラリーを GPU パストレーサで描画
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2

# 遊べるギャラリー：WASD / 左スティック、マウス / 右スティック、Shift でスプリント、R でリセット
./build-release/samples/tenon_game_sample
```

要件：CMake 3.28+、Ninja、GCC/G++、Python 3.12+、そして下記のシステムパッケージ。依存のバージョンと SHA-256 はすべて `tools/dependencies.json` に固定されている。

<details>
<summary>Ubuntu 24.04 の開発パッケージ</summary>

```sh
sudo apt update
sudo apt install -y \
  build-essential cmake ninja-build python3 perl curl ca-certificates pkg-config \
  libtext-template-perl libtbb-dev libdbus-1-dev libudev-dev \
  libx11-dev libxext-dev libxcursor-dev libxi-dev libxfixes-dev \
  libxrandr-dev libxss-dev libxtst-dev libxkbcommon-dev \
  libasound2-dev libpulse-dev
```

</details>

サンプルの実行にはレイトレーシング対応の Vulkan ドライバが必要で、テストには `SDL_VIDEODRIVER=offscreen` とソフトウェア Vulkan ICD で足りる。

## ドキュメント

設計の文章——エンティティツリー、Mortis の継手グラフ、レンダリング契約、TML の文法——は [tenonengine.com](https://tenonengine.com) にあります。このリポジトリが配るのはエンジン本体で、公開ヘッダが ABI 契約、残りはサンプルが示します。ビルドに必要なため、[third_party/README.md](third_party/README.md) に依存ごとのバージョンとビルドスイッチを載せています。

## コントリビュート

Tenon は公開の場で開発されている。プルリクエストの前に [CONTRIBUTING.md](CONTRIBUTING.md)、脆弱性の報告前に [SECURITY.md](SECURITY.md) を読み、参加には[行動規範](CODE_OF_CONDUCT.md)が適用される。

このリポジトリは**エンジンのみ**を公開する。TenonScript は独自のリポジトリにあるため、第二のスクリプト実行時、ラスタライザ、並行した画像経路を足すプルリクエストは範囲外。CI は Linux で実行時 ABI をビルドし、依存込みの全ビルドとテストを走らせ、Windows 向けに実行時をクロスコンパイルする。

## 形だけで留まる

榫卯は中国の木造大殿で千年以上も荷重を支えてきた。五台山佛光寺東大殿の斗栱は 857 年から、南禅寺大殿は 782 年から立っている。Tenon が借りたのは原理であって文様ではない。合うから、留まる。

## ライセンス

Tenon 自身のコードは [MIT](LICENSE)。サードパーティのライブラリは上流のライセンスを保ち、著作権表示と NOTICE はすべて原本のまま保持され、バイナリと共に配布される。

<div align="center">

**[tenonengine.com](https://tenonengine.com)** · **[github.com/datatype-tech/tenon](https://github.com/datatype-tech/tenon)**

<a href="https://dtio.org">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-light.svg#gh-light-mode-only" alt="datatype" width="44">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-dark.svg#gh-dark-mode-only" alt="datatype" width="44">
</a>

<sub><a href="https://dtio.org">datatype-tech</a> チームが保守 · まだ工房の中。</sub>

</div>
