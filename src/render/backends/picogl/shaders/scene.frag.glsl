#version 300 es
precision highp float;

// UNTEXTURED pairs with the vertex shaders' variant of that name: their v_textureId is always 0,
// so only the untextured path is compiled.
in vec3 v_worldPos;
// LOBBY_EFFECTS pairs with scene-effects.vert.glsl, which only the lobby draws with. The other scenes
// compile none of what it guards, so their pixels cost nothing more.
#ifdef LOBBY_EFFECTS
in vec3 v_normal;
uniform vec4 u_animParams;
// u_animParams.x: LOBBY_EFFECT in lobbyConstants.ts.
const float EFFECT_STATUE = 15.0;
const float EFFECT_STAR_BELT = 17.0;
const float EFFECT_PIER_REFLECTIONS = 19.0;
const float EFFECT_CONTACT = 20.0;
// The belt's mesh alpha, STAR_BELT_ALPHA in lobbyEffectConfig.ts, divided out so the debug control scales it.
const float STAR_BELT_ALPHA = 0.34;
#endif
#ifndef UNTEXTURED
in vec2 v_texCoord;
flat in float v_textureId;
uniform highp sampler2DArray u_textures;
uniform float u_hasTextures;
#endif
in vec4 v_color;
uniform float u_currentTick;
uniform float u_colorBanding;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_discardAlpha;

// Keep palette gamma fixed: using the brightness slider as an exponent reverses it.
const float OSRS_PALETTE_GAMMA = 0.6;
const float DEFAULT_BRIGHTNESS = 0.6;

out vec4 fragColor;

vec3 adjustContrast(vec3 color, float contrast) {
    return (color - 0.5) * contrast + 0.5;
}

vec3 adjustSaturation(vec3 color, float saturation) {
    float gray = dot(color, vec3(0.299, 0.587, 0.114));
    return mix(vec3(gray), color, saturation);
}

#ifdef LOBBY_EFFECTS
vec3 skySeed(vec2 cell) {
    vec3 seed = fract(cell.xyx * vec3(0.1031, 0.11369, 0.13787));
    seed += dot(seed, seed.yzx + 19.19);
    return fract((seed.xxy + seed.yzz) * seed.zyx);
}

// Keep a few bright giants among much smaller, more numerous stars. There
// is no constant contribution between stars, even in the densest patches.
float starlight(vec2 p) {
    vec3 r = skySeed(floor(p));
    vec2 d = fract(p) - (0.18 + 0.64*r.xy);
    float radius = 0.022 + 0.047*r.z*r.z;
    float width = length(fwidth(p));
    float variance = radius*radius + 0.082*width*width;
    float strength = r.z*r.z*r.z*r.z;
    return exp2(-dot(d,d)/variance) * (radius*radius/variance) * strength*strength;
}
#endif

