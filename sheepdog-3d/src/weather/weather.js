import * as THREE from 'three';
import { createRainParticles } from './rain.js';
import { createSnowParticles } from './snow.js';

export function createWeatherSystem(context) {
	const { scene } = context;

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
					particles = createRainParticles(context);
					break;
				case 'snow':
					scene.fog = new THREE.Fog(0xc0d0e0, 20, 140);
					particles = createSnowParticles(context);
					break;
		}
	}

	setWeather(context.params.weather || 'clear');

	return {
		setWeather,

		get current() { return currentWeather; },

		update(dt) {
			if (particles) particles.update(dt);
		}
	};
}
