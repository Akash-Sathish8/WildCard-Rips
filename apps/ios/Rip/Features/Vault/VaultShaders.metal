#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// The vault's air: light pouring out of the open vault, and the smoke the blast leaves
// hanging in it. Noise-driven, so nothing loops or spins on a visible pattern.

static float hash21(float2 p) {
    p = fract(p * float2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}

static float vnoise(float2 p) {
    float2 i = floor(p);
    float2 f = fract(p);
    float2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + float2(1.0, 0.0));
    float c = hash21(i + float2(0.0, 1.0));
    float d = hash21(i + float2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

static float fbm(float2 p, int octaves) {
    float amp = 0.5;
    float sum = 0.0;
    // Start off-axis: the noise's grid never lines up with the screen's.
    p = float2(0.825 * p.x - 0.565 * p.y, 0.565 * p.x + 0.825 * p.y);
    for (int i = 0; i < octaves; i++) {
        sum += amp * vnoise(p);
        // Rotate as well as scale, so the octaves don't line up into a grid.
        p = float2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y) + float2(17.3, 9.1);
        amp *= 0.5;
    }
    return sum;
}

/// Centered coordinates where 1 is the edge of the vault's mouth.
static float2 mouthSpace(float2 position, float4 bounds, float mouth) {
    float2 uv = (position - bounds.xy - bounds.zw * 0.5) / (min(bounds.z, bounds.w) * 0.5);
    return uv / mouth;
}

/// Light from deep inside the vault: a hot core and wandering shafts that spill past the
/// mouth. Drawn additively, behind the bottle.
[[ stitchable ]] half4 vaultGlow(float2 position, half4 color, float4 bounds,
                                 float time, float light, float mouth, half4 tint,
                                 float caustic, half4 juiceColor, float floorY) {
    float2 p = mouthSpace(position, bounds, mouth);
    float r = length(p);
    float2 dir = p / max(r, 0.0001);

    float core = exp(-r * r * 2.1);
    float hotspot = exp(-r * r * 8.5);

    // Sampled around the circle rather than by angle: continuous all the way round.
    float broad = fbm(dir * 2.3 + float2(time * 0.045, -time * 0.03), 4);
    float fine = fbm(dir * 5.6 - float2(time * 0.07, time * 0.05) + 3.7, 3);
    float shafts = smoothstep(0.40, 0.74, broad * 0.72 + fine * 0.46);
    float shimmer = 0.72 + 0.28 * vnoise(float2(r * 5.0 - time * 0.55, broad * 9.0));
    float reach = smoothstep(3.3, 0.15, r);
    float rays = shafts * shimmer * reach * reach;

    // Dimmer once it leaves the vault.
    float inside = smoothstep(1.05, 0.95, r);
    float spill = mix(0.46, 1.0, inside);

    float3 c = float3(tint.rgb);
    float3 hot = mix(c, float3(1.0), 0.72);
    float3 col = c * (core * 0.85 + rays * 0.78 * spill) + hot * hotspot * 0.85;
    col = clamp(col * light, 0.0, 1.0);

    // Caustics: the vault's light through the bottle's juice, pooled at its foot (same as the
    // web's glow shader): a warped Voronoi net, bright where cells meet.
    if (caustic > 0.0) {
        float2 f = float2(p.x, (p.y - floorY) * 3.2);
        float pool = exp(-dot(f, f) / 0.16);
        float2 cq = float2(p.x * 4.2, (p.y - floorY) * 11.0);
        cq += (float2(fbm(cq * 0.55 + float2(time * 0.09, 0.0), 3), fbm(cq * 0.55 + float2(3.1, -time * 0.07), 3)) - 0.5) * 1.5;
        float2 cell = floor(cq);
        float f1 = 8.0, f2 = 8.0;
        for (int j = -1; j <= 1; j++) {
            for (int i = -1; i <= 1; i++) {
                float2 g = float2(float(i), float(j));
                float h = hash21(cell + g);
                float k = hash21(cell + g + 17.0);
                float2 o = 0.5 + 0.42 * sin(time * (0.35 + 0.25 * h) + 6.2831 * float2(h, k));
                float dd = length(g + o - fract(cq));
                if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) { f2 = dd; }
            }
        }
        float ridge = pow(1.0 - smoothstep(0.0, 0.26, f2 - f1), 2.4);
        ridge *= 0.45 + 0.75 * vnoise(cq * 0.8 + float2(time * 0.2, -time * 0.15));
        float3 juice = mix(float3(juiceColor.rgb), float3(1.0), 0.25);
        col += juice * pool * (0.05 + 0.9 * ridge * ridge) * caustic;
        col = clamp(col, 0.0, 1.0);
    }
    float a = max(col.r, max(col.g, col.b));
    return half4(half3(col), half(a));
}

/// What the blast leaves: smoke that rolls out of the mouth, rises and thins. It glows
/// from the fire that made it at first, then cools, and the vault lights it from behind.
/// Drawn over the bottle, under the door.
[[ stitchable ]] half4 vaultSmoke(float2 position, half4 color, float4 bounds,
                                  float time, float blast, float smoke, float light,
                                  float mouth, half4 tint) {
    float2 p = mouthSpace(position, bounds, mouth);
    float r = length(p);
    float t0 = max(blast, 0.0);

    float grow = 1.0 - exp(-t0 * 1.8);
    float2 q = p * 1.05;
    q.y += time * 0.07 + grow * 0.25;
    float2 warp = float2(fbm(q * 0.9 + float2(0.0, time * 0.06), 4),
                         fbm(q * 0.9 + float2(5.2, -time * 0.045), 4));
    float n = fbm(q + (warp - 0.5) * 2.1 + float2(time * 0.025, 0.0), 5);
    float body = smoothstep(1.0 + 1.6 * grow, 0.0, length(p + float2(0.0, 0.3 * grow)));
    float density = smoothstep(0.30, 0.72, n * (0.4 + 1.05 * body)) * smoothstep(0.0, 0.3, body);
    float alpha = clamp(density * smoke * 1.5, 0.0, 0.96);

    // Thin smoke lets the light through; thick smoke swallows it. Shafts from the vault
    // cut across it, and the fire that made it glows inside it for a moment longer.
    float thin = 1.0 - density * 0.62;
    float2 dir = p / max(r, 0.0001);
    float shaft = smoothstep(0.36, 0.80, fbm(dir * 2.3 + float2(time * 0.045, -time * 0.03), 4) * 0.72
                                       + fbm(dir * 5.6 - float2(time * 0.07, time * 0.05) + 3.7, 3) * 0.46);
    float reach = smoothstep(3.0, 0.2, r);
    float backlight = light * (exp(-r * r * 0.5) + 1.3 * exp(-r * r * 3.5) + shaft * reach * 0.42);
    float ember = exp(-t0 / 0.7) * exp(-r * r * 0.9) * (0.3 + 1.7 * n);
    float3 cool = mix(float3(0.50, 0.52, 0.51), float3(tint.rgb), 0.72);
    float grain = mix(0.28, 1.55, smoothstep(0.24, 0.74, n));
    float3 col = float3(0.026, 0.032, 0.030)
        + cool * backlight * (0.22 + 0.9 * thin) * grain
        + float3(1.0, 0.40, 0.11) * ember * (0.3 + 0.7 * thin) * 1.3;

    // Straight down the vault's throat it never quite closes over.
    alpha *= 1.0 - 0.4 * exp(-r * r * 3.0) * clamp(light, 0.0, 1.0);

    float3 rgb = clamp(col, 0.0, 1.0) * alpha;
    return half4(half3(rgb), half(alpha));
}
