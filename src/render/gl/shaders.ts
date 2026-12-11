/**
 * GLSL ES 3.00 programs of the day-2 WebGL2 world layer. Every vertex shader maps tile space to the canvas with the
 * affine Projection the frame was built with (uOrigin = projection.tileToScreen(0, 0), uTilePx =
 * projection.lengthToScreen(1), CSS px), so the GL world and the 2D overlay share one camera (ARCH-16).
 *
 * W0 time-of-day light (GlRendererConfig.ambient): the lit draws (ground / rock, decals, blood, sprites) multiply
 * their colour by `uLit.rgb + lightMap x uLit.a` (ambient tint + the 1/4 light map x lightPickup, sampled at the
 * fragment); the light map, its bloom and the over prims are drawn with uLit = (1, 1, 1, 0) or not lit at all.
 */

/** Shared tile -> clip mapping. */
const TILE_TO_CLIP = `
uniform vec2 uOrigin;
uniform float uTilePx;
uniform vec2 uViewport;
vec4 tileToClip(vec2 tile) {
  vec2 css = uOrigin + tile * uTilePx;
  return vec4(css.x / uViewport.x * 2.0 - 1.0, 1.0 - css.y / uViewport.y * 2.0, 0.0, 1.0);
}
`;

/** W0 lit-surface multiplier (see the header): uLightMap = the 1/4 light map, uRes = drawing buffer size. */
const LIT = `
uniform sampler2D uLightMap;
uniform vec2 uRes;
uniform vec4 uLit;
vec3 litBy() {
  return uLit.rgb + texture(uLightMap, gl_FragCoord.xy / uRes).rgb * uLit.a;
}
`;

const NOISE = `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int k = 0; k < 3; k++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.7);
    a *= 0.5;
  }
  return s / 0.875;
}
`;

/**
 * Instanced textured quad: colour (mode 0), shadow (mode 1, MAX blend), fx glow (mode 2, additive). Mode 0 is lit
 * (W0): 2D-drawn fallback texels first get the temporary split toning (uTone = strength, pivot, width), then the
 * ambient light; the hit flash stays full white.
 */
export const SPRITE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iRect;
layout(location = 2) in vec4 iPivot;
layout(location = 3) in vec4 iUv;
layout(location = 4) in vec4 iParams;
uniform float uOutlinePx;
${TILE_TO_CLIP}
out vec2 vTex;
flat out vec4 vRect;
flat out vec4 vParams;
flat out float vTexPerCss;
flat out float vOutline;
void main() {
  float pad = iPivot.w * uOutlinePx / uTilePx;
  vec2 texPerTile = iUv.zw / iRect.zw;
  vec2 local = mix(vec2(-pad), iRect.zw + pad, aCorner);
  vec2 world = iRect.xy + local;
  float c = cos(iPivot.z);
  float s = sin(iPivot.z);
  vec2 d = world - iPivot.xy;
  world = iPivot.xy + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
  gl_Position = tileToClip(world);
  vTex = iUv.xy + local * texPerTile;
  vRect = iUv;
  vParams = iParams;
  vTexPerCss = texPerTile.x / uTilePx;
  vOutline = iPivot.w;
}
`;

export const SPRITE_FS = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uArray;
uniform sampler2D uFallback;
uniform vec2 uPageSize;
uniform vec2 uFallbackSize;
uniform int uMode;
uniform float uOutlinePx;
uniform vec3 uOutlineColor;
uniform vec3 uToneCool;
uniform vec3 uToneWarm;
uniform vec3 uTone;
${LIT}
in vec2 vTex;
flat in vec4 vRect;
flat in vec4 vParams;
flat in float vTexPerCss;
flat in float vOutline;
out vec4 outColor;
vec2 gx;
vec2 gy;
vec4 fetchTexel(vec2 t) {
  vec2 lo = vRect.xy;
  vec2 hi = vRect.xy + vRect.zw;
  float inside = step(lo.x, t.x) * step(t.x, hi.x) * step(lo.y, t.y) * step(t.y, hi.y);
  vec4 c = vParams.y < 0.5
    ? textureGrad(uArray, vec3(t / uPageSize, vParams.x), gx / uPageSize, gy / uPageSize)
    : textureGrad(uFallback, t / uFallbackSize, gx / uFallbackSize, gy / uFallbackSize);
  return c * inside;
}
void main() {
  gx = dFdx(vTex);
  gy = dFdy(vTex);
  vec4 c = fetchTexel(vTex);
  if (uMode == 0) {
    if (vParams.y > 0.5 && c.a > 0.0) {
      float l = dot(c.rgb / c.a, vec3(0.2126, 0.7152, 0.0722));
      vec3 hue = mix(uToneCool, uToneWarm, smoothstep(uTone.y - uTone.z, uTone.y + uTone.z, l));
      c.rgb *= mix(vec3(1.0), hue, uTone.x);
    }
    if (vOutline > 0.5) {
      float r = uOutlinePx * vTexPerCss;
      float a = 0.0;
      for (int k = 0; k < 8; k++) {
        float ang = float(k) * 0.7853982;
        a = max(a, fetchTexel(vTex + vec2(cos(ang), sin(ang)) * r).a);
      }
      c = c + vec4(uOutlineColor, 1.0) * a * (1.0 - c.a);
    }
    c.rgb *= litBy();
    c.rgb = mix(c.rgb, vec3(c.a), clamp(vParams.z, 0.0, 1.0));
    outColor = c;
  } else if (uMode == 1) {
    outColor = vec4(c.rg, 0.0, 0.0);
  } else {
    outColor = vec4(c.rgb * vParams.w, 0.0);
  }
}
`;

