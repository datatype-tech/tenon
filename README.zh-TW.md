<p>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-light.svg#gh-light-mode-only" alt="Tenon Engine" width="40"></a>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-dark.svg#gh-dark-mode-only" alt="Tenon Engine" width="40"></a>
</p>

<div align="center">


# Tenon 引擎

**為即時世界而作的榫接。**

整個遊戲是一棵由實體節點構成的樹，節點彼此嵌接，並由 TenonScript 驅動。
算繪是 Vulkan 路徑追蹤，沒有光柵回退。

<a href="https://tenonengine.com"><img alt="Website" src="https://img.shields.io/badge/tenonengine.com-live-8a5a3b?style=flat-square&labelColor=17130f"></a>
<img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-1c1a18?style=flat-square">
<img alt="Vulkan" src="https://img.shields.io/badge/Vulkan-path%20tracing%20only-b03a2e?style=flat-square">
<img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%C2%B7%20Windows-4a4a4a?style=flat-square">
<img alt="License" src="https://img.shields.io/badge/license-MIT-6b7f52?style=flat-square">
<img alt="Status" src="https://img.shields.io/badge/status-in%20development-c9a227?style=flat-square">

[English](README.md) · [简体中文](README.zh-CN.md) · **繁體中文** · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

> **開發中 · 尚未發佈。** Tenon 是一個榫頭一個榫頭接起來的；以下各節說明哪裡已經下料裝好、哪裡還擺在木工凳上。

---

## 兩件，無釘。

榫頭削到正好落進卯眼，兩件靠形狀咬合。Tenon 也用同樣的方式搭遊戲：實體節點嵌成同一棵樹，每一件都坐在它該在的位置。

| | | |
| --- | --- | --- |
| **實體 Entity** | 節點 | 樹的基本單位。它的欄位是屬性，屬性不是節點。 |
| **嫁接 Graft** | `project.tproj` | 把一個實體綁成另一個節點的附屬件。寫在 TML 裡，絕不寫在腳本裡。 |
| **附著 Attach** | 執行時 | 把這個附屬件實體化到某個屬性上，實體就落在欄位指定的位置。 |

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

## 一樹到底，沒有鬆動的東西。

根節點就是遊戲本身，其餘全部嵌接上去。樹說明什麼存在、怎麼行動。算繪、物理與音訊是**後端**——它們不是節點，永遠不會出現在樹裡。

- **一個區塊名。** 每個實體只有一個區塊名，在整個專案內唯一。腳本以 `$BlockName` 引用它，編譯為 `NodePath`：AOT 用固定表槽位，VM 用帶版本的內聯快取。
- **邏輯不進樹。** `.tns` 只放遊戲邏輯，不放任何結構。遊戲的形狀在 `project.tproj`，設定在 `project.tconf`。
- **全部都是 TML。** 一種可讀、可手改的標記語言，管專案、關卡、設定與語言包。

| 檔案 | 內容 |
| --- | --- |
| `project.tproj` | 樹，以及每一次嫁接 |
| `project.tconf` | 視窗、關卡、語言、光線追蹤預算 |
| `.tnm` | 一個檔案一層關；檔名與 `level` 區塊名鎖死 |
| `*.tml` | 語言包與套件索引 |
| `.tns` | TenonScript 遊戲邏輯 |

## 一次建置怎麼跑起來

| | |
| --- | --- |
| **TRuntime** | 執行時入口：`tenon_runtime_initialize` 呼叫 TNSCoreRuntime 與 TDeps 的樁，二者只設定旗標。`tenon_runtime_symbol` 傳回 TRuntime 模組中所定義函式的位址，否則傳回 NULL。 |
| **TNSCoreRuntime** | 共享函式庫，初始化與關閉只設定旗標 |
| **TNSModRuntime** | 樁共享函式庫，僅當 `TENON_BUILD_MOD_RUNTIME` 為 ON 時建置（預設 OFF） |
| **TDeps** | 所有第三方靜態函式庫聚合成的一個動態函式庫 |

最多隨包發佈四個執行時函式庫。引擎是 `libtenon_engine`。C ABI 是唯一的邊界，它不攜帶 C++ 型別、STL 容器與例外。

## 今天已經下料並裝好的部分

| 領域 | 狀態 |
| --- | --- |
| **算繪** | 經 `render/` 與 `mortis/` 的 GPU 路徑追蹤：金屬度-粗糙度 PBR、平行光/點光/聚光、帶角半徑的軟陰影、程序化天空與雲細節、SSAA、六張 AOV、裝置端聯合雙邊降噪、一次漫反射彈射、一次鏡面反射、IOR 折射、次像素抖動搭配帶深度校驗的時間重投影。視窗與離線擷取共用同一份著色器核心，逐位元組一致。 |
| **場景** | 實體/組件圖，帶世代校驗的句柄、階層、glTF 2.0 匯入、場景到算繪器的橋接。 |
| **世界模型** | `GameWorld`：區塊名表、具型別屬性、`createStatic` / `spawn` / `destroy` / `setParent`、世界版本號。一份通過驗證的 `.tnm` 會載入 `GameWorld`：巢狀的 `entity` 區塊經 `setParent` 成為子節點，`pos` 設定局部平移，其餘都記成屬性。`embed`、`from`、`onto` 與 `mount` 會被略過，不建立實體。 |
| **輸入** | 獨立動作對映：鍵盤、滑鼠、第一支手把、死區、邊緣觸發、震動——C ABI 之上不出現 SDL 型別。 |
| **TML** | 剖析器、驗證器，以及保留註解的寫回。 |
| **TenonScript** | 獨立儲存庫。本樹沒有腳本編譯器，也沒有 Cranelift pin。 |
| **尚未完成** | `project.tproj` → 世界載入、物理、音訊、動畫、網路、UI、編輯器、安裝器。 |

