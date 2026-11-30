# Phase 8：Polish（HUD + Settings）

**时间**：2 天  
**目标**：HUD 定格风格 + Settings 面板

---

## 任务 8.1：HUD（2 小时）

### 新建 src/ui/hud.js

```js
export function createHUD(context) {
	const container = document.createElement('div');
	container.style.cssText = `
		position: fixed; top: 20px; left: 20px; right: 20px;
		pointer-events: none; font-family: 'Indie Flower', cursive;
		color: #3e2723; font-size: 24px;
	`;
	
	const timer = document.createElement('div');
	timer.style.cssText = `
		position: absolute; top: 0; right: 0;
		background: rgba(255,250,240,0.9);
		padding: 10px 20px; border-radius: 5px;
		box-shadow: 2px 2px 8px rgba(0,0,0,0.3);
		transform: rotate(-1deg);
	`;
	timer.textContent = '180';
	
	const count = document.createElement('div');
	count.style.cssText = timer.style.cssText;
	count.style.left = '0';
	count.style.right = 'auto';
	count.textContent = '0/12';
	
	container.appendChild(timer);
	container.appendChild(count);
	document.body.appendChild(container);
	
	let timeLeft = 180;
	
	return {
		update(dt) {
			timeLeft -= dt;
			timer.textContent = Math.ceil(timeLeft);
			
			const penned = context.sheep.list.filter(s => s.state === 'penned').length;
			count.textContent = `${penned}/12`;
		}
	};
}
```

### 修改 src/game.js

```js
import { createHUD } from './ui/hud.js';

const hud = createHUD(context);

function animate() {
	// ...
	hud.update(dt);
	// ...
}
```

### 添加手写字体

在 index.html 的 `<head>` 中添加：

```html
<link href="https://fonts.googleapis.com/css2?family=Indie+Flower&display=swap" rel="stylesheet">
```

### 验证

- ✅ 右上角显示倒计时
- ✅ 左上角显示入圈数
- ✅ 卡片微倾斜，有阴影

---

## 任务 8.2：Settings 面板（2 小时）

### 新建 src/ui/settings.js

```js
export function createSettings(context) {
	const panel = document.createElement('div');
	panel.style.cssText = `
		position: fixed; top: 50%; left: 50%;
		transform: translate(-50%, -50%);
		background: white; padding: 20px;
		border-radius: 10px; display: none;
		box-shadow: 0 4px 20px rgba(0,0,0,0.5);
		font-family: sans-serif;
		z-index: 200;
	`;
	
	panel.innerHTML = `
		<h2>Settings</h2>
		<label>
			<input type="checkbox" id="set-grain" checked> Grain
		</label><br>
		<label>
			<input type="checkbox" id="set-stopmotion" checked> Stop-motion FX
		</label><br><br>
		<label>
			FOV: <input type="range" id="set-fov" min="50" max="90" value="75">
			<span id="fov-val">75</span>
		</label><br><br>
		<button id="btn-close">Close</button>
	`;
	
	document.body.appendChild(panel);
	
	// 事件
	document.getElementById('set-grain').onchange = (e) => {
		context.postprocessing.setEnabled(e.target.checked);
	};
	
	document.getElementById('set-stopmotion').onchange = (e) => {
		const enabled = e.target.checked;
		// 控制抖动强度，不隐藏模型
		context.scene.traverse(obj => {
			if (obj.material?.uniforms?.time) {
				// 修改 Shader 中的抖动参数（需在 Shader 中添加 jitterAmount uniform）
				if (!obj.material.uniforms.jitterAmount) {
					obj.material.uniforms.jitterAmount = { value: 0.002 };
				}
				obj.material.uniforms.jitterAmount.value = enabled ? 0.002 : 0;
			}
		});
	};
	
	document.getElementById('set-fov').oninput = (e) => {
		const fov = parseInt(e.target.value);
		context.camera.fov = fov;
		context.camera.updateProjectionMatrix();
		document.getElementById('fov-val').textContent = fov;
	};
	
	document.getElementById('btn-close').onclick = () => {
		panel.style.display = 'none';
	};
	
	// ESC 打开
	document.addEventListener('keydown', (e) => {
		if (e.key === 'Escape') {
			panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
		}
	});
	
	return { panel };
}
```

### 修改 src/game.js

```js
import { createSettings } from './ui/settings.js';

createSettings(context);
```

### 验证

- ✅ 按 ESC 打开设置面板
- ✅ 切换 Grain 实时生效
- ✅ 拖动 FOV slider 相机视野变化

---

## 任务 8.3：调试可视化（2 小时）

### 新建 src/debug/visualizers.js

