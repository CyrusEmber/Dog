# Phase 4：定格 Shader

**时间**：1 天  
**目标**：Toon 光照 + UV 抖动 + 色阶量化

---

## 任务 4.1：Toon 材质（2 小时）

### 新建 src/render/stopmotion-material.js

```js
import * as THREE from 'three';

export function createStopMotionMaterial(baseColor) {
	return new THREE.ShaderMaterial({
		uniforms: {
			time: { value: 0 },
			baseColor: { value: new THREE.Color(baseColor) },
			lightDir: { value: new THREE.Vector3(0.5, 1, 0.5).normalize() },
			jitterAmount: { value: 0.002 }  // 抖动强度（可调）
		},
		
		vertexShader: `
			varying vec3 vNormal;
			varying vec2 vUv;
			uniform float time;
			uniform float jitterAmount;
			
			// 简单 hash
			float hash(vec2 p) {
				return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
			}
			
			void main() {
				vNormal = normalize(normalMatrix * normal);
				vUv = uv;
				
				vec3 pos = position;
				
				// 顶点抖动（24fps）
				float frame = floor(time * 24.0);
				vec3 jitter = vec3(
					hash(vec2(float(gl_VertexID), frame)),
					hash(vec2(float(gl_VertexID), frame + 1.0)),
					hash(vec2(float(gl_VertexID), frame + 2.0))
				) * jitterAmount - jitterAmount * 0.5;
				
				pos += jitter;
				
				gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
			}
		`,
		
		fragmentShader: `
			uniform vec3 baseColor;
			uniform vec3 lightDir;
			varying vec3 vNormal;
			
			void main() {
				// Toon 光照（3 档）
				float NdotL = dot(vNormal, lightDir);
				float light = step(0.0, NdotL);
				if (NdotL > 0.5) light = 1.0;
				else if (NdotL > 0.0) light = 0.6;
				else light = 0.3;
				
				vec3 color = baseColor * light;
				
				// 色阶量化（16 级/通道）
				color = floor(color * 16.0) / 16.0;
				
				gl_FragColor = vec4(color, 1.0);
			}
		`
	});
}
```

### 修改 src/entities/sheep-model.js

替换 MeshStandardMaterial：

```js
import { createStopMotionMaterial } from '../render/stopmotion-material.js';

// 替换 body 材质
const body = new THREE.Mesh(
	bodyGeo,
	createStopMotionMaterial(0xe8dcc8)
);

// 替换 head 材质
const head = new THREE.Mesh(
	new THREE.SphereGeometry(0.2, 12, 12),
	createStopMotionMaterial(0xd0c0a8)
);

// 替换 leg 材质
const legMat = createStopMotionMaterial(0x8b7355);
```

### 修改 src/entities/dog.js

```js
import { createStopMotionMaterial } from '../render/stopmotion-material.js';

// 替换 body 和 head 材质
const body = new THREE.Mesh(
	new THREE.CapsuleGeometry(0.3, 0.8, 8, 16),
	createStopMotionMaterial(0x8b4513)
);

const head = new THREE.Mesh(
	new THREE.SphereGeometry(0.25, 16, 16),
	createStopMotionMaterial(0x8b4513)
);
```

### 修改 src/game.js

在 animate 中更新 shader time：

```js
function animate() {
	requestAnimationFrame(animate);
	
	const now = performance.now();
	const dt = Math.min((now - lastTime) / 1000, 0.1);
	lastTime = now;
	
	// 更新所有 stopmotion 材质的 time
	scene.traverse(obj => {
		if (obj.material?.uniforms?.time) {
			obj.material.uniforms.time.value = now / 1000;
		}
	});
	
	dog.update(dt);
	dogCamera.update(dt);
	sheep.update(dt);
	
	perfMonitor.update();
	renderer.render(scene, camera);
}
```

### 验证

- ✅ 羊身上有明显分档光影（highlight/midtone/shadow）
- ✅ 轮廓有细微抖动
- ✅ 色彩有轻微色带

---

## 任务 4.2：后处理可选项（2 小时）

### 新建 src/render/postprocessing.js

```js
import * as THREE from 'three';

export function createPostProcessing(context) {
	const { renderer, scene, camera } = context;
	
	// Render target
	const renderTarget = new THREE.WebGLRenderTarget(
		window.innerWidth,
		window.innerHeight
	);
	
	// Grain pass
	const grainMaterial = new THREE.ShaderMaterial({
		uniforms: {
			tDiffuse: { value: null },
			time: { value: 0 },
			amount: { value: 0.05 }
		},
		vertexShader: `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: `
			uniform sampler2D tDiffuse;
			uniform float time;
			uniform float amount;
			varying vec2 vUv;
			
			float hash(vec2 p) {
				return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
			}
			
			void main() {
				vec4 color = texture2D(tDiffuse, vUv);
				float noise = hash(vUv + time) * amount;
				color.rgb += vec3(noise);
				gl_FragColor = color;
			}
		`
	});
	
	const quad = new THREE.Mesh(
		new THREE.PlaneGeometry(2, 2),
		grainMaterial
	);
	const orthoScene = new THREE.Scene();
	orthoScene.add(quad);
	const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
	
	let enabled = true;
	
	return {
		render() {
			if (!enabled) {
				renderer.render(scene, camera);
				return;
			}
			
			// Pass 1: render to texture
			renderer.setRenderTarget(renderTarget);
			renderer.render(scene, camera);
			
			// Pass 2: grain
			grainMaterial.uniforms.tDiffuse.value = renderTarget.texture;
			grainMaterial.uniforms.time.value = performance.now() / 1000;
			
			renderer.setRenderTarget(null);
			renderer.render(orthoScene, orthoCamera);
		},
		
		setEnabled(val) {
			enabled = val;
		}
	};
}
```

### 修改 src/game.js

```js
import { createPostProcessing } from './render/postprocessing.js';

const postprocessing = createPostProcessing(context);
context.postprocessing = postprocessing;

function animate() {
	// ...
	
	// 替换最后的 renderer.render
	postprocessing.render();
}
```

### 验证

- ✅ 画面有细微噪点（grain）
- ✅ Console 输入 `__G.postprocessing.setEnabled(false)` 关闭后处理

---

## 验收标准

- [x] 羊/犬有 Toon 光照（3 档明暗）
- [x] 轮廓有抖动效果
- [x] 画面有 grain 噪点
- [x] 后处理可开关

---

## 下一步

完成 Phase 4 后，进入 **Phase 5**：[05_Phase5_天气系统.md](./05_Phase5_天气系统.md)
