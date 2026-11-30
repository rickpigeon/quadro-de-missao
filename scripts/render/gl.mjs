/**
 * Lancer Stelar Map: WebGL2 renderer of the round bodies (planets, moons, stars, pulsars, black holes).
 *
 * Every body is one quad. The fragment shader ray-casts a unit sphere (orthographic view), turns the
 * surface normal into the body's own frame (axial tilt + spin) and paints a procedural surface from
 * 3D noise, so a planet really turns, its clouds drift on their own, and day and night follow the star.
 * Nothing is baked into textures: changing a colour or the seed is free.
 *
 * Output is premultiplied alpha on a transparent canvas laid over the 2D background canvas.
 */

const VERT = `#version 300 es
in vec2 aPos;
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uR;
uniform float uExtent;
out vec2 vP;
void main() {
  vP = aPos * uExtent;
  vec2 px = uCenter + vec2(aPos.x, -aPos.y) * uR * uExtent;
  vec2 clip = (px / uRes) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vP;
out vec4 outColor;

uniform int uKind;      // 0 planet, 1 star, 2 neutron, 3 black hole
uniform int uSv;        // planet surface programme
uniform float uTime;
uniform float uRot;
uniform float uCloudRot;
uniform float uSeed;
uniform float uTilt;
uniform float uPx;
uniform float uExtent;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform vec3 uAtmo;
uniform float uAtmoStr;
uniform float uClouds;
uniform float uEmit;
uniform float uGlow;
uniform float uSpikes;
uniform vec3 uLight;
uniform vec4 uRing;     // on, inner, outer, inclination (rad)
uniform vec3 uRingC;
uniform float uSel;     // highlight 0..1

float h31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float n000 = h31(i);
  float n100 = h31(i + vec3(1.0, 0.0, 0.0));
  float n010 = h31(i + vec3(0.0, 1.0, 0.0));
  float n110 = h31(i + vec3(1.0, 1.0, 0.0));
  float n001 = h31(i + vec3(0.0, 0.0, 1.0));
  float n101 = h31(i + vec3(1.0, 0.0, 1.0));
  float n011 = h31(i + vec3(0.0, 1.0, 1.0));
  float n111 = h31(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
             mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
}

float fbm(vec3 p, int oct) {
  float s = 0.0;
  float a = 0.5;
  float n = 0.0;
  for ( int i = 0; i < 7; i++ ) {
    if ( i >= oct ) break;
    s += a * vnoise(p);
    n += a;
    p = p * 2.03 + vec3(13.1, 7.7, 3.3);
    a *= 0.5;
  }
  return s / n;
}

float ridged(vec3 p, int oct) {
  float s = 0.0;
  float a = 0.5;
  float n = 0.0;
  for ( int i = 0; i < 6; i++ ) {
    if ( i >= oct ) break;
    float v = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    s += a * v * v;
    n += a;
    p = p * 2.07 + vec3(5.3, 1.9, 8.1);
    a *= 0.5;
  }
  return s / n;
}

/* Distance to the nearest feature point (craters, crystal facets); id = hash of that cell. */
float worley(vec3 p, out float id) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float d = 8.0;
  id = 0.0;
  for ( int z = -1; z <= 1; z++ )
  for ( int y = -1; y <= 1; y++ )
  for ( int x = -1; x <= 1; x++ ) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 c = i + g;
    vec3 o = vec3(h31(c), h31(c + 17.3), h31(c + 41.7));
    vec3 r = g + o - f;
    float dd = dot(r, r);
    if ( dd < d ) { d = dd; id = h31(c + 7.1); }
  }
  return sqrt(d);
}

vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
vec3 rotZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
float lum(vec3 c) { return max(c.r, max(c.g, c.b)); }

int octaves() {
  if ( uPx < 14.0 ) return 3;
  if ( uPx < 50.0 ) return 4;
  if ( uPx < 140.0 ) return 5;
  return 6;
}

/* Surface of a planet at body-frame direction q. */
void surface(vec3 q, int oct, vec3 so, out vec3 alb, out vec3 emi, out float water, out float nightOnly) {
  emi = vec3(0.0);
  water = 0.0;
  nightOnly = 0.0;
  float lat = q.y;
  if ( uSv == 0 || uSv == 1 || uSv == 2 || uSv == 6 ) {
    float h = fbm(q * 2.1 + so, oct);
    float sea = uSv == 1 ? 0.6 : (uSv == 2 ? 0.44 : (uSv == 6 ? 0.47 : 0.52));
    if ( h < sea ) {
      float depth = (sea - h) / sea;
      alb = mix(uC1 * 1.35 + vec3(0.02, 0.06, 0.06), uC1 * 0.55, smoothstep(0.0, 0.3, depth));
      water = 1.0;
    } else {
      float t = (h - sea) / (1.0 - sea);
      float m = fbm(q * 6.0 + so * 1.7, max(oct - 1, 2));
      alb = mix(uC2, uC3, smoothstep(0.2, 0.85, t + (m - 0.5) * 0.5));
      alb = mix(vec3(0.76, 0.7, 0.52), alb, smoothstep(0.0, 0.05, t));
      if ( uSv == 6 ) alb = mix(alb, uC3, smoothstep(0.3, 0.7, m) * 0.7);
    }
    float capAt = uSv == 6 ? 0.5 : 0.8;
    float ice = smoothstep(capAt, capAt + 0.1, abs(lat) + (h - 0.5) * 0.3);
    alb = mix(alb, vec3(0.92, 0.95, 1.0), ice);
    water *= 1.0 - ice;
  }
  else if ( uSv == 3 ) {
    float h = fbm(q * 2.4 + so, oct);
    float dunes = sin(q.y * 34.0 + fbm(q * 4.0 + so, 3) * 9.0) * 0.5 + 0.5;
    alb = mix(uC1, uC2, smoothstep(0.35, 0.7, h));
    alb = mix(alb, uC3, smoothstep(0.66, 0.85, h));
    alb *= 0.9 + 0.12 * dunes;
    alb = mix(alb, vec3(0.95, 0.92, 0.86), smoothstep(0.9, 0.97, abs(lat)));
  }
  else if ( uSv == 4 ) {
    float h = fbm(q * 3.0 + so, oct);
    alb = mix(uC2, uC1, h);
    alb = mix(alb, uC3, smoothstep(0.62, 0.82, fbm(q * 7.0 + so, 3)) * 0.45);
    float id;
    float w = worley(q * 4.5 + so, id);
    float bowl = 1.0 - smoothstep(0.0, 0.3, w);
    float rim = smoothstep(0.26, 0.33, w) * (1.0 - smoothstep(0.33, 0.46, w));
    alb *= 1.0 - bowl * 0.28 * step(0.45, id);
    alb += rim * 0.07 * step(0.45, id);
    if ( oct >= 4 ) {
      float w2 = worley(q * 11.0 + so * 1.3, id);
      alb *= 1.0 - (1.0 - smoothstep(0.0, 0.25, w2)) * 0.18 * step(0.5, id);
    }
  }
  else if ( uSv == 5 ) {
    float h = fbm(q * 2.5 + so, oct);
    alb = mix(uC2, uC1, smoothstep(0.3, 0.72, h));
    float r = ridged(q * 4.0 + so, 4);
    alb = mix(alb, uC3, smoothstep(0.8, 0.95, r) * 0.8);
  }
  else if ( uSv == 7 ) {
    float h = fbm(q * 2.6 + so, oct);
    alb = mix(uC1, uC3, smoothstep(0.4, 0.75, h) * 0.7);
    float r = ridged(q * 3.4 + so + vec3(0.0, uTime * 0.015, 0.0), 4);
    float glow = smoothstep(0.76, 0.97, r);
    float pulse = 0.72 + 0.28 * sin(uTime * 1.7 + h * 12.0);
    emi = uC2 * glow * pulse * 1.7 * uEmit;
    alb = mix(alb, uC2 * 0.35, glow * 0.5);
  }
  else if ( uSv == 8 ) {
    float t = fbm(q * vec3(2.0, 5.0, 2.0) + so + vec3(uTime * 0.01, 0.0, 0.0), oct);
    float b = sin(q.y * 9.0 + t * 7.0);
    alb = mix(uC2, uC1, b * 0.5 + 0.5);
    alb = mix(alb, uC3, smoothstep(0.62, 0.9, t));
  }
  else if ( uSv == 9 ) {
    float h = fbm(q * 2.0 + so, oct);
    float lon = atan(q.z, q.x);
    float la = asin(clamp(q.y, -1.0, 1.0));
    vec2 g = vec2(lon * 20.0, la * 20.0);
    vec2 gf = abs(fract(g) - 0.5);
    float lines = smoothstep(0.455, 0.5, max(gf.x, gf.y));
    float blocks = h31(vec3(floor(g), 3.0) + so);
    float dense = smoothstep(0.35, 0.7, h);
    alb = mix(uC2, uC1, blocks * 0.6 + 0.2);
    alb = mix(alb, uC1 * 1.3, lines * 0.4);
    alb = mix(alb, uC1 * 0.6, smoothstep(0.55, 0.7, h) * 0.5);
    emi = uC3 * (lines * 0.55 + step(0.82, blocks) * 0.35) * dense * uEmit;
    nightOnly = 1.0;
  }
  else if ( uSv == 10 ) {
    float h = fbm(q * 2.0 + so, oct);
    alb = mix(uC3, uC1, h);
    float r = ridged(q * 2.2 + so, 5);
    float crack = smoothstep(0.7, 0.86, r);
    float core = smoothstep(0.86, 0.96, r);
    alb *= 1.0 - crack * 0.85;
    emi = uC2 * (crack * 0.9 + core * 2.2) * (0.8 + 0.2 * sin(uTime * 2.0 + h * 20.0)) * uEmit;
  }
  else if ( uSv == 11 ) {
    float id;
    float w = worley(q * 4.0 + so, id);
    alb = mix(uC1, uC2, id) * (0.55 + 0.6 * smoothstep(0.0, 0.7, w));
    emi = uC3 * pow(max(1.0 - w, 0.0), 7.0) * (0.6 + 0.4 * sin(uTime * 2.0 + id * 6.28)) * 0.8;
    water = 0.6;
  }
  else {
    bool ice = uSv == 15;
    float warp = fbm(vec3(q.x * 1.6, q.y * 6.0, q.z * 1.6) + so, oct);
    float bands = q.y * (ice ? 5.0 : 9.0) + warp * (ice ? 1.3 : 2.7);
    float b = sin(bands * 3.1416) * 0.5 + 0.5;
    float b2 = sin(bands * 7.1 + 1.3) * 0.5 + 0.5;
    alb = mix(uC2, uC1, b);
    alb = mix(alb, uC3, b2 * (ice ? 0.25 : 0.38));
    float lon0 = uSeed * 1.7;
    float lat0 = -0.35 + fract(uSeed * 0.37) * 0.3;
    vec3 sc = normalize(vec3(cos(lat0) * cos(lon0), sin(lat0), cos(lat0) * sin(lon0)));
    vec3 dq = q - sc;
    float sd = length(vec3(dq.x, dq.y * 1.7, dq.z));
    float spot = 1.0 - smoothstep(0.07, 0.15, sd + (fbm(q * 9.0 + so, 3) - 0.5) * 0.05);
    alb = mix(alb, mix(uC2, vec3(0.78, 0.38, 0.26), ice ? 0.0 : 0.55) * (ice ? 1.2 : 1.0), spot * 0.85);
    if ( uSv == 16 ) {
      emi = uC3 * smoothstep(0.55, 1.0, b) * 0.35 * uEmit;
      nightOnly = 0.5;
    }
  }
}

vec4 planet(vec2 p, float d) {
  vec3 L = normalize(uLight);
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  float zs = -10.0;
  vec3 so = vec3(uSeed * 7.13, uSeed * 3.71, uSeed * 5.17);
  if ( d < 1.0 ) {
    float z = sqrt(max(1.0 - d * d, 0.0));
    vec3 n = vec3(p, z);
    zs = z;
    vec3 qt = rotZ(n, -uTilt);
    vec3 q = rotY(qt, uRot);
    int oct = octaves();
    vec3 alb, emi;
    float water, nightOnly;
    surface(q, oct, so, alb, emi, water, nightOnly);
    float ndl = dot(n, L);
    float day = smoothstep(-0.12, 0.22, ndl);
    float diff = max(ndl, 0.0) * 0.96 + 0.035;
    col = alb * diff;
    if ( water > 0.0 ) {
      vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
      col += pow(max(dot(n, H), 0.0), 46.0) * 0.55 * water * day;
    }
    if ( uClouds > 0.001 ) {
      vec3 qc = rotY(qt, uCloudRot);
      float c = fbm(qc * 3.2 + so * 1.31 + vec3(0.0, 0.0, uTime * 0.008), max(oct - 1, 3));
      float th = 1.0 - uClouds * 0.72;
      float cov = smoothstep(th - 0.12, th + 0.08, c);
      col = mix(col, vec3(1.0) * (diff * 0.97 + 0.02), cov * 0.88);
      emi *= 1.0 - cov * 0.7;
    }
    float night = 1.0 - day;
    col += emi * mix(0.55 + 0.45 * night, night, nightOnly);
    float rim = pow(1.0 - z, 2.4);
    col += uAtmo * rim * uAtmoStr * (0.2 + 0.8 * smoothstep(-0.25, 0.5, ndl));
    col += vec3(0.25, 0.6, 1.0) * uSel * pow(1.0 - z, 3.0) * 0.6;
    alpha = clamp((1.0 - d) * uPx * 1.5, 0.0, 1.0);
    col *= alpha;
  }
  else {
    float r = d - 1.0;
    float facing = smoothstep(-0.35, 0.6, dot(normalize(vec3(p, 0.0)), L)) * 0.85 + 0.15;
    vec3 halo = uAtmo * uAtmoStr * exp(-r * 16.0) * facing * 0.9;
    halo += vec3(0.3, 0.7, 1.0) * uSel * exp(-r * 10.0) * 0.6;
    col = halo;
    alpha = clamp(lum(halo), 0.0, 1.0);
  }
  if ( uRing.x > 0.5 ) {
    vec3 axis = rotZ(rotX(vec3(0.0, 1.0, 0.0), uRing.w), uTilt);
    if ( abs(axis.z) > 0.001 ) {
      float zr = -(axis.x * p.x + axis.y * p.y) / axis.z;
      vec3 P = vec3(p, zr);
      float rr = length(P);
      if ( rr > uRing.y && rr < uRing.z && (d >= 1.0 || zr > zs) ) {
        float u = (rr - uRing.y) / (uRing.z - uRing.y);
        float bands = vnoise(vec3(rr * 18.0, uSeed, 0.0)) * 0.6 + vnoise(vec3(rr * 57.0, uSeed, 3.0)) * 0.4;
        float ra = smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.88, 1.0, u)) * (0.3 + 0.7 * bands);
        ra *= 1.0 - (1.0 - smoothstep(0.0, 0.035, abs(u - 0.63))) * 0.85;
        ra = clamp(ra * 0.95, 0.0, 1.0);
        float b = dot(P, L);
        float c = dot(P, P) - 1.0;
        float disc = b * b - c;
        float lit = 1.0;
        if ( disc > 0.0 && (-b + sqrt(disc)) > 0.0 && c > 0.0 && b < 0.0 ) lit = 0.1;
        vec3 rc = uRingC * lit * (0.45 + 0.55 * abs(dot(axis, L)) + 0.25);
        col = rc * ra + col * (1.0 - ra);
        alpha = ra + alpha * (1.0 - ra);
      }
    }
  }
  return vec4(col, alpha);
}

vec4 star(vec2 p, float d) {
  vec3 so = vec3(uSeed * 7.13, uSeed * 3.71, uSeed * 5.17);
  if ( d < 1.0 ) {
    float z = sqrt(max(1.0 - d * d, 0.0));
    vec3 n = rotY(vec3(p, z), uTime * 0.03);
    int oct = octaves();
    float g = fbm(n * 5.0 + so + vec3(0.0, uTime * 0.05, 0.0), oct);
    float g2 = fbm(n * 15.0 + so - vec3(uTime * 0.07), 3);
    float limb = 0.5 + 0.5 * pow(z, 0.55);
    vec3 col = mix(uC2, uC1, g * 0.85 + 0.15) * limb;
    col = mix(col, vec3(1.0), pow(z, 3.0) * 0.5);
    col *= 0.85 + g2 * 0.35;
    col = col * 1.15 + uC2 * (1.0 - z) * 0.3;
    float a = clamp((1.0 - d) * uPx * 1.5, 0.0, 1.0);
    vec3 rimGlow = uC2 * uGlow * 0.6;
    return vec4(mix(rimGlow, min(col, vec3(1.0)), a), 1.0 * max(a, lum(rimGlow)));
  }
  float r = d - 1.0;
  float ang = atan(p.y, p.x);
  float streams = fbm(vec3(cos(ang) * 1.8, sin(ang) * 1.8, uTime * 0.12) + so, 3);
  float glow = uGlow * (exp(-r * 2.4) * (0.5 + 0.5 * streams) * 0.95 + 0.2 / (1.0 + r * r * 1.3));
  float sp = 0.0;
  if ( uSpikes > 0.5 ) {
    float w = 30.0 / (1.0 + r * 0.5);
    sp = (exp(-abs(p.y) * w) + exp(-abs(p.x) * w)) * exp(-r * 1.35) * 0.5 * uGlow;
  }
  float tw = 0.94 + 0.06 * sin(uTime * 2.3 + uSeed);
  vec3 col = mix(uC1, uC2, clamp(r * 0.5, 0.0, 1.0)) * (glow + sp) * tw;
  col *= 1.0 - smoothstep(uExtent * 0.75, uExtent, d);
  col += vec3(0.3, 0.7, 1.0) * uSel * exp(-r * 6.0) * 0.5;
  return vec4(col, clamp(lum(col), 0.0, 1.0));
}

vec4 neutron(vec2 p, float d) {
  float beamA = uRot;
  vec2 dir = vec2(cos(beamA), sin(beamA));
  float along = abs(dot(p, dir));
  float across = abs(dot(p, vec2(-dir.y, dir.x)));
  float beam = exp(-across * across * 6.0 / (1.0 + along * 0.25)) * (1.0 - smoothstep(uExtent * 0.5, uExtent, along));
  float flick = 0.82 + 0.18 * sin(uTime * 31.0);
  float r = max(d - 1.0, 0.0);
  float glow = exp(-r * 1.6) * 0.9 + 0.25 / (1.0 + r * r * 0.4);
  vec3 col = uC2 * beam * 0.9 * flick + uC1 * glow * uGlow;
  if ( d < 1.0 ) col = mix(col, vec3(1.0), clamp((1.0 - d) * uPx, 0.0, 1.0));
  col *= 1.0 - smoothstep(uExtent * 0.8, uExtent, d);
  col += vec3(0.3, 0.7, 1.0) * uSel * exp(-r * 3.0) * 0.4;
  return vec4(col, clamp(lum(col), 0.0, 1.0));
}

vec4 blackhole(vec2 p, float d) {
  float ci = max(cos(uTilt), 0.1);
  vec2 dp = vec2(p.x, p.y / ci);
  float rr = length(dp);
  float inner = 1.55;
  float outer = 3.7;
  vec3 so = vec3(uSeed * 7.13, uSeed * 3.71, uSeed * 5.17);
  vec3 disk = vec3(0.0);
  if ( rr > inner && rr < outer ) {
    float t = (rr - inner) / (outer - inner);
    float ang = atan(dp.y, dp.x) - uTime * uRot * 0.9 / max(rr * rr * 0.25, 0.4);
    float sw = fbm(vec3(cos(ang) * rr * 1.4, sin(ang) * rr * 1.4, rr * 0.7) + so, 4);
    float streak = 0.55 + 0.9 * sw;
    float doppler = 1.0 + 0.65 * cos(atan(dp.y, dp.x));
    disk = mix(uC1 * 1.4, uC2, t) * pow(1.0 - t, 1.3) * streak * doppler * smoothstep(0.0, 0.12, t);
  }
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  // the far side of the disk, bent over the horizon
  float halo = exp(-abs(d - 1.32) * 7.5) * (0.55 + 0.45 * smoothstep(-0.2, 0.8, p.y / max(d, 0.001)));
  float hsw = fbm(vec3(cos(atan(p.y, p.x) * 1.0 + uTime * uRot * 0.4) * 2.0, sin(atan(p.y, p.x)) * 2.0, 1.0) + so, 3);
  vec3 lens = mix(uC1, uC2, 0.35) * halo * (0.5 + 0.7 * hsw) * 0.85;
  if ( d >= 1.0 ) {
    if ( dp.y > 0.0 ) col += disk;
    col += lens;
    alpha = clamp(lum(col), 0.0, 1.0);
  }
  else {
    col = vec3(0.0);
    alpha = clamp((1.0 - d) * uPx * 1.5, 0.0, 1.0);
    col += lens * (1.0 - alpha);
  }
  float ring = exp(-abs(d - 1.03) * 55.0);
  col += uC1 * ring * 1.2;
  if ( dp.y <= 0.0 ) col += disk;
  col *= 1.0 - smoothstep(uExtent * 0.85, uExtent, d);
  col += vec3(0.3, 0.7, 1.0) * uSel * exp(-abs(d - 1.0) * 6.0) * 0.4;
  alpha = max(alpha, clamp(lum(col), 0.0, 1.0));
  return vec4(min(col, vec3(1.0)), alpha);
}

void main() {
  vec2 p = vP;
  float d = length(p);
  if ( d > uExtent ) discard;
  vec4 c;
  if ( uKind == 0 ) c = planet(p, d);
  else if ( uKind == 1 ) c = star(p, d);
  else if ( uKind == 2 ) c = neutron(p, d);
  else c = blackhole(p, d);
  if ( c.a <= 0.002 ) discard;
  outColor = c;
}`;

