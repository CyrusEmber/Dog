import * as THREE from 'three';

export function createRainParticles(context, count = 2000) {
	const { rng } = context;
	const geometry = new THREE.BufferGeometry();

	const positions  = new Float32Array(count * 3);
	const velocities = new Float32Array(count * 3);

	for (let i = 0; i < count; i++) {
		const angle  = rng.range(0, 1) * Math.PI * 2;
		const radius = rng.range(0, 1) * 30;

		positions[i * 3]     = Math.cos(angle) * radius;
		positions[i * 3 + 1] = rng.range(0, 1) * 30;
		positions[i * 3 + 2] = Math.sin(angle) * radius;

		velocities[i * 3 + 1] = -15;
	}

	geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

	const material = new THREE.PointsMaterial({
		color:       0xaaaaaa,
		size:        0.1,
		transparent: true,
		opacity:     0.6
	});

	const points = new THREE.Points(geometry, material);
	context.scene.add(points);

	return {
		points,

		update(dt) {
			const dogPos = context.dog.position;

			for (let i = 0; i < count; i++) {
				positions[i * 3 + 1] += velocities[i * 3 + 1] * dt;

				if (positions[i * 3 + 1] < 0) {
					positions[i * 3 + 1] = 30;

				const angle  = rng.range(0, 1) * Math.PI * 2;
				const radius = rng.range(0, 1) * 30;
					positions[i * 3]     = dogPos.x + Math.cos(angle) * radius;
					positions[i * 3 + 2] = dogPos.z + Math.sin(angle) * radius;
				}
			}

			geometry.attributes.position.needsUpdate = true;
		},

		destroy() {
			context.scene.remove(points);
			geometry.dispose();
			material.dispose();
		}
	};
}
