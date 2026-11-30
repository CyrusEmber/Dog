import * as THREE from 'three';

const time = { value: 0 };
let _enabled = true;

export function setStopMotionEnabled(val) { _enabled = val; }
export function updateStopMotionTime(t)   { if (_enabled) time.value = t; }

export function createStopMotionMaterial(baseColor) {
	return new THREE.ShaderMaterial({
		glslVersion: THREE.GLSL3,
		uniforms: {
			time,
			baseColor:     { value: new THREE.Color(baseColor) },
			lightDir:      { value: new THREE.Vector3(0.5, 1, 0.5).normalize() },
			jitterAmount:  { value: 0.002 }
		},

		vertexShader: `
			varying vec3 vNormal;
			varying vec2 vUv;
			uniform float time;
			uniform float jitterAmount;

			float hash(vec2 p) {
				return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
			}

			void main() {
				vNormal = normalize(mat3(modelMatrix) * normal);
				vUv = uv;

				vec3 pos = position;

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
				float NdotL = dot(normalize(vNormal), lightDir);
				float light;
				if (NdotL > 0.5)      light = 1.0;
				else if (NdotL > 0.0) light = 0.6;
				else                  light = 0.3;

				vec3 color = baseColor * light;
				color = floor(color * 16.0) / 16.0;

				gl_FragColor = vec4(color, 1.0);
				#include <colorspace_fragment>
			}
		`
	});
}
