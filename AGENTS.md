# 项目 Skills

按当前任务读取对应的 skill。

- 编写代码、实现功能、修复缺陷、重构或选择依赖时，读取 [ponytail](.codemaker/skills/coding/ponytail/SKILL.md)。
- 审查代码 diff、模块或过度设计时，读取 [lean-review](.codemaker/skills/tool/lean-review/SKILL.md)。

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
| 1 | URL 参数 + 确定性 RNG + 事件总线 + 简单地形 | 待开始 |
| 2 | 犬实体（WASD）+ 弹簧相机 | 待开始 |
| 3 | 羊群 AI（5 状态机 + 小群机制） | 待开始 |
| 4 | 定格动画风格（toon 光照 + 轮廓线） | 待开始 |
| 5 | 天气系统（晴/雨/雪/雾） | 待开始 |
| 6 | 关卡编辑器（独立 HTML） | 待开始 |

## 羊群 AI 要点（Phase 3 参考）

- 单羊 5 状态：`roam ↔ graze → yield → flee → penned`
- 犬压触发：犬距 ≤ 8 m；吠叫触发：≤ 11 m
- 小群：12 只分 6 簇（3+3+2+2+1+1），单组上限 3 只
- 局部跟走传播延迟 0.22–0.44 s；对顶社交冷却 17–25 s
- 每帧更新顺序：犬/吠叫 → 犬压/惊逃 → 跟走 → 小群/对顶 → 移动 → 过门