const UNIFORMS = [
  "uRes", "uCenter", "uR", "uExtent", "uKind", "uSv", "uTime", "uRot", "uCloudRot", "uSeed", "uTilt", "uPx",
  "uC1", "uC2", "uC3", "uAtmo", "uAtmoStr", "uClouds", "uEmit", "uGlow", "uSpikes", "uLight", "uRing", "uRingC", "uSel"
];

export const KIND = { planet: 0, star: 1, neutron: 2, blackhole: 3 };

export class BodyGL {
  constructor(canvas) {
    this.canvas = canvas;
    this.ok = false;
    this.error = "";
    try {
      this.gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
      if ( !this.gl ) throw new Error("WebGL2 indisponível");
      this.build();
      this.ok = true;
    } catch ( err ) {
      this.error = String(err?.message ?? err);
      console.warn("lancer-stelar-map | WebGL off, using the 2D fallback:", this.error);
    }
    canvas.addEventListener("webglcontextlost", ev => {
      ev.preventDefault();
      this.ok = false;
    });
    canvas.addEventListener("webglcontextrestored", () => {
      try {
        this.build();
        this.ok = true;
      } catch ( err ) {
        this.ok = false;
      }
    });
  }

  build() {
    const gl = this.gl;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if ( !gl.getShaderParameter(sh, gl.COMPILE_STATUS) ) throw new Error(gl.getShaderInfoLog(sh) || "shader");
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if ( !gl.getProgramParameter(prog, gl.LINK_STATUS) ) throw new Error(gl.getProgramInfoLog(prog) || "link");
    this.prog = prog;
    this.u = Object.fromEntries(UNIFORMS.map(n => [n, gl.getUniformLocation(prog, n)]));
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;
  }

