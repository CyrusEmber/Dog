# 牧羊犬刚体分件模型规范

状态：`dog.blend` 各部件（头、身、尾、耳、腿、脚掌）已精修，`accessories.blend` 灰盒已生成，`dog.glb` 和 4 个挂件 glb 已导出并通过校验（dog 1006 三角）。挂件仍是灰盒，头部毛片、眼睛和鼻口还可继续精修。本文是模型接口约定，也是迭代准则的存档。

## 1. 目标与范围

- 交付：`dog.glb`（刚体分件）和 4 个挂件 glb。`.blend` 是美术源文件，glb 只是发布产物。
- 参考图：`modeling/reference/`（黑白边牧、红三角巾、硬边低多边形风格）。
- 不含：游戏代码接入、蒙皮、关键帧动画，接入另起任务。
- Blender：`E:/SteamLibrary/steamapps/common/Blender/blender.exe`，版本 5.3.0，导出器参数名以此版本为准。
- 头部允许比现犬更大，之后另立任务调高 `animal-contact.js` 的 `DOG_HEIGHT`（当前 1.14）。

## 2. 坐标约定

- 1 单位 = 1 m。世界原点 = 髋高根点，地面在 z = -0.7。
- 狗朝 Blender -Y，导出 +Y Up 后朝 three 的 +Z，与 `sheepdog-3d/src/entities/dog.js` 一致。
- 换算：three (X, Y, Z) = Blender (x, z, -y)。
- x>0 为 L，x<0 为 R。前腿 y=-0.30，后腿 y=+0.30。
- 区分世界坐标和局部坐标。脚本用 `obj.parent = p` 并让 `matrix_parent_inverse` 为单位阵，再直接赋局部 location，否则子节点会偏移。

## 3. 层级

```
Dog（空，对应代码 group，位于原点）
├─ Root（空，对应代码 root）
│  ├─ Body
│  ├─ Head ── Ear_L、Ear_R、Socket_Mouth
│  ├─ Tail
│  ├─ Leg_FR、Leg_FL、Leg_BR、Leg_BL
│  └─ Socket_Neck
└─ Paw_FR、Paw_FL、Paw_BR、Paw_BL
```

`Paw` 挂在 `Dog` 下而不是 `Root`：代码每帧按落点和地面法线设置脚掌，不跟随身体。

## 4. 节点坐标

| 节点 | Blender 局部 location | three 局部 |
| --- | --- | --- |
| `Head` | (0, -0.60, 0.20) | (0, 0.20, 0.60) |
| `Ear_L` / `Ear_R`（父 Head） | (±0.18, 0.04, 0.18) | (±0.18, 0.18, -0.04) |
| `Tail` | (0, 0.56, 0.10) | (0, 0.10, -0.56) |
| `Leg_F*` / `Leg_B*` | (±0.16, -0.30 / +0.30, -0.12) | (±0.16, -0.12, +0.30 / -0.30) |
| `Paw_*` | (±0.16, -0.30 / +0.30, -0.632) | (±0.16, -0.632, +0.30 / -0.30) |
| `Socket_Neck` | (0, -0.40, 0.08) | (0, 0.08, 0.40) |
| `Socket_Mouth`（父 Head） | (0, -0.34, -0.13) | (0, -0.13, 0.34) |

- `Socket_Mouth` 位置以最终吻部为准，允许微调，调完回写本表。
- 所有 Socket 的旋转为 0，局部轴等于世界轴。

## 5. 变换规则

- 每个物体的原点就是关节。禁止 Apply Location，只能：`bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)`。
- 最终：Location 保留，Rotation 为 0，Scale 为 (1,1,1)，顶点以关节原点为局部原点。
- 腿从原点沿局部 -Z 竖直向下恰好 0.5（腿底 z=-0.62），不弯曲。代码沿长度方向拉伸腿，所以腿只做 5～8 边渐变柱体，不堆细节。
- 腿底与 `Paw` 顶（z=-0.564）有意保留 0.056 m 穿插，避免拉伸或旋转时露缝。`Paw` 底面在 z=-0.70。

## 6. 材质

- 6 个固定名称，无 UV、无贴图，全部 Shade Flat，毛色用 `material_index` 按面分配。色值从参考图配色板吸取。
- 之后接入游戏时按名字映射到 `createWeatherMaterial()` 并 `weather.registerMaterial()`，不能直接用 glb 自带材质，否则雨雪效果失效。

| 名称 | 用途 |
| --- | --- |
| `dark` | 深灰紫毛 |
| `cream` | 奶白毛、袜子、吻部 |
| `red` | 围巾 |
| `pink` | 耳内、肉垫 |
| `gray` | 备用浅灰 |
| `eye` | 眼白和瞳孔，接入时映射为低粗糙度材质（现犬 roughness 0.2），保留高光 |

- 灰盒 `.blend` 尚无 `eye`，精修头部时补建（`build_dog.py` 不重跑）。

## 7. 挂件

每个挂件单独导出，原点就是挂点，导出后可直接 `socket.add()`，不再做偏移。`ball` 是例外：挂点在原点，几何中心允许偏移。

