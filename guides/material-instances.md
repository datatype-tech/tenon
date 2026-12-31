# 给一组材质换贴图

同一盏灯有多个颜色版本时，可以让它们共用节点图和法线贴图，各自绑定不同的基础色。只想改一盏灯的透明度时，再为关卡内的物体设置参数。

## 在编辑器里操作

1. 打开一个已有静态贴图的 `.material.json` 文件，点「派生实例」。在工程的 `assets/` 目录下保存新文件。
2. 在子材质的「静态贴图」里选图片。每个下拉框对应父材质已有的一个静态槽位。旁边会显示缩略图，鼠标停在选择框上可看完整路径。
3. 展开「透光与表面细节」，设置法线强度、遮蔽强度、透光色、参考厚度或透明模式。选择裁切后可调整阈值。
4. 点「对比源材质」，拖动分界看差别。源材质是直接父级。点字段旁的还原按钮即可重新继承。点「全部继承」只保留父级链接。撤销和重做都以一次编辑为单位。
5. 保存子材质，再将它绑定到物体。若有多个关卡，使用资源管理器移动图片或材质。预览引用变化后再确认。

## 跨目录示例

假设 `assets/Metals/Body.material.json` 与 `Steel.png` 在同一目录，父材质包含以下内容。

```json
{
  "version": 1,
  "color": [1, 1, 1],
  "albedo_map": "Steel.png",
  "metallic": 0.83,
  "roughness": 0.29
}
```

将下面的子材质保存为 `assets/Lamps/Red.material.json`，把红漆贴图放到 `assets/Lamps/Red.png`。

```json
{
  "version": 1,
  "parent": "../Metals/Body.material.json",
  "albedo_map": "Red.png",
  "params": {
    "metallic": 0.26,
    "roughness": 0.52,
    "alpha": "mask",
    "opacity": 0.9,
    "cutoff": 0.45
  }
}
```

`parent` 和每张图片相对**声明这条路径的文件**解析。删除子材质的 `albedo_map` 后它会重新使用 `assets/Metals/Steel.png`。父子目录中的同名文件彼此独立。图片放在顶层，颜色和数值放在 `params` 中。只保存相对于父级发生变化的字段。

## 可覆盖的字段

| 类型 | 约定 |
| --- | --- |
| 图片 | 子材质文件可覆盖 `albedo_map`、`metal_rough_map`、`emissive_map`、`normal_map`、`occlusion_map`、`opacity_map`。只可替换父级已绑定的静态图片。透明度图必须与最终基础色图尺寸一致 |
| 法线与遮蔽 | `normal_scale` 为 0 到 32，`occlusion_strength` 为 0 到 1。需有对应图片或节点图的高度、遮蔽输出 |
| 透光 | `attenuation_color` 的三个线性分量均为 0 到 1，参考厚度 `attenuation_distance` 为 1e-6 到 1e38。首次设置透光色会补齐参考厚度。若父材质没有厚度，恢复继承厚度时同时移除本地透光色 |
| 透明 | `alpha` 支持 `opaque`、`blend` 和 `mask`。不透明度 `opacity` 与裁切阈值 `cutoff` 均为 0 到 1 |
| 基础参数和节点 | 可覆盖[表面参数及节点常量](surfaces.md#在关卡中创建材质实例)。图连线、节点类型、虚拟纹理及流送设置仍由根材质定义 |

关卡里的 `material_params` 可覆盖同一组参数和节点常量。图片路径写在子材质文件里。加载时先选定最终贴图，再计算图和多级渐远贴图。要在游戏中临时改变数值或颜色并还原到实例值，请用[材质图常量](material-inputs.md)。要在游戏运行中更换贴图，请使用[贴图来源和规则动作](surfaces.md#切换单个贴图槽)。

## 复核

构建完整 SDK 后，在源码根目录运行以下命令。

```sh
ctest --test-dir build -R 'material_textures|material_layers|material_instances|ide_surface' --output-on-failure
```

`cli.material_textures` 用同名图片验证三层路径解析，对照展开后的单个文件，再移动、打包、导入并核对画面。启用浏览器测试后，`editor.ide_material_layers` 还会在真实检查器中验证替换、还原、撤销、保存和绑定。
