#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

// A bottle photo lit as glass. Port of the WebGL shader in apps/web/src/art/glass/GlassLayer.ts:
// lens (the photo bent through its own glass), a rim lit by the environment, a key light that
// follows the tilt, the glint bending round the curve, a liquid surface that stays level with
// the world, and dispersion for the top tiers. Applied as a layerEffect to the fitted photo, so
// the layer's bounds are the photo's own rect.

static float rimAt(float nz) { return pow(clamp(1.0 - nz, 0.0, 1.0), 3.4); }

[[ stitchable ]] half4 bottleGlass(float2 position, SwiftUI::Layer layer, float4 bounds,
                                   texture2d<half> normalsMap, texture2d<half> regionsMap,
                                   float2 tilt, float glint, float surface, float wave,
                                   half4 env, float envStrength, float dispersion, float time,
                                   float2 body, half4 juiceColor, float liquid) {
    constexpr sampler s(filter::linear, address::clamp_to_edge);
    float2 uv = (position - bounds.xy) / bounds.zw;
    half4 photo = layer.sample(position);
    if (photo.a < 0.004h) { return half4(0.0h); }
    float4 nm = float4(normalsMap.sample(s, uv));
    float3 n = normalize(nm.rgb * 2.0 - 1.0);
    float height = nm.a;
    float4 reg = float4(regionsMap.sample(s, uv));
    float isBody = reg.r;
    float cap = reg.g;
    float aspect = bounds.z / max(bounds.w, 1.0);

    // Lens.
    float2 bend = n.xy * 0.018 * (1.0 - height) * (1.0 - cap) * bounds.zw;
    half4 seen = layer.sample(position - bend);
    float4 base = float4(seen.a > 0.5h ? seen : photo);
    float3 rgb = base.a > 0.0 ? base.rgb / base.a : base.rgb;

    // Liquid.
    float3 juice = float3(juiceColor.rgb);
    float bodyH = max(body.y - body.x, 0.001);
    float fillY = body.x + bodyH * 0.1;
    float dx = (uv.x - 0.5) * aspect;
    float w = wave * 0.006 * sin(dx * 38.0 + time * 9.0) * sin(time * 3.1);
    float surfaceY = fillY + tan(surface) * dx + w;
    float below = smoothstep(surfaceY - 0.003, surfaceY + 0.003, uv.y);
    if (isBody > 0.5 && liquid > 0.0) {
        float3 empty = mix(float3(dot(rgb, float3(0.299, 0.587, 0.114))), rgb, 0.25) * 1.08 + 0.06;
        rgb = mix(rgb, mix(empty, rgb, below), liquid);
        float line = exp(-pow((uv.y - surfaceY) / 0.0045, 2.0));
        rgb += mix(juice, float3(1.0), 0.6) * line * 0.55 * liquid;
        rgb = mix(rgb, rgb * (0.82 + 0.3 * juice), below * 0.25 * liquid);
    }

    // Key light.
    float3 L = normalize(float3(-0.35 - tilt.x * 0.55, -0.45 - tilt.y * 0.4, 1.0));
    float3 H = normalize(L + float3(0.0, 0.0, 1.0));
    float spec = pow(max(dot(n, H), 0.0), mix(70.0, 26.0, cap)) * mix(0.55, 0.3, cap);

    // Rim, split by dispersion.
    float k = 0.035 * dispersion;
    float3 rim = float3(rimAt(n.z + k), rimAt(n.z), rimAt(n.z - k)) * float3(env.rgb) * envStrength * 0.45;

    // Glint.
    float3 glintRgb = float3(0.0);
    if (glint > -1.0) {
        float2 dir = float2(cos(0.31416), sin(0.31416));
        float pos = -0.4 + 1.8 * glint;
        float d = dot(float2(uv.x - pos, (uv.y - 0.5) / max(aspect, 0.01) * 0.5), dir) + n.x * 0.06;
        float sd = 0.012 * dispersion;
        glintRgb = float3(exp(-pow((d + sd) / 0.035, 2.0)), exp(-pow(d / 0.035, 2.0)), exp(-pow((d - sd) / 0.035, 2.0))) * 0.55;
    }

    float3 lit = rgb + rim + float3(spec) * (1.0 + 0.6 * dispersion) + glintRgb;
    float a = photo.a;
    return half4(half3(clamp(lit, 0.0, 1.0) * a), half(a));
}