  begin(width, height) {
    if ( !this.ok ) return false;
    const gl = this.gl;
    if ( this.canvas.width !== width || this.canvas.height !== height ) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(this.u.uRes, width, height);
    return true;
  }

  clear(width, height) {
    if ( !this.ok ) return;
    this.begin(width, height);
  }

  /**
   * b = { kind, sv, x, y, r (px), extent, time, rot, cloudRot, seed, tilt, c1, c2, c3, atmo, atmoStr, clouds,
   *       emit, glow, spikes, light [x,y,z], ring [on, in, out, incl], ringC, sel }
   */
  draw(b) {
    const gl = this.gl;
    const u = this.u;
    gl.uniform2f(u.uCenter, b.x, b.y);
    gl.uniform1f(u.uR, b.r);
    gl.uniform1f(u.uExtent, b.extent);
    gl.uniform1i(u.uKind, b.kind);
    gl.uniform1i(u.uSv, b.sv ?? 0);
    gl.uniform1f(u.uTime, b.time ?? 0);
    gl.uniform1f(u.uRot, b.rot ?? 0);
    gl.uniform1f(u.uCloudRot, b.cloudRot ?? 0);
    gl.uniform1f(u.uSeed, b.seed ?? 0);
    gl.uniform1f(u.uTilt, b.tilt ?? 0);
    gl.uniform1f(u.uPx, b.r);
    gl.uniform3fv(u.uC1, b.c1);
    gl.uniform3fv(u.uC2, b.c2);
    gl.uniform3fv(u.uC3, b.c3 ?? b.c2);
    gl.uniform3fv(u.uAtmo, b.atmo ?? b.c1);
    gl.uniform1f(u.uAtmoStr, b.atmoStr ?? 0);
    gl.uniform1f(u.uClouds, b.clouds ?? 0);
    gl.uniform1f(u.uEmit, b.emit ?? 0);
    gl.uniform1f(u.uGlow, b.glow ?? 1);
    gl.uniform1f(u.uSpikes, b.spikes ? 1 : 0);
    gl.uniform3fv(u.uLight, b.light ?? [-0.5, 0.6, 0.7]);
    gl.uniform4fv(u.uRing, b.ring ?? [0, 0, 0, 0]);
    gl.uniform3fv(u.uRingC, b.ringC ?? [0.8, 0.75, 0.65]);
    gl.uniform1f(u.uSel, b.sel ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
