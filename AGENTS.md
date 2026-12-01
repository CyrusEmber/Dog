# 牧羊犬模拟器 3D

项目位于 `sheepdog-3d/`，使用 Vite 6 和 Three.js 0.180。

## 项目技能

- 编写代码、实现功能、修复缺陷、重构或选择依赖时，读取 [ponytail](.codemaker/skills/coding/ponytail/SKILL.md)。
- 审查代码改动、模块设计或过度设计时，读取 [lean-review](.codemaker/skills/tool/lean-review/SKILL.md)。

> **强制规则**：每次完成编程任务后，必须以子代理身份执行一次 lean-review，审查本次改动涉及的文件，确认无死代码、冗余负载或脆弱实现后再结束任务。

---

## 实现前先看方案

每次实现之前，先查阅与需求相关的已有方案，再把本次拟采用的方案和验收方式发给用户先看。用户确认可以开始后，再修改实现代码。

## 提交前检查

1. 每项需求完成后，提交前必须按 `lean-review` 对本次拟提交的全部改动做一次 AI review。
2. 修复审查发现的问题，对修复后的改动重新审查，并完成相关验证。
3. AI review 已完成、发现的问题均已修复且验证通过后，才可执行 `git commit`，提交到 `master` 主干。
4. 提交后若本地分支与远端出现分叉，先 `git pull` 合并远端变更（解决冲突后 commit），再 `git push`。若存在其他开发分支落后于 `master`，将其重置回主干：`git checkout <branch> && git reset --hard master`。

## 运行与调试

在 `sheepdog-3d/` 下运行 `npm ci` 安装依赖，`npm run dev` 启动本地服务，`npm run build` 验证构建。游戏入口是 `/`，关卡编辑器入口是 `/editor.html`。

- `?debug=1` 显示 FPS、绘制调用和三角面数，`?test=1` 在浏览器控制台运行确定性检查。
- `?seed=123` 固定随机种子。用 `?weather=rain`、`?weather=snow` 或 `?weather=fog` 检查天气效果。
- 在控制台通过 `window.__G` 查看共享上下文，通过 `window.__stats()` 查看渲染与游戏状态。共享上下文包含 `THREE`、`scene`、`camera`、`renderer`、`params`、`rng` 和 `events`。
- 确定性随机数和事件总线沿用 Saltline 的 `src/core/random.js`（sfc32）和 `src/core/events.js`。

## 核心玩法与控制

默认玩法中，玩家扮演牧羊犬，通过站位施压和吠叫，在 180 秒内把 12 只羊全部赶过圈门。场地大小为 96 m × 62 m。

| 操作 | 行为 |
| --- | --- |
| `WASD` | 步行，5 m/s |
| `Shift` | 跑动，9 m/s |
| `Space` | 跳跃，可越过低石坎 |
| `E` | 吠叫，范围 11 m，冷却 2 s |

### 羊群 AI

以下为 Phase 3 设计基准。修改羊群行为时参照 [羊群 AI 设计](docs/03_Phase3_羊AI.md) 和当前实现。

- 羊有五种状态：`roam`、`graze`、`yield`、`flee` 和 `penned`。
- 犬压触发距离为 8 m，吠叫触发距离为 11 m。
- 12 只羊分为 6 簇（3、3、2、2、1、1），每组最多 3 只。局部跟走传播延迟为 0.22–0.44 s，对顶社交冷却为 17–25 s。
- 每帧先处理犬和吠叫，再处理犬压或惊逃、跟走、小群和对顶，最后移动和检测过门。

