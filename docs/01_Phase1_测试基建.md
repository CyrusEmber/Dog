# Phase 1：测试基建 + 地形

**时间**：2 天  
**目标**：URL 参数系统 + 确定性 RNG + 简单地形

---

## 任务 1.1：URL 参数解析（30 分钟）

### 新建 src/core/config.js

```js
export function parseParams() {
	const url = new URLSearchParams(location.search);
	
	return {
		seed: parseInt(url.get('seed')) || Date.now(),
		debug: url.has('debug'),
		weather: url.get('weather') || 'clear',
		level: url.get('level') || 'default',
		fov: parseFloat(url.get('fov')) || 75,
		dt: url.has('dt') ? parseFloat(url.get('dt')) : undefined
	};
}
```

### 修改 src/game.js

在文件开头添加：
```js
import { parseParams } from './core/config.js';

const params = parseParams();
console.log('Params:', params);

// 应用 FOV
const camera = new THREE.PerspectiveCamera(params.fov, window.innerWidth / window.innerHeight, 0.1, 1000);
```

### 验证

访问：
```
http://localhost:5173?seed=4207&debug=1&fov=60
```

Console 输出：
```
Params: {seed: 4207, debug: true, weather: "clear", level: "default", fov: 60, dt: undefined}
```

---

## 任务 1.2：确定性 RNG（30 分钟）

### 拷贝 src/core/random.js

**Saltline 实际接口**：`createRandom(seed)` 返回 `rng()`，我们需要适配。

**方案A：使用 Saltline 原接口**（如果可用）：
```js
// 从 Saltline 拷贝 random.js，然后创建适配器
import { createRandom } from './random-saltline.js';

export function createRNG(seed) {
	const rng = createRandom(seed);
	let callCount = 0;
	
	return {
		next() {
			callCount++;
			return rng();
		},
		
		// 独立派生：用 seed + offset 创建新 RNG
		fork(offset) {
			return createRNG(seed + offset);
		},
		
		range(min, max) {
			return min + this.next() * (max - min);
		}
	};
}
```

**方案B：手写 sfc32 算法**（推荐，完全独立）：
```js
export function createRNG(seed) {
	let a = seed >>> 0;
	let b = seed >>> 0;
	let c = seed >>> 0;
	let d = seed >>> 0;
	
	return {
		next() {
			a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
			let t = (a + b) | 0;
			a = b ^ b >>> 9;
			b = c + (c << 3) | 0;
			c = (c << 21 | c >>> 11);
			d = d + 1 | 0;
			t = t + d | 0;
			c = c + t | 0;
			return (t >>> 0) / 4294967296;
		},
		
		// 独立派生：每个 offset 创建独立随机流
		fork(offset) {
			return createRNG(seed + offset);
		},
		
		range(min, max) {
			return min + this.next() * (max - min);
		}
	};
}
```

### 修改 src/game.js

```js
import { createRNG } from './core/random.js';

const rng = createRNG(params.seed);
context.rng = rng;

// 测试：用随机数调整立方体颜色
const color = new THREE.Color(rng.next(), rng.next(), rng.next());
material.color = color;
```

### 验证

```
?seed=4207  → 立方体固定颜色（每次刷新相同）
?seed=9999  → 立方体不同颜色
```

---

## 任务 1.3：事件总线（30 分钟）

### 拷贝 src/core/events.js

```js
export function createEventBus() {
	const listeners = new Map();
	
	return {
		on(event, handler) {
			if (!listeners.has(event)) listeners.set(event, []);
			listeners.get(event).push(handler);
		},
		
		emit(event, data) {
			const handlers = listeners.get(event) || [];
			handlers.forEach(h => {
				try {
					h(data);
				} catch (err) {
					console.error(`Event ${event} handler error:`, err);
				}
			});
		},
		
		off(event, handler) {
			const handlers = listeners.get(event) || [];
			const index = handlers.indexOf(handler);
			if (index > -1) handlers.splice(index, 1);
		}
	};
}
```

### 修改 src/game.js