void main() {
    vec4 outColor;
#ifdef LOBBY_EFFECTS
    bool statue = u_animParams.x == EFFECT_STATUE && u_animParams.y > 0.0;
    vec3 n;
    if (statue) {
        // Use the posed triangle, before a texture discard can split the quad.
        vec3 face = cross(dFdx(v_worldPos), dFdy(v_worldPos));
        n = face * inversesqrt(max(dot(face, face), 1e-16));
    }
#endif

#ifndef UNTEXTURED
    if (v_textureId > 0.0 && u_hasTextures > 0.5) {
        vec3 texCoord = vec3(v_texCoord, v_textureId);
        vec4 texColor = texture(u_textures, texCoord).bgra;
        // Match RuneLite's textured-face alpha semantics (gpu/frag.glsl): any texel
        // that is not fully opaque is discarded, and the surviving texture alpha is
        // forced to 1.0 so the mesh's per-vertex (v_color.a) alpha is the sole source
        // of translucency for the fragment. As there, the test reads the base level
        // with an explicit LOD, so neither mip blending nor anisotropic taps feed it:
        // mobile GPUs can filter fully opaque texels to just under 1.0 at grazing
        // angles, which discarded most of a distant opaque surface such as lava.
        if (textureLod(u_textures, texCoord, 0.0).a < 1.0) {
            discard;
        }
        texColor.a = 1.0;
        outColor = pow(texColor, vec4(vec3(OSRS_PALETTE_GAMMA), 1.0)) * vec4(v_color.rgb, v_color.a);
        if (u_discardAlpha > 0.5 && outColor.a < 0.01) {
            discard;
        }
    } else
#endif
    {
        outColor = v_color;
        if (u_discardAlpha > 0.5 && outColor.a < 0.01) {
            discard;
        }
    }
#ifdef LOBBY_EFFECTS
    if (u_animParams.x == EFFECT_STAR_BELT) {
        float stars = starlight(v_normal.xy) + 0.51*starlight(v_normal.xy*2.0 + 7.0);
        // Tiles above the glass: the lattice position over its cells per tile.
        float altitude = v_normal.y / u_animParams.y;
        float night = 1.0-smoothstep(0.0,34.0,abs(altitude+12.0));
        float pin = min(0.96, 1.87*stars*v_normal.z);
        // One stationary sub-level of dither keeps the low-contrast sky continuous.
        float noise = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))-0.5;
        vec3 sky = (vec3(33.0,41.0,51.0) + 3.0*noise)/255.0;
        float strength = 0.34 * night * (1.0-pin);
        outColor.rgb = (sky*strength + vec3(0.84,0.91,1.0)*pin) / max(0.001,strength+pin);
        outColor.a *= (strength + pin) * (1.0-smoothstep(37.0,51.0,abs(altitude))) / STAR_BELT_ALPHA;
        // Below the horizon, only outside the rim of the 25-tile floor.
        float radius = length(v_worldPos.xy)/max(0.001,v_worldPos.z);
        if (altitude < 0.0) outColor.a *= smoothstep(22.8,25.5,radius);
    }
    if (u_animParams.x == EFFECT_PIER_REFLECTIONS) {
        // Only inside it.
        float radius = length(v_worldPos.xy)/max(0.001,v_worldPos.z);
        outColor.a *= 1.0-smoothstep(22.5,24.9,radius);
    }
    if (u_animParams.x == EFFECT_CONTACT) {
        float r = dot(v_normal.xy,v_normal.xy);
        outColor.a *= 1.0 - smoothstep(0.03,1.0,r);
    }
    if (statue) {
        float lift = max(0.0, u_animParams.y - 1.0);
        float front = abs(dot(n, normalize(v_worldPos)));
        // One high, soft key from just east of south for the entire arc.
        vec3 source = normalize(vec3(0.09, -0.55, 0.83));
        float sky = max(0.0, dot(n, source));
        float rim = 1.0 - smoothstep(0.15, 0.67, front);
        float key = smoothstep(-0.16, 1.0, dot(n, source));
        vec3 pigment = outColor.rgb;
        float value = max(pigment.r, max(pigment.g, pigment.b));
        float pale = smoothstep(0.49, 0.98, value);
        float grazing = rim * key * (1.0 - pale);
        vec3 shine = vec3(0.16, 0.169, 0.178) * key * (1.0 + 0.1*grazing);
        // Dark material absorbs more of the key. Keep its hue and brighten
        // it with the selection, not with a pale coat over every facet.
        float reflectance = 0.65 + 0.35*smoothstep(0.23, 0.52, value);
        vec3 lit = pigment * (0.91 + 0.235*sky*reflectance - 0.15*pale);
        // Leave headroom for vivid painted details like eyes. Rim light
        // catches dark facets more strongly than already bright planes.
        float second = max(min(pigment.r, pigment.g), min(max(pigment.r, pigment.g), pigment.b));
        float vivid = smoothstep(0.59, 0.69, value - second);
        float paint = smoothstep(0.12, 0.40, value - min(pigment.r, min(pigment.g, pigment.b)));
        lit *= 1.0 - 0.18 * pale * smoothstep(0.28, 0.49, value - second);
        vec3 edge = (0.038 + rim) * shine * (1.0 - 0.29*sky*sky);
        // Restrict the brightest glints to side facets: broad, upward-facing
        // planes already have skylight and don't need a second highlight.
        float side = 1.0 - 0.78 * smoothstep(0.68, 0.96, n.z);
        edge *= side;
        float bounce = key * (0.12 + 0.39*sky);
        lit += (edge + vec3(0.096, 0.10, 0.105) * bounce * (1.0 - pale))
            * (1.0 - 0.79*pigment) * (1.0 - 0.46*pale) * (1.0 - 0.72*paint) * reflectance;
        float limit = 0.445 + 0.555 * smoothstep(0.44, 0.93, second);
        limit += 0.016 * key * (1.0 - pale) * (0.32 + 0.68*side);
        lit *= limit / max(limit, dot(lit, vec3(0.213, 0.715, 0.072)));
        lit += vivid * pigment * 0.8;
        // More exposure from the front, never a colored wash or added white.
        // Reserve headroom for pale stone and strongly lit faces.
        float bright = max(max(lit.r,lit.g),lit.b);
        float exposure = (0.85 + 0.34 * front) * (1.0 - 0.52 * smoothstep(0.57, 0.95, bright));
        outColor.rgb = mix(pigment, lit * (1.0 + lift * exposure), v_normal.y * min(1.0, u_animParams.y));
    }
#endif
    outColor.rgb *= u_brightness / DEFAULT_BRIGHTNESS;
    outColor.rgb = adjustContrast(outColor.rgb, u_contrast);
    outColor.rgb = adjustSaturation(outColor.rgb, u_saturation);

    outColor.rgb = round(outColor.rgb * u_colorBanding) / u_colorBanding;
    fragColor = outColor;
}
