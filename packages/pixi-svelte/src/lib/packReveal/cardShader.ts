/**
 * The card's program: a thin box drawn by one mesh whose vertices `CardMesh` has already turned and
 * projected on the CPU. The vertex stage only places them; the fragment stage reads the face,
 * lights it from its turned normal and the eye, and draws the rarity tint and the foil.
 *
 * Faces (`aFace`): 0 the front, 1 the back, 2 the edge. Texture coordinates arrive as
 * `(u·q, v·q, q)` so the art stays perspective-correct across two triangles.
 */

export const CARD_VERTEX = /* glsl */ `
in vec2 aPosition;
in vec3 aUvq;
in vec3 aNormal;
in vec3 aEye;
in float aFace;

out vec3 vUvq;
out vec3 vNormal;
out vec3 vEye;
out float vFace;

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
    vFace = aFace;
}
`;

export const CARD_FRAGMENT = /* glsl */ `
precision highp float;

in vec3 vUvq;
in vec3 vNormal;
in vec3 vEye;
in float vFace;

out vec4 finalColor;

uniform sampler2D uFront;
uniform sampler2D uBack;
uniform sampler2D uFoilMask;

uniform vec4 uCard;      // width, height, corner radius (px), foil mask on (0 / 1)
uniform vec3 uLight;     // direction the light comes FROM, normalised
uniform vec4 uTint;      // back tint rgb, amount 0..1
uniform vec4 uGlow;      // rim glow rgb, strength 0..1
uniform vec4 uFoil;      // style (0 none, 1 holo, 2 glitter, 3 metal), strength, time (s), glare
uniform vec3 uEdge;      // the card stock's colour
uniform vec4 uMetal;     // metal foil rgb (w unused)
uniform vec4 uFrontUv;   // each texture's frame in its source: u0, v0, u1, v1
uniform vec4 uBackUv;
uniform vec4 uMaskUv;
uniform vec4 uColor;     // pixi's own: the node's tint and alpha, premultiplied

const float PI = 3.14159265;

float roundedBox(vec2 p, vec2 halfSize, float r)
{
    vec2 q = abs(p) - halfSize + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 hue(float h)
{
    vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    return k;
}

float hash(vec2 p)
{
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

vec3 screen(vec3 a, vec3 b)
{
    return 1.0 - (1.0 - a) * (1.0 - b);
}

void main(void)
{
    vec3 n = normalize(vNormal);
    vec3 v = normalize(vEye);
    vec3 l = normalize(uLight);
    vec3 r = reflect(-v, n);
    float diffuse = 0.62 + 0.38 * max(dot(n, l), 0.0);
    float spec = pow(max(dot(r, l), 0.0), 28.0);

    if (vFace > 1.5)
    {
        vec3 edge = uEdge * (0.55 + 0.45 * max(dot(n, l), 0.0)) + spec * 0.35;
        edge = mix(edge, uTint.rgb, uTint.a * 0.6) + uGlow.rgb * uGlow.a * 0.8;
        finalColor = vec4(min(edge, vec3(1.0)), 1.0) * uColor;
        return;
    }

    vec2 uv = vUvq.xy / vUvq.z;
    vec2 size = uCard.xy;
    vec2 px = (uv - 0.5) * size;
    float d = roundedBox(px, size * 0.5, uCard.z);
    float aa = clamp(0.5 - d, 0.0, 1.0);
    if (aa <= 0.0)
    {
        finalColor = vec4(0.0);
        return;
    }

    vec4 color;
    if (vFace < 0.5)
    {
        color = texture(uFront, mix(uFrontUv.xy, uFrontUv.zw, uv));
        vec3 base = color.a > 0.0 ? color.rgb / color.a : color.rgb;
        float style = uFoil.x;
        float strength = uFoil.y;
        float mask = uCard.w > 0.5 ? texture(uFoilMask, mix(uMaskUv.xy, uMaskUv.zw, uv)).r : 1.0;
        float k = strength * mask;
        if (style > 0.5 && k > 0.0)
        {
            float angle = r.x * 1.6 + r.y * 1.1;
            if (style < 1.5)
            {
                float h = fract(uv.x * 0.45 + uv.y * 0.75 + angle);
                float bands = 0.5 + 0.5 * sin((uv.x * 3.0 - uv.y * 4.0 + angle * 2.5) * PI * 2.0);
                float streak = pow(0.5 + 0.5 * sin((uv.x + uv.y * 0.35 + angle * 0.8) * PI * 9.0), 6.0);
                vec3 rainbow = hue(h) * (0.35 + 0.65 * bands) + streak * 0.35;
                base = mix(base, screen(base, rainbow), k * 0.8);
            }
            else if (style < 2.5)
            {
                vec2 grid = uv * size / 7.0;
                vec2 cell = floor(grid);
                float seed = hash(cell);
                vec2 spot = vec2(hash(cell + 7.1), hash(cell + 3.3)) * 0.6 + 0.2;
                float dot2 = 1.0 - smoothstep(0.0, 0.32, length(fract(grid) - spot));
                float phase = sin(seed * 60.0 + angle * 11.0 + uFoil.z * 2.0);
                float twinkle = step(0.62, seed) * pow(max(0.0, phase), 18.0) * dot2;
                vec3 sparkle = mix(vec3(1.0), hue(seed + angle * 0.3), 0.35) * twinkle * 1.8;
                vec3 sheen = hue(fract(angle * 0.6 + uv.y * 0.4)) * 0.18;
                base = base + (sparkle + sheen) * k;
            }
            else
            {
                float lum = dot(base, vec3(0.299, 0.587, 0.114));
                vec3 metal = uMetal.rgb * (0.45 + 0.9 * lum);
                float sweep = pow(max(0.0, 1.0 - abs(fract(angle * 0.5 + uv.x * 0.3 - uv.y * 0.3) - 0.5) * 4.0), 3.0);
                base = mix(base, metal + sweep * 0.6, k * 0.8);
            }
        }
        float glare = uFoil.w * pow(max(dot(r, l), 0.0), 6.0) * 0.35;
        base = base * diffuse + spec * 0.55 + glare;
        color = vec4(min(base, vec3(1.0)) * color.a, color.a);
    }
    else
    {
        color = texture(uBack, mix(uBackUv.xy, uBackUv.zw, uv));
        vec3 base = color.a > 0.0 ? color.rgb / color.a : color.rgb;
        float lum = dot(base, vec3(0.299, 0.587, 0.114));
        base = mix(base, uTint.rgb * (0.35 + 0.95 * lum), uTint.a);
        float rim = exp(d / max(4.0, min(size.x, size.y) * 0.035));
        base = base * diffuse + spec * 0.45 + uGlow.rgb * uGlow.a * rim;
        color = vec4(min(base, vec3(1.0)) * color.a, color.a);
    }
    finalColor = color * aa * uColor;
}
`;
