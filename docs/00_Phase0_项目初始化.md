# Phase 0：项目初始化

**时间**：0.5 天  
**目标**：创建 Vite 项目 + 验证 Three.js 渲染

---

## 步骤 1：创建项目（5 分钟）

```bash
npm create vite@latest sheepdog-3d -- --template vanilla
cd sheepdog-3d
npm install
npm install three@0.180.0
```

---

## 步骤 2：创建目录结构（2 分钟）

```bash
mkdir -p src/app src/core src/render src/world src/entities src/camera src/weather src/ui src/game src/debug src/test
```

---

## 步骤 3：拷贝 Saltline 文件（10 分钟）

从 `E:/fps3ademo-saltline-main/src/` 拷贝以下文件：

```bash
# 核心基建（完全复用）
cp E:/fps3ademo-saltline-main/src/app/diagnostics.js src/app/
cp E:/fps3ademo-saltline-main/src/core/random.js src/core/
cp E:/fps3ademo-saltline-main/src/core/events.js src/core/
cp E:/fps3ademo-saltline-main/src/core/math.js src/core/
```

**如果 Saltline 文件不可用**，参考 [Saltline文件备份.md](./Saltline文件备份.md) 中的简化实现。

---

## 步骤 4：创建启动文件（15 分钟）

### index.html

替换 Vite 生成的默认文件：

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>牧羊犬模拟器 3D</title>
	<style>
		body { margin: 0; overflow: hidden; font-family: monospace; }
		canvas { display: block; }
	</style>
</head>
<body>
	<script type="module" src="/src/game.js"></script>
</body>
</html>
```

### src/game.js

```js
import * as THREE from 'three';
import { createDiagnostics } from './app/diagnostics.js';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer({ antialias: true });

renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

camera.position.set(0, 5, 10);
scene.background = new THREE.Color(0x87CEEB);

// 添加测试立方体
const geometry = new THREE.BoxGeometry(1, 1, 1);
const material = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
const cube = new THREE.Mesh(geometry, material);
scene.add(cube);

// 诊断接口
const context = { THREE, scene, camera, renderer };
createDiagnostics(context);

function animate() {
	requestAnimationFrame(animate);
	cube.rotation.y += 0.01;
	renderer.render(scene, camera);
}

animate();
console.log('✅ Game ready, try window.__G');
```

### src/app/diagnostics.js

**如果 Saltline 可用**（直接拷贝）：
```bash
cp E:/fps3ademo-saltline-main/src/app/diagnostics.js src/app/
```

**如果不可用**，手写适配器：

```js
// Saltline 实际导出 showFatalError，我们需要 createDiagnostics
// 这里提供适配器
export function createDiagnostics(context) {
	window.__G = context;
	window.__stats = {};
	window.__errors = [];
	
	console.log('Diagnostics ready');
	return context;
}

// 可选：如果需要 Saltline 的错误处理
export function showFatalError(message) {
	console.error('Fatal:', message);
	document.body.innerHTML = `<div style="color:red;padding:20px">${message}</div>`;
}
```

---

## 步骤 5：验证（5 分钟）

```bash
npm run dev
```

访问 http://localhost:5173

**预期输出**：
- ✅ 页面显示蓝天 + 绿色旋转立方体
- ✅ Console 输出 `✅ Game ready, try window.__G`
- ✅ 在 console 输入 `window.__G` 看到：
  ```js
  {THREE: Module, scene: Scene, camera: PerspectiveCamera, renderer: WebGLRenderer}
  ```

---

## 验收标准

- [x] `npm run dev` 无报错
- [x] 页面显示 Three.js 渲染画面
- [x] `window.__G` 可访问
- [x] `window.__G.scene` 包含立方体

---

## 故障排查

**问题 1**：找不到 Saltline 文件

→ 使用 [Saltline文件备份.md](./Saltline文件备份.md) 中的简化实现

**问题 2**：Three.js 版本不兼容

→ 确认 package.json 中 `"three": "0.180.0"`，重新 `npm install`

**问题 3**：页面空白

→ F12 查看 console 错误，检查 src/game.js 路径是否正确

---

## 下一步

完成 Phase 0 后，进入 **Phase 1**：[01_Phase1_测试基建.md](./01_Phase1_测试基建.md)
