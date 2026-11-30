# Phase 7：测试脚本

**时间**：1 天  
**目标**：确定性验证 + 截图回归

---

## 任务 7.1：确定性测试（2 小时）

### 新建 src/test/deterministic.js

```js
export async function verifyDeterminism(seed, runs = 3) {
	const snapshots = [];
	
	for (let i = 0; i < runs; i++) {
		console.log(`Run ${i + 1}/${runs}...`);
		
		// 每轮独立启动游戏
		const context = await bootGameWithSeed(seed);
		
		// 推进固定步数（60帧 = 1秒）
		for (let frame = 0; frame < 60; frame++) {
			context.dog.update(0.016);
			context.sheep.update(0.016);
			context.terrain.update && context.terrain.update(0.016);
		}
		
		// 记录状态
		const snapshot = {
			terrain: Array.from(context.terrain.mesh.geometry.attributes.position.array.slice(0, 30)),
			sheep: context.sheep.list.map(s => ({
				pos: [s.position.x.toFixed(3), s.position.z.toFixed(3)],
				color: s.variant.woolColor.getHexString()
			}))
		};
		
		snapshots.push(JSON.stringify(snapshot));
		context.destroy();
	}
	
	// 验证所有运行结果相同
	const baseline = snapshots[0];
	const allMatch = snapshots.every(s => s === baseline);
	
	console.log(allMatch ? '✅ Determinism verified' : '❌ Determinism violated');
	
	if (!allMatch) {
		snapshots.forEach((s, i) => console.log(`Run ${i}:`, s.substring(0, 100)));
	}
	
	// 反向验证：不同 seed 应产生不同结果
	const ctx2 = await bootGameWithSeed(seed + 1);
	for (let frame = 0; frame < 60; frame++) {
		ctx2.dog.update(0.016);
		ctx2.sheep.update(0.016);
	}
	
	const differentColor = ctx2.sheep.list[0].variant.woolColor.getHexString();
	const baselineColor = JSON.parse(snapshots[0]).sheep[0].color;
	const isDifferent = differentColor !== baselineColor;
	
	console.log(isDifferent ? '✅ Different seed produces different result' : '❌ Seeds not working');
	
	ctx2.destroy();
	
	return allMatch && isDifferent;
}

// 辅助函数：从指定 seed 独立启动游戏
async function bootGameWithSeed(seed) {
	// 创建最小 context
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
	const renderer = new THREE.WebGLRenderer();
	
	const rng = createRNG(seed);
	const events = createEventBus();
	
	const context = { THREE, scene, camera, renderer, rng, events, params: { seed } };
	
	// 初始化核心模块
	context.terrain = createTerrain(context);
	context.input = createInput(context);
	context.dog = createDog(context);
	context.sheep = createSheepManager(context);
	initSheepBarkListener(context);
	
	context.destroy = () => {
		context.sheep.list.forEach(s => scene.remove(s.model));
		scene.remove(context.terrain.mesh);
		scene.remove(context.dog.group);
	};
	
	return context;
}
```

### 浏览器手动测试

在游戏运行时，console 输入：

```js
// 导入测试函数
import { verifyDeterminism } from './test/deterministic.js';

// 运行测试
verifyDeterminism(4207, 3);
```

或通过 URL 参数触发：

### 修改 src/game.js

```js
// 在初始化完成后
if (params.test) {
	import('./test/deterministic.js').then(m => {
		m.verifyDeterminism(params.seed, 3);
	});
}
```

### 验证

- ✅ 多次刷新 `?seed=4207`，羊位置/颜色完全相同

---

## 任务 7.2：性能基准测试（2 小时）

### 新建 src/test/benchmark.js

```js
export function runBenchmark(context, duration = 10) {
	console.log('🏁 Starting benchmark...');
	
	const stats = {
		frames: 0,
		totalTime: 0,
		minFps: Infinity,
		maxFps: 0,
		avgFps: 0
	};
	
	let lastTime = performance.now();
	let startTime = lastTime;
	
	function measure() {
		const now = performance.now();
		const dt = (now - lastTime) / 1000;
		lastTime = now;
		
		const fps = 1 / dt;
		stats.frames++;
		stats.totalTime = (now - startTime) / 1000;
		stats.minFps = Math.min(stats.minFps, fps);
		stats.maxFps = Math.max(stats.maxFps, fps);
		
		if (stats.totalTime < duration) {
			requestAnimationFrame(measure);
		} else {
			stats.avgFps = stats.frames / stats.totalTime;
			
			console.log('📊 Benchmark Results:');
			console.log(`  Frames: ${stats.frames}`);
			console.log(`  Avg FPS: ${stats.avgFps.toFixed(1)}`);
			console.log(`  Min FPS: ${stats.minFps.toFixed(1)}`);
			console.log(`  Max FPS: ${stats.maxFps.toFixed(1)}`);
			console.log(`  Draw Calls: ${context.renderer.info.render.calls}`);
			console.log(`  Triangles: ${(context.renderer.info.render.triangles / 1000).toFixed(1)}k`);
		}
	}
	
	requestAnimationFrame(measure);
}
```

### 浏览器测试

Console 输入：

```js
import { runBenchmark } from './test/benchmark.js';
runBenchmark(__G, 10);
```

或添加 URL 参数支持：

### 修改 src/game.js

```js
// 在初始化完成后
if (params.benchmark) {
	import('./test/benchmark.js').then(m => {
		m.runBenchmark(context, 10);
	});
}
```

### 验证

访问 `?benchmark=1`，10 秒后 console 输出：

```
📊 Benchmark Results:
  Frames: 600
  Avg FPS: 60.0
  Min FPS: 58.2
  Max FPS: 61.3
  Draw Calls: 15
  Triangles: 18.5k
```

---

## 任务 7.3：自动化测试文档（2 小时）

### 新建 tests/README.md

````markdown
# 测试指南

## 确定性测试

验证相同 seed 产生相同结果：

```bash
# 1. 访问固定 seed
http://localhost:5173?seed=4207

# 2. 记录初始状态
console: __G.sheep.list.map(s => s.position.toArray())

# 3. 刷新页面
F5

# 4. 再次记录状态
console: __G.sheep.list.map(s => s.position.toArray())

# 5. 对比
应完全相同
```

## 性能基准测试

```bash
?benchmark=1

# 预期：
# - Avg FPS: 55-60
# - Draw Calls: < 20
# - Triangles: < 25k
```

## 功能回归测试

| 功能 | URL | 预期结果 |
|------|-----|---------|
| 基础渲染 | `?seed=4207` | 12只羊固定位置 |
| 犬压判定 | 靠近羊 | 羊后退 |
| 吠叫 | 按E | 11m内羊惊逃 |
| 天气-雨 | `?weather=rain` | 灰天+雨滴 |
| 天气-雪 | `?weather=snow` | 浅灰+雪花 |
| 编辑器 | editor.html | 可放置障碍/羊 |
| 加载关卡 | `?level=test` | 加载自定义关卡 |

## 已知问题

- [ ] 羊可能走出地形边界（需添加边界检测）
- [ ] 大量羊时 FPS 下降（需优化实例化）
- [ ] 编辑器相机控制缺失（后续添加 OrbitControls）
````

---

## 验收标准

- [x] 确定性测试通过（同 seed 同结果）
- [x] 性能基准测试输出数据
- [x] 测试文档完整

---

## 下一步

完成 Phase 7 后，进入 **Phase 8**：[08_Phase8_Polish.md](./08_Phase8_Polish.md)
