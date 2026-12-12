import * as THREE from 'three';

function createSnowflakeTexture() {
	const size = 64;
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext('2d');
	
	ctx.fillStyle = 'rgba(0,0,0,0)';
	ctx.fillRect(0, 0, size, size);
	
	const cx = size / 2;
	const cy = size / 2;
	const r = size * 0.4;
	
	ctx.strokeStyle = 'rgba(255,255,255,0.9)';
	ctx.lineWidth = 2;
	ctx.lineCap = 'round';
	
	for (let i = 0; i < 6; i++) {
		const angle = (i / 6) * Math.PI * 2;
		const x = cx + Math.cos(angle) * r;
		const y = cy + Math.sin(angle) * r;
		ctx.beginPath();
		ctx.moveTo(cx, cy);
		ctx.lineTo(x, y);
		ctx.stroke();
		
		for (let j = 0; j < 2; j++) {
			const t = 0.4 + j * 0.3;
			const mx = cx + Math.cos(angle) * r * t;
			const my = cy + Math.sin(angle) * r * t;
			const br = r * 0.2;
			ctx.beginPath();
			ctx.moveTo(mx + Math.cos(angle - 0.5) * br, my + Math.sin(angle - 0.5) * br);
			ctx.lineTo(mx, my);
			ctx.lineTo(mx + Math.cos(angle + 0.5) * br, my + Math.sin(angle + 0.5) * br);
			ctx.stroke();
		}
	}
	
	const texture = new THREE.CanvasTexture(canvas);
	texture.needsUpdate = true;
	return texture;
}

export function createSnowParticles(context, rng) {
	const { scene, terrain, quality } = context;
	const groundAt = terrain?.getVisualHeightAt ?? terrain?.getHeightAt;
	const count = quality.name === 'low' ? 500 : 800;
	
	const positions = new Float32Array(count * 3);
	const velocities = new Float32Array(count * 3);
	const angles = new Float32Array(count);
	const angVels = new Float32Array(count);
	const phases = new Float32Array(count);
	const sizes = new Float32Array(count);
	
	function resetSnowflake(i, pos) {
		const angle = rng() * Math.PI * 2;
		const radius = rng() * 35;
		positions[i * 3] = pos.x + Math.cos(angle) * radius;
		positions[i * 3 + 1] = rng() * 25 + 10;
		positions[i * 3 + 2] = pos.z + Math.sin(angle) * radius;
		
		velocities[i * 3] = rng.range(-0.5, 0.5);
		velocities[i * 3 + 1] = -rng.range(1.5, 2.5);
		velocities[i * 3 + 2] = rng.range(-0.5, 0.5);
		
		angles[i] = rng() * Math.PI * 2;
		angVels[i] = rng.range(-2, 2);
		phases[i] = rng() * Math.PI * 2;
		sizes[i] = rng.range(0.12, 0.22);
	}
	
	const dogPos = context.dog ? context.dog.position : new THREE.Vector3();
	for (let i = 0; i < count; i++) {
		resetSnowflake(i, dogPos);
	}
	
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
	geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
	
	const texture = createSnowflakeTexture();
	const material = new THREE.PointsMaterial({
		size: 0.18,
		map: texture,
		transparent: true,
		opacity: 0.85,
		depthWrite: false,
		toneMapped: false,
		sizeAttenuation: true
	});
	
	const points = new THREE.Points(geometry, material);
	scene.add(points);
	
	let time = 0;
	
	return {
		update(dt) {
			time += dt;
			const pos = context.dog ? context.dog.position : dogPos;
			const windX = Math.sin(time * 0.3) * 0.8;
			const windZ = Math.cos(time * 0.4) * 0.6;
			
			for (let i = 0; i < count; i++) {
				const phase = phases[i];
				const drift = Math.sin(time * 1.5 + phase) * 1.2;
				
				positions[i * 3] += (velocities[i * 3] + windX + drift * 0.3) * dt;
				positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;
				positions[i * 3 + 2] += (velocities[i * 3 + 2] + windZ) * dt;
				
				angles[i] += angVels[i] * dt;
				
				const y = positions[i * 3 + 1];
				const groundY = groundAt?.(positions[i * 3], positions[i * 3 + 2]) ?? 0;
				
				if (y <= groundY || y > 35) {
					resetSnowflake(i, pos);
				}
			}
			
			geometry.attributes.position.needsUpdate = true;
		},
		
		destroy() {
			scene.remove(points);
			geometry.dispose();
			material.dispose();
			texture.dispose();
		}
	};
}
