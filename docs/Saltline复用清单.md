# Saltline 文件复用清单

---

## 完全复用（✅）

直接拷贝，无需修改：

| 文件路径 | 说明 |
|---------|------|
| `src/app/diagnostics.js` | window.__G 全局诊断接口 |
| `src/core/random.js` | sfc32 确定性 RNG 算法 |
| `src/core/events.js` | 事件总线（Map 实现） |
| `src/core/math.js` | 向量/矩阵工具函数 |

**备用方案**：如果 Saltline 文件不可用，参考 Phase 文档中的简化实现。

---

## 轻度改造（🟡）

拷贝后修改参数/配置，逻辑不变：

| Saltline 文件 | 牧羊犬路径 | 改动说明 |
|--------------|-----------|---------|
| `src/render/renderer.js` | 相同 | 删除武器相机 layer（只保留主相机） |
| `src/render/sky.js` | `src/weather/sky.js` | 改为天气系统驱动（不再单独） |
| `src/effects/pools.js` | `src/weather/particles.js` | 粒子池改为通用工厂（支持雨/雪） |

---

## 中度改造（🟠）

保留核心逻辑，改接口/数据结构：

| Saltline 文件 | 牧羊犬路径 | 改动说明 |
|--------------|-----------|---------|
| `src/world/physics.js` | 相同 | 保留 AABB 碰撞，删除 A* 导航（羊不需要寻路） |

---

## 重写（🔴）

全新编写，只参考设计思路：

| 模块 | 文件路径 | 说明 |
|------|---------|------|
| 犬 | `src/entities/dog.js` | 第三人称控制，FPS 移动逻辑不适用 |
| 羊 | `src/entities/sheep.js` | 全新 AI 状态机 |
| 相机 | `src/camera/camera.js` | 弹簧阻尼第三人称（Saltline 无此模块） |
| 天气 | `src/weather/weather.js` | 管理器模式，整合天空/粒子 |

---

## 不需要（❌）

FPS 特有模块，直接跳过：

- `src/weapons/`（全部）
- `src/enemies/`（全部）
- `src/combat/`（全部）
- `src/player/`（改为 dog.js）
