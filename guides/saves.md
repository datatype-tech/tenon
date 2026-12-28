# 存档升级与回退

在游戏工程里导入 `tenon.engine.gameplay.saves`。引擎仓库内使用 `engine.gameplay.saves`。同一套逻辑支持完整客户端、桌面轻量版和网页版。桌面端用 `--save-dir` 选可写目录，轻量游戏和网页脚本传入虚拟目录 `"saves"`。同一网页的路径、游戏名和槽位名共同决定浏览器存储键，发布更新时保持稳定。

## 逐版本转换

`Slots.get(name, version)` 只读指定的正整数版本。先用 `exists` 判断槽位是否存在。已有槽位的 `version(name)` 为 0 时，保留原文件并提示用户。首次创建和同版保存使用 `put`。现有文件损坏或版本不匹配时，`put` 会拒绝替换。

下面的游戏在第 2 版把生命值字段从 `hp` 改为 `health`，在第 3 版加入关卡名。每个迁移步骤都要返回完整对象，并显式保留仍需使用的旧字段。校验或转换失败时分别返回 `false` 或 `json.null()`。

```bid
private var json=import("std.json");
var Upgrade() => {
    var valid(version,data) => {
        const hp=import("std").result(data.get(version==1 ? "hp" : "health").integer());
        if (!hp.ok || hp.value<1 || hp.value>100 || version<1 || version>3) return false;
        return version<3 || import("std").result(data.get("level").string()).ok;
    }
    var step(version,data) => {
        if (version==1) return json.object().put("health",data.get("hp"));
        if (version==2) return data.put("level",json.from_string("港口"));
        return json.null();
    }
}
var resume(slots) => slots.migrate("adventure",3,Upgrade());
```

- 先校验原数据，再逐步校验每个新版本。全部成功才提交一次。目标等于当前版本时只校验读取。遇到更新版本、转换失败、只读存储、回放重建时的写入或容量超限，返回 JSON 空值。转换函数应无外部副作用。
- `previous(name)` 指示上次迁移前的版本，0 表示没有备份。同一份 JSON 的 `previous` 字段保留升级前的数据，后续同版保存仍保留该备份。用户确认后调用 `rollback("adventure",3)`，仅当当前版本仍为 3 才回退。由 1 一次升级到 3，回退会直接回到 1，丢弃 3 的后续进度。再次升级时仅保留最近一次升级前的数据。
- 包含备份在内，每个槽位最多 1 MiB，单次最多跨 1024 个版本。业务层应校验数据结构、数值范围和嵌套对象。引擎检查外层和数据对象的重复字段。客户端提交前会重读原文，遇到冲突就停止。两个进程并发写入仍需游戏自行串行化。
- 桌面端在同目录写临时文件再替换，网页端单次提交一个 localStorage 键。关闭无痕窗口、清除浏览数据、用户换设备都可能使数据丢失。重要存档还需独立备份。

[单元测试](../tests/bid/migrate.bid)覆盖异常数据、重建、超限、冲突和失败保护。[跨端工程](../tests/portable/gameplay.bid)验证两个进程或两次页面载入之间的升级与回退。