```js
import * as THREE from 'three';

export function createDebugVisualizers(context) {
	if (!context.params.debug) return { update: () => {} };
	
	const helpers = new THREE.Group();
	
	// 犬压圈（8m yield / 11m bark）
	const yieldCircle = new THREE.Line(
		new THREE.BufferGeometry().setFromPoints(
			new THREE.Path().absarc(0, 0, 8, 0, Math.PI * 2).getPoints(64)
		),
		new THREE.LineBasicMaterial({ color: 0xffff00 })
	);
	yieldCircle.rotation.x = -Math.PI / 2;
	helpers.add(yieldCircle);
	
	const barkCircle = new THREE.Line(
		new THREE.BufferGeometry().setFromPoints(
			new THREE.Path().absarc(0, 0, 11, 0, Math.PI * 2).getPoints(64)
		),
		new THREE.LineBasicMaterial({ color: 0xff0000 })
	);
	barkCircle.rotation.x = -Math.PI / 2;
	helpers.add(barkCircle);
	
	context.scene.add(helpers);
	
	return {
		helpers,
		
		update() {
			const dogPos = context.dog.position;
			yieldCircle.position.copy(dogPos);
			barkCircle.position.copy(dogPos);
		}
	};
}
```

### 修改 src/game.js

```js
import { createDebugVisualizers } from './debug/visualizers.js';

const visualizers = createDebugVisualizers(context);
context.visualizers = visualizers;

function animate() {
	// ...
	visualizers.update();
	// ...
}
```

### 验证

访问 `?debug=1`：

- ✅ 犬脚下显示黄色圈（8m）和红色圈（11m）
- ✅ 圈跟随犬移动

---

## 任务 8.4：关卡选择菜单（2 小时）

### 新建 src/ui/level-select.js

```js
export function createLevelSelect(context) {
	const menu = document.createElement('div');
	menu.style.cssText = `
		position: fixed; top: 0; left: 0; width: 100%; height: 100%;
		background: rgba(0,0,0,0.9);
		display: flex; justify-content: center; align-items: center;
		flex-wrap: wrap; gap: 20px;
		padding: 50px;
		z-index: 300;
	`;
	
	// 获取所有关卡
	const levels = [];
	for (let i = 0; i < localStorage.length; i++) {
		const key = localStorage.key(i);
		if (key.startsWith('level_')) {
			const data = JSON.parse(localStorage.getItem(key));
			levels.push({
				name: key.replace('level_', ''),
				data
			});
		}
	}
	
	// 添加默认关卡
	levels.unshift({ name: 'default', data: { meta: { name: '默认关卡' } } });
	
	levels.forEach(level => {
		const card = document.createElement('div');
		card.style.cssText = `
			width: 200px; height: 150px;
			background: white; border-radius: 10px;
			padding: 20px; cursor: pointer;
			transition: transform 0.2s;
		`;
		
		card.innerHTML = `
			<h3>${level.data.meta?.name || level.name}</h3>
			<p>羊数量: ${level.data.spawns?.sheep.length || 12}</p>
			<p>障碍: ${level.data.obstacles?.length || 5}</p>
		`;
		
		card.onmouseenter = () => card.style.transform = 'scale(1.05)';
		card.onmouseleave = () => card.style.transform = 'scale(1)';
		
		card.onclick = async () => {
			menu.remove();
			if (level.name !== 'default') {
				const { loadLevel } = await import('../game/level-loader.js');
				loadLevel(context, level.name);
			}
			context.events.emit('game:start');
		};
		
		menu.appendChild(card);
	});
	
	document.body.appendChild(menu);
	
	return { menu };
}
```

### 修改 src/game.js

```js
import { createLevelSelect } from './ui/level-select.js';

// 如果是默认关卡且没有 autostart，显示菜单
if (params.level === 'default' && !params.autostart) {
	createLevelSelect(context);
}
```

### 验证

- ✅ 启动游戏显示关卡选择菜单
- ✅ 卡片显示关卡信息
- ✅ 点击卡片加载关卡

---

## 验收标准

- [x] HUD 显示倒计时和入圈数
- [x] 按 ESC 打开设置面板
- [x] Settings 实时生效
- [x] `?debug=1` 显示犬压圈
- [x] 关卡选择菜单正常
- [x] **启动验收**：裸 URL 打开菜单，`?level=test` 直达关卡
- [x] **特效开关验收**：关闭定格特效后犬羊仍然可见、可操作

---

## 项目完成

所有 Phase 完成后，项目具备：

- ✅ 基础玩法（犬控制 + 羊 AI + 犬压判定）
- ✅ 定格动画风格（Toon shader + grain）
- ✅ 天气系统（雨/雪）
- ✅ 关卡编辑器
- ✅ 测试验证（确定性 + 性能）
- ✅ UI/UX（HUD + Settings）

**下一步扩展方向**：

- 小群机制（Phase 3 中未实现）
- 羊对顶动画
- 圈门检测 + 胜负判定
- 更多天气类型（雾/雷暴）
- 编辑器相机控制（OrbitControls）
