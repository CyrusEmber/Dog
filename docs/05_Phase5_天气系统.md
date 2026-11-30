# Phase 5：天气系统

**时间**：2 天  
**目标**：雨天/雪天粒子 + 天空色变化

---

## 任务 5.1：天气管理器（1 小时）

### 新建 src/weather/weather.js

```js
import * as THREE from 'three';

export function createWeatherSystem(context) {
	const { scene } = context;
	
	let currentWeather = 'clear';
	let particles = null;
	
	function setWeather(type) {
		currentWeather = type;
		
		// 移除旧粒子
		if (particles) {
			scene.remove(particles);
			particles = null;
		}
		
		// 应用天空色
		switch (type) {
			case 'clear':
				scene.background = new THREE.Color(0x87CEEB);
				break;
			case 'rain':
				scene.background = new THREE.Color(0x607080);
				// TODO: 下一步创建雨粒子
				break;
			case 'snow':
				scene.background = new THREE.Color(0xc0d0e0);
				// TODO: 下一步创建雪粒子
				break;
		}
	}
	
	// 应用 URL 参数
	setWeather(context.params.weather);
	
	return {
		setWeather,
		particles,
		
		update(dt) {
			// TODO: 更新粒子
		}
	};
}
```

### 修改 src/game.js

```js
import { createWeatherSystem } from './weather/weather.js';

const weather = createWeatherSystem(context);
context.weather = weather;

function animate() {
	// ...
	weather.update(dt);
	// ...
}
```

### 验证

```
?weather=rain  → 天空变灰
?weather=snow  → 天空变浅灰
```

---

## 任务 5.2：雨粒子（3 小时）

### 新建 src/weather/rain.js

```js
import * as THREE from 'three';

export function createRainParticles(context, count = 2000) {
	const geometry = new THREE.BufferGeometry();
	
	const positions = new Float32Array(count * 3);
	const velocities = new Float32Array(count * 3);
	
	// 初始化位置（玩家周围 30m 圆柱）
	for (let i = 0; i < count; i++) {
		const angle = Math.random() * Math.PI * 2;
		const radius = Math.random() * 30;
		
		positions[i * 3] = Math.cos(angle) * radius;
		positions[i * 3 + 1] = Math.random() * 30;
		positions[i * 3 + 2] = Math.sin(angle) * radius;
		
		velocities[i * 3 + 1] = -15;  // Y 轴下落
	}
	
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	
	const material = new THREE.PointsMaterial({
		color: 0xaaaaaa,
		size: 0.1,
		transparent: true,
		opacity: 0.6
	});
	
	const particles = new THREE.Points(geometry, material);
	context.scene.add(particles);
	
	return {
		particles,
		
		update(dt) {
			const dogPos = context.dog.position;
			
			for (let i = 0; i < count; i++) {
				// 下落
				positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;
				
				// 落地重生
				if (positions[i * 3 + 1] < 0) {
					positions[i * 3 + 1] = 30;
					
					// 重新定位到玩家周围
					const angle = Math.random() * Math.PI * 2;
					const radius = Math.random() * 30;
					positions[i * 3] = dogPos.x + Math.cos(angle) * radius;
					positions[i * 3 + 2] = dogPos.z + Math.sin(angle) * radius;
				}
			}
			
			geometry.attributes.position.needsUpdate = true;
		},
		
		destroy() {
			context.scene.remove(particles);
		}
	};
}
```

### 修改 src/weather/weather.js

```js
import { createRainParticles } from './rain.js';

// 修改 setWeather 中的 rain case
case 'rain':
	scene.background = new THREE.Color(0x607080);
	particles = createRainParticles(context);
	break;

// 修改 update
update(dt) {
	if (particles?.update) {
		particles.update(dt);
	}
}
```

### 验证

```
?weather=rain  → 显示 2000 个白点下落
```

---

## 任务 5.3：雪粒子（1 小时）

### 新建 src/weather/snow.js

```js
import * as THREE from 'three';

export function createSnowParticles(context, count = 800) {
	const geometry = new THREE.BufferGeometry();
	
	const positions = new Float32Array(count * 3);
	const velocities = new Float32Array(count * 3);
	
	for (let i = 0; i < count; i++) {
		const angle = Math.random() * Math.PI * 2;
		const radius = Math.random() * 30;
		
		positions[i * 3] = Math.cos(angle) * radius;
		positions[i * 3 + 1] = Math.random() * 30;
		positions[i * 3 + 2] = Math.sin(angle) * radius;
		
		velocities[i * 3 + 1] = -2;  // 慢速下落
	}
	
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	
	const material = new THREE.PointsMaterial({
		color: 0xffffff,
		size: 0.15,
		transparent: true,
		opacity: 0.8
	});
	
	const particles = new THREE.Points(geometry, material);
	context.scene.add(particles);
	
	return {
		particles,
		
		update(dt) {
			const dogPos = context.dog.position;
			const time = performance.now() / 1000;
			
			for (let i = 0; i < count; i++) {
				// 下落
				positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;
				
				// 左右摆动
				positions[i * 3] += Math.sin(time + i) * 0.5 * dt;
				
				// 落地重生
				if (positions[i * 3 + 1] < 0) {
					positions[i * 3 + 1] = 30;
					
					const angle = Math.random() * Math.PI * 2;
					const radius = Math.random() * 30;
					positions[i * 3] = dogPos.x + Math.cos(angle) * radius;
					positions[i * 3 + 2] = dogPos.z + Math.sin(angle) * radius;
				}
			}
			
			geometry.attributes.position.needsUpdate = true;
		},
		
		destroy() {
			context.scene.remove(particles);
		}
	};
}
```

### 修改 src/weather/weather.js

```js
import { createSnowParticles } from './snow.js';

case 'snow':
	scene.background = new THREE.Color(0xc0d0e0);
	particles = createSnowParticles(context);
	break;
```

### 验证

```
?weather=snow  → 雪花飘落，左右摆动
```

---

## 验收标准

- [x] `?weather=clear` 蓝天
- [x] `?weather=rain` 灰天 + 2000 雨滴
- [x] `?weather=snow` 浅灰 + 800 雪花
- [x] 雨滴垂直下落
- [x] 雪花左右摆动

---

## 下一步

完成 Phase 5 后，进入 **Phase 6**：[06_Phase6_关卡编辑器.md](./06_Phase6_关卡编辑器.md)
