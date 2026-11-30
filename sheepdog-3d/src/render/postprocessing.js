import * as THREE from 'three';

export function createPostProcessing(context) {
	const { renderer, scene, camera } = context;

	const renderTarget = new THREE.WebGLRenderTarget(
		window.innerWidth,
		window.innerHeight
	);

	const grainMaterial = new THREE.ShaderMaterial({
		uniforms: {
			tDiffuse: { value: null },
			time:     { value: 0 },
			amount:   { value: 0.05 }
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
				#include <colorspace_fragment>
			}
		`
	});

	const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), grainMaterial);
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

			renderer.setRenderTarget(renderTarget);
			renderer.render(scene, camera);

			grainMaterial.uniforms.tDiffuse.value = renderTarget.texture;
			grainMaterial.uniforms.time.value = performance.now() / 1000;

			renderer.setRenderTarget(null);
			renderer.render(orthoScene, orthoCamera);
		},

		setEnabled(val) { enabled = val; },

		resize(w, h) { renderTarget.setSize(w, h); }
	};
}
