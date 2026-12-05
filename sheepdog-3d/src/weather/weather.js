import * as THREE from 'three';
import { createRainParticles } from './rain.js';
import { createSnowParticles } from './snow.js';
import { lerp } from '../core/math.js';
import { createRandom } from '../core/random.js';

const registeredMaterials = [];

const weatherTargets = {
	clear: { wetness: 0,   snow: 0,   frost: 0 },
	rain:  { wetness: 0.8, snow: 0,   frost: 0 },
	snow:  { wetness: 0.2, snow: 0.7, frost: 0.3 },
	fog:   { wetness: 0.4, snow: 0,   frost: 0.1 }
};

export function registerMaterial(material) {
	if (material && material.userData.isWeatherMaterial && !registeredMaterials.includes(material)) {
		registeredMaterials.push(material);
	}
}

export function createWeatherSystem(context) {
	const { scene } = context;
	// 粒子数量、画质与天气切换都不应改变关卡随机序列。
	const particleRng = createRandom(context.params.seed ^ 0x9e3779b9);

	let currentWeather = 'clear';
	let particles = null;

	function setWeather(type) {
		currentWeather = type;

		if (particles) {
			particles.destroy();
			particles = null;
		}

		switch (type) {
				case 'clear':
					scene.fog = null;
					break;
				case 'rain':
					scene.fog = new THREE.Fog(0x607080, 20, 120);
					particles = createRainParticles(context, particleRng);
					break;
				case 'snow':
					scene.fog = new THREE.Fog(0xc0d0e0, 20, 140);
					particles = createSnowParticles(context, particleRng);
					break;
				case 'fog':
					scene.fog = new THREE.Fog(0xa6b0a9, 14, 65);
					break;
		}
	}

	function updateMaterials(dt) {
		const target = weatherTargets[currentWeather] || weatherTargets.clear;
		
		for (const mat of registeredMaterials) {
			const uniforms = mat.userData.weatherUniforms;
			if (uniforms) {
				uniforms.uWetness.value = lerp(uniforms.uWetness.value, target.wetness, 0.3 * dt);
				uniforms.uSnowCover.value = lerp(uniforms.uSnowCover.value, target.snow, 0.15 * dt);
				uniforms.uFrostLevel.value = lerp(uniforms.uFrostLevel.value, target.frost, 0.2 * dt);
			}
		}
	}

	setWeather(context.params.weather || 'clear');

	return {
		setWeather,
		registerMaterial,

		get current() { return currentWeather; },

		update(dt) {
			if (particles) particles.update(dt);
			updateMaterials(dt);
		}
	};
}