/**
 * Instanced procedural shapes: kind 0 blob, 1 ring, 2 beam, 3 bar (tile space). Lit by uLit (W0: blood decals); the
 * shadow / light-map / over passes draw them with uLit = (1, 1, 1, 0).
 */
export const PRIM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iA;
layout(location = 2) in vec4 iB;
layout(location = 3) in vec4 iColor;
${TILE_TO_CLIP}
out vec2 vLocal;
flat out vec4 vA;
flat out vec4 vB;
flat out vec4 vColor;
void main() {
  int kind = int(iB.x + 0.5);
  vec2 world;
  vA = iA;
  if (kind == 0) {
    vLocal = mix(-iA.zw, iA.zw, aCorner);
    world = iA.xy + vLocal;
  } else if (kind == 1) {
    float r = iA.z + iA.w;
    vLocal = mix(vec2(-r), vec2(r), aCorner);
    world = iA.xy + vLocal;
  } else if (kind == 2) {
    vec2 d = iA.zw - iA.xy;
    float len = max(length(d), 1e-4);
    vec2 t = d / len;
    vec2 n = vec2(-t.y, t.x);
    float hw = iB.z * 0.5;
    vLocal = vec2(mix(-hw, len + hw, aCorner.x), mix(-hw, hw, aCorner.y));
    world = iA.xy + t * vLocal.x + n * vLocal.y;
    vA = vec4(len, hw, 0.0, 0.0);
  } else {
    vLocal = aCorner * iA.zw;
    world = iA.xy + vLocal;
  }
  vB = iB;
  vColor = iColor;
  gl_Position = tileToClip(world);
}
`;

export const PRIM_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec4 vA;
flat in vec4 vB;
flat in vec4 vColor;
out vec4 outColor;
${LIT}
float falloff(float d, float hardness) {
  float aa = max(fwidth(d), 1e-4);
  float hard = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
  float soft = exp(-3.2 * d * d) * (1.0 - smoothstep(0.85, 1.0, d));
  return mix(soft, hard, hardness);
}
void main() {
  int kind = int(vB.x + 0.5);
  float a = 1.0;
  if (kind == 0) {
    a = falloff(length(vLocal / vA.zw), vB.y);
  } else if (kind == 1) {
    float hw = max(vA.w * 0.5, 1e-4);
    a = falloff(abs(length(vLocal) - vA.z) / hw, vB.y);
  } else if (kind == 2) {
    float along = max(max(-vLocal.x, vLocal.x - vA.x), 0.0);
    a = falloff(length(vec2(along, vLocal.y)) / max(vA.y, 1e-4), vB.y);
  }
  float alpha = vColor.a * a;
  outColor = vec4(vColor.rgb * litBy() * alpha, alpha);
}
`;

