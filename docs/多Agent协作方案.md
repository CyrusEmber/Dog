# 多 Agent 协作方案

> 基于 16.5 天单线开发计划，优化为 3 Agent 并行，缩短至 **9 天**

---

## 一、Agent 分工

### Agent A：核心游戏逻辑

**职责**：玩法核心、物理、AI

**技能需求**：
- 熟悉 Three.js 场景管理
- 游戏逻辑设计
- AI 状态机

### Agent B：渲染与视觉

**职责**：Shader、后处理、天气

**技能需求**：
- GLSL Shader 编写
- Three.js 材质系统
- 视觉效果调优

### Agent C：工具与 UI

**职责**：编辑器、测试、HUD

**技能需求**：
- DOM 操作
- 数据序列化
- 测试框架

---

## 二、并行开发时间线

### Day 0-1：基础搭建（全员协作）

**所有 Agent 共同完成**：

- [x] 项目初始化（npm create vite）
- [x] 拷贝 Saltline 文件
- [x] 验证 Three.js 渲染
- [x] 确定接口约定（见下节）

**交付物**：空项目 + window.__G + 旋转立方体

---

### Day 2-4：第一轮并行

#### Agent A：犬 + 地形（2 天）

**任务**：
- [ ] `src/input/input.js` - 输入系统
- [ ] `src/entities/dog.js` - 犬模型 + 移动
- [ ] `src/world/terrain.js` - 地形生成

**依赖**：
- 读取 `context.rng`（已有）
- 读取 `context.input.state`（自己创建）

**接口输出**：
```js
context.dog = {
  position: Vector3,
  rotation: Euler,
  update(dt): void
}

context.terrain = {
  mesh: Mesh,
  rebuild(heightData): void
}
```

#### Agent B：Shader + 相机（2 天）

**任务**：
- [ ] `src/render/stopmotion-material.js` - 定格 shader
- [ ] `src/camera/camera.js` - 弹簧阻尼相机

**依赖**：
- 读取 `context.dog.position`（约定接口，Agent A 交付）

**接口输出**：
```js
context.dogCamera = {
  update(dt): void
}

createStopMotionMaterial(color): ShaderMaterial
```

#### Agent C：测试基建 + 配置（2 天）

**任务**：
- [ ] `src/core/config.js` - URL 参数
- [ ] `src/app/performance.js` - 性能监控
- [ ] `src/test/deterministic.js` - 确定性测试

**依赖**：无（完全独立）

**接口输出**：
```js
context.params = {
  seed, debug, weather, level, fov, dt
}

context.perfMonitor = {
  update(): void
}
```

**同步点**：Day 4 晚，三方集成测试（最小可玩关卡）

**交付物**：
- Agent A 提交：犬移动 + 地形 + 单只羊 + 圈门
- Agent B 提交：相机跟随 + 定格 shader
- Agent C 提交：性能监控 + URL 参数 + 确定性测试

**验收**：
```
?seed=4207&debug=1

✅ 犬可驱赶一只羊
✅ 羊通过圈门后计数增加
✅ 倒计时归零显示失败
✅ 刷新后羊位置相同
✅ Draw Calls ≤ 15
✅ FPS ≥ 55
```

这样核心玩法、模块接口和测试方法都能在天气、编辑器和完整 HUD 接入前验证。

### Day 5-7：第二轮并行

#### Agent A：羊 AI + 圈门（3 天）

**任务**：
- [ ] `src/entities/sheep-model.js` - 羊几何（合并几何优化）
- [ ] `src/entities/sheep.js` - 实例池
- [ ] `src/entities/sheep-ai.js` - 状态机 + 犬压
- [ ] 吠叫功能集成
- [ ] `src/world/pen.js` - 圈门检测
- [ ] `src/game/flow.js` - 胜负判定
- [ ] `src/ui/game-over.js` - 结算界面

**依赖**：
- `context.dog.position`
- `context.events.on('dog:bark')`

**接口输出**：
```js
context.sheep = {
  list: Array<Sheep>,
  spawn(pos, personality): Sheep,
  update(dt): void
}
```

#### Agent B：天气系统（2 天）

**任务**：
- [ ] `src/weather/weather.js` - 天气管理器
- [ ] `src/weather/rain.js` - 雨粒子
- [ ] `src/weather/snow.js` - 雪粒子
- [ ] `src/render/postprocessing.js` - Grain 后处理

**依赖**：
- `context.dog.position`（粒子跟随）
- `context.params.weather`

