<p>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-light.svg#gh-light-mode-only" alt="Tenon Engine" width="40"></a>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-dark.svg#gh-dark-mode-only" alt="Tenon Engine" width="40"></a>
</p>

<div align="center">


# Motor Tenon

**Ensambles para mundos en tiempo real.**

El juego entero es un árbol de nodos entidad, encajados unos en otros y guionizados en TenonScript.
El render es trazado de rayos Vulkan, sin retroceso a rasterización.

<a href="https://tenonengine.com"><img alt="Website" src="https://img.shields.io/badge/tenonengine.com-live-8a5a3b?style=flat-square&labelColor=17130f"></a>
<img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-1c1a18?style=flat-square">
<img alt="Vulkan" src="https://img.shields.io/badge/Vulkan-path%20tracing%20only-b03a2e?style=flat-square">
<img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%C2%B7%20Windows-4a4a4a?style=flat-square">
<img alt="License" src="https://img.shields.io/badge/license-MIT-6b7f52?style=flat-square">
<img alt="Status" src="https://img.shields.io/badge/status-in%20development-c9a227?style=flat-square">

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · **Español**

</div>

> **En desarrollo · sin publicar.** Tenon se construye un ensamble a la vez; las secciones siguientes dicen qué ya está cortado y encajado, y qué sigue en el banco de trabajo.

---

## Dos piezas. Sin clavos.

Una espiga se corta para encajar en su mortaja, y las dos se sostienen por la forma. Tenon arma un juego igual: nodos entidad encajados en un solo árbol, cada uno sentado donde le corresponde.

| | | |
| --- | --- | --- |
| **Entidad** | el nodo | La unidad del árbol. Sus campos son propiedades, y una propiedad no es un nodo. |
| **Injerto** | `project.tproj` | Ata una entidad como pieza subsidiaria de otro nodo. Se declara en TML, nunca en un script. |
| **Fijación** | en tiempo de ejecución | Instancia esa pieza subsidiaria sobre una propiedad, de modo que la instancia quede exactamente donde dice el campo. |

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

## Un árbol. Nada suelto.

El nodo raíz es el juego mismo. Todo lo demás se encaja en él. El árbol dice qué existe y cómo se comporta. Render, física y audio son **backends**: no son nodos y nunca aparecen en el árbol.

- **Un nombre de bloque.** Cada entidad tiene un nombre de bloque único en todo el proyecto. Los scripts lo alcanzan como `$BlockName`, compilado a un `NodePath`: una ranura fija de tabla para AOT, una caché en línea versionada para la VM.
- **La lógica queda fuera del árbol.** `.tns` guarda lógica de juego y nada estructural. La forma del juego es `project.tproj`; la configuración es `project.tconf`.
- **Todo es TML.** Un lenguaje de marcado legible y editable a mano para proyecto, niveles, configuración y packs de idioma.

| Archivo | Contiene |
| --- | --- |
| `project.tproj` | El árbol y cada injerto |
| `project.tconf` | Ventana, nivel, idioma, presupuesto de trazado |
| `.tnm` | Un nivel por archivo; el nombre del archivo y el nombre del bloque `level` quedan atados |
| `*.tml` | Packs de idioma e índices de paquetes |
| `.tns` | Lógica de juego TenonScript |

## Cómo corre una compilación

| | |
| --- | --- |
| **TRuntime** | Entrada del runtime: `tenon_runtime_initialize` llama a los stubs de TNSCoreRuntime y TDeps, que solo asignan un booleano. `tenon_runtime_symbol` devuelve la dirección de una función definida en el módulo TRuntime, o NULL. |
| **TNSCoreRuntime** | Biblioteca compartida cuya inicialización y apagado solo asignan un booleano |
| **TNSModRuntime** | Stub compartido; se construye con `TENON_BUILD_MOD_RUNTIME` en ON (por defecto OFF) |
| **TDeps** | Todas las bibliotecas estáticas de terceros agregadas en un único objeto compartido |

Se distribuyen como máximo cuatro binarios de runtime. El motor es `libtenon_engine`. El ABI de C es la única frontera, y no transporta tipos de C++, contenedores STL ni excepciones.

## Lo que ya está cortado y encajado

| Área | Estado |
| --- | --- |
| **Render** | Trazado de rayos por GPU vía `render/` y `mortis/`: PBR metal-rugosidad, luces direccionales/puntuales/focales, sombras suaves con radio angular, cielo procedural con detalle de nubes, SSAA, seis AOV, denoise bilateral conjunto en dispositivo, un rebote difuso, una reflexión especular, refracción con IOR, jitter subpíxel con reproyección temporal validada por profundidad. La ventana y la captura offline comparten un solo núcleo de shaders y coinciden byte a byte. |
| **Escena** | Grafo entidad/componente con handles verificados por generación, jerarquía, importación glTF 2.0, puente escena-renderer. |
| **Modelo de mundo** | `GameWorld`: tabla de nombres de bloque, atributos tipados, `createStatic` / `spawn` / `destroy` / `setParent`, versionado del mundo. Un `.tnm` validado se carga en `GameWorld`: los bloques `entity` anidados se vuelven hijos mediante `setParent`, `pos` fija la traslación local y cualquier otra propiedad es un atributo. `embed`, `from`, `onto` y `mount` se omiten y no crean entidades. |
| **Entrada** | Mapeo de acciones independiente: teclado, mouse, primer mando, zonas muertas, flancos, vibración — ningún tipo SDL por encima del ABI de C. |
| **TML** | Parser, validador y escritor que preserva comentarios. |
| **TenonScript** | Repositorio aparte. Este árbol no trae compilador de scripts ni un pin de Cranelift. |
| **Aún no** | Carga de mundo desde `project.tproj`, física, audio, animación, red, UI, editor, instalador. |