| 文件 | 挂点 | 几何 |
| --- | --- | --- |
| `scarf_red.glb` | `Socket_Neck` | 红三角巾和后颈蝴蝶结，环宽约 0.5，含 `Scarf_Tail` 子节点（原点在蝴蝶结处，供代码单独摆动），≤300 三角 |
| `stick.glb` | `Socket_Mouth` | 沿 X 轴，长 0.5，半径 0.025，中心在原点 |
| `bone.glb` | `Socket_Mouth` | 沿 X 轴，长 0.35，中心在原点 |
| `ball.glb` | `Socket_Mouth` | 半径 0.07，球心在 Blender y=-0.07 |

- 掉落由玩法决定：叼物时吠叫会掉落。本任务只交付模型，不含 `drop()` 机制。

## 8. 面数预算

总预算 4000 三角，是软约束，不必用满。下表只是参考分配，每个面都要有造型意义。

| 部件 | 三角面 |
| --- | --- |
| `Head`（含五官） | 1500 |
| `Body`（含胸毛） | 900 |
| `Tail` | 400 |
| `Ear` x2 | 240 |
| `Leg` x4 | 480 |
| `Paw` x4 | 480 |

挂件各 ≤150 三角，围巾 ≤300。

## 9. 约束分级

| 级别 | 内容 |
| --- | --- |
| 硬约束 | 坐标系；关节原点误差 ≤0.001；节点名和层级；腿长 0.5 竖直；Paw 底面 z=-0.70；Socket 位置和轴向；材质名；GLB 无相机、灯光、动画 |
| 软约束 | 面数分配；头、耳、尾比例；身宽体长；头顶高度（允许超过 0.44，之后调高 `DOG_HEIGHT`） |
| 美术目标 | 尽可能还原参考图：不规则楔形毛片、腮毛、吻部、眉心白条、红三角巾。不要用基础几何体堆叠 |

## 10. 文件结构（`modeling/`）

| 文件 | 职责 |
| --- | --- |
| `MODEL_SPEC.md` | 本文，模型接口约定和迭代准则 |
| `build_dog.py`、`build_accessories.py` | 只做首次生成灰盒。目标 `.blend` 已存在时拒绝运行 |
| `dog.blend`、`accessories.blend` | 美术源文件，可持续编辑 |
| `refine_<部件>.py` | 只替换指定部件的网格数据，保留物体、原点、父级、材质槽 |
| `render_views.py` | 渲染正、侧、背、3/4 四视图，与参考图并排 |
| `validate_models.py` | 校验 `.blend` 和 GLB（GLB 直接解析 JSON 块，不依赖 bpy） |
| `export_models.py` | 只读 `.blend` 并导出，不保存、不修改 |
| `reference/` | 参考图拷贝 |

- 导出到 `sheepdog-3d/public/models/dog.glb` 和 `sheepdog-3d/public/models/accessories/*.glb`。
- 导出参数：glb、+Y Up、Apply Modifiers、勾 Normals、不勾 UVs、不导出动画、不用 Draco。

## 11. 迭代准则

1. 建模和导出分离。建模脚本只做首次生成，之后一律改 `.blend`，禁止重新运行建模脚本覆盖。
2. 每次修改后必须渲染正、侧、背、3/4 四视图，AI 读图并与参考图逐项对比。脚本执行成功不等于模型完成。
3. 按部件顺序推进：头 -> 身 -> 尾 -> 耳 -> 腿 -> 脚掌。头部投入最多，通过后再进入下一件。
4. 每轮修改后跑 `validate_models.py`，硬约束不过不进入下一轮。
5. 复杂部件用 `bmesh` 或 `from_pydata` 直接构建顶点和面，对称件在脚本里按 x 镜像生成，不留 Mirror 修改器。
6. 修改只动网格数据，不动物体名、原点、父级和材质槽。
7. 取舍时按硬约束 > 美术目标 > 软约束的顺序。软约束可以突破，但要回写本文。
8. 约定变更（如 `Socket_Mouth` 微调、头部放大）必须同步更新本文。

## 12. 验收

`validate_models.py` 导出前后各跑一次：

- 节点名无 `.001` 后缀，层级与第 3 节一致。
- 关节原点误差 ≤0.001，旋转为 0，缩放为 1。
- 腿底端在局部 z=-0.50 ±0.001，`Paw` 底面在世界 z=-0.70。
- 三角面总数 ≤4000，无反向法线。
- 材质名为 `dark`、`cream`、`red`、`pink`、`gray`、`eye`。
- GLB 无相机、灯光、动画。
- Socket 位置和局部轴正确，四个挂件原点等于挂点。

人工验收：

- 在 Blender 里把腿绕髋旋转 ±45°、沿腿长方向（Blender 局部 Z）缩放 0.85-1.4，不露缝。
- 绕原点旋转 `Head`、`Ear`、`Tail`，不穿帮、不露洞。
- 正、侧、背、3/4 渲染图与参考图对比，轮廓和配色一致。

## 13. 关于蒙皮

命名和关节原点可以复用，但拓扑不保证适合蒙皮。刚体分件的连接处是独立封闭网格，将来做柔性蒙皮可能需要合并网格、重拓扑、加关节边环。第一版不为此预留。

## 14. 待核对

- `animal-contact.js` 的水平碰撞尺寸，决定身宽体长是否转硬约束。
- `footstep.js` 的实际腿部摆幅和 `dog.js` 的 `hip.scale.y` 实际极值（用 `?debug=1` 实测），用来收紧第 12 节的旋转和缩放验收范围（0.85-1.4 目前是估值）。
- 头部放大后，另立任务调高 `DOG_HEIGHT` 并核对 `HIP_HEIGHT`、`game.js` 出生高度。