<<<<<<< HEAD
```
sheepdog-3d/
├─ index.html
├─ editor.html
├─ package.json
└─ src/
   ├─ game.js                 游戏入口
   ├─ editor.js               编辑器入口
   ├─ app/
   │  ├─ diagnostics.js       错误捕获 + window.__G 注入
   │  └─ performance.js       FPS / Draw / Tris 面板
   ├─ core/
   │  ├─ config.js            URL 参数解析
   │  ├─ events.js            事件总线（Saltline 复用）
   │  ├─ math.js              clamp/damp/lerp 等工具
   │  ├─ quality.js           画质预设
   │  ├─ random.js            sfc32 确定性 RNG（Saltline 复用）
   │  └─ saltline-config.js   光照 / 世界边界 / 画质常量
   ├─ render/
   │  ├─ renderer.js          WebGL 渲染器 + 后处理管线入口
   │  ├─ saltline-post.js     完整后处理 shader（AO/Bloom/Tonemapping）
   │  ├─ shadows.js           软阴影安装
   │  ├─ sky.js               程序化天空 + 环境贴图
   │  ├─ textures.js          噪声纹理工具
   │  ├─ toon-material.js     MeshToonMaterial 封装
   │  ├─ outline-pass.js      描边后处理 pass
   │  ├─ base-material.js     统一母材质工厂（天气响应）
   │  └─ material-enhancements.js  材质扩展工具
   ├─ entities/
   │  ├─ dog.js               犬控制 + 程序化动画
   │  ├─ sheep.js             羊管理器（spawn/update）
   │  ├─ sheep-model.js       羊 3D 模型（Shaun 风格）
   │  ├─ sheep-ai.js          羊状态机（roam/graze/yield/flee/penned）
   │  └─ sheep-animation.js   羊程序化动画
   ├─ camera/
   │  └─ camera.js            弹簧阻尼跟随相机
   ├─ input/
   │  └─ input.js             键盘输入（WASD/Shift/Space/E）
   ├─ weather/
   │  ├─ weather.js           天气管理器
   │  ├─ rain.js              雨粒子
   │  └─ snow.js              雪粒子
   ├─ world/
   │  ├─ terrain.js           地形生成
   │  ├─ pen.js               圈门 + 过门检测
   │  ├─ grass.js             草地实例化渲染
   │  ├─ grass-trail.js       犬行走草地压痕
   │  └─ props.js             场景道具
   ├─ game/
   │  ├─ flow.js              游戏状态机（start/play/over）
   │  └─ level-loader.js      关卡 JSON 加载
   ├─ ui/
   │  ├─ hud.js               计时器 + 羊计数
   │  ├─ settings.js          设置面板
   │  ├─ level-select.js      关卡选择
   │  └─ game-over.js         胜负结算界面
   ├─ debug/
   │  └─ visualizers.js       吠叫范围圈可视化
   └─ test/
      └─ deterministic.js     确定性 RNG 验证
```

## 代码导航

以下路径均相对于 `sheepdog-3d/`。

| 要改的内容 | 入口 |
| --- | --- |
| 游戏初始化、关卡编辑器 | `src/game.js`、`src/editor.js` |
| 犬移动、动画、输入和相机 | `src/entities/dog.js`、`src/input/input.js`、`src/camera/camera.js` |
| 羊群管理、行为和模型 | `src/entities/sheep.js`、`src/entities/sheep-ai.js`、`src/entities/sheep-model.js` |
| 圈门、胜负和关卡加载 | `src/world/pen.js`、`src/game/flow.js`、`src/game/level-loader.js` |
| 地形、草地和场景道具 | `src/world/` |
| 天气和昼夜 | `src/weather/weather.js`、`src/world/time-of-day.js` |
| 渲染和后处理 | `src/render/renderer.js`、`src/render/saltline-post.js` |
| 界面、调试和确定性检查 | `src/ui/`、`src/debug/visualizers.js`、`src/test/deterministic.js` |

## 材质规范

- 新材质需响应天气和时间，沿用共享的湿润、积雪、结霜和时段光照参数。
- 用 `src/render/base-material.js` 的 `createWeatherMaterial()` 创建材质。选用对应材质预设，按需调整 `wetSpecular`、`wetDarkening` 和 `snowAccumulation`。
- 通过 `src/weather/weather.js` 的 `weather.registerMaterial()` 注册。现有材质工厂通过 `onBeforeCompile` 注入天气 Shader 逻辑。
- 参数表和实现示例见 [渲染与材质方案](docs/精致化升级方案.md)。

## 实施状态与设计文档

游戏已有犬控制、羊群 AI、圈门胜负、定格风格渲染和天气系统。关卡编辑器已有独立入口，编辑器工作参见 [Phase 6 关卡编辑器](docs/06_Phase6_关卡编辑器.md)。

- [核心玩法设计](docs/牧羊犬模拟器_设计总结.md)
- [3D 实施计划](docs/牧羊犬3D化实施计划_v2.md)
