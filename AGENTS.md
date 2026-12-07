# 牧羊犬模拟器 3D

游戏与关卡编辑器位于 `sheepdog-3d/`，使用 Vite 6 和 Three.js r180。

## 工作流程

- 编写或修改代码前，读取 [ponytail](.codemaker/skills/coding/ponytail/SKILL.md) 和相关设计。询问用户是否要先看实现方案和验收方式。用户想先看时，等确认后再改代码。
- 提交前询问用户是否需要 [lean-review](.codemaker/skills/tool/lean-review/SKILL.md)。用户选择审查时，由子代理审查，修复发现的问题后复审。两项选择均沿用用户已明确的决定。
- 完成相关验证后按需提交到 `master`。与远端分叉时先合并、解决冲突，再推送。落后的开发分支重置到 `master`。

## 运行与验证

- Windows 下双击根目录的 [play.bat](play.bat) 打开游戏，或双击 [editor.bat](editor.bat) 打开关卡编辑器。两者都会启动本地服务并打开浏览器，缺少依赖时自动安装。
- 在 `sheepdog-3d/` 运行 `npm ci` 安装依赖、`npm run dev` 启动开发服务。游戏入口为 `/`，关卡编辑器为 `/editor.html`。
- 用 `npm test` 运行自动化测试，用 `npm run build` 验证构建。
- `?debug=1` 显示性能指标，`?test=1` 在浏览器控制台运行确定性检查，`?seed=123` 固定随机种子。用 `?weather=rain`、`?weather=snow` 或 `?weather=fog` 调试天气。
- 在控制台用 `window.__G` 查看共享上下文，用 `window.__stats()` 查看渲染与游戏状态。

## 代码与设计入口

以下代码路径相对于 `sheepdog-3d/`。

- 游戏从 `src/main.js` 载入 `src/game.js`。编辑器从 `editor-ui.js` 调用 `src/editor.js`。参见 [核心玩法](docs/game-design/牧羊犬模拟器_设计总结.md)、[3D 实施计划](docs/牧羊犬3D化实施计划_v2.md) 和 [关卡编辑器设计](docs/06_Phase6_关卡编辑器.md)。
- 玩法设计集中在 [游戏设计与玩法](docs/game-design/README.md)。修改羊群行为时，参照 [羊群 AI 与赶羊交互](docs/game-design/sheep-flock-ai.md) 和 `src/entities/sheep-ai.js` 的当前实现。
- 犬模型与导出流程见 [模型规范](modeling/MODEL_SPEC.md)。
- 新材质用 `src/render/base-material.js` 中的 `createWeatherMaterial()` 创建，通过 `weather.registerMaterial()` 注册，沿用共享的天气和时段参数。详见 [渲染与材质方案](docs/精致化升级方案.md)。
