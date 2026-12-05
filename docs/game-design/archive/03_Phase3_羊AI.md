# Phase 3：羊 AI

> 早期实施记录。现行规则见 [羊群 AI 与赶羊交互](../sheep-flock-ai.md)，仿真实现见 [羊群行为模拟方案](../羊群行为模拟方案.md)。

**时间**：3 天  
**目标**：12 只羊实例 + 状态机 + 犬压判定

---

## 任务 3.1：羊模型（1 小时）

### 新建 src/entities/sheep-model.js

```js
import * as THREE from 'three';
import { BufferGeometryUtils } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function createSheepGeometry() {
	// 创建各部分几何
	const bodyGeo = new THREE.SphereGeometry(0.4, 16, 16);
	bodyGeo.scale(1, 0.8, 1.2);
	bodyGeo.translate(0, 0.4, 0);
	
	const headGeo = new THREE.SphereGeometry(0.2, 12, 12);
	headGeo.translate(0, 0.5, 0.5);
	
	const legGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.4);
	const legPositions = [
		[-0.2, 0, 0.3],
		[0.2, 0, 0.3],
		[-0.2, 0, -0.3],
		[0.2, 0, -0.3]
	];
	
	const geometries = [bodyGeo, headGeo];
	
	legPositions.forEach(pos => {
		const leg = legGeo.clone();
		leg.translate(...pos);
		geometries.push(leg);
	});
	
	// 合并为单个几何（性能优化：12只羊只需12次绘制）
	const mergedGeo = BufferGeometryUtils.mergeGeometries(geometries);
	
	return mergedGeo;
}

export function generateVariant(rng) {
	return {
		scale: rng.range(0.92, 1.08),
		woolColor: new THREE.Color().setHSL(0.1, 0.2, rng.range(0.8, 0.95)),
		earAngle: rng.range(15, 25)
	};
}
```

---

## 任务 3.2：羊实例池（2 小时）

### 新建 src/entities/sheep.js

```js
import * as THREE from 'three';
import { createSheepGeometry, generateVariant } from './sheep-model.js';
import { createStopMotionMaterial } from '../render/stopmotion-material.js';

export function createSheepManager(context) {
	const { scene, rng } = context;
	
	const sheepList = [];
	
	function spawn(pos, personality = 'normal') {
		const geometry = createSheepGeometry();
		const variant = generateVariant(rng.fork(100 + sheepList.length));
		const material = createStopMotionMaterial(variant.woolColor);
		
		const model = new THREE.Mesh(geometry, material);
		model.scale.setScalar(variant.scale);
		model.position.set(pos[0], 0, pos[1]);
		
		scene.add(model);
		
		const sheep = {
			id: sheepList.length,
			model,
			position: model.position,
			state: 'graze',
			personality,
			velocity: new THREE.Vector3(),
			variant,
			fleeTimer: 0
		};
		
		sheepList.push(sheep);
		return sheep;
	}
	
	// 测试：生成 12 只羊
	const positions = [
		[10, 10], [12, 10], [14, 10],
		[10, 15], [12, 15], [14, 15],
		[20, 10], [22, 10],
		[20, 15], [22, 15],
		[30, 10], [30, 15]
	];
	
	positions.forEach(pos => spawn(pos));
	
	return {
		list: sheepList,
		spawn,
		
		update(dt) {
			// TODO: 下一步实现
		}
	};
}
```

### 修改 src/game.js

```js
import { createSheepManager } from './entities/sheep.js';

const sheep = createSheepManager(context);
context.sheep = sheep;

function animate() {
	// ...
	sheep.update(dt);
	// ...
}
```

### 验证

- ✅ 场景中显示 12 只羊
- ✅ 羊外观略有差异（颜色/大小）

---

## 任务 3.3：犬压判定（2 小时）

### 新建 src/entities/sheep-ai.js