**接口输出**：
```js
context.weather = {
  setWeather(type): void,
  update(dt): void
}

context.postprocessing = {
  render(): void,
  setEnabled(val): void
}
```

#### Agent C：编辑器（3 天）

**任务**：
- [ ] `editor.html` - 编辑器入口
- [ ] `src/editor.js` - 障碍/羊放置
- [ ] `src/game/level-loader.js` - 关卡加载
- [ ] 导出/导入 JSON

**依赖**：
- `context.sheep.spawn` 接口（约定即可，无需等待实现）

**接口输出**：
```js
loadLevel(context, levelName): void
```

**同步点**：Day 7 晚，全功能集成

**验收**：
```
?level=test&weather=rain&debug=1

✅ 加载编辑器关卡（障碍 + 羊群 + 圈门）
✅ 12 只羊显示且外观各异
✅ 犬靠近羊后退
✅ 按 E 吠叫，羊惊逃
✅ 羊过门计数增加，全部入圈显示 Victory
✅ 雨天粒子显示
✅ Grain 后处理生效
✅ Draw Calls ≤ 20
✅ 确定性测试通过（?test=1）
```

---

### Day 8-9：收尾与 Polish（部分并行）

#### Agent A + B：HUD + 调试可视化（1 天）

**Agent A**：
- [ ] `src/ui/hud.js` - 倒计时 + 计数
- [ ] `src/debug/visualizers.js` - 犬压圈

**Agent B**：
- [ ] `src/ui/settings.js` - 设置面板
- [ ] `src/ui/level-select.js` - 关卡选择

#### Agent C：测试完善（2 天）

**任务**：
- [ ] `src/test/benchmark.js` - 性能基准
- [ ] `tests/README.md` - 测试文档
- [ ] 功能回归测试

**同步点**：Day 9 晚，最终验收

---

## 三、接口约定文档

### context 对象结构

```ts
interface Context {
  // 核心（Day 0-1 完成）
  THREE: any
  scene: Scene
  camera: PerspectiveCamera
  renderer: WebGLRenderer
  params: URLParams  // Agent C
  rng: RNG           // 已有（Saltline）
  events: EventBus   // 已有（Saltline）
  
  // 游戏逻辑（Agent A）
  input: {
    state: {
      forward: boolean
      backward: boolean
      left: boolean
      right: boolean
      jump: boolean
      bark: boolean
      sprint: boolean
    }
  }
  
  dog: {
    position: Vector3  // 只读（其他模块）
    rotation: Euler    // 只读
    velocity: Vector3
    update(dt: number): void
  }
  
  sheep: {
    list: Array<{
      id: number
      position: Vector3
      state: 'graze' | 'yield' | 'flee' | 'penned'
      personality: string
      model: Group
    }>
    spawn(pos: [number, number], personality: string): Sheep
    update(dt: number): void
  }
  
  terrain: {
    mesh: Mesh
    rebuild(heightData: Float32Array): void
  }
  
  // 渲染（Agent B）
  dogCamera: {
    update(dt: number): void
  }
  
  weather: {
    setWeather(type: string): void
    update(dt: number): void
  }
  
  postprocessing: {
    render(): void
    setEnabled(enabled: boolean): void
  }
  
  // UI/工具（Agent C）
  perfMonitor: {
    update(): void
    stats: { fps: number, drawCalls: number, triangles: number }
  }
  
  visualizers?: {
    update(): void
  }
}
```

### 事件约定

| 事件名 | 发布者 | 数据 | 订阅者 |
|--------|-------|------|--------|
| `dog:bark` | dog.js | `{ pos: Vector3 }` | sheep-ai.js |
| `sheep:penned` | sheep.js | `{ id: number }` | hud.js |
| `game:start` | level-select.js | `{}` | game.js |

### 文件命名约定

```
src/
  entities/     Agent A 负责
  world/        Agent A 负责
  camera/       Agent B 负责
  render/       Agent B 负责
  weather/      Agent B 负责
  ui/           Agent C 负责
  game/         Agent C 负责
  test/         Agent C 负责
  debug/        Agent A + C 共同
```

---

## 四、协作流程

### 每日同步（15 分钟）

**时间**：每天早上 9:00

**内容**：
1. 昨日进度（各 Agent 2 分钟）
2. 今日计划（各 Agent 2 分钟）
3. 阻塞问题（如有）
4. 接口变更通知

### 集成测试点

**Day 4 晚**：
- Agent A 提交：犬移动 + 地形
- Agent B 提交：相机跟随 + 定格 shader
- Agent C 提交：性能监控 + URL 参数
- **验收**：`?seed=4207&debug=1`，犬在地形上移动，相机跟随，左上角显示 FPS

