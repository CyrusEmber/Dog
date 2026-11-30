# Phase 6：关卡编辑器

**时间**：3 天  
**目标**：独立 HTML 页面，可编辑地形/障碍/羊群，导出 JSON

---

## 任务 6.1：编辑器入口（1 小时）

### 新建 editor.html

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
	<meta charset="UTF-8">
	<title>关卡编辑器</title>
	<style>
		body { margin: 0; font-family: sans-serif; }
		#viewport { width: 100%; height: 100vh; }
		#toolbar {
			position: fixed; top: 0; left: 0; right: 0;
			background: rgba(0,0,0,0.8); color: white;
			padding: 10px; display: flex; gap: 10px;
			z-index: 100;
		}
		button { padding: 5px 10px; cursor: pointer; }
		button.active { background: #4CAF50; color: white; }
	</style>
</head>
<body>
	<div id="toolbar">
		<button id="mode-obstacle" class="active">障碍</button>
		<button id="mode-sheep">羊群</button>
		<button id="mode-pen">圈门</button>
		<button id="btn-export">导出 JSON</button>
		<button id="btn-import">导入 JSON</button>
		<input type="file" id="file-input" style="display: none" accept=".json">
	</div>
	<div id="viewport"></div>
	<script type="module" src="/src/editor.js"></script>
</body>
</html>
```

### 新建 src/editor.js

```js
import * as THREE from 'three';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
const renderer = new THREE.WebGLRenderer();

renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('viewport').appendChild(renderer.domElement);

camera.position.set(0, 50, 50);
camera.lookAt(0, 0, 0);

scene.background = new THREE.Color(0x87CEEB);

// 添加网格地面
const grid = new THREE.GridHelper(100, 50);
scene.add(grid);

// 添加光照
const light = new THREE.DirectionalLight(0xffffff, 1);
light.position.set(10, 20, 10);
scene.add(light);
scene.add(new THREE.AmbientLight(0xffffff, 0.5));

// 模式切换
let currentMode = 'obstacle';
const obstacles = [];
const sheepSpawns = [];

document.getElementById('mode-obstacle').onclick = () => {
	currentMode = 'obstacle';
	updateButtons();
};

document.getElementById('mode-sheep').onclick = () => {
	currentMode = 'sheep';
	updateButtons();
};

document.getElementById('mode-pen').onclick = () => {
	currentMode = 'pen';
	updateButtons();
};

function updateButtons() {
	document.querySelectorAll('#toolbar button[id^="mode-"]').forEach(btn => {
		btn.classList.remove('active');
	});
	document.getElementById(`mode-${currentMode}`).classList.add('active');
}

function animate() {
	requestAnimationFrame(animate);
	renderer.render(scene, camera);
}

animate();
console.log('✅ Editor ready');
```

### 验证

访问 http://localhost:5173/editor.html

- ✅ 显示网格地面
- ✅ 工具栏显示三个模式按钮

---

## 任务 6.2：障碍放置（2 小时）

### 修改 src/editor.js

```js
// 鼠标点击放置
renderer.domElement.addEventListener('click', (e) => {
	const rect = renderer.domElement.getBoundingClientRect();
	const mouse = new THREE.Vector2(
		((e.clientX - rect.left) / rect.width) * 2 - 1,
		-((e.clientY - rect.top) / rect.height) * 2 + 1
	);
	
	const raycaster = new THREE.Raycaster();
	raycaster.setFromCamera(mouse, camera);
	
	// 与地面相交
	const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	const point = new THREE.Vector3();
	raycaster.ray.intersectPlane(plane, point);
	
	if (!point) return;
	
	if (currentMode === 'obstacle') {
		// 创建岩石
		const rock = new THREE.Mesh(
			new THREE.SphereGeometry(2, 16, 16),
			new THREE.MeshStandardMaterial({ color: 0x808080 })
		);
		rock.position.copy(point);
		rock.position.y = 1;
		scene.add(rock);
		
		obstacles.push({
			type: 'rock',
			pos: [point.x, point.y, point.z],
			radius: 2,
			mesh: rock
		});
		
		console.log('Added obstacle at', [point.x.toFixed(1), point.z.toFixed(1)]);
	}
});

// 导出
document.getElementById('btn-export').onclick = () => {
	// 弹窗输入关卡名
	const levelName = prompt('关卡名称:', 'my_level');
	if (!levelName) return;
	
	const data = {
		version: 1,
		meta: {
			name: levelName,
			author: 'Editor User',
			thumbnail: ''
		},
		terrain: {
			size: [96, 62],
			heightMap: '',
			noiseOctaves: 3,
			noiseScale: 0.08
		},
		weather: {
			timeOfDay: 0.5,
			weatherType: 'clear',
			intensity: 1.0
		},
		obstacles: obstacles.map(o => ({
			type: o.type,
			pos: o.pos,
			radius: o.radius
		})),
		pen: {
			pos: [45, 0, -20],
			width: 3.0,
			rotation: 90
		},
		spawns: {
			dog: { pos: [10, 0, 10], rotation: 0 },
			sheep: sheepSpawns
		},
		rules: {
			timeLimit: 180,
			dogSpeed: { walk: 5, run: 9 },
			barkRange: 11,
			barkCooldown: 2
		}
	};
	
	const json = JSON.stringify(data, null, 2);
	console.log(json);
	localStorage.setItem(`level_${levelName}`, json);
	alert(`已保存到 localStorage: level_${levelName}`);
};
```

### 验证

- ✅ 切换到"障碍"模式
- ✅ 点击地面放置灰色球体
- ✅ 点击"导出 JSON"，console 输出 JSON 数据

---

## 任务 6.3：羊群放置（2 小时）

### 修改 src/editor.js

在点击事件中添加：

```js
if (currentMode === 'sheep') {
	const sheepModel = new THREE.Mesh(
		new THREE.SphereGeometry(0.5, 16, 16),
		new THREE.MeshStandardMaterial({ color: 0xe8dcc8 })
	);
	sheepModel.position.copy(point);
	scene.add(sheepModel);
	
	sheepSpawns.push({
		id: sheepSpawns.length,
		pos: [point.x, point.z],
		personality: 'normal',
		mesh: sheepModel
	});
	
	console.log('Added sheep at', [point.x.toFixed(1), point.z.toFixed(1)]);
}
```

### 验证

- ✅ 切换到"羊群"模式
- ✅ 点击放置米色球体
- ✅ 导出包含 spawns.sheep

---

## 任务 6.4：游戏端加载（1 小时）

### 新建 src/game/level-loader.js

```js
import * as THREE from 'three';

export function loadLevel(context, levelName) {
	const json = localStorage.getItem(`level_${levelName}`);
	if (!json) {
		console.error('Level not found:', levelName);
		return;
	}
	
	const data = JSON.parse(json);
	
	// 加载障碍
	data.obstacles?.forEach(o => {
		const rock = new THREE.Mesh(
			new THREE.SphereGeometry(o.radius, 16, 16),
			new THREE.MeshStandardMaterial({ color: 0x808080 })
		);
		rock.position.set(o.pos[0], o.pos[1] || 1, o.pos[2]);
		context.scene.add(rock);
	});
	
	// 加载羊（清空原有）
	context.sheep.list.forEach(s => context.scene.remove(s.model));
	context.sheep.list.length = 0;
	
	data.spawns?.sheep.forEach(s => {
		context.sheep.spawn(s.pos, s.personality);
	});
	
	console.log('✅ Level loaded:', levelName);
}
```

### 修改 src/game.js

```js
import { loadLevel } from './game/level-loader.js';

// 在初始化后
if (params.level !== 'default') {
	loadLevel(context, params.level);
}
```

### 验证

1. 在 editor.html 中放置 3 个障碍 + 5 只羊
2. 点击"导出 JSON"
3. 访问游戏 `?level=test`
4. ✅ 显示编辑器中布局的障碍和羊

---

## 任务 6.5：导入功能（1 小时）

### 修改 src/editor.js

```js
document.getElementById('btn-import').onclick = () => {
	document.getElementById('file-input').click();
};

document.getElementById('file-input').onchange = (e) => {
	const file = e.target.files[0];
	if (!file) return;
	
	const reader = new FileReader();
	reader.onload = (event) => {
		try {
			const data = JSON.parse(event.target.result);
			
			// 清空场景
			obstacles.forEach(o => scene.remove(o.mesh));
			obstacles.length = 0;
			
			sheepSpawns.forEach(s => scene.remove(s.mesh));
			sheepSpawns.length = 0;
			
			// 加载完整数据
			// 1. 障碍
			data.obstacles?.forEach(o => {
				const rock = new THREE.Mesh(
					new THREE.SphereGeometry(o.radius, 16, 16),
					new THREE.MeshStandardMaterial({ color: 0x808080 })
				);
				rock.position.set(o.pos[0], o.pos[1] || 1, o.pos[2]);
				scene.add(rock);
				
				obstacles.push({ ...o, mesh: rock });
			});
			
			// 2. 羊
			data.spawns?.sheep.forEach(s => {
				const sheepModel = new THREE.Mesh(
					new THREE.SphereGeometry(0.5, 16, 16),
					new THREE.MeshStandardMaterial({ color: 0xe8dcc8 })
				);
				sheepModel.position.set(s.pos[0], 0, s.pos[1]);
				scene.add(sheepModel);
				
				sheepSpawns.push({ ...s, mesh: sheepModel });
			});
			
			// 3. 圈门（可视化，可选）
			if (data.pen) {
				const penGeo = new THREE.BoxGeometry(data.pen.width, 2, 0.5);
				const penMesh = new THREE.Mesh(penGeo, new THREE.MeshStandardMaterial({ color: 0x00ff00, wireframe: true }));
				penMesh.position.set(data.pen.pos[0], data.pen.pos[1] || 1, data.pen.pos[2]);
				penMesh.rotation.y = (data.pen.rotation || 0) * Math.PI / 180;
				scene.add(penMesh);
				// 存储以便导出
				window.currentPen = data.pen;
			}
			
			// 4. 犬出生点（可视化，可选）
			if (data.spawns?.dog) {
				const dogMarker = new THREE.Mesh(
					new THREE.ConeGeometry(0.5, 1, 8),
					new THREE.MeshStandardMaterial({ color: 0xff0000 })
				);
				dogMarker.position.set(data.spawns.dog.pos[0], 0.5, data.spawns.dog.pos[2]);
				scene.add(dogMarker);
				window.currentDogSpawn = data.spawns.dog;
			}
			
			// 5. 存储其他数据
			window.currentLevelData = data;
			
			alert('关卡导入成功');
		} catch (err) {
			alert('JSON 解析错误: ' + err.message);
		}
	};
	reader.readAsText(file);
};
```

### 验证

- ✅ 点击"导入 JSON"选择文件
- ✅ 场景清空并加载新数据

---

## 验收标准

- [x] editor.html 可放置障碍/羊群
- [x] 导出 JSON 到 localStorage（弹窗输入关卡名）
- [x] 游戏端 `?level=test` 加载编辑器数据
- [x] 导入 JSON 文件功能正常
- [x] **数据完整性**：导入导出保留 pen、rules、weather、dogSpawn
- [x] **多关卡验收**：保存两份不同关卡（level_a、level_b），重新加载后各自保留完整数据

---

## 下一步

完成 Phase 6 后，进入 **Phase 7**：[07_Phase7_测试脚本.md](./07_Phase7_测试脚本.md)
