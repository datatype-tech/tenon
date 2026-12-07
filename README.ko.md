<p>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-light.svg#gh-light-mode-only" alt="Tenon Engine" width="40"></a>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-dark.svg#gh-dark-mode-only" alt="Tenon Engine" width="40"></a>
</p>

<div align="center">


# Tenon 엔진

**실시간 세계를 위한 장부 이음.**

게임 전체는 엔티티 노드로 이루어진 하나의 나무이고, 노드들은 서로 물려 붙고 TenonScript로 구동된다.
렌더링은 Vulkan 패스트레이싱이며, 래스터 폴백은 없다.

<a href="https://tenonengine.com"><img alt="Website" src="https://img.shields.io/badge/tenonengine.com-live-8a5a3b?style=flat-square&labelColor=17130f"></a>
<img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-1c1a18?style=flat-square">
<img alt="Vulkan" src="https://img.shields.io/badge/Vulkan-path%20tracing%20only-b03a2e?style=flat-square">
<img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%C2%B7%20Windows-4a4a4a?style=flat-square">
<img alt="License" src="https://img.shields.io/badge/license-MIT-6b7f52?style=flat-square">
<img alt="Status" src="https://img.shields.io/badge/status-in%20development-c9a227?style=flat-square">

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · **한국어** · [Español](README.es.md)

</div>

> **개발 중 · 미출시.** Tenon은 이음 하나씩 맞춰 만들어지고 있다. 아래 절들은 이미 깎아 끼운 부분과 아직 작업대 위에 있는 부분을 밝힌다.

---

## 두 조각. 못은 없다.

장부(테논)는 홈(모르티스)에 맞게 깎이고, 둘은 오직 형상으로 버틴다. Tenon도 같은 방식으로 게임을 짠다. 엔티티 노드가 하나의 나무에 물려 붙고, 각자 있어야 할 자리에 앉는다.

| | | |
| --- | --- | --- |
| **엔티티** | 노드 | 나무의 기본 단위. 필드는 프로퍼티이고, 프로퍼티는 노드가 아니다. |
| **접붙임 Graft** | `project.tproj` | 한 엔티티를 다른 노드의 부속물로 묶는다. TML에 쓰고, 스크립트에는 절대 쓰지 않는다. |
| **부착 Attach** | 런타임 | 그 부속물을 프로퍼티 위에 인스턴스화해, 인스턴스가 필드가 말한 자리에 정확히 놓이게 한다. |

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

## 하나의 나무. 헐거운 것은 없다.

루트 노드는 게임 그 자체다. 나머지는 모두 거기에 물려 붙는다. 나무는 무엇이 존재하고 어떻게 행동하는지를 말한다. 렌더링, 물리, 오디오는 **백엔드**이며 노드가 아니고, 나무 안에 결코 나타나지 않는다.

- **하나의 블록 이름.** 모든 엔티티는 하나의 블록 이름을 가지며 프로젝트 전체에서 유일하다. 스크립트는 `$BlockName`으로 참조하고, 이것은 `NodePath`로 컴파일된다. AOT는 고정 테이블 슬롯, VM은 버전이 붙은 인라인 캐시.
- **논리는 나무에 들어가지 않는다.** `.tns`는 게임 논리만 담고 구조는 담지 않는다. 게임의 형태는 `project.tproj`, 설정은 `project.tconf`.
- **전부 TML이다.** 사람이 읽고 손으로 고칠 수 있는 하나의 마크업 언어가 프로젝트, 레벨, 설정, 언어 파일을 맡는다.

| 파일 | 담는 것 |
| --- | --- |
| `project.tproj` | 나무, 그리고 모든 접붙임 |
| `project.tconf` | 창, 레벨, 언어, 레이트레이싱 예산 |
| `.tnm` | 파일 하나에 레벨 하나. 파일명과 `level` 블록 이름은 고정으로 묶인다 |
| `*.tml` | 언어 팩과 패키지 색인 |
| `.tns` | TenonScript 게임 논리 |

## 빌드는 어떻게 도는가

