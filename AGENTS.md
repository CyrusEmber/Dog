# 项目 Skills

按当前任务读取对应的 skill。

- 编写代码、实现功能、修复缺陷、重构或选择依赖时，读取 [ponytail](.codemaker/skills/coding/ponytail/SKILL.md)。
- 审查代码 diff、模块或过度设计时，读取 [lean-review](.codemaker/skills/tool/lean-review/SKILL.md)。

> **强制规则**：每次完成编程任务后，必须以子代理身份执行一次 lean-review，审查本次改动涉及的文件，确认无死代码、冗余负载或脆弱实现后再结束任务。

---

# 项目概览

## 什么东西

**牧羊犬模拟器 3D**（`sheepdog-3d/`）：把 2D 牧羊犬玩法升级为 Three.js 3D 实时渲染。  
参考设计文档：`牧羊犬模拟器_设计总结.md`、`牧羊犬3D化实施计划_v2.md`。

## 核心玩法

扮演牧羊犬，用**站位和吠叫**间接驱动 12 只羊，180 秒内全部送过圈门（96 m × 62 m 场地）。  
玩家不能直接控制羊，只能通过自身位置（犬压）和 E 键吠叫（11 m 范围，2 s CD）施加影响。

## 3C 核心

| 操作 | 参数 |
|------|------|
| WASD 步行 | 5 m/s |
| Shift 跑动 | 9 m/s |
| Space 跳跃 | 越过低石坎 |
| E 吠叫 | 11 m 范围，2 s CD |

## 技术栈

- **框架**：Vite 6 + Three.js 0.180（`sheepdog-3d/`）
- **Saltline 复用**：`core/random.js`（sfc32 确定性 RNG）、`core/events.js`（事件总线）
- **共享 context**：`window.__G = { THREE, scene, camera, renderer, params, rng, events }`
- **调试**：`?debug=1` 显示 FPS/Draw/Tris；`?seed=N` 固定随机；`?weather=rain|snow|fog`

## 实施阶段

| Phase | 内容 | 状态 |
|-------|------|------|
| 0 | Vite 初始化 + Three.js 渲染验证 + 共享接口 | ✅ 完成 |
| 1 | URL 参数 + 确定性 RNG + 事件总线 + 简单地形 | ✅ 完成 |
| 2 | 犬实体（WASD）+ 弹簧相机 | ✅ 完成 |
| 3 | 羊群 AI（5 状态机 + 小群机制）+ 圈门胜负 | ✅ 完成 |
| 4 | 定格动画风格（toon 光照 + 轮廓线） | ✅ 完成 |
| 5 | 天气系统（晴/雨/雪/雾） | ✅ 完成 |
| 6 | 关卡编辑器（独立 HTML） | 进行中 |

## 目录结构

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

## 羊群 AI 要点（Phase 3 参考）

- 单羊 5 状态：`roam ↔ graze → yield → flee → penned`
- 犬压触发：犬距 ≤ 8 m；吠叫触发：≤ 11 m
- 小群：12 只分 6 簇（3+3+2+2+1+1），单组上限 3 只
- 局部跟走传播延迟 0.22–0.44 s；对顶社交冷却 17–25 s
- 每帧更新顺序：犬/吠叫 → 犬压/惊逃 → 跟走 → 小群/对顶 → 移动 → 过门

---

## 材质系统架构（Phase 7+）

### 核心理念

**所有材质必须响应天气和时间**：草地、羊毛、犬毛、地形、道具、建筑。

### 统一母材质（`render/base-material.js`）

**天气响应 uniform**（所有材质继承）：

```javascript
{
  // 天气状态（0–1）
  uWetness:    { value: 0 },  // 雨天湿润度（高光 + 暗化）
  uSnowCover:  { value: 0 },  // 雪覆盖度（白化 + AO 减弱）
  uFrostLevel: { value: 0 },  // 霜冻程度（边缘白色晶体）
  
  // 时间状态
  uTimeOfDay:  { value: 0.5 }, // 0–1（早/午/昏）
  uAmbient:    { value: 0.6 }, // 环境光强度
  
  // 光照（动态）
  uSunDir:     { value: Vector3 },
  uSunColor:   { value: Color },
  uSunIntensity: { value: 1.0 }
}
```