25 pruebas headless cubren el ABI, la entrada, la captura CPU y GPU, los AOV, el denoise, el estado temporal, la escena, glTF, la paridad ventana/offline, la carga de nivel, la búsqueda de símbolos del runtime y el presupuesto de 300 líneas por archivo.

## Render

Tenon Mortis es la mortaja de la espiga del motor: los rayos entran por el ensamble y la radiancia vuelve por él. Es trazado puro por hardware: un dispositivo sin `VK_KHR_acceleration_structure` y `VK_KHR_ray_tracing_pipeline` se reporta como no soportado, nunca se degrada en silencio.

- **Geometría** — BLAS por malla, TLAS por instancia, GLSL → SPIR-V en tiempo de ejecución.
- **Luz** — sol analítico con penumbra muestreada en cono, luces puntuales y focales, cielo degradado con disco solar y detalle de nubes, un rebote indirecto ponderado por coseno.
- **Imagen** — extensión interna y de salida separadas para SSAA 1×/2×/4×, resolve en caja, seis AOV, tone mapping `PBR Neutral` en GPU directo al swapchain.
- **Reconstrucción** — jitter subpíxel determinista, reproyección validada por profundidad con 18% de mezcla de historial, denoise bilateral conjunto en dispositivo sobre frames offline.

El trazador de CPU queda como backend de referencia determinista, no como un look. Atmósfera fotométrica (Rayleigh/Mie/ozono), nubes volumétricas, muestreo de texturas, estructuras de aceleración persistentes y upscalers de fabricante siguen planeados.

<div align="center">
<img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/TenonGallery.png" alt="La galería, tal como la renderiza el trazador de rayos GPU: tenon_sunlit_gallery_sample, 1280×720, 24 spp, 2× SSAA." width="900">
<br>
<sub>La galería, tal como la renderiza el trazador de rayos GPU: tenon_sunlit_gallery_sample, 1280×720, 24 spp, 2× SSAA.</sub>
</div>

## Compilar

Linux x86_64 es la plataforma de arranque soportada; Windows compila el ABI de runtime y se cross-compila con MinGW-w64.

```sh
git clone https://github.com/datatype-tech/tenon.git && cd tenon

# primera vez: trae y compila el stack de terceros fijado, luego configura,
# compila y corre toda la suite de pruebas
python3 tools/setup_dependencies.py --jobs 2

# después
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure

# la galería, renderizada por el trazador de rayos GPU
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2

# la galería jugable: WASD / stick izquierdo, mouse / stick derecho, Shift correr, R reiniciar
./build-release/samples/tenon_game_sample
```

Requisitos: CMake 3.28+, Ninja, GCC/G++, Python 3.12+, más los paquetes del sistema listados abajo. Cada versión de dependencia y su SHA-256 están fijados en `tools/dependencies.json`.

<details>
<summary>Paquetes de desarrollo para Ubuntu 24.04</summary>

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

Para correr las demos hace falta un driver Vulkan con trazado de rayos; las pruebas se conforman con `SDL_VIDEODRIVER=offscreen` y un ICD Vulkan por software.

## Documentación

La escritura de diseño — el árbol de entidades, el grafo de ensamble de Mortis, el contrato de render, la gramática de TML — vive en [tenonengine.com](https://tenonengine.com). Este repositorio publica el motor: las cabeceras públicas son el contrato del ABI y las demos muestran el resto. [third_party/README.md](third_party/README.md) lista cada dependencia, versión y switch de compilación, porque lo necesitas para compilar.

## Contribuir

Tenon se construye en abierto. Lee [CONTRIBUTING.md](CONTRIBUTING.md) antes de abrir un pull request y [SECURITY.md](SECURITY.md) antes de reportar una vulnerabilidad; la participación se rige por el [Código de conducta](CODE_OF_CONDUCT.md).

Este repositorio publica **solo el motor**. TenonScript vive en su propio repositorio, así que un pull request que añada un segundo runtime de scripts, un rasterizador o una ruta de imagen paralela queda fuera de alcance. CI compila el ABI de runtime en Linux, corre la compilación completa con dependencias y toda la suite, y cross-compila el runtime para Windows.

## Sostenido solo por la forma

La carpintería de mortaja y espiga ha sostenido salones de madera chinos durante más de mil años: el bracket de la Sala Este del templo Foguang, en el monte Wutai, se mantiene desde 857 d.C., y la sala principal de Nanchan desde 782. Tenon toma el principio, no el adorno: piezas que se sostienen porque encajan.

## Licencia

El código propio de Tenon es [MIT](LICENSE). Las bibliotecas de terceros conservan sus licencias de origen; cada copyright y archivo NOTICE se preserva y se distribuye con los binarios.

<div align="center">

**[tenonengine.com](https://tenonengine.com)** · **[github.com/datatype-tech/tenon](https://github.com/datatype-tech/tenon)**

<a href="https://dtio.org">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-light.svg#gh-light-mode-only" alt="datatype" width="44">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-dark.svg#gh-dark-mode-only" alt="datatype" width="44">
</a>

<sub>Mantenido por el equipo <a href="https://dtio.org">datatype-tech</a> · Todavía en el taller.</sub>

</div>
