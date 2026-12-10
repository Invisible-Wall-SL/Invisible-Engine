import { Geometry, Mesh, Shader, UniformGroup } from 'pixi.js';

const VERTEX = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;

out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main(void)
{
    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;

in vec2 vUV;

out vec4 finalColor;

uniform vec4 uBurst; // strength, time s, ray count, how far the rays reach (0..1)
uniform vec3 uBurstColor;

void main(void)
{
    vec2 p = vUV * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);
    float turn = uBurst.y * 0.35;
    float rays = pow(0.5 + 0.5 * sin(a * uBurst.z + turn * 3.0), 3.0);
    rays *= 0.6 + 0.4 * sin(a * (uBurst.z * 0.5 + 1.0) - turn * 5.0);
    float reach = 1.0 - smoothstep(0.08, max(0.1, uBurst.w), r);
    float core = exp(-r * r * 46.0);
    float halo = exp(-r * 4.5) * 0.45;
    float light = (core * 1.6 + halo + rays * reach * 0.75) * uBurst.x;
    light *= 1.0 - smoothstep(0.82, 1.0, r);
    vec3 color = mix(uBurstColor, vec3(1.0), clamp(core * 1.4, 0.0, 1.0)) * light;
    finalColor = vec4(color, 0.0);
}
`;

/**
 * Light bursting from a point: a hot core, a halo and slowly turning rays, drawn additively on one
 * quad of `size` px a side, centred on the mesh's origin.
 */
export class LightBurst extends Mesh<Geometry, Shader> {
	private readonly uniforms: UniformGroup;

	constructor(size: number, rays = 14) {
		const h = size / 2;
		const geometry = new Geometry({
			attributes: {
				aPosition: { buffer: new Float32Array([-h, -h, h, -h, h, h, -h, h]), format: 'float32x2' },
				aUV: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' },
			},
			indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
		});
		const uniforms = new UniformGroup({
			uBurst: { value: new Float32Array([0, 0, rays, 1]), type: 'vec4<f32>' },
			uBurstColor: { value: new Float32Array([1, 0.9, 0.7]), type: 'vec3<f32>' },
		});
		const shader = Shader.from({
			gl: { vertex: VERTEX, fragment: FRAGMENT, name: 'pack-reveal-burst' },
			resources: { burstUniforms: uniforms },
		});
		super({ geometry, shader });
		this.uniforms = uniforms;
		this.blendMode = 'add';
		this.visible = false;
	}

	/** `strength` 0 hides it; `reach` 0..1 is how far the rays run toward the quad's edge. */
	set(strength: number, time: number, reach = 1, color?: number): void {
		const burst = this.uniforms.uniforms.uBurst as Float32Array;
		burst[0] = Math.max(0, strength);
		burst[1] = time;
		burst[3] = reach;
		if (color !== undefined) {
			(this.uniforms.uniforms.uBurstColor as Float32Array).set([
				((color >> 16) & 255) / 255,
				((color >> 8) & 255) / 255,
				(color & 255) / 255,
			]);
		}
		this.visible = strength > 0.002;
	}
}