**Day 7 晚**：
- Agent A 提交：羊 AI + 犬压判定
- Agent B 提交：天气系统 + 后处理
- Agent C 提交：编辑器 + 关卡加载
- **验收**：`?level=test&weather=rain`，加载自定义关卡，羊响应犬压，雨天生效

**Day 9 晚**：
- 全部功能集成
- **验收**：MVP 15 项功能全部通过

### 冲突解决

**Git 分支策略**：
```
main
  ├─ feature/agent-a-dog
  ├─ feature/agent-b-shader
  └─ feature/agent-c-editor
```

**合并顺序**：
1. Day 1：Agent C 合并（config/performance，无冲突）
2. Day 4：Agent A → main（先合并，其他基于此）
3. Day 4：Agent B → main（读取 dog.position）
4. Day 7：Agent A/B/C 同时合并（文件无交集）

**冲突预防**：
- `src/game.js` 只在同步点集成时修改
- 每个 Agent 只修改自己负责的文件
- 接口约定后不随意更改

---

## 五、风险与缓解

### 风险 1：接口变更

**场景**：Agent A 修改 `dog.position` 类型

**缓解**：
- Day 0-1 接口冻结
- 变更需全员同步会议
- 使用 TypeScript 类型检查（可选）

### 风险 2：集成失败

**场景**：Day 4 犬移动异常

**缓解**：
- 每个 Agent 独立单元测试
- 提供 mock context 测试
- 预留 0.5 天 buffer 修 bug

### 风险 3：进度不一致

**场景**：Agent B Day 3 完成，Agent A 延迟

**缓解**：
- Agent B 提前开始 Day 5-7 任务
- 使用 mock dog.position 测试相机
- 灵活调整任务分配

---

## 六、效率对比

| 方案 | 总时长 | 人力 | 人天 |
|------|--------|------|------|
| 单线开发 | 16.5 天 | 1 人 | 16.5 |
| 三线并行 | **9 天** | 3 人 | 27 |

**时间缩短**：45%  
**人力增加**：3 倍  
**人天增加**：1.6 倍（协调成本）

---

## 七、任务分配表

### Agent A：核心游戏逻辑（9 天）

| Day | 任务 | 预估 | 文件 |
|-----|------|------|------|
| 0-1 | 项目初始化 | 1 天 | - |
| 2-4 | 犬 + 地形 | 2 天 | dog.js, terrain.js, input.js |
| 5-7 | 羊 AI | 3 天 | sheep.js, sheep-model.js, sheep-ai.js |
| 8-9 | HUD + 可视化 | 1 天 | hud.js, visualizers.js |

### Agent B：渲染与视觉（9 天）

| Day | 任务 | 预估 | 文件 |
|-----|------|------|------|
| 0-1 | 项目初始化 | 1 天 | - |
| 2-4 | Shader + 相机 | 2 天 | stopmotion-material.js, camera.js |
| 5-6 | 天气系统 | 2 天 | weather.js, rain.js, snow.js |
| 7 | 后处理 | 1 天 | postprocessing.js |
| 8-9 | Settings + 关卡选择 | 1 天 | settings.js, level-select.js |

### Agent C：工具与 UI（9 天）

| Day | 任务 | 预估 | 文件 |
|-----|------|------|------|
| 0-1 | 项目初始化 | 1 天 | - |
| 2-4 | 测试基建 + 配置 | 2 天 | config.js, performance.js, deterministic.js |
| 5-7 | 编辑器 | 3 天 | editor.html, editor.js, level-loader.js |
| 8-9 | 测试完善 | 2 天 | benchmark.js, tests/README.md |

---

## 八、验收标准（同步点）

### Day 4 验收

```bash
# 访问
?seed=4207&debug=1

# 预期
✅ 犬可 WASD 移动
✅ 相机跟随平滑
✅ 地形有起伏
✅ 定格 shader 生效
✅ 左上角显示 FPS
```

### Day 7 验收

```bash
# 访问
?level=test&weather=rain&debug=1

# 预期
✅ 加载编辑器关卡
✅ 12 只羊显示
✅ 犬靠近羊后退
✅ 按 E 吠叫，羊惊逃
✅ 雨天粒子显示
✅ Grain 后处理生效
```

### Day 9 验收

**MVP 15 项功能全部通过**（见 DESIGN.md）

---

**下一步**：确认 Agent 分工，开始 Day 0-1 项目初始化
