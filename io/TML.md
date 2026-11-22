# TML C++ 模块

`io/tml.h` 和 `io/tml.cpp` 实现 TML 1 的通用解析、基础字段校验和原文写回。语言规则见 [设计文档](../DESIGN.md#12-tml-统一描述格式)。模块使用 C++17 标准库，无第三方运行时依赖，CMake 目标为 `tenon::tml`（静态库 `tenon_tml`）。

## 读取与校验

```cpp
#include "io/tml.h"

auto parsed = tenon::tml::parse(
    "config Game { window 1280 x 720; denoise true; }", "project.tconf");
if (!parsed.ok()) {
    // parsed.diagnostics 包含错误位置；没有可加载的 document。
    return;
}

auto checked = tenon::tml::validate(*parsed.document, tenon::tml::FileKind::Config);
if (!checked.ok()) {
    // 语法可以读取，但文件字段不合法。
    return;
}
// checked.window->width == "1280"，height == "720"。
```

`parse` 接收宿主已经读取的 UTF-8 文本和诊断路径，不打开文件。它保留文档原始字节以及有序的 `Entry`、`Value` 树：

- `EntryKind` 区分块、简单属性、`mount`、`from`、`onto`。专用声明只在 `Maps` 或 `embed` 块中识别，语言包可以使用这些词作为普通键。
- 块的 `arguments` 保存名称和显示名，`children` 按源顺序保存并列块与语句。
- `ValueKind` 区分文本、整数、浮点、布尔、数组、逗号值列表和尺寸。
- 数字保留原始文本，不在通用解析阶段转为固定宽度机器数。整数形式为可选正负号加十进制数字；浮点在整数部分后接小数部分或指数部分，例如 `-9.8`、`1e3`。其余裸值是文本，例如 `1.0.0`。
- `Span` 是原文中的 UTF-8 字节半开范围；诊断行列从 1 开始，列按 Unicode 字符计算，识别 LF、CRLF 和 CR。
- 词法或结构错误返回首个诊断且没有 `Document`；未知内容的识别属于后续字段校验。

`ParseLimits` 默认允许 16 MiB 文本、1,000,000 个词元以及 128 层语法嵌套。限制可由宿主配置，耗尽时返回 `resource_limit`，不改变 TML 的字段语义。

## 基础字段校验范围

| `FileKind` | 当前检查 |
| --- | --- |
| `Project` | `project/tree/Maps/Scripts/embed` 结构，挂载和脚本路径的值类型，`from` 与 `onto` 声明，实体目标引用形式 |
| `Config` | 示例中的窗口、标题、初始关卡、语言、采样数、体积步数和去噪字段类型；窗口展开为 `width`、`height` |
| `Level` | 一文件一个 level、名称与 `.tnm` 文件名绑定、实体名格式与唯一性、`pos` 三个数值、宿主提供的实体类型 |
| `Language` | `lang` 的语言代码与显示名、嵌套 `block` 和文本映射 |
| `PackageIndex` | `package` 头部，`name/version/repo/type` 的文本类型 |

所有类型均检查重复简单键。未知块或键产生 `Warning` 并忽略其语义，仍保留原文。`validate_levels` 检查多个已加载关卡之间的实体名唯一性。

通过 `ValidationContext` 对接尚未建立的引擎类型与项目加载系统：

```cpp
tenon::tml::ValidationContext context;
context.entity_names = std::vector<std::string>{"enemy_01"};
context.entity_types = std::vector<std::string>{"enemy"};
context.entity_properties = {"hp"};
auto checked = tenon::tml::validate(document, tenon::tml::FileKind::Project, context);
```

`entity_names` 和 `entity_types` 是完整清单；显式空清单与未提供不同。未提供清单时，目标存在性或类型注册检查记录在 `deferred_references` 中；每项包含原因 `code`、路径和源范围。校验 level 时未提供文件路径，也会记录待完成的文件名检查。`ok()` 只表示当前检查没有错误，完整加载前还须处理这些待检查项。

`entity_properties` 只声明宿主识别的自定义属性名，属性类型验证由引擎类型系统接管。未提供的属性（如示例 `hp`）警告后保留。当前校验不访问挂载资源，不建立游戏树或检查引嵌环；各类文件尚未确认的必填项和数值范围也不在这里固定。

## 写回与编辑

```cpp
tenon::tml::WriteOptions options;
options.style = tenon::tml::FileKind::Config;
auto written = tenon::tml::write(document, {}, options);
if (written.ok()) {
    // 由宿主把 *written.text 写入选定文件。
}
```

`write` 使用 `Document::source` 和 `TextEdit`，不依赖调用方修改语法树来生成文本。修改已解析的值时，传入其 `span` 和替换文本；多个编辑的坐标都相对于原文，必须不重叠且位于 UTF-8 字符边界。

默认补上缺失的 `tml 1` 版本行；`include_version = false` 时，无编辑的写回与原文逐字节一致。可选 `style` 对已识别字段使用配置无等号、属性和映射有等号的写法，保留注释与未知内容。修改后重新检查语法；字段校验仍由调用方显式执行。

该接口提供内存文本的读取和写回，文件读写、编辑器 UI、项目加载以及二进制编译由后续模块接入。

## 验证

在引擎目录执行：

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure
./build-release/tenon
```

`tenon_tml` 测试覆盖五组设计示例、裸值与注释、嵌套数组、版本、UTF-8 位置、跨关卡重名、待解析引用、未知内容写回、非法编辑和解析资源限制。`TENON_BUILD_TESTS=OFF` 可以关闭模块测试构建；关闭第三方依赖时仍可以独立构建和测试 TML。
