import * as THREE from 'three';

export function createRainParticles(context, rng) {
	const { scene, terrain, quality } = context;
	const groundAt = terrain?.getVisualHeightAt ?? terrain?.getHeightAt;
	const splashCeiling = Math.max(0, context.backdropPreset?.shelfHeight ?? 0);
	const count = quality.name === 'low' ? 1200 : 2000;
	
	// 雨线几何（线段）
	const linePositions = new Float32Array(count * 6);
	const lineVelocities = new Float32Array(count);
	
	function resetRainLine(i, pos) {
		const angle = rng() * Math.PI * 2;
		const radius = rng() * 35;
		const x = pos.x + Math.cos(angle) * radius;
		const z = pos.z + Math.sin(angle) * radius;
		const y = rng() * 25 + 10;
		const len = rng.range(0.8, 1.2);
		
		linePositions[i * 6] = x;
		linePositions[i * 6 + 1] = y;
		linePositions[i * 6 + 2] = z;
		linePositions[i * 6 + 3] = x;
		linePositions[i * 6 + 4] = y - len;
		linePositions[i * 6 + 5] = z;
		
		lineVelocities[i] = -rng.range(15, 18);
	}
	
	const dogPos = context.dog ? context.dog.position : new THREE.Vector3();
	for (let i = 0; i < count; i++) {
		resetRainLine(i, dogPos);
	}
	
	const lineGeo = new THREE.BufferGeometry();
	lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
	
	const lineMat = new THREE.LineBasicMaterial({
		color: 0xb0b8c0,
		transparent: true,
		opacity: 0.5,
		toneMapped: false
	});
	
	const rainLines = new THREE.LineSegments(lineGeo, lineMat);
	scene.add(rainLines);
	
	// 溅水粒子
	const splashCount = 100;
	const splashPositions = new Float32Array(splashCount * 3);
	const splashVelocities = new Float32Array(splashCount * 3);
	const splashLifes = new Float32Array(splashCount);
	
	for (let i = 0; i < splashCount; i++) {
		splashLifes[i] = -1;
	}
	
	const splashGeo = new THREE.BufferGeometry();
	splashGeo.setAttribute('position', new THREE.BufferAttribute(splashPositions, 3));
	
	const splashMat = new THREE.PointsMaterial({
		color: 0xc8d4e0,
		size: 0.08,
		transparent: true,
		opacity: 0.7,
		toneMapped: false
	});
	
	const splashPoints = new THREE.Points(splashGeo, splashMat);
	scene.add(splashPoints);
	
	let splashIndex = 0;
	
	function createSplash(x, y, z) {
		for (let i = 0; i < 4; i++) {
			const idx = (splashIndex++) % splashCount;
			splashPositions[idx * 3] = x;
			splashPositions[idx * 3 + 1] = y;
			splashPositions[idx * 3 + 2] = z;
			
			const angle = rng() * Math.PI * 2;
			const speed = rng.range(0.8, 1.5);
			splashVelocities[idx * 3] = Math.cos(angle) * speed;
			splashVelocities[idx * 3 + 1] = rng.range(1.2, 2.0);
			splashVelocities[idx * 3 + 2] = Math.sin(angle) * speed;
			
			splashLifes[idx] = 0.1;
		}
	}
	
	return {
		update(dt) {
			const pos = context.dog ? context.dog.position : dogPos;
			
			// 更新雨线
			for (let i = 0; i < count; i++) {
				const y0 = linePositions[i * 6 + 1];
				const vel = lineVelocities[i];
				const y1 = linePositions[i * 6 + 4] + vel * dt;
				
				linePositions[i * 6 + 1] = y0 + vel * dt;
				linePositions[i * 6 + 4] = y1;
				
				// 落地检测
				if (y1 <= splashCeiling) {
					const x = linePositions[i * 6];
					const z = linePositions[i * 6 + 2];
					const groundY = groundAt?.(x, z) ?? 0;
					
					if (y1 <= groundY) {
						createSplash(x, groundY, z);
						resetRainLine(i, pos);
					}
				} else if (y0 > 35) {
					resetRainLine(i, pos);
				}
			}
			lineGeo.attributes.position.needsUpdate = true;
			
			// 更新溅水
			for (let i = 0; i < splashCount; i++) {
				if (splashLifes[i] > 0) {
					splashLifes[i] -= dt;
					splashPositions[i * 3] += splashVelocities[i * 3] * dt;
					splashPositions[i * 3 + 1] += splashVelocities[i * 3 + 1] * dt;
					splashPositions[i * 3 + 2] += splashVelocities[i * 3 + 2] * dt;
					splashVelocities[i * 3 + 1] -= 9.8 * dt;
				}
			}
			splashGeo.attributes.position.needsUpdate = true;
		},
		
		destroy() {
			scene.remove(rainLines);
			scene.remove(splashPoints);
			lineGeo.dispose();
			lineMat.dispose();
			splashGeo.dispose();
			splashMat.dispose();
		}
	};
}
