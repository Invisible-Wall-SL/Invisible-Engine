/**
 * The pack's program. `PackMesh` has already bent, turned and projected the wrapper on the CPU;
 * this stage lights it as shiny foil (with a crinkle that moves the highlight), draws the dotted
 * slice guide and the glowing cut along the tear line, and the light pouring out of the opening.
 *
 * `aCut` is the vertex's signed distance from the tear line in px (negative in the strip above it),
 * `aU` its place across the pack (0..1), `aPart` 0 for the body and 1 for the strip.
 */

export const PACK_VERTEX = /* glsl */ `
in vec2 aPosition;
in vec3 aUvq;
in vec3 aNormal;
in vec3 aEye;
in float aCut;
in float aU;
in float aPart;

out vec3 vUvq;
out vec3 vNormal;
out vec3 vEye;
out float vCut;
out float vU;
out float vPart;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main(void)
{
    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    vUvq = aUvq;
    vNormal = aNormal;
    vEye = aEye;
    vCut = aCut;
    vU = aU;
    vPart = aPart;
}
`;

export const PACK_FRAGMENT = /* glsl */ `
precision highp float;

in vec3 vUvq;
in vec3 vNormal;
in vec3 vEye;
in float vCut;
in float vU;
in float vPart;

out vec4 finalColor;

uniform sampler2D uArt;

uniform vec4 uArtUv;     // the art's frame in its source: u0, v0, u1, v1
uniform vec3 uLight;     // direction the light comes FROM, normalised
uniform vec4 uSlice;     // guide on (0..1), unused, pack width px, time s
uniform vec4 uCut;       // the slice so far as a span across the pack: from, to (0..1); the pack's alpha
uniform vec4 uGlowColor; // rgb, opening strength 0..1
uniform vec4 uPack;      // strip alpha, crinkle 0..1, shine 0..1, pack height px

float hash(vec2 p)
{
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 19.19);
    return fract(p.x * p.y);
}

float noise(vec2 p)
{
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main(void)
{
    vec2 uv = vUvq.xy / vUvq.z;
    vec4 color = texture(uArt, mix(uArtUv.xy, uArtUv.zw, uv));
    if (color.a <= 0.0)
    {
        finalColor = vec4(0.0);
        return;
    }
    vec3 base = color.rgb / color.a;

    vec2 crinkleAt = uv * vec2(7.0, 10.0);
    vec2 bump = vec2(noise(crinkleAt) - 0.5, noise(crinkleAt + 17.0) - 0.5) * 0.3;
    bump += vec2(noise(crinkleAt * 3.1 + 5.0) - 0.5, noise(crinkleAt * 3.1 + 31.0) - 0.5) * 0.12;
    bump *= uPack.y;
    vec3 n = normalize(vNormal + vec3(bump, 0.0));
    vec3 v = normalize(vEye);
    vec3 l = normalize(uLight);
    vec3 r = reflect(-v, n);
    float diffuse = 0.55 + 0.45 * max(dot(n, l), 0.0);
    float spec = pow(max(dot(r, l), 0.0), 9.0);
    float streak = pow(max(0.0, 1.0 - abs(r.x * 1.4 + uv.y * 0.6 - 0.35) * 3.0), 4.0);
    base = base * diffuse + (spec * 0.42 + streak * 0.2) * uPack.z;

    float guide = uSlice.x;
    bool cutHere = uCut.y > uCut.x && vU >= uCut.x && vU <= uCut.y;
    float cutDist = abs(vCut);
    if (guide > 0.0 && !cutHere)
    {
        float dash = step(0.5, fract(vU * uSlice.z / 12.0 - uSlice.w * 0.8));
        float line = (1.0 - smoothstep(1.0, 2.2, cutDist)) * dash;
        float pulse = 0.65 + 0.35 * sin(uSlice.w * 5.0);
        base = mix(base, vec3(1.0), line * guide * pulse);
    }
    if (cutHere)
    {
        float edge = 1.0 - smoothstep(0.0, 6.0, cutDist);
        float halo = exp(-cutDist / 10.0) * 0.6;
        base += uGlowColor.rgb * (edge * 1.4 + halo);
    }

    float open = uGlowColor.a;
    if (open > 0.0 && vPart < 0.5)
    {
        float pour = exp(-max(vCut, 0.0) / (uPack.w * 0.06));
        base += uGlowColor.rgb * pour * open * 0.9;
    }

    float alpha = color.a * uCut.z * (vPart > 0.5 ? uPack.x : 1.0);
    finalColor = vec4(min(base, vec3(1.0)) * alpha, alpha);
}
`;