### 材质变体生成器

**函数**：`createWeatherMaterial(baseType, options)`

```javascript
// 示例：草地
const grassMat = createWeatherMaterial('grass', {
  baseColor: 0x3a8c24,
  roughness: 0.9,
  wetSpecular: 0.4,    // 雨天高光强度
  snowAccumulation: 0.7 // 雪堆积系数（竖直表面少）
});

// 示例：羊毛
const woolMat = createWeatherMaterial('fabric', {
  baseColor: 0xf5f0e8,
  roughness: 0.85,
  wetDarkening: 0.3,   // 湿润暗化 30%
  snowOnTop: true      // 只在上表面积雪
});

// 示例：木头
const woodMat = createWeatherMaterial('wood', {
  baseColor: 0x8b6f47,
  roughness: 0.7,
  wetDarkening: 0.4,   // 木头湿透更暗
  snowAccumulation: 0.5
});
```

### 天气管理器接口

**`weather.js` 新增方法**：

```javascript
weather.updateMaterials(dt) {
  // 插值到目标状态（0.5–2 s 过渡）
  const target = {
    clear: { wetness: 0, snow: 0, frost: 0 },
    rain:  { wetness: 0.8, snow: 0, frost: 0 },
    snow:  { wetness: 0.2, snow: 0.7, frost: 0.3 },
    fog:   { wetness: 0.4, snow: 0, frost: 0.1 }
  }[currentWeather];
  
  // 更新所有注册材质
  for (const mat of registeredMaterials) {
    mat.uniforms.uWetness.value = lerp(mat.uniforms.uWetness.value, target.wetness, 0.3 * dt);
    mat.uniforms.uSnowCover.value = lerp(mat.uniforms.uSnowCover.value, target.snow, 0.15 * dt);
    mat.uniforms.uFrostLevel.value = lerp(mat.uniforms.uFrostLevel.value, target.frost, 0.2 * dt);
  }
}
```

### Shader 片段（`render/weather-material-chunk.glsl`）

**雨天湿润**：
```glsl
// 高光（水膜）
vec3 R = reflect(-vViewDir, vNormal);
float spec = pow(max(dot(R, uSunDir), 0.0), 16.0 + roughness * 32.0);
color += uSunColor * spec * uWetness * wetSpecular;

// 暗化（水吸收）
color *= 1.0 - uWetness * wetDarkening * (0.8 + 0.2 * roughness);
```

**雪覆盖**：
```glsl
// 朝上表面积雪（世界空间法线）
float upness = max(vWorldNormal.y, 0.0);
float snowMask = pow(upness, 2.0) * uSnowCover * snowAccumulation;

// 边缘霜冻（Fresnel）
float frost = pow(1.0 - abs(dot(vNormal, vViewDir)), 3.0) * uFrostLevel * 0.5;

vec3 snowColor = vec3(0.95, 0.96, 0.98);
color = mix(color, snowColor, snowMask + frost);

// 雪覆盖减少粗糙度
roughness = mix(roughness, 0.3, snowMask);
```

### 新建材质规范

**所有新材质必须**：
1. 继承 `createWeatherMaterial()`
2. 实现 `wetSpecular` / `wetDarkening` / `snowAccumulation` 参数
3. 在 `weather.js` 注册：`weather.registerMaterial(material)`
4. Shader 包含 `#include <weather_material_pars>`

### 材质分类参数建议

| 类型 | wetDarkening | wetSpecular | snowAccumulation |
|------|--------------|-------------|------------------|
| 草地 | 0.25 | 0.4 | 0.7 |
| 布料（羊毛） | 0.3 | 0.15 | 0.6（上表面） |
| 木头 | 0.4 | 0.2 | 0.5 |
| 石头 | 0.35 | 0.5 | 0.3 |
| 金属 | 0.1 | 0.8 | 0.2 |
| 土地 | 0.5 | 0.3 | 0.8 |

### 目录新增

```
src/render/
├─ base-material.js           统一母材质工厂
├─ weather-material-chunk.glsl 天气响应 shader 片段
└─ material-presets.js        各类型材质预设参数
```