/** Full-screen triangle (no attributes). */
export const FULLSCREEN_VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(P[gl_VertexID], 0.0, 1.0);
}
`;

/**
 * Seamless ground splat + oblique rock heightfield. Ground point of a pixel = its tile point (z = 0); rocks are ray
 * marched along the view line {(u, v + z cot), z} from the top of the tallest rock down to the ground (first hit =
 * nearest to the south camera), then toon-shaded like the bake (develop.py bands) with fwidth silhouette lines.
 * W0:
 * - bare rock floor (terrain R = 0) = the 2D rockFloor family (grey strata, scree pebbles, hairline cracks, no grass);
 * - steel veins (B = TERRAIN_VEIN): a whole-tile tint, warped ore streaks with a rust halo (faded to their mean colour
 *   once a streak is narrower than about a pixel) and sparse deterministic glints (uGlint.x = the glint clock);
 * - south (camera-facing) cliff faces: basalt columnar jointing (columns, joints, per-column tone, weak layers);
 * - the whole pass is lit by the ambient tint + the light map, the ground sun shadow scaled by uSunShadow.
 */
export const GROUND_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec2 uOrigin;
uniform float uTilePx;
uniform vec2 uViewport;
uniform vec2 uMapSize;
uniform sampler2D uTerrain;
uniform sampler2D uShadow;
uniform float uCot;
uniform vec3 uSun;
uniform vec4 uRock;
uniform vec4 uRock2;
uniform vec4 uToon;
uniform vec3 uShadowMul;
uniform vec3 uLitMul;
uniform vec4 uGround;
uniform vec4 uGround2;
uniform float uSunShadow;
uniform vec4 uVein;
uniform vec4 uVein2;
uniform vec2 uGlint;
uniform vec4 uCliff;
uniform vec4 uCliff2;
uniform vec2 uCliffSouth;
uniform vec3 cVoid;
uniform vec3 cRockFloor;
uniform vec3 cRockFloorDark;
uniform vec3 cRockFloorLight;
uniform vec3 cRockFloorPebble;
uniform vec3 cRockFloorCrack;
uniform vec3 cSoil;
uniform vec3 cSoilDark;
uniform vec3 cSoilLight;
uniform vec3 cSoilGrass;
uniform vec3 cSoilPebble;
uniform vec3 cRock;
uniform vec3 cRockDark;
uniform vec3 cRockLight;
uniform vec3 cVein;
uniform vec3 cVeinDark;
uniform vec3 cVeinHi;
uniform vec3 cVeinOxide;
uniform vec3 cFloor;
uniform vec3 cSeam;
uniform vec3 cShadowTint;
out vec4 outColor;
${LIT}
${NOISE}
vec4 terr(vec2 q) {
  return texture(uTerrain, q / uMapSize);
}
float heightAt(vec2 q) {
  vec4 t = terr(q);
  if (t.g < uRock.y - 0.09) return 0.0;
  float occ = smoothstep(uRock.y, uRock.z, t.g + (vnoise(q * 3.1) - 0.5) * 0.16);
  if (occ <= 0.0) return 0.0;
  float ratio = t.a / max(t.g, 1e-3);
  return occ * (ratio * uRock.x + (vnoise(q * 2.3 + 5.0) - 0.5) * uRock.w);
}
vec3 toon(float s) {
  float soft = uToon.z;
  float b1 = smoothstep(uToon.x - soft, uToon.x + soft, s);
  float b2 = smoothstep(uToon.y - soft, uToon.y + soft, s);
  float lvl = b1 * uToon.w + b2 * (1.0 - uToon.w);
  return mix(uShadowMul, uLitMul, lvl);
}
/** Share of a thin line pattern that is drawn sharp: 1 while the line spans >= ~1 px, 0 once it is sub-pixel. */
float sharpShare(float aa, float width) {
  return 1.0 - smoothstep(0.35, 0.9, aa / max(width, 1e-3));
}
/** Basalt columnar jointing of a south cliff face (uCliff: column tiles, joint width, joint darken, tone jitter). */
vec3 basalt(vec3 surf) {
  float wob = (vnoise(vec2(surf.x * 1.1, surf.z * 4.0) + 13.0) - 0.5) * 2.0 * uCliff2.x;
  float cu = (surf.x + wob) / uCliff.x;
  float ci = floor(cu);
  float cf = fract(cu);
  float aa = max(fwidth(cu), 1e-4);
  float hw = 0.5 * uCliff.y;
  float joint = 1.0 - smoothstep(hw - aa, hw + aa, min(cf, 1.0 - cf));
  float sharp = sharpShare(aa, uCliff.y);
  joint = mix(uCliff.y, joint, sharp);
  float jitter = (hash12(vec2(ci, 3.7)) - 0.5) * uCliff.w;
  float layer = sin(surf.z * uCliff2.y * 6.2831853 + vnoise(vec2(surf.x * 0.8, surf.z * 2.0)) * 2.0) * uCliff2.z;
  vec3 c = mix(cRock, cRockLight, 0.4) + (cRockLight - cRockDark) * jitter;
  return c * (1.0 + layer * sharp) * (1.0 - uCliff.z * joint);
}
float veinTexel(ivec2 t) {
  float b = texelFetch(uTerrain, clamp(t, ivec2(0), ivec2(uMapSize) - 1), 0).b;
  return step(0.3, b) * step(b, 0.7);
}
/**
 * Bilinear per-tile vein flags (B = TERRAIN_VEIN) of a rock point; near = any vein flag among the 4 texels of its
 * cell (tile-coherent, 0 = no vein can show here).
 */
float veinShare(vec2 q, out float near) {
  vec2 g = q - 0.5;
  vec2 i = floor(g);
  vec2 f = g - i;
  ivec2 t = ivec2(i);
  float a = veinTexel(t);
  float b = veinTexel(t + ivec2(1, 0));
  float c = veinTexel(t + ivec2(0, 1));
  float d = veinTexel(t + ivec2(1, 1));
  near = max(max(a, b), max(c, d));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
/** Steel vein share of a rock point: the bilinear flags + noise warp (no tile squares). */
float veinMask(vec2 q, float share) {
  return smoothstep(0.3, 0.7, share + (vnoise(q * 2.7 + 41.0) - 0.5) * 0.35);
}
/**
 * Steel vein surface over base, like the 2D vein (host rock, rust fissures, dark iron crystal seams with a lit facet):
 * uVein = tile tint, seams / tile, seam width, warp; uVein2 = oxide, glint cells / tile, glint share, glint gain.
 */
vec3 vein(vec3 base, vec3 surf, float mask, out float glint) {
  vec3 host = mix(base, cVein, uVein.x);
  vec2 wq = surf.xy + (vec2(vnoise(surf.xy * 1.7 + 31.0), vnoise(surf.xy * 1.7 + 57.0)) - 0.5) * 2.0 * uVein.w;
  float sv = (wq.x * 0.62 + wq.y * 0.78 + surf.z * 0.9) * uVein.y;
  float fs = fract(sv) - 0.5;
  float d = abs(fs);
  float aa = max(fwidth(sv), 1e-4);
  float sw = uVein.z;
  float hw = 0.5 * sw;
  // Seams break into crystal runs / fissures along their length.
  float gate = smoothstep(0.42, 0.62, vnoise(wq * 1.9 + 71.0));
  float core = (1.0 - smoothstep(hw - aa, hw + aa, d)) * gate;
  float halo = smoothstep(hw - aa, hw + aa, d) * (1.0 - smoothstep(sw - aa, sw + aa, d)) * gate;
  float facet = 1.0 - smoothstep(0.0, 0.5 * hw + aa, abs(fs + 0.35 * hw));
  vec3 rusted = mix(host, cVeinOxide, uVein2.x);
  vec3 sharpCol = mix(mix(host, rusted, halo), mix(cVeinDark, cVeinHi, 0.55 * facet), core);
  float haloShare = clamp(2.0 * min(sw, 0.5) - sw, 0.0, 1.0 - sw);
  vec3 bandMean = host * (1.0 - sw - haloShare) + rusted * haloShare + mix(cVeinDark, cVeinHi, 0.12) * sw;
  vec3 meanCol = mix(host, bandMean, gate);
  float sharp = sharpShare(aa, sw);
  // Glints: sparse cells of the warped surface on the seams, each with its own phase of the shared glint clock.
  vec2 gq = vec2(wq.x, wq.y - surf.z) * uVein2.y;
  vec2 gi = floor(gq);
  vec2 gc = vec2(hash12(gi + 0.37), hash12(gi + 0.91)) * 0.5 + 0.25;
  float r = 0.11;
  float spot = 1.0 - smoothstep(0.3 * r, r, length(fract(gq) - gc));
  float pulse = pow(max(sin(6.2831853 * (uGlint.x + hash12(gi + 9.1))), 0.0), uGlint.y);
  float visible = smoothstep(0.8, 1.6, r / max(fwidth(gq.x), 1e-4));
  glint = step(hash12(gi + 5.3), uVein2.z) * spot * pulse * visible * uVein2.w * max(core, 0.3 * gate) * mask;
  return mix(base, mix(meanCol, sharpCol, sharp), mask);
}
void main() {
  vec2 css = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uViewport / uRes);
  vec2 p = (css - uOrigin) / uTilePx;
  if (p.x < 0.0 || p.y < 0.0 || p.x > uMapSize.x || p.y > uMapSize.y) {
    outColor = vec4(cVoid * litBy(), 1.0);
    return;
  }
  float hmax = uRock.x + uRock.w;
  float span = hmax * uCot;
  bool hit = false;
  vec3 surf = vec3(p, 0.0);
  float nearRock = max(max(terr(p).g, terr(p + vec2(0.0, span * 0.5)).g), terr(p + vec2(0.0, span)).g);
  if (nearRock > 0.01) {
    int steps = int(uRock2.x);
    float dy = span / float(steps);
    float prevY = p.y + span;
    for (int k = 0; k <= 32; k++) {
      if (k > steps) break;
      float y = p.y + span - float(k) * dy;
      float f = heightAt(vec2(p.x, y)) * uCot - (y - p.y);
      if (f >= 0.0) {
        float lo = y;
        float hi = k == 0 ? y : prevY;
        for (int r = 0; r < 4; r++) {
          float mid = 0.5 * (lo + hi);
          if (heightAt(vec2(p.x, mid)) * uCot - (mid - p.y) >= 0.0) lo = mid; else hi = mid;
        }
        float h = heightAt(vec2(p.x, lo));
        if (h > 0.004) {
          hit = true;
          surf = vec3(p.x, lo, h);
        }
        break;
      }
      prevY = y;
    }
  }
  vec3 col;
  if (hit) {
    float e = 0.07;
    float hx = heightAt(surf.xy + vec2(e, 0.0)) - heightAt(surf.xy - vec2(e, 0.0));
    float hy = heightAt(surf.xy + vec2(0.0, e)) - heightAt(surf.xy - vec2(0.0, e));
    vec3 n = normalize(vec3(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
    float top = smoothstep(0.55, 0.85, n.z);
    float strata = 0.5 + 0.5 * sin(surf.z * 26.0 + vnoise(vec2(surf.x * 1.7, surf.z * 6.0)) * 3.0);
    vec3 side = mix(cRock, cRockLight, 0.25 + 0.35 * strata);
    side = mix(side, basalt(surf), smoothstep(uCliffSouth.x, uCliffSouth.y, n.y));
    float grain = fbm(surf.xy * 1.3);
    vec3 topc = mix(cRock, cRockLight, 0.35 + 0.65 * grain);
    topc = mix(topc, cRockDark, smoothstep(0.55, 0.8, fbm(surf.xy * 0.7 + 4.0)) * 0.18);
    vec3 base = mix(side, topc, top);
    // Steel vein only in the cells touching a vein tile (tile-coherent branch). GL draws zoom >= 10 px / tile, so a
    // pixel next to that edge has share <= 0.1 and mask 0: every pixel the mask keeps has its 2x2 quad inside the
    // branch (valid fwidth), the rest keep base.
    float glint = 0.0;
    float near;
    float share = veinShare(surf.xy, near);
    if (near > 0.0) {
      float mask = veinMask(surf.xy, share);
      float g;
      vec3 v = vein(base, surf, mask, g);
      if (mask > 0.0) {
        base = v;
        glint = g;
      }
    }
    col = base * toon(clamp(dot(n, uSun), 0.0, 1.0));
    float sil = smoothstep(0.08, 0.16, fwidth(surf.y));
    float crease = smoothstep(0.25, 0.55, fwidth(n.z)) * 0.5;
    col *= 1.0 - uGround2.w * max(sil, crease);
    col += cVeinHi * glint;
  } else {
    float n1 = fbm(p * uGround.x);
    float n2 = fbm(p * uGround.x * 3.7 + 11.0);
    vec2 warp = (vec2(vnoise(p * 1.3), vnoise(p * 1.3 + 9.0)) - 0.5) * 2.0 * uGround.y;
    float soil = smoothstep(0.4, 0.6, terr(p + warp).r);
    // Bare rock floor: the 2D rockFloor family (grey strata bands, weathered light patches, hairline cracks).
    vec3 rockc = mix(cRockFloorDark, cRockFloor, smoothstep(0.3, 0.45, n1));
    rockc = mix(rockc, cRockFloorLight, smoothstep(0.58, 0.72, n1));
    rockc = mix(rockc, cRockFloorLight, smoothstep(0.62, 0.85, n2) * 0.5);
    float cn = vnoise(p * 1.6 + 7.0);
    float crack = 1.0 - smoothstep(0.0, fwidth(cn) * 1.2 + 0.004, abs(cn - 0.5));
    rockc = mix(rockc, cRockFloorCrack, crack * smoothstep(0.72, 0.8, vnoise(p * 0.9 + 21.0)));
    float n3 = fbm(p * 0.9 + 3.0);
    vec3 soilc = mix(cSoilDark, cSoil, smoothstep(0.25, 0.6, n1));
    soilc = mix(soilc, cSoilLight, smoothstep(0.6, 0.85, n2) * 0.5);
    soilc = mix(soilc, cSoilGrass, smoothstep(0.55, 0.75, n3) * 0.55);
    col = mix(rockc, soilc, soil);
    vec2 cp = p * 5.0;
    vec2 ci = floor(cp);
    if (hash12(ci) > uGround.z) {
      vec2 c = vec2(hash12(ci + 0.31), hash12(ci + 0.77)) * 0.6 + 0.2;
      float d = length(fract(cp) - c);
      vec3 pebble = mix(cRockFloorPebble, cSoilPebble, soil);
      col = mix(col, pebble, (1.0 - smoothstep(0.12, 0.2, d)) * (1.0 - 0.5 * soil));
      col = mix(col, col * 1.18, (1.0 - smoothstep(0.0, 0.08, length(fract(cp) - c + vec2(0.04, 0.05)))) * 0.5);
    }
    vec2 gp = p * 4.0;
    vec2 gi = floor(gp);
    if (hash12(gi + 3.3) > uGround.w) {
      vec2 g = fract(gp) - vec2(hash12(gi + 1.1), hash12(gi + 2.2)) * 0.5 - 0.25;
      float blade = (1.0 - smoothstep(0.02, 0.05, abs(g.x + g.y * 0.3))) * (1.0 - smoothstep(0.0, 0.22, abs(g.y + 0.1)));
      col = mix(col, cSoilGrass * 0.9, blade * (0.35 + 0.5 * soil) * soil);
    }
    ivec2 ti = ivec2(clamp(floor(p), vec2(0.0), uMapSize - 1.0));
    float fl = texelFetch(uTerrain, ti, 0).b;
    if (fl > 0.9) {
      vec2 f = fract(p);
      float seam = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
      vec3 plate = cFloor * (0.96 + 0.06 * hash12(vec2(ti))) * (0.97 + 0.05 * n2);
      col = mix(cSeam, plate, smoothstep(uGround2.x * 0.5, uGround2.x, seam));
    }
    float rockShadow = 0.0;
    int taps = int(uRock2.y);
    for (int k = 1; k <= 6; k++) {
      if (k > taps) break;
      float z = hmax * float(k) / float(taps + 1);
      vec2 q = p + uSun.xy / uSun.z * z;
      rockShadow = max(rockShadow, smoothstep(z - 0.05, z + 0.05, heightAt(q)));
    }
    float ao = smoothstep(0.05, 0.45, terr(p).g);
    vec2 sh = texture(uShadow, gl_FragCoord.xy / uRes).rg;
    float sun = max(sh.r, rockShadow);
    float contact = max(sh.g, ao * 0.8);
    vec3 k = 1.0 - (1.0 - cShadowTint) * (sun * uGround2.z * uSunShadow);
    k *= 1.0 - uGround2.y * contact;
    col *= k;
  }
  outColor = vec4(col * litBy(), 1.0);
}
`;

/** Separable 9-tap gaussian (5 linear fetches) of the light map. */
export const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uDir;
uniform vec2 uTargetSize;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uTargetSize;
  vec4 s = texture(uSrc, uv) * 0.227;
  s += (texture(uSrc, uv + uDir * 1.385) + texture(uSrc, uv - uDir * 1.385)) * 0.316;
  s += (texture(uSrc, uv + uDir * 3.231) + texture(uSrc, uv - uDir * 3.231)) * 0.070;
  outColor = s;
}
`;

/** Additive composite of the bloom (blurred light map) and the sharp light map over the world. */
export const COMPOSITE_FS = `#version 300 es
precision highp float;
uniform sampler2D uBloom;
uniform sampler2D uLight;
uniform vec2 uRes;
uniform vec2 uGain;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uBloom, uv).rgb * uGain.x + texture(uLight, uv).rgb * uGain.y;
  outColor = vec4(c, 0.0);
}
`;
