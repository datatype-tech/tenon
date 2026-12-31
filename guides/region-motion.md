# 换区后继续运动

让场景中一个名为 `Cargo` 的球在穿过分区边界时保持旋转和速度。每个区域都可以有不同的父节点。引擎在**成功激活**新区域时读取原刚体，保留世界位置、四元数、线速度和角速度，并记录模型相对刚体的偏移、旋转和缩放。预加载不会提前截取运动。

要看完整工程，可以从[《环跃》](relay.md)开始。演示会在两次跳跃途中更换求解器。

## 登记

在[生成世界分区](partition.md)时填入常驻实体 `Cargo`，在「切换区域时保留」选择「刚体运动和显隐」。命令行可用 `--carry Cargo motion`。要沿用新场景的显隐状态，改用 `motion-only`。两种选项都包含世界变换。

手写 [`.tnw`](regions.md) 时，在顶层放入下列记录。也可以在打开世界后调用一次 `world.carry.track_body("Cargo",true)`。同一名称只能登记一次。

```json
{
  "carry": [
    {"name":"Cargo","pose":"world","motion":true,"enabled":true}
  ]
}
```

## 接入物理步

以下游戏对象片段使用[共享求解器](physics.md)。游戏在开始时打开 `world` 和 `space`，在固定时间步调用 `update`。示例假设每个区域都有球，球心和模型原点重合。正式关卡还应创建自己的地面、墙壁和其他碰撞体。

```bid
private var p=import("tenon.engine.physics.world");
private var world=import("tenon.engine.assets.regions").World();
private var space=p.Space();
private var ball=0;

private var enter() => {
    if (ball>0 && !space.remove(ball)) return false;
    ball=0;
    const id=world.scene.world.find("Cargo");
    if (id<=0) return true;
    const pose=world.scene.world.transform(id);
    const at=[pose[3],pose[7],pose[11]];
    ball=space.sphere(p.dynamic,at,0.25,1.0);
    if (!world.bind_body("Cargo",space,ball)) return false;
    if (world.carry.has_motion("Cargo")) return true;
    return space.velocity(ball,[3.0,0.0,0.0],[0.0,0.0,-12.0]);
}

private var update(x,z,vx,vz) => {
    const status=world.tick(x,z,vx,vz);
    if (status<0) import("std.io").write_error(world.error+"\n");
    if (!world.ready()) return status>=0;
    if (world.changed && !this.enter()) return false;
    if (!space.advance(1.0/60.0,1)) return false;
    return ball<=0 || world.sync_body("Cargo");
}
```

1. 在首次激活时创建刚体，调用 `bind_body`。对应的求解器和刚体都归游戏所有。绑定只接受动态或运动学刚体。一个实体只能绑定一个刚体，同一个刚体也只能绑定一次。
2. 每次步进后，调用 `sync_body` 更新模型。如果父子都是刚体，先同步父节点。存在模型偏移时，首次绑定前应先将刚体放在预期的物理中心。之后同步总是使用这份偏移。
3. 保持旧求解器和刚体有效，直到 `world.tick`、`advance` 或 `stream` 返回且 `changed` 为真。此时才能释放旧刚体。创建目标刚体并重新绑定，已记录的运动立即生效。旧场景的节点句柄不能再使用。
4. 主动替换或停止模拟时调用 `world.unbind_body("Cargo")`。这会清除绑定和此前的运动记录，保留当前模型变换。仍需自行移除刚体。游戏结束时调用 `world.close()` 和 `space.close()`。

## 跨区生成物体

在各个目标关卡里声明同名材质，例如 `entity Bronze { type=material; color=0.74,0.43,0.24; }`。激活第一个场景后，在拾取物掉落时调用一次 `spawn`。无需在每个关卡预建掉落物，也不要在 `carry` 重复登记。

```bid
var drop(world) => {
    var pose=import("engine.core.math3").identity();
    pose[3]=6.0;
    pose[7]=1.25;
    return world.spawn("Coin","ring","Bronze",pose,24,false);
}
var collect(world) => world.despawn("Coin");
```

- 返回值是当前场景的实体句柄，失败返回 -1。每次成功切区后用 `world.scene.world.find("Coin")` 重新取句柄。物体建在根节点下，保存世界变换和自身显隐状态。新区域按声明名称查找材质，临时材质覆盖、子节点和自定义属性不会迁移。
- 支持 `box`、`cube`、`bevel`、`plane`、`triangle`、`sphere`、`cylinder`、`torus` 和 `ring`。分段数填 0 使用默认值，最后四种也可传 8 至 256 的 8 的倍数。需要同步刚体时把末项改为 `true`，按上文流程绑定。
- 目标缺少材质、存在同名实体或根变换不可逆时，`world.carry.status("Coin")` 为 -1。关卡原有实体保持原样，不能把它当作掉落物。下次成功进入条件合适的区域后自动重试。遇到加载失败，原场景继续可用。
- `despawn` 可取消等待中的恢复，也能删除活动实体及其子树。游戏负责移除实际刚体。直接销毁实体会在下一次切区时注销，旧速度与外观不会传给替代实体。再次使用同一个名字须保持相同的刚体选项。
- 每个世界共用 512 个登记名，包括已经回收的名字。生成高频物品时复用一组固定名字。关闭世界或清空登记会重置上限。`carry.clear()` 只解除跟踪，当前场景里的实体仍存在。跨进程存档需要游戏另行保存。

[跨区生成测试](../tests/bid/region_spawn.bid)覆盖缺失材质、命名冲突、原始句柄失效、显式回收、重新绑定运动和不可逆根变换。

## 异常与边界

- `world.carry.moving("Cargo")` 表示已登记运动通道，`bound` 表示已登记当前绑定，`has_motion` 表示存在上一次激活采集的有效数据。要读取实时速度，使用 `space.speed(ball)` 和 `space.angular(ball)`。
- 若中间的区域没有这个实体，记录会保留到再次遇见它。父节点无法求逆时，`world.carry.status("Cargo")` 返回 -1，不能绑定。下一次成功激活且父节点可逆时再恢复。
- 当前场景的刚体失效时，`sync_body` 返回 false，离开时使用模型变换。销毁后同名重建的实体不会收到旧刚体的速度。发生加载错误时，旧场景和绑定仍可使用。
- 引擎不替游戏创建碰撞形状，不保存关节、接触缓存、休眠标志、质量和材质。目标区域可以选择不同的求解器、质量或形状。若要保持一致的运动，应沿用同一组参数。

[求解器交叉测试](../tests/bid/region_motion.bid)覆盖 Jolt 与共享求解器、非均匀缩放、缺失区域、父节点奇异和同名重建。[实际关卡测试](../tests/bid/region_storage.bid)覆盖分帧加载、预加载中改变速度、失败重试与连续切换。
