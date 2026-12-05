# Phase 2：犬 + 相机

**时间**：2 天  
**目标**：WASD 控制犬移动 + 第三人称弹簧相机

---

## 任务 2.1：输入系统（1 小时）

### 新建 src/input/input.js

```js
export function createInput(context) {
	const state = {
		forward: false,
		backward: false,
		left: false,
		right: false,
		jump: false,
		bark: false,
		sprint: false
	};
	
	const keyMap = {
		'KeyW': 'forward',
		'KeyS': 'backward',
		'KeyA': 'left',
		'KeyD': 'right',
		'Space': 'jump',
		'KeyE': 'bark',
		'ShiftLeft': 'sprint'
	};
	
	function onKeyDown(e) {
		const action = keyMap[e.code];
		if (action) state[action] = true;
	}
	
	function onKeyUp(e) {
		const action = keyMap[e.code];
		if (action) state[action] = false;
	}
	
	document.addEventListener('keydown', onKeyDown);
	document.addEventListener('keyup', onKeyUp);
	
	return {
		state,
		destroy() {
			document.removeEventListener('keydown', onKeyDown);
			document.removeEventListener('keyup', onKeyUp);
		}
	};
}
```

### 修改 src/game.js

```js
import { createInput } from './input/input.js';

const input = createInput(context);
context.input = input;
```

### 验证

打开 console，按 W 键，输入：
```js
__G.input.state.forward
// 输出：true
```

---

## 任务 2.2：犬实体（3 小时）

### 新建 src/entities/dog.js

```js
import * as THREE from 'three';

export function createDog(context) {
	const { scene } = context;
	
	// 简化模型：胶囊身体
	const group = new THREE.Group();
	
	const body = new THREE.Mesh(
		new THREE.CapsuleGeometry(0.3, 0.8, 8, 16),
		new THREE.MeshStandardMaterial({ color: 0x8b4513 })
	);
	body.rotation.z = Math.PI / 2;
	group.add(body);
	
	// 头部
	const head = new THREE.Mesh(
		new THREE.SphereGeometry(0.25, 16, 16),
		new THREE.MeshStandardMaterial({ color: 0x8b4513 })
	);
	head.position.set(0.6, 0, 0);
	group.add(head);
	
	group.position.set(0, 0.5, 0);
	scene.add(group);
	
	const velocity = new THREE.Vector3();
	const moveSpeed = 5;  // m/s
	const sprintSpeed = 9;
	
	return {
		group,
		velocity,
		
		update(dt) {
			const { input } = context;
			const speed = input.state.sprint ? sprintSpeed : moveSpeed;
			
			// WASD 移动
			const dir = new THREE.Vector3();
			if (input.state.forward) dir.z -= 1;
			if (input.state.backward) dir.z += 1;
			if (input.state.left) dir.x -= 1;
			if (input.state.right) dir.x += 1;
			
			if (dir.length() > 0) {
				dir.normalize();
				velocity.set(dir.x * speed, velocity.y, dir.z * speed);
				
				// 朝向移动方向
				const angle = Math.atan2(dir.x, dir.z);
				group.rotation.y = angle;
			} else {
				velocity.x *= 0.8;
				velocity.z *= 0.8;
			}
			
			// 应用移动
			group.position.x += velocity.x * dt;
			group.position.z += velocity.z * dt;
		},
		
		get position() {
			return group.position;
		},
		
		get rotation() {
			return group.rotation;
		}
	};
}
```

### 修改 src/game.js

```js
import { createDog } from './entities/dog.js';

const dog = createDog(context);
context.dog = dog;

// 修改 animate
let lastTime = performance.now();

function animate() {
	requestAnimationFrame(animate);
	
	const now = performance.now();
	const dt = Math.min((now - lastTime) / 1000, 0.1);  // 限制最大dt
	lastTime = now;
	
	dog.update(dt);
	
	perfMonitor.update();
	renderer.render(scene, camera);
}
```

### 验证

- ✅ 场景中显示棕色胶囊犬
- ✅ WASD 控制犬移动
- ✅ Shift + WASD 加速

---

## 任务 2.3：弹簧阻尼相机（2 小时）

### 新建 src/camera/camera.js

```js
import * as THREE from 'three';

export function createDogCamera(context) {
	const { camera, dog } = context;
	
	const offset = new THREE.Vector3(0, 2.5, -5);  // 犬后上方
	const currentPos = new THREE.Vector3();
	const currentVel = new THREE.Vector3();
	
	const stiffness = 15;
	const damping = 0.8;
	
	// 弹簧积分器
	function springDamper(current, target, velocity, dt, k, d) {
		const force = new THREE.Vector3()
			.subVectors(target, current)
			.multiplyScalar(k);
		
		const dampForce = velocity.clone().multiplyScalar(-d);
		force.add(dampForce);
		
		velocity.addScaledVector(force, dt);
		current.addScaledVector(velocity, dt);
		
		return current;
	}
	
	return {
		update(dt) {
			const dogPos = dog.position.clone();
			
			// 目标位置（犬后方 + 旋转偏移）
			const targetOffset = offset.clone()
				.applyAxisAngle(new THREE.Vector3(0, 1, 0), dog.rotation.y);
			const targetPos = dogPos.clone().add(targetOffset);
			
			// 弹簧插值
			springDamper(currentPos, targetPos, currentVel, dt, stiffness, damping);
			
			camera.position.copy(currentPos);
			camera.lookAt(dogPos.x, dogPos.y + 1, dogPos.z);
		}
	};
}
```

### 修改 src/game.js

```js
import { createDogCamera } from './camera/camera.js';

const dogCamera = createDogCamera(context);
context.dogCamera = dogCamera;

function animate() {
	// ...
	dog.update(dt);
	dogCamera.update(dt);
	// ...
}
```

### 验证

- ✅ 相机跟随犬移动
- ✅ 相机平滑插值（无抖动）
- ✅ 转向时相机也转

---

## 验收标准

- [x] WASD 控制犬移动流畅
- [x] Shift 加速生效
- [x] 相机跟随平滑，无抖动
- [x] 犬朝向与移动方向一致

---

## 下一步

完成 Phase 2 后进入 [Phase 3 羊 AI](game-design/archive/03_Phase3_羊AI.md)。