| | |
| --- | --- |
| **TRuntime** | 런타임 진입점. `tenon_runtime_initialize`가 TNSCoreRuntime과 TDeps 스텁을 호출하고, 둘 다 플래그만 세운다. `tenon_runtime_symbol`은 TRuntime 모듈에 정의된 함수의 주소를 반환하고, 없으면 NULL을 반환한다. |
| **TNSCoreRuntime** | 공유 라이브러리. 초기화와 종료는 플래그만 세운다 |
| **TNSModRuntime** | `TENON_BUILD_MOD_RUNTIME`가 ON일 때만 빌드되는 스텁(기본값 OFF) |
| **TDeps** | 모든 서드파티 정적 라이브러리를 하나로 합친 공유 라이브러리 |

함께 배포되는 런타임 바이너리는 최대 넷. 엔진은 `libtenon_engine`이다. C ABI가 유일한 경계이고, C++ 타입도 STL 컨테이너도 예외도 싣지 않는다.

## 오늘 이미 깎아 끼운 부분

| 영역 | 상태 |
| --- | --- |
| **렌더링** | `render/`와 `mortis/`를 거치는 GPU 패스트레이싱: 메탈릭-러프니스 PBR, 평행/점/스포트 라이트, 각반경을 가진 부드러운 그림자, 구름 디테일이 있는 절차적 하늘, SSAA, 여섯 장의 AOV, 디바이스 측 조인트 바이라테럴 디노이즈, 확산 한 번과 정반사 한 번의 바운스, IOR 굴절, 서브픽셀 지터와 깊이 검증된 시간적 재투영. 창과 오프라인 캡처는 같은 셰이더 코어를 공유하며 바이트 단위로 일치한다. |
| **씬** | 세대 검증 핸들을 쓰는 엔티티/컴포넌트 그래프, 계층, glTF 2.0 임포트, 씬-렌더러 브리지. |
| **월드 모델** | `GameWorld`: 블록 이름 테이블, 타입 있는 속성, `createStatic` / `spawn` / `destroy` / `setParent`, 월드 버전 관리. 검증을 통과한 `.tnm`은 `GameWorld`에 로드된다. 중첩된 `entity` 블록은 `setParent`로 자식이 되고, `pos`는 로컬 평행이동을 설정하며, 나머지 프로퍼티는 모두 속성이 된다. `embed`, `from`, `onto`, `mount`는 건너뛰며 엔티티를 만들지 않는다. |
| **입력** | 독립 액션 매핑: 키보드, 마우스, 첫 번째 게임패드, 데드존, 에지, 럼블 — C ABI 위로 SDL 타입은 올라오지 않는다. |
| **TML** | 파서, 검증기, 주석을 보존하는 라이터. |
| **TenonScript** | 별도 저장소. 이 트리에는 스크립트 컴파일러도 Cranelift pin도 없다. |
| **아직 아님** | `project.tproj` → 월드 로딩, 물리, 오디오, 애니메이션, 네트워크, UI, 에디터, 인스톨러. |

헤드리스 테스트 25개가 ABI, 입력, CPU와 GPU 캡처, AOV, 디노이즈, 시간 상태, 씬, glTF, 창과 오프라인의 일치, 레벨 로드, 런타임 심볼 조회, 그리고 300줄 소스 예산을 덮는다.

## 렌더링

Tenon Mortis는 엔진의 장부에 대응하는 홈이다. 광선이 이쪽으로 이음에 들어오고, 복사휘도가 저쪽으로 돌아온다. 순수 하드웨어 레이트레이싱으로, `VK_KHR_acceleration_structure`와 `VK_KHR_ray_tracing_pipeline`이 없는 장치는 "미지원"으로 보고되고 조용히 강등되지 않는다.

- **기하** — 메시별 BLAS, 인스턴스별 TLAS, 런타임 GLSL → SPIR-V.
- **빛** — 원뿔 샘플링 반음영을 가진 해석적 태양, 점/스포트 라이트, 태양 원반과 구름 디테일이 있는 그라디언트 하늘, 코사인 가중 간접 바운스 한 번.
- **이미지** — 내부/출력 해상도를 분리해 1×/2×/4× SSAA, 박스 리졸브, 여섯 장의 AOV, GPU에서 `PBR Neutral` 톤 매핑을 거쳐 스왑체인으로 바로.
- **재구성** — 결정적 서브픽셀 지터, 깊이 검증 재투영에 18% 히스토리 블렌드, 오프라인 프레임의 디바이스 측 조인트 바이라테럴 디노이즈.