```js
import { createEventBus } from './core/events.js';

const events = createEventBus();
context.events = events;

// 测试
events.on('test', data => console.log('Event received:', data));
events.emit('test', { message: 'hello' });
```

### 验证

Console 输出：`Event received: {message: "hello"}`

---

## 任务 1.4：简单地形（2 小时）

### 新建 src/world/terrain.js

```js
import * as THREE from 'three';

export function createTerrain(context) {
	const { rng } = context;
	
	// 96×62m 地面
	const geometry = new THREE.PlaneGeometry(96, 62, 32, 32);
	geometry.rotateX(-Math.PI / 2);
	
	// Perlin 噪声（简化版，先用随机）
	const positions = geometry.attributes.position;
	for (let i = 0; i < positions.count; i++) {
		const height = rng.range(-0.5, 0.5);
		positions.setY(i, height);
	}
	positions.needsUpdate = true;
	geometry.computeVertexNormals();
	
	const material = new THREE.MeshStandardMaterial({ 
		color: 0x7ec850,
		roughness: 0.8
	});
	
	const mesh = new THREE.Mesh(geometry, material);
	context.scene.add(mesh);
	
	// 添加平行光
	const light = new THREE.DirectionalLight(0xffffff, 1);
	light.position.set(10, 20, 10);
	context.scene.add(light);
	context.scene.add(new THREE.AmbientLight(0xffffff, 0.3));
	
	return {
		mesh,
		rebuild(heightData) {
			// TODO: Phase 6 实现
		}
	};
}
```

### 修改 src/game.js

删除测试立方体相关代码，替换为：

```js
import { createTerrain } from './world/terrain.js';

// 删除：const cube = ...
// 添加：
context.terrain = createTerrain(context);
camera.position.set(0, 10, 30);
camera.lookAt(0, 0, 0);

// 删除 animate 中的 cube.rotation.y += 0.01;
```

### 验证

- ✅ 页面显示绿色起伏地面
- ✅ `?seed=4207` 固定地形形状
- ✅ 有光照效果（高光/阴影）

---

## 任务 1.5：性能监控（1 小时）

### 新建 src/app/performance.js

```js
export function createPerfMonitor(context) {
	if (!context.params.debug) return { update: () => {} };
	
	const panel = document.createElement('div');
	panel.style.cssText = `
		position: fixed; top: 10px; left: 10px;
		background: rgba(0,0,0,0.8); color: #0f0;
		font: 12px monospace; padding: 8px;
		pointer-events: none;
	`;
	document.body.appendChild(panel);
	
	const stats = { fps: 0, drawCalls: 0, triangles: 0 };
	let lastTime = performance.now();
	
	return {
		update() {
			const now = performance.now();
			stats.fps = Math.round(1000 / (now - lastTime));
			lastTime = now;
			
			stats.drawCalls = context.renderer.info.render.calls;
			stats.triangles = Math.round(context.renderer.info.render.triangles / 1000);
			
			panel.innerHTML = `
FPS: ${stats.fps}
Draw: ${stats.drawCalls}
Tris: ${stats.triangles}k
			`;
		},
		stats
	};
}
```

### 修改 src/game.js

```js
import { createPerfMonitor } from './app/performance.js';

context.params = params;  // 传递params
const perfMonitor = createPerfMonitor(context);

function animate() {
	requestAnimationFrame(animate);
	perfMonitor.update();
	renderer.render(scene, camera);
}
```

### 验证

访问 `?debug=1`：

左上角显示：
```
FPS: 60
Draw: 2
Tris: 2k
```

---

## 验收标准

- [x] `?seed=4207` 固定随机生效
- [x] `?debug=1` 显示 FPS 面板
- [x] `window.__G.rng.next()` console 可调用
- [x] 地形有起伏，每次刷新形状相同（固定 seed）
- [x] 事件系统正常触发

---

## 下一步

完成 Phase 1 后，进入 **Phase 2**：[02_Phase2_犬与相机.md](./02_Phase2_犬与相机.md)