```js
import * as THREE from 'three';

const YIELD_DIST = 8;   // 避让距离
const FLEE_DIST = 11;   // 惊逃距离（吠叫范围）

export function updateSheepAI(sheep, context, dt) {
	const { dog } = context;
	const distToDog = sheep.position.distanceTo(dog.position);
	
	// 状态转换
	if (sheep.state === 'graze' || sheep.state === 'roam') {
		if (distToDog <= YIELD_DIST) {
			sheep.state = 'yield';
		}
	}
	
	if (sheep.state === 'yield') {
		if (distToDog > YIELD_DIST + 2) {
			sheep.state = 'graze';
		}
	}
	
	if (sheep.state === 'flee') {
		sheep.fleeTimer -= dt;
		if (sheep.fleeTimer <= 0) {
			sheep.state = 'roam';
		}
	}
	
	// 行为
	switch (sheep.state) {
		case 'yield':
			// 远离犬
			const away = new THREE.Vector3()
				.subVectors(sheep.position, dog.position)
				.normalize()
				.multiplyScalar(2);  // 2 m/s
			
			sheep.velocity.copy(away);
			break;
			
		case 'flee':
			// 快速远离
			const flee = new THREE.Vector3()
				.subVectors(sheep.position, dog.position)
				.normalize()
				.multiplyScalar(6);  // 6 m/s
			
			sheep.velocity.copy(flee);
			break;
			
		case 'graze':
		case 'roam':
		default:
			sheep.velocity.multiplyScalar(0.95);  // 减速
			break;
	}
	
	// 应用速度
	sheep.position.x += sheep.velocity.x * dt;
	sheep.position.z += sheep.velocity.z * dt;
	
	// 朝向移动方向
	if (sheep.velocity.length() > 0.1) {
		const angle = Math.atan2(sheep.velocity.x, sheep.velocity.z);
		sheep.model.rotation.y = angle;
	}
}
```

### 修改 src/entities/sheep.js

```js
import { updateSheepAI } from './sheep-ai.js';

// 在 update() 中
update(dt) {
	sheepList.forEach(sheep => {
		updateSheepAI(sheep, context, dt);
	});
}
```

### 验证

- ✅ 犬靠近羊时，羊后退（yield）
- ✅ 犬离开后，羊停止移动

---

## 任务 3.4：吠叫功能（1 小时）

### 修改 src/entities/dog.js

在 `createDog` 函数中添加：

```js
let barkCooldown = 0;

return {
	// ... 原有属性
	
	update(dt) {
		// ... 原有移动逻辑
		
		// 吠叫
		barkCooldown -= dt;
		if (input.state.bark && barkCooldown <= 0) {
			barkCooldown = 2;  // 2s CD
			context.events.emit('dog:bark', { pos: group.position.clone() });
			console.log('🐕 Bark!');
		}
	}
};
```

### 修改 src/entities/sheep-ai.js

在文件顶部添加监听函数：

```js
export function initSheepBarkListener(context) {
	context.events.on('dog:bark', data => {
		context.sheep.list.forEach(sheep => {
			const dist = sheep.position.distanceTo(data.pos);
			if (dist <= FLEE_DIST) {
				sheep.state = 'flee';
				sheep.fleeTimer = 1.5;  // 惊逃 1.5s
			}
		});
	});
}
```

### 修改 src/game.js

```js
import { initSheepBarkListener } from './entities/sheep-ai.js';

// 在创建 sheep 后
initSheepBarkListener(context);
```

### 验证

- ✅ 按 E 键吠叫，console 输出 `🐕 Bark!`
- ✅ 11m 内羊快速逃跑
- ✅ 2s CD 生效（快速按 E 只触发一次）

---

## 验收标准

- [x] 12 只羊外观各异（颜色/大小）
- [x] 犬靠近时羊后退
- [x] 按 E 吠叫，11m 内羊惊逃
- [x] 2s CD 正常
- [x] 羊朝向移动方向
- [x] **性能**：Draw Calls ≤ 15（12只羊合并几何）
- [x] **局部跟走验收**（如实现）：
  - 羊 A 距犬 ≤8m，进入 yield
  - 羊 B 距 A ≤5.5m，同组
  - 观察 B 是否延迟 0.3s 跟走
  - （如未实现跟走机制，可跳过此项）

---

## 下一步

完成 Phase 3 后进入 [Phase 4 定格 Shader](../../04_Phase4_定格Shader.md)。