CPU 패스트레이서는 화풍이 아니라 결정적 참조 백엔드로 남는다. 측광 대기(레일리/미/오존), 볼류메트릭 구름, 텍스처 샘플링, 지속 가속 구조, 벤더 업스케일러는 계획 중이다.

<div align="center">
<img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/TenonGallery.png" alt="석조 회랑. GPU 레이트레이싱 동영상 — tenon_sunlit_gallery_sample, 1280×720, 24 spp, 2× SSAA." width="900">
<br>
<sub>석조 회랑. GPU 레이트레이싱 동영상 — tenon_sunlit_gallery_sample, 1280×720, 24 spp, 2× SSAA.</sub>
</div>

## 빌드

Linux x86_64가 지원되는 부트스트랩 플랫폼이고, Windows는 런타임 ABI를 빌드하며 MinGW-w64로 교차 컴파일한다.

```sh
git clone https://github.com/datatype-tech/tenon.git && cd tenon

# 최초: 고정 버전 서드파티 스택을 받아 빌드한 뒤 구성·빌드·전체 테스트 실행
python3 tools/setup_dependencies.py --jobs 2

# 이후
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure

# 갤러리, GPU 패스트레이서로 렌더
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2

# 플레이 가능한 갤러리: WASD / 왼쪽 스틱, 마우스 / 오른쪽 스틱, Shift 달리기, R 리셋
./build-release/samples/tenon_game_sample
```

요구 사항: CMake 3.28+, Ninja, GCC/G++, Python 3.12+, 그리고 아래 시스템 패키지. 모든 의존의 버전과 SHA-256은 `tools/dependencies.json`에 고정되어 있다.

<details>
<summary>Ubuntu 24.04 개발 패키지</summary>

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

샘플을 실행하려면 레이트레이싱을 지원하는 Vulkan 드라이버가 필요하고, 테스트에는 `SDL_VIDEODRIVER=offscreen`과 소프트웨어 Vulkan ICD로 충분하다.

## 문서

설계 문서 — 엔티티 트리, Mortis 이음 그래프, 렌더링 계약, TML 문법 — 는 [tenonengine.com](https://tenonengine.com)에 있습니다. 이 저장소가 배포하는 것은 엔진 자체이며, 공개 헤더가 ABI 계약이고 나머지는 샘플이 보여 줍니다. 빌드에 필요하므로 [third_party/README.md](third_party/README.md)에 의존별 버전과 빌드 스위치를 두었습니다.

## 기여하기

Tenon은 공개된 자리에서 개발된다. 풀 리퀘스트 전에 [CONTRIBUTING.md](CONTRIBUTING.md)를, 취약점 보고 전에 [SECURITY.md](SECURITY.md)를 읽고, 참여에는 [행동 강령](CODE_OF_CONDUCT.md)이 적용된다.

이 저장소는 **엔진만** 배포한다. TenonScript는 별도 저장소에 있으므로 두 번째 스크립트 런타임, 래스터라이저, 병렬 이미지 경로를 더하는 풀 리퀘스트는 범위 밖이다. CI는 Linux에서 런타임 ABI를 빌드하고, 의존 포함 전체 빌드와 테스트를 돌리며, Windows용 런타임을 교차 컴파일한다.

## 형상만으로 버틴다

장부 이음은 중국 목조 대전에서 천 년 넘게 하중을 받아 왔다. 우타이산 불광사 동대전의 공포는 857년부터, 남선사 대전은 782년부터 서 있다. Tenon이 빌린 것은 원리이지 문양이 아니다. 맞기 때문에 버틴다.

## 라이선스

Tenon 자체 코드는 [MIT](LICENSE). 서드파티 라이브러리는 각자의 업스트림 라이선스를 유지하며, 모든 저작권과 NOTICE 파일은 원형 그대로 보존되어 바이너리와 함께 배포된다.

<div align="center">

**[tenonengine.com](https://tenonengine.com)** · **[github.com/datatype-tech/tenon](https://github.com/datatype-tech/tenon)**

<a href="https://dtio.org">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-light.svg#gh-light-mode-only" alt="datatype" width="44">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-dark.svg#gh-dark-mode-only" alt="datatype" width="44">
</a>

<sub><a href="https://dtio.org">datatype-tech</a> 팀이 유지 · 아직 공방 안.</sub>

</div>
