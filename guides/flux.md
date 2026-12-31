# 熔核 · Flux Core

[开始试玩](https://code.simalth.me:8080/play/flux/) · [编辑工程](https://code.simalth.me:8080/editor/?template=flux) · [下载工程](https://code.simalth.me:8080/editor/template-flux.zip)

![无人机守卫反应堆，飞船释放双环冲击](../editor/ide/previews/flux.png)

## 稳定反应堆

按住开火键出击。用飞船前方的瞄准线对齐无人机，青色圆环表示当前射线能打中它。弹丸沿发射时锁定的航道飞行，发射后可以立刻移走。依次清除三波共九架无人机，用时越短越好。

| 操作 | 键盘 | 触屏 |
| --- | --- | --- |
| 左右移动 | A、D | 左侧方向键 |
| 连续开火 | 按住 J | 按住右侧星形键 |
| 释放护盾冲击、结算后重试 | 空格 | 同心圆键 |
| 暂停、重置 | P、R | 播放器菜单 |

- 敌机瞄准时会出现红线，底部的两条橙色短线标出危险区。光束发射前将飞船中心移到短线以外。右上角六格装甲，每次被击中损失两格。
- 下方能量条达到中线且冷却结束时，可释放护盾冲击。护盾维持 46 个模拟步，期间可格挡光束。冲击同时对左右 4 个单位内的无人机各造成 2 点伤害，在中线发动可以打中三架。
- 每秒 60 个模拟步。能量初始 48，每 8 步恢复 2 点，冲击消耗 50 点，冷却 126 步。暂停、等待出击和结算时不会继续计时。过关后保留本机最快纪录。

## 调整游戏

在编辑器中打开 `assets/tenon.abilities.json`。选中 `Pulse`，冷却从 16 改成 6，保存后按 F5 试玩。也可以打开 `Lance`，调整敌机预警的蓄力时间。用[技能模拟](abilities.md#命中与目标)检查免疫和伤害。

`assets/Flux.tnm` 是可编辑场景。可以修改材质 `Copper`、灯光 `Foundry`、摄像机 `View` 和飞船子零件。游戏会接管飞船、无人机、飞弹与特效的位置。保留脚本引用的实体名。修改脚本需要本地 SDK。

| 文件 | 负责内容 |
| --- | --- |
| [battle.bid](../templates/flux/battle.bid) | 波次、操作、攻击时机、暂停、演示驾驶和胜负 |
| [wings.bid](../templates/flux/wings.bid) | 三个独立角色、命中筛选、飞弹与护盾 |
| [stage.bid](../templates/flux/stage.bid) | 飞船倾转、光束方向、破片抛射和通关动画 |
| [panel.bid](../templates/flux/panel.bid) | 双语提示、触屏控制、按相机位置投影的装甲条 |

## 在本地复现

```sh
./bin/tenon init Reactor --template flux
./bin/tenon assets Reactor --strict
./bin/tenon run Reactor -- --headless --backend cpu --demo --fps 1 --frames 14 \
  --record flux.tnr --watch flux --trace flux.json -o finish.png
```

默认演示在第 711 个战斗步通关，计时 11.85 秒。记录中 `hits 36` 表示 36 次命中，`peak 3` 是一次冲击命中的最多架数。演示会格挡一次、躲避三次，保留全部装甲。将 `--demo` 和 `--record flux.tnr` 换成 `--replay flux.tnr` 可重放输入。

[回归测试](../tests/cli/project_flux.py)核对音频、结算图、个人纪录与独立输入序列，并在不重新编译的情况下更改 `Pulse` 的冷却时间，验证新的命中和最快纪录。