25 個無頭測試覆蓋 ABI、輸入、CPU 與 GPU 擷取、AOV、降噪、時間狀態、場景、glTF、視窗與離線一致性、關卡載入、執行時符號查找，以及 300 行原始碼預算。

## 算繪

Tenon Mortis 是引擎榫頭對應的卯眼：光線從這一頭進去，輻亮度從另一頭回來。它是純硬體光線追蹤——缺少 `VK_KHR_acceleration_structure` 與 `VK_KHR_ray_tracing_pipeline` 的裝置會被判為不支援，絕不悄悄降級。

- **幾何** —— 每網格 BLAS、每實例 TLAS、執行時 GLSL → SPIR-V。
- **光照** —— 解析式太陽與錐形取樣的半影、點光與聚光、帶日面與雲細節的漸層天空、一次餘弦加權間接彈射。
- **成像** —— 內部解析度與輸出解析度分離以支援 1×/2×/4× SSAA、盒式解析、六張 AOV、GPU 上做 `PBR Neutral` 色調對映後直接寫入交換鏈。
- **重建** —— 確定性次像素抖動、帶深度校驗的重投影並混合 18% 歷史、離線影格在裝置端做聯合雙邊降噪。

CPU 路徑追蹤保留為確定性參考後端，而不是一種畫面風格。光度學大氣（瑞利/米氏/臭氧）、體積雲、紋理取樣、持久化加速結構、廠商超取樣仍在計畫中。

<div align="center">
<img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/TenonGallery.png" alt="石廝，由 GPU 光線追蹤筡繪——tenon_sunlit_gallery_sample，1280×720，24 spp，2× SSAA。" width="900">
<br>
<sub>石廝，由 GPU 光線追蹤筡繪——tenon_sunlit_gallery_sample，1280×720，24 spp，2× SSAA。</sub>
</div>

## 建置

Linux x86_64 是受支援的引導平台；Windows 建置執行時 ABI，並以 MinGW-w64 交叉編譯。

```sh
git clone https://github.com/datatype-tech/tenon.git && cd tenon

# 首次：抓取並建置固定版本的第三方相依，然後設定、建置並執行完整測試
python3 tools/setup_dependencies.py --jobs 2

# 之後
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure

# 畫廊，由 GPU 光線追蹤出圖
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2

# 可玩的畫廊：WASD / 左搖桿，滑鼠 / 右搖桿，Shift 衝刺，R 重置
./build-release/samples/tenon_game_sample
```

要求：CMake 3.28+、Ninja、GCC/G++、Python 3.12+，以及下列系統套件。每個相依的版本與 SHA-256 都釘在 `tools/dependencies.json`。

<details>
<summary>Ubuntu 24.04 開發套件</summary>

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

執行範例需要支援光線追蹤的 Vulkan 驅動；測試用 `SDL_VIDEODRIVER=offscreen` 加軟體 Vulkan ICD 即可。

## 文件

設計文字——實體樹、Mortis 榫卯圖、算繪契約、TML 語法——都在 [tenonengine.com](https://tenonengine.com)。這個儲存庫發佈的是引擎本身：公共標頭檔就是 ABI 契約，其餘部分由範例說明。[third_party/README.md](third_party/README.md) 列出每個相依、版本與建置開關，因為建置時要用到。

## 參與貢獻

Tenon 在公開場合開發。送出 PR 前先讀 [CONTRIBUTING.md](CONTRIBUTING.md)，回報漏洞前先讀 [SECURITY.md](SECURITY.md)；參與即適用[行為準則](CODE_OF_CONDUCT.md)。

本儲存庫**只發佈引擎**。TenonScript 在它自己的儲存庫裡，所以新增第二個腳本執行時、光柵算繪器或平行成像路徑的 PR 不在範圍內。CI 在 Linux 上建置執行時 ABI、跑完整相依建置與全量測試，並為 Windows 交叉編譯執行時。

## 只靠形狀咬合

榫卯在中國木構大殿裡已經承重一千多年——五台山佛光寺東大殿的斗栱自 857 年立到現在，南禪寺大殿自 782 年。Tenon 借的是原理，不是紋樣：因為合適，所以咬住。

## 授權

Tenon 自身程式碼為 [MIT](LICENSE)。第三方函式庫保留各自的上游授權；每一份版權與 NOTICE 檔案都原樣保留，並隨二進位檔一起發佈。

<div align="center">

**[tenonengine.com](https://tenonengine.com)** · **[github.com/datatype-tech/tenon](https://github.com/datatype-tech/tenon)**

<a href="https://dtio.org">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-light.svg#gh-light-mode-only" alt="datatype" width="44">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-dark.svg#gh-dark-mode-only" alt="datatype" width="44">
</a>

<sub>由 <a href="https://dtio.org">datatype-tech</a> 團隊維護 · 仍在工坊裡。</sub>

</div>
