import React, { useRef } from 'react';
import { toCanvas } from 'html-to-image';

interface CardFreezeEffectProps {
  frozen: boolean;
  refreshKey?: unknown;
  snapshotStyle?: Record<string, string>;
  onShatter?: () => void;
  className?: string;
}

type Impact = {
  x: number;
  y: number; // uv center
  r: number; // current hole radius
  target: number; // goal hole radius
  crack: number; // current crack reveal
  crackTarget: number; // goal crack reveal
  crackR: number; // crack-web radius
  flash: number; // flash decay 1 -> 0
  flashAt: number; // timestamp of last blow
  isCollapse?: boolean;
};

type Shard = {
  x: number;
  y: number; // spawn uv
  seed: number; // random seed
  born: number; // performance.now()
};

// WALNUT HANDLE + STEEL HEAD Hammer Cursor with recoil swing rot (26 degrees)
const HAMMER_NORMAL = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48' fill='none'><g transform='rotate(0, 14, 34)'><line x1='14' y1='34' x2='30' y2='18' stroke='%236b3f18' stroke-width='4' stroke-linecap='round' /><line x1='15' y1='33' x2='29' y2='19' stroke='%239c6a33' stroke-width='1.5' stroke-linecap='round' /><rect x='27' y='15' width='6' height='6' fill='%234a4f58' transform='rotate(45, 30, 18)' /><path d='M 20 14 L 34 28 L 38 24 L 24 10 Z' fill='%237d838d' stroke='%234a4f58' stroke-width='1.5' stroke-linejoin='round' /><path d='M 20 14 L 24 10 L 22 12 Z' fill='%23a7adb8' /><path d='M 34 28 L 38 24 L 39 25 L 35 29 Z' fill='%23a7adb8' /></g></svg>") 36 26, pointer`;

const HAMMER_RECOIL = `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48' fill='none'><g transform='rotate(26, 14, 34)'><line x1='14' y1='34' x2='30' y2='18' stroke='%236b3f18' stroke-width='4' stroke-linecap='round' /><line x1='15' y1='33' x2='29' y2='19' stroke='%239c6a33' stroke-width='1.5' stroke-linecap='round' /><rect x='27' y='15' width='6' height='6' fill='%234a4f58' transform='rotate(45, 30, 18)' /><path d='M 20 14 L 34 28 L 38 24 L 24 10 Z' fill='%237d838d' stroke='%234a4f58' stroke-width='1.5' stroke-linejoin='round' /><path d='M 20 14 L 24 10 L 22 12 Z' fill='%23a7adb8' /><path d='M 34 28 L 38 24 L 39 25 L 35 29 Z' fill='%23a7adb8' /></g></svg>") 36 26, pointer`;

const VERTEX_SHADER_SOURCE = `
  attribute vec2 position;
  varying vec2 v_uv;
  void main() {
    v_uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER_SOURCE = `
  precision mediump float;
  varying vec2 v_uv;

  uniform float u_progress;
  uniform float u_thaw;
  uniform float u_time;
  uniform sampler2D u_card;
  uniform sampler2D u_cardPrev;
  uniform float u_texMix;

  uniform vec4 u_chips[16]; // xy = center, z = radius, w = flash strength
  uniform int u_chipCount;
  uniform vec4 u_webs[16];  // xy = center, z = crack amount 0-1, w = crack radius
  
  uniform vec4 u_shards[24]; // xy = spawn, z = seed, w = age
  uniform int u_shardCount;

  uniform float u_aspect;

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  vec2 hash22(vec2 p) {
    float h1 = sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123;
    float h2 = sin(dot(p, vec2(269.5, 183.3))) * 43758.5453123;
    return fract(vec2(h1, h2));
  }

  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i + vec2(0.0, 0.0)), hash21(i + vec2(1.0, 0.0)), u.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    float frequency = 1.0;
    for (int i = 0; i < 3; i++) {
      value += amplitude * valueNoise(p * frequency);
      frequency *= 2.0;
      amplitude *= 0.5;
    }
    return value;
  }

  // Returns: x = edge distance, y = cell ID
  vec2 voronoi(vec2 p) {
    vec2 g = floor(p);
    vec2 f = fract(p);
    
    vec2 m_offset = vec2(0.0);
    vec2 m_cell = vec2(0.0);
    float m_dist = 8.0;
    
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 neighbor = vec2(float(x), float(y));
        vec2 point = hash22(g + neighbor);
        vec2 diff = neighbor + point - f;
        float d = dot(diff, diff);
        if (d < m_dist) {
          m_dist = d;
          m_offset = diff;
          m_cell = g + neighbor;
        }
      }
    }
    
    float m_edge_dist = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 neighbor = vec2(float(x), float(y));
        vec2 point = hash22(g + neighbor);
        vec2 diff = neighbor + point - f;
        if (dot(m_cell - (g + neighbor), m_cell - (g + neighbor)) > 0.0001) {
          float d = dot(0.5 * (m_offset + diff), normalize(diff - m_offset));
          m_edge_dist = min(m_edge_dist, d);
        }
      }
    }
    
    return vec2(m_edge_dist, hash21(m_cell));
  }

  float seedField(vec2 uv, vec2 seedPos, float aspect, float prog, float delay, float soft, float nAmp, float nVal, float span) {
    float lp = clamp((prog - delay) / span, 0.0, 1.0);
    lp = lp * lp * (3.0 - 2.0 * lp);
    float grow = mix(-0.18, 1.35, lp);
    float dist = length((uv - seedPos) * vec2(aspect, 1.0));
    return grow - dist * soft - nVal * nAmp;
  }

  // Pre-calculated heights for normal mapping
  float getIceHeight(vec2 uv, float nA, float nB, float nC, float setAmt) {
    if (setAmt < 0.02) return 0.0;
    
    vec2 pVor1 = uv * 8.0 + vec2(nA, nB) * 1.5;
    vec2 vor1 = voronoi(pVor1);
    
    vec2 pVor2 = uv * 18.0 + vec2(nB, nC) * 0.8;
    vec2 vor2 = voronoi(pVor2);
    
    float d1 = vor1.x;
    float d2 = vor2.x;
    
    float crackDepression = (1.0 - smoothstep(0.0, 0.08, d1)) * 0.25 + (1.0 - smoothstep(0.0, 0.04, d2)) * 0.08;
    
    float mottle = valueNoise(uv * 5.0 + vec2(nC, nA) * 0.2);
    float grain1 = hash21(floor(uv * 400.0));
    float grain2 = hash21(floor(uv * 200.0 + vec2(10.0)));
    
    float baseH = 0.4 + mottle * 0.12 + (grain1 * 0.01 + grain2 * 0.02);
    
    float bubbleNoise = fbm(uv * 45.0 + vec2(nB));
    float bubbles = smoothstep(0.77, 0.82, bubbleNoise) * 0.12;
    
    float dropletNoise = valueNoise(uv * 28.0 + vec2(0.0, -u_time * 0.3));
    float droplets = smoothstep(0.68, 0.74, dropletNoise) * 0.15;
    
    float h = baseH - crackDepression + bubbles + droplets;
    return max(0.0, h * setAmt);
  }

  void main() {
    // 1. Shared noise samples
    vec2 pA = v_uv * 4.0;
    vec2 pB = v_uv * 8.0 + vec2(1.7, 3.4);
    vec2 pC = v_uv * 16.0 - vec2(2.1, 7.8);
    float nA = fbm(pA);
    float nB = fbm(pB);
    float nC = fbm(pC);

    // 2. Cold and warm seed calculations
    vec2 coldSeeds[6];
    coldSeeds[0] = vec2(0.12, 0.22);
    coldSeeds[1] = vec2(0.88, 0.78);
    coldSeeds[2] = vec2(0.48, 0.52);
    coldSeeds[3] = vec2(0.22, 0.82);
    coldSeeds[4] = vec2(0.78, 0.18);
    coldSeeds[5] = vec2(0.62, 0.12);

    vec2 warmSeeds[6];
    warmSeeds[0] = vec2(0.32, 0.38);
    warmSeeds[1] = vec2(0.68, 0.62);
    warmSeeds[2] = vec2(0.08, 0.72);
    warmSeeds[3] = vec2(0.92, 0.28);
    warmSeeds[4] = vec2(0.42, 0.88);
    warmSeeds[5] = vec2(0.52, 0.18);

    float prog = clamp(u_progress - u_thaw * 1.12, 0.0, 1.0);
    
    float freezeField = -1.0;
    freezeField = max(freezeField, seedField(v_uv, coldSeeds[0], u_aspect, prog, 0.00, 0.55, 0.12, nA, 0.9));
    freezeField = max(freezeField, seedField(v_uv, coldSeeds[1], u_aspect, prog, 0.01, 0.50, 0.10, nB, 0.9));
    freezeField = max(freezeField, seedField(v_uv, coldSeeds[2], u_aspect, prog, 0.03, 0.65, 0.15, nC, 0.9));
    freezeField = max(freezeField, seedField(v_uv, coldSeeds[3], u_aspect, prog, 0.05, 0.45, 0.11, nA, 0.9));
    freezeField = max(freezeField, seedField(v_uv, coldSeeds[4], u_aspect, prog, 0.07, 0.55, 0.13, nB, 0.9));
    freezeField = max(freezeField, seedField(v_uv, coldSeeds[5], u_aspect, prog, 0.09, 0.50, 0.12, nC, 0.9));

    float meltField = -1.0;
    meltField = max(meltField, seedField(v_uv, warmSeeds[0], u_aspect, u_thaw * 1.12, 0.00, 0.24, 0.20, nB, 0.75));
    meltField = max(meltField, seedField(v_uv, warmSeeds[1], u_aspect, u_thaw * 1.12, 0.05, 0.28, 0.22, nC, 0.75));
    meltField = max(meltField, seedField(v_uv, warmSeeds[2], u_aspect, u_thaw * 1.12, 0.10, 0.22, 0.18, nA, 0.75));
    meltField = max(meltField, seedField(v_uv, warmSeeds[3], u_aspect, u_thaw * 1.12, 0.15, 0.30, 0.25, nB, 0.75));
    meltField = max(meltField, seedField(v_uv, warmSeeds[4], u_aspect, u_thaw * 1.12, 0.20, 0.26, 0.20, nC, 0.75));
    meltField = max(meltField, seedField(v_uv, warmSeeds[5], u_aspect, u_thaw * 1.12, 0.25, 0.25, 0.22, nA, 0.75));

    float coverage = freezeField - max(meltField, 0.0) * 0.35;

    // 3. Holes punching
    float cov = coverage;
    for (int i = 0; i < 16; i++) {
      if (i >= u_chipCount) break;
      vec4 chip = u_chips[i];
      if (chip.z > 0.0) {
        float dist = length((v_uv - chip.xy) * vec2(u_aspect, 1.0));
        float jag = chip.z - dist - 0.02 - (nC - 0.5) * 0.12 - (nB - 0.5) * 0.08;
        cov = mix(cov, -0.25, smoothstep(-0.025, 0.025, jag));
      }
    }

    float fingers = abs(nA - 0.5) * 2.0;
    float film = smoothstep(-0.08 - fingers * 0.04, 0.13 + fingers * 0.04, cov);
    
    // Thaw drains turbidity
    float rawSetAmt = smoothstep(0.05, 0.42, cov);
    float setAmt = mix(rawSetAmt, rawSetAmt * 0.65, u_thaw);

    // 4. Shards accumulation
    vec3 shardRgb = vec3(0.0);
    float shardAlpha = 0.0;
    for (int i = 0; i < 24; i++) {
      if (i >= u_shardCount) break;
      vec4 shard = u_shards[i];
      float age = shard.w;
      if (age > 1.05) continue;
      
      float sH1 = hash21(vec2(shard.z, 1.1));
      float sH2 = hash21(vec2(shard.z, 2.2));
      float sH3 = hash21(vec2(shard.z, 3.3));
      float sH4 = hash21(vec2(shard.z, 4.4));
      
      vec2 spawn = shard.xy;
      vec2 pos = spawn + vec2((sH1 - 0.5) * 0.5 * age, (0.10 + sH2 * 0.25) * age - 1.9 * age * age);
      float rot = (sH3 - 0.5) * 9.0 * age;
      
      vec2 diff = (v_uv - pos) * vec2(u_aspect, 1.0);
      float cosR = cos(-rot);
      float sinR = sin(-rot);
      vec2 rotDiff = vec2(diff.x * cosR - diff.y * sinR, diff.x * sinR + diff.y * cosR);
      
      float sz = 0.018 + 0.030 * sH4;
      float angle = atan(rotDiff.y, rotDiff.x);
      float bucket = floor((angle + 3.141592) / (2.0 * 3.141592) * 8.0);
      float edgeR = sz * (0.62 + 0.38 * hash21(vec2(bucket, shard.z)));
      
      float shardMask = smoothstep(edgeR, edgeR - 0.003, length(rotDiff));
      float fade = 1.0 - smoothstep(0.65, 1.05, age);
      shardMask *= fade;
      
      float sA = shardMask * 0.92;
      if (sA > 0.001) {
        vec4 sCol = mix(texture2D(u_cardPrev, pos), texture2D(u_card, pos), u_texMix);
        float sGrain = hash21(v_uv * 120.0);
        vec3 icyWhite = vec3(0.92, 0.96, 1.0) + sGrain * 0.04;
        vec3 sRgb = mix(sCol.rgb, icyWhite, 0.55);
        
        shardRgb = sRgb * sA + shardRgb * (1.0 - sA);
        shardAlpha = sA + shardAlpha * (1.0 - sA);
      }
    }

    // Early out: if no ice and no shards, render transparent
    if (film < 0.001 && shardAlpha < 0.001) {
      gl_FragColor = vec4(0.0);
      return;
    }

    // 5. Impact cracks (Voronoi reveals)
    float hit = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= u_chipCount) break;
      vec4 web = u_webs[i];
      float dist = length((v_uv - web.xy) * vec2(u_aspect, 1.0));
      float crackAmount = web.z;
      float crackR = web.w;
      float reach = crackR * crackAmount * (0.75 + 0.6 * nA);
      float hVal = smoothstep(reach, reach * 0.15, dist);
      hit = max(hit, hVal);
    }

    float d1 = 8.0;
    float cellId1 = 0.0;
    float d2 = 8.0;
    float cellId2 = 0.0;
    
    if (setAmt >= 0.02) {
      vec2 vor1 = voronoi(v_uv * 8.0 + vec2(nA, nB) * 1.5);
      d1 = vor1.x;
      cellId1 = vor1.y;
      
      vec2 vor2 = voronoi(v_uv * 18.0 + vec2(nB, nC) * 0.8);
      d2 = vor2.x;
      cellId2 = vor2.y;
    }

    float timed1 = smoothstep(cellId1 * 0.4, cellId1 * 0.4 + 0.14, prog);
    float timed2 = smoothstep(cellId2 * 0.4, cellId2 * 0.4 + 0.14, prog);
    float keep1 = step(hash21(vec2(cellId1)), 0.42);
    float keep2 = step(hash21(vec2(cellId2)), 0.14);

    float r1 = max(timed1 * keep1, hit) * setAmt;
    float r2 = max(timed2 * keep2, hit) * setAmt;

    float seam1 = 1.0 - smoothstep(0.0, 0.025 * (1.0 + hit * 0.9), d1);
    float seam2 = 1.0 - smoothstep(0.0, 0.012 * (1.0 + hit * 0.9), d2);

    float gate = step(0.38, valueNoise(v_uv * 16.0));
    float coarse_gate = mix(gate, 1.0, hit * 0.6);
    float fine_gate = max(gate, hit * 0.7);

    float crack1 = r1 * seam1 * coarse_gate;
    float crack2 = r2 * seam2 * fine_gate * step(hash21(v_uv * 3.5), 0.95);
    float crackVal = max(crack1, crack2);

    // 6. Normal computation & Refraction
    float h = getIceHeight(v_uv, nA, nB, nC, setAmt);
    float hx = getIceHeight(v_uv + vec2(0.002, 0.0), nA, nB, nC, setAmt);
    float hy = getIceHeight(v_uv + vec2(0.0, 0.002), nA, nB, nC, setAmt);
    vec3 normal = normalize(vec3(h - hx, h - hy, 0.002));

    // 7. Specular lighting (ice surface only)
    vec3 lightDir = normalize(vec3(1.0, 1.2, 2.2));
    vec3 viewDir = vec3(0.0, 0.0, 1.0);
    vec3 halfDir = normalize(lightDir + viewDir);
    float spec = pow(max(dot(normal, halfDir), 0.0), 30.0);
    float specStr = 0.55 * setAmt * (1.0 + hit * 0.5);

    float twinkle = sin(u_time * 7.5 + hash21(v_uv * 45.0) * 9.5) * 0.5 + 0.5;
    float glints = smoothstep(0.91, 0.97, fbm(v_uv * 135.0)) * twinkle * setAmt;

    float specVal = spec * specStr + glints * 0.45;

    // 8. Fracture flash and impact burst overlay
    float flashVal = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= u_chipCount) break;
      vec4 chip = u_chips[i];
      vec4 web = u_webs[i];
      float dist = length((v_uv - chip.xy) * vec2(u_aspect, 1.0));
      float flash = chip.w;

      float burst = smoothstep(web.w * 0.8, 0.0, dist) * flash * 0.55;
      float rimFlash = 0.0;
      if (chip.z > 0.0) {
        float jag = chip.z - dist - 0.02 - (nC - 0.5) * 0.12 - (nB - 0.5) * 0.08;
        rimFlash = smoothstep(-0.03, 0.0, jag) * (1.0 - smoothstep(0.0, 0.03, jag)) * flash * 0.75;
      }
      flashVal += burst + rimFlash;
    }

    // 9. Transparent ice compositing
    // Ice is a clear overlay — no card texture re-rendering.
    // Only frost surface effects are drawn: crystalline edges, cracks, specular, glints.

    // White crystal edge on advancing front
    float fringe = smoothstep(0.0, 0.04, cov) * (1.0 - smoothstep(0.04, 0.12, cov));
    float fringeVal = fringe * 0.30 * (0.8 + 0.2 * nA);

    // Crack glow
    float crackGlow = crackVal * 0.50;

    // Subtle frosted surface — faint white noise grain where ice is thick
    float grain = hash21(v_uv * 300.0) * 0.04 * setAmt;
    float mottle = valueNoise(v_uv * 6.0) * 0.06 * setAmt;

    // Combine all ice surface contributions (all white/clear)
    float iceIntensity = specVal + fringeVal + crackGlow + grain + mottle + flashVal;
    vec3 iceColor = vec3(0.95, 0.97, 1.0); // very slightly cool white

    // Ice alpha: thin transparent frost layer
    float iceAlpha = film * (0.12 + setAmt * 0.15 + iceIntensity * 0.7);
    iceAlpha = clamp(iceAlpha, 0.0, 0.85);

    // Premultiplied output for ice layer
    vec3 iceRgb = iceColor * iceIntensity * film;

    // 10. Shards overlay (premultiplied blend)
    float finalAlpha = clamp(iceAlpha + shardAlpha * (1.0 - iceAlpha), 0.0, 1.0);
    vec3 rgb = shardRgb + iceRgb * (1.0 - shardAlpha);

    gl_FragColor = vec4(rgb, finalAlpha);
  }
`;

export const CardFreezeEffect: React.FC<CardFreezeEffectProps> = ({
  frozen,
  refreshKey,
  snapshotStyle = {},
  onShatter,
  className = ''
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  
  // Prop->Ref Sync
  const frozenRef = useRef(frozen);
  const onShatterRef = useRef(onShatter);
  const snapshotStyleRef = useRef(snapshotStyle);
  
  frozenRef.current = frozen;
  onShatterRef.current = onShatter;
  snapshotStyleRef.current = snapshotStyle;

  // Refs for change tracking in render body
  const lastFrozenRef = useRef(frozen);
  const lastRefreshKeyRef = useRef(refreshKey);
  const triggerChangeRef = useRef<((f: boolean, rKey: unknown) => void) | null>(null);

  // Lazily construct the ref callback once and store in a ref
  const setCanvasRef = useRef<((canvas: HTMLCanvasElement | null) => void) | null>(null);
  if (!setCanvasRef.current) {
    let glCleanup: (() => void) | null = null;
    
    setCanvasRef.current = (canvas) => {
      if (canvas) {
        canvasRef.current = canvas;
        
        // Setup GL Context
        const gl = canvas.getContext('webgl', {
          alpha: true,
          premultipliedAlpha: true,
          antialias: true,
          powerPreference: 'low-power'
        });

        if (!gl) {
          console.error('WebGL not supported');
          return;
        }

        // State variables inside closure
        const state = {
          progress: frozenRef.current ? 1.0 : 0.0,
          thaw: frozenRef.current ? 0.0 : 1.0,
          time: 0,
          texMix: 1.0,
          impacts: [] as Impact[],
          shards: [] as Shard[],
          collapsing: false,
          collapseStepCount: 0,
          lastTime: performance.now(),
          lastBlowTime: 0,
          lastCollapseStepTime: 0,
          uploadGen: 0,
          activeTex: null as WebGLTexture | null,
          prevTex: null as WebGLTexture | null
        };

        // Resize handler
        let width = 0;
        let height = 0;
        const resize = () => {
          const rect = canvas.getBoundingClientRect();
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
          const w = Math.round(rect.width * dpr);
          const h = Math.round(rect.height * dpr);
          if (w !== width || h !== height) {
            canvas.width = w;
            canvas.height = h;
            width = w;
            height = h;
            gl.viewport(0, 0, w, h);
          }
        };
        resize();

        const resizeObserver = new ResizeObserver(() => {
          window.requestAnimationFrame(() => {
            if (canvasRef.current) resize();
          });
        });
        resizeObserver.observe(canvas);

        // Compile Shader Helper
        const compileShader = (source: string, type: number) => {
          const shader = gl.createShader(type);
          if (!shader) return null;
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            console.error('Shader compile error:', gl.getShaderInfoLog(shader));
            gl.deleteShader(shader);
            return null;
          }
          return shader;
        };

        const vs = compileShader(VERTEX_SHADER_SOURCE, gl.VERTEX_SHADER);
        const fs = compileShader(FRAGMENT_SHADER_SOURCE, gl.FRAGMENT_SHADER);
        const program = gl.createProgram();

        if (vs && fs && program) {
          gl.attachShader(program, vs);
          gl.attachShader(program, fs);
          gl.linkProgram(program);
          if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            console.error('Program link error:', gl.getProgramInfoLog(program));
          }
        }

        // Buffer Setup (Fullscreen Triangle)
        const vertices = new Float32Array([-1.0, -1.0, 3.0, -1.0, -1.0, 3.0]);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

        const posAttr = gl.getAttribLocation(program, 'position');
        gl.enableVertexAttribArray(posAttr);
        gl.vertexAttribPointer(posAttr, 2, gl.FLOAT, false, 0, 0);

        // Uniform Locations
        const uLoc = {
          progress: gl.getUniformLocation(program, 'u_progress'),
          thaw: gl.getUniformLocation(program, 'u_thaw'),
          time: gl.getUniformLocation(program, 'u_time'),
          card: gl.getUniformLocation(program, 'u_card'),
          cardPrev: gl.getUniformLocation(program, 'u_cardPrev'),
          texMix: gl.getUniformLocation(program, 'u_texMix'),
          aspect: gl.getUniformLocation(program, 'u_aspect'),
          chipCount: gl.getUniformLocation(program, 'u_chipCount'),
          shardCount: gl.getUniformLocation(program, 'u_shardCount')
        };

        const uChipsLocs = Array.from({ length: 16 }, (_, i) => gl.getUniformLocation(program, `u_chips[${i}]`));
        const uWebsLocs = Array.from({ length: 16 }, (_, i) => gl.getUniformLocation(program, `u_webs[${i}]`));
        const uShardsLocs = Array.from({ length: 24 }, (_, i) => gl.getUniformLocation(program, `u_shards[${i}]`));

        // Texture creation helper
        const createGLTexture = () => {
          const tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          return tex;
        };

        state.activeTex = createGLTexture();
        state.prevTex = createGLTexture();

        // Fallback gradient texture if DOM snapshotting is not ready
        const uploadFallbackGradient = (tex: WebGLTexture) => {
          const parent = canvas.parentElement;
          const cardFace = parent?.querySelector('.card-face') as HTMLElement;
          const targetElement = cardFace || parent;
          let stops = ['#4d238c', '#2f0f61'];
          if (targetElement) {
            const comp = getComputedStyle(targetElement);
            const bg = comp.backgroundImage || comp.backgroundColor;
            if (bg && bg !== 'none') {
              const hexMatches = bg.match(/#[0-9a-fA-F]{3,8}/g);
              const rgbMatches = bg.match(/rgb\([^)]+\)/g);
              if (hexMatches) stops = hexMatches;
              else if (rgbMatches) stops = rgbMatches;
            }
          }

          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = 1024;
          tempCanvas.height = 512;
          const ctx = tempCanvas.getContext('2d');
          if (ctx) {
            const grad = ctx.createLinearGradient(0, 0, 1024, 512);
            stops.forEach((s, idx) => grad.addColorStop(idx / (stops.length - 1 || 1), s));
            ctx.fillStyle = grad;
            ctx.fillRect(0, 0, 1024, 512);
            
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tempCanvas);
            gl.generateMipmap(gl.TEXTURE_2D);
          }
        };

        // Pure DOM Snapshot Logic
        const snapshot = () => {
          const parent = canvas.parentElement;
          if (!parent) return;

          const cardFace = parent.querySelector('.card-face') as HTMLElement;
          const targetElement = cardFace || parent;

          const currentGen = ++state.uploadGen;

          // Temp swap textures for crossfade
          const oldActive = state.activeTex;
          state.activeTex = state.prevTex;
          state.prevTex = oldActive;
          state.texMix = 0.0;

          const styleOverride = {
            borderRadius: '0px',
            transform: 'none',
            transition: 'none',
            ...snapshotStyleRef.current
          };

          toCanvas(targetElement, {
            filter: (node) => node !== canvas,
            pixelRatio: 3,
            style: styleOverride,
            fontEmbedCSS: ''
          })
            .then((snapCanvas) => {
              if (currentGen !== state.uploadGen) return;

              // Rescale to 1024x512 power-of-two texture canvas for WebGL1 mipmapping
              const scaledCanvas = document.createElement('canvas');
              scaledCanvas.width = 1024;
              scaledCanvas.height = 512;
              const sCtx = scaledCanvas.getContext('2d');
              if (sCtx) {
                sCtx.drawImage(snapCanvas, 0, 0, 1024, 512);
              }

              const texSource = sCtx ? scaledCanvas : snapCanvas;

              gl.bindTexture(gl.TEXTURE_2D, state.activeTex);
              gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texSource);
              gl.generateMipmap(gl.TEXTURE_2D);

              if (currentGen === 1) {
                gl.bindTexture(gl.TEXTURE_2D, state.prevTex);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, texSource);
                gl.generateMipmap(gl.TEXTURE_2D);
                state.texMix = 1.0;
              }
              kick();
            })
            .catch((err) => {
              console.warn('DOM Snapshot failed, falling back to gradient', err);
              if (currentGen !== state.uploadGen) return;

              if (state.activeTex) uploadFallbackGradient(state.activeTex);
              if (currentGen === 1 && state.prevTex) {
                uploadFallbackGradient(state.prevTex);
                state.texMix = 1.0;
              }
              kick();
            });
        };

        // Initial snapshot
        snapshot();

        // Analytical Newton-invert for thaw easing (0.5t + 0.5t^3)
        const invertThaw = (p: number) => {
          let t = p;
          for (let i = 0; i < 4; i++) {
            const val = 0.5 * t + 0.5 * t * t * t - p;
            const deriv = 0.5 + 1.5 * t * t;
            t = t - val / deriv;
          }
          return Math.max(0.0, Math.min(1.0, t));
        };

        // Ease-out-cubic
        const easeOutCubic = (t: number) => 1.0 - Math.pow(1.0 - t, 3.0);

        // Timers and Animation Loop
        let animationFrameId = 0;
        let isVis = true;
        let isIntersecting = true;
        let frameCount = 0;

        const updatePhysics = (dt: number, timeNow: number) => {
          // 1. Texture crossfade transition (~450ms ease-out)
          if (state.texMix < 1.0) {
            state.texMix += dt / 0.45;
            if (state.texMix > 1.0) state.texMix = 1.0;
          }

          // 2. Freeze/thaw phase transition timelines
          const isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          
          if (isReducedMotion) {
            state.progress = frozenRef.current ? 1.0 : 0.0;
            state.thaw = frozenRef.current ? 0.0 : 1.0;
          } else {
            if (frozenRef.current) {
              if (state.thaw > 0.0) {
                // Mid-thaw refreeze: invert analytically
                const effProg = Math.max(0.0, Math.min(1.0, state.progress - state.thaw * 1.12));
                state.thaw = 0.0;
                state.progress = effProg;
              }
              if (state.progress < 1.0) {
                // Animate progress 0 -> 1 over 1500ms
                // Invert cubic easing to find matching t
                let tFreeze = 1.0 - Math.pow(1.0 - state.progress, 1.0 / 3.0);
                tFreeze += dt / 1.5;
                if (tFreeze >= 1.0) {
                  state.progress = 1.0;
                } else {
                  state.progress = easeOutCubic(tFreeze);
                }
              }
            } else {
              // Thaw phase
              if (state.progress > 0.0 && state.thaw === 0.0) {
                // Mid-freeze unfreeze: join thaw timeline at matching coverage
                state.thaw = invertThaw(state.progress / 1.12);
              }
              if (state.thaw < 1.0) {
                // Animate thaw 0 -> 1 over 1600ms
                let tThaw = invertThaw(state.thaw);
                tThaw += dt / 1.6;
                if (tThaw >= 1.0) {
                  state.thaw = 1.0;
                  state.progress = 0.0;
                  // Thaw finished, clear all damages
                  state.impacts = [];
                  state.shards = [];
                  state.collapsing = false;
                  state.collapseStepCount = 0;
                } else {
                  state.thaw = 0.5 * tThaw + 0.5 * Math.pow(tThaw, 3.0);
                }
              }
            }
          }

          // 3. CPU impacts/shards animations
          const capImpactCount = state.impacts.length;
          for (let i = capImpactCount - 1; i >= 0; i--) {
            const imp = state.impacts[i];
            
            if (isReducedMotion) {
              imp.r = imp.target;
              imp.crack = imp.crackTarget;
              imp.flash = 0.0;
            } else {
              // Hole opening: tau = 70ms
              imp.r += (imp.target - imp.r) * (1.0 - Math.exp(-dt / 0.07));
              // Crack propagation: tau = 140ms
              imp.crack += (imp.crackTarget - imp.crack) * (1.0 - Math.exp(-dt / 0.14));
              // Flash decay: 260ms linear
              const age = (timeNow - imp.flashAt) / 1000.0;
              imp.flash = Math.max(0.0, 1.0 - age / 0.26);
            }

            // Remove healed impact (both target and current values are near 0)
            if (imp.target === 0.0 && imp.crackTarget === 0.0 && imp.r < 0.002 && imp.crack < 0.002) {
              state.impacts.splice(i, 1);
            }
          }

          // Shards age update
          for (let i = state.shards.length - 1; i >= 0; i--) {
            const shard = state.shards[i];
            const ageSec = (timeNow - shard.born) / 1000.0;
            if (ageSec > 1.05 || isReducedMotion) {
              state.shards.splice(i, 1);
            }
          }

          // 4. Natural Collapse check
          if (frozenRef.current && !state.collapsing && state.progress >= 0.99) {
            // Check grid broken fraction
            const aspect = wWidth / wHeight;
            let brokenCount = 0;
            const testPoints = 160;
            
            for (let gy = 0; gy < 10; gy++) {
              for (let gx = 0; gx < 16; gx++) {
                const tx = (gx + 0.5) / 16.0;
                const ty = (gy + 0.5) / 10.0;
                
                let isBroken = false;
                for (let k = 0; k < state.impacts.length; k++) {
                  const imp = state.impacts[k];
                  if (imp.target > 0.0) {
                    const dist = lengthAspect(tx, ty, imp.x, imp.y, aspect);
                    if (dist < imp.target * 0.95) {
                      isBroken = true;
                      break;
                    }
                  }
                }
                if (isBroken) brokenCount++;
              }
            }

            const frac = brokenCount / testPoints;
            if (frac >= 0.70) {
              state.collapsing = true;
              state.collapseStepCount = 0;
              state.lastCollapseStepTime = timeNow + 90.0; // delay first step slightly (180ms total)
            }
          }

          // Collapse step executor
          if (state.collapsing && frozenRef.current) {
            if (isReducedMotion) {
              // Resolve instantly
              state.collapsing = false;
              state.impacts = [];
              state.shards = [];
              onShatterRef.current?.();
            } else {
              const collapseDelta = timeNow - state.lastCollapseStepTime;
              const nextStepDelay = 90.0 + Math.random() * 130.0; // 90-220ms
              
              if (collapseDelta >= nextStepDelay) {
                state.lastCollapseStepTime = timeNow;
                executeCollapseStep(timeNow);
              }
            }
          }
        };

        const lengthAspect = (x1: number, y1: number, x2: number, y2: number, aspect: number) => {
          return Math.sqrt(Math.pow((x1 - x2) * aspect, 2) + Math.pow(y1 - y2, 2));
        };

        const executeCollapseStep = (timeNow: number) => {
          const aspect = wWidth / wHeight;
          
          // Find all non-broken sample points
          const icyPoints: { gx: number; gy: number; x: number; y: number; minDistToBroken: number }[] = [];
          const brokenPoints: { x: number; y: number }[] = [];
          
          for (let gy = 0; gy < 10; gy++) {
            for (let gx = 0; gx < 16; gx++) {
              const tx = (gx + 0.5) / 16.0;
              const ty = (gy + 0.5) / 10.0;
              
              let isBroken = false;
              for (let k = 0; k < state.impacts.length; k++) {
                const imp = state.impacts[k];
                if (imp.target > 0.0) {
                  const dist = lengthAspect(tx, ty, imp.x, imp.y, aspect);
                  if (dist < imp.target * 0.95) {
                    isBroken = true;
                    break;
                  }
                }
              }
              
              if (isBroken) {
                brokenPoints.push({ x: tx, y: ty });
              } else {
                icyPoints.push({ gx, gy, x: tx, y: ty, minDistToBroken: Infinity });
              }
            }
          }

          if (icyPoints.length === 0 || state.collapseStepCount >= 32) {
            // Fully collapsed
            state.collapsing = false;
            onShatterRef.current?.();
            return;
          }

          // Calculate distance to closest broken point for all icy points
          icyPoints.forEach((icy) => {
            if (brokenPoints.length === 0) {
              // If nothing is broken yet, distance is to the center
              icy.minDistToBroken = lengthAspect(icy.x, icy.y, 0.5, 0.5, aspect);
            } else {
              brokenPoints.forEach((br) => {
                const d = lengthAspect(icy.x, icy.y, br.x, br.y, aspect);
                if (d < icy.minDistToBroken) {
                  icy.minDistToBroken = d;
                }
              });
            }
          });

          // Sort by distance to broken rim (smallest first)
          icyPoints.sort((a, b) => a.minDistToBroken - b.minDistToBroken);

          // Select candidate: pick among the closest ones with some jitter
          const index = Math.min(icyPoints.length - 1, Math.floor(Math.random() * 3));
          const targetPoint = icyPoints[index];

          // Find nearest impact to nudge and grow, or push a new one
          let nearestImp: Impact | null = null;
          let nearestImpDist = Infinity;
          
          state.impacts.forEach((imp) => {
            const d = lengthAspect(targetPoint.x, targetPoint.y, imp.x, imp.y, aspect);
            if (d < nearestImpDist) {
              nearestImpDist = d;
              nearestImp = imp;
            }
          });

          const maxShatterStep = 0.08;
          if (nearestImp && nearestImpDist < (nearestImp as Impact).target + maxShatterStep) {
            // Creep outward (grow plate monotonically)
            const imp = nearestImp as Impact;
            imp.x = imp.x + (targetPoint.x - imp.x) * 0.20;
            imp.y = imp.y + (targetPoint.y - imp.y) * 0.20;
            imp.target = Math.max(imp.target + 0.07, nearestImpDist * 0.95);
            imp.target = Math.min(imp.target, 0.8);
            imp.crackR = Math.min(0.6, imp.crackR + 0.08);
          } else if (state.impacts.length < 16) {
            // Push new collapse impact (no flash, isCollapse = true)
            state.impacts.push({
              x: targetPoint.x,
              y: targetPoint.y,
              r: 0.0,
              target: 0.13 + Math.random() * 0.08,
              crack: 0.0,
              crackTarget: 1.0,
              crackR: 0.24 + Math.random() * 0.10,
              flash: 0.0,
              flashAt: timeNow,
              isCollapse: true
            });
          } else {
            // Fallback: widen nearest anyway
            const imp = state.impacts[0];
            imp.target = Math.min(imp.target + 0.08, 0.8);
          }

          // Spawn 2-4 shards
          const shardCount = Math.floor(2 + Math.random() * 3);
          for (let j = 0; j < shardCount; j++) {
            state.shards.push({
              x: targetPoint.x + (Math.random() - 0.5) * 0.08,
              y: targetPoint.y + (Math.random() - 0.5) * 0.08,
              seed: Math.random() * 1000.0,
              born: timeNow
            });
          }

          state.collapseStepCount++;
        };

        // Render loop variables
        let wWidth = canvas.width;
        let wHeight = canvas.height;

        const loop = (timeNow: number) => {
          if (!isVis || !isIntersecting) {
            animationFrameId = requestAnimationFrame(loop);
            return;
          }

          const dt = Math.max(0.001, Math.min(0.1, (timeNow - state.lastTime) / 1000.0));
          state.lastTime = timeNow;
          state.time += dt;

          updatePhysics(dt, timeNow);

          // Aspect correction
          wWidth = canvas.width;
          wHeight = canvas.height;
          const aspect = wWidth / (wHeight || 1);

          // Clear and Bind program
          gl.clearColor(0.0, 0.0, 0.0, 0.0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(program);

          // Uniform uploads
          gl.uniform1f(uLoc.progress, state.progress);
          gl.uniform1f(uLoc.thaw, state.thaw);
          gl.uniform1f(uLoc.time, state.time);
          gl.uniform1f(uLoc.texMix, state.texMix);
          gl.uniform1f(uLoc.aspect, aspect);

          // Bind textures
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, state.activeTex);
          gl.uniform1i(uLoc.card, 0);

          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, state.prevTex);
          gl.uniform1i(uLoc.cardPrev, 1);

          // Upload Impacts (u_chips & u_webs)
          gl.uniform1i(uLoc.chipCount, state.impacts.length);
          for (let i = 0; i < 16; i++) {
            if (i < state.impacts.length) {
              const imp = state.impacts[i];
              // vec4: xy center, z radius, w flash strength
              gl.uniform4f(uChipsLocs[i], imp.x, imp.y, imp.r, imp.isCollapse ? 0.0 : imp.flash);
              // vec4: xy center, z crack amount, w crack radius
              gl.uniform4f(uWebsLocs[i], imp.x, imp.y, imp.crack, imp.crackR);
            } else {
              gl.uniform4f(uChipsLocs[i], 0.0, 0.0, 0.0, 0.0);
              gl.uniform4f(uWebsLocs[i], 0.0, 0.0, 0.0, 0.0);
            }
          }

          // Upload Shards (u_shards)
          const liveShards = state.shards.slice(0, 24);
          gl.uniform1i(uLoc.shardCount, liveShards.length);
          for (let i = 0; i < 24; i++) {
            if (i < liveShards.length) {
              const sh = liveShards[i];
              const ageSec = (timeNow - sh.born) / 1000.0;
              // vec4: xy spawn uv, z seed, w age in seconds
              gl.uniform4f(uShardsLocs[i], sh.x, sh.y, sh.seed, ageSec);
            } else {
              gl.uniform4f(uShardsLocs[i], 0.0, 0.0, 0.0, 0.0);
            }
          }

          // Drawfullscreen triangle
          gl.drawArrays(gl.TRIANGLES, 0, 3);

          // Framerate throttling when settled (twinkle sparkle only needs 1/3 framerate)
          frameCount++;
          const settled =
            state.texMix >= 1.0 &&
            (state.progress === 1.0 || state.progress === 0.0) &&
            (state.thaw === 1.0 || state.thaw === 0.0) &&
            state.impacts.every((imp) => imp.r === imp.target && imp.crack === imp.crackTarget && imp.flash === 0.0) &&
            state.shards.length === 0;

          if (settled && state.progress === 1.0) {
            // Frozen & idle: render every 3rd frame
            if (frameCount % 3 === 0) {
              animationFrameId = requestAnimationFrame(loop);
            } else {
              // Skip physics update next frame, keep timeline steady
              state.lastTime = performance.now();
              animationFrameId = requestAnimationFrame((t) => {
                state.lastTime = t;
                loop(t);
              });
            }
          } else if (settled && state.progress === 0.0) {
            // Unfrozen & idle: cost zero (stop loop until kicked)
            animationFrameId = 0;
          } else {
            // Active animation: render at full speed
            animationFrameId = requestAnimationFrame(loop);
          }
        };

        // Kick the loop back to life when animations trigger
        const kick = () => {
          state.lastTime = performance.now();
          if (animationFrameId === 0) {
            animationFrameId = requestAnimationFrame(loop);
          }
        };

        // Visibility API
        const handleVisibility = () => {
          isVis = document.visibilityState === 'visible';
          if (isVis) kick();
        };
        document.addEventListener('visibilitychange', handleVisibility);

        // Intersection Observer
        const io = new IntersectionObserver((entries) => {
          isIntersecting = entries[0].isIntersecting;
          if (isIntersecting) kick();
        });
        io.observe(canvas);

        // Setup external change listener
        triggerChangeRef.current = (_f, rKey) => {
          kick();
          // If we recolor card (refreshKey changes), snapshot again
          if (rKey !== lastRefreshKeyRef.current) {
            snapshot();
          }
        };

        // Setup mouse click routing on canvas
        const handleCanvasPointerDown = (e: PointerEvent) => {
          if (!frozenRef.current || state.collapsing) return;

          const rect = canvas.getBoundingClientRect();
          const aspect = rect.width / rect.height;
          
          // positions in uv space (y up)
          const clickX = (e.clientX - rect.left) / rect.width;
          const clickY = 1.0 - (e.clientY - rect.top) / rect.height;

          const timeNow = performance.now();

          // Trigger mobile haptic feedback
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try { navigator.vibrate(12); } catch { /* ignore */ }
          }

          // Swap to recoil cursor for 140ms
          canvas.style.cursor = HAMMER_RECOIL;
          setTimeout(() => {
            if (canvasRef.current && frozenRef.current && !state.collapsing) {
              canvas.style.cursor = HAMMER_NORMAL;
            }
          }, 140);

          // Find nearest impact
          let nearestImp: Impact | null = null;
          let minDist = Infinity;

          state.impacts.forEach((imp) => {
            const dist = lengthAspect(clickX, clickY, imp.x, imp.y, aspect);
            if (dist < minDist) {
              minDist = dist;
              nearestImp = imp;
            }
          });

          // Routing logic:
          const isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

          // 1. Shatter: nearest is crack-only and strike lands on the plate
          if (nearestImp && (nearestImp as Impact).target === 0.0 && minDist < Math.max(0.05, (nearestImp as Impact).crackR * 0.75)) {
            const imp = nearestImp as Impact;
            imp.target = Math.min(0.34, imp.crackR * 0.9);
            imp.crackR = Math.min(0.55, imp.crackR * 1.35);
            imp.flashAt = timeNow;
            imp.flash = 1.0;

            // Nudge center 33% toward strike point
            imp.x = imp.x + (clickX - imp.x) * 0.33;
            imp.y = imp.y + (clickY - imp.y) * 0.33;

            // Spawn 6 shards
            if (!isReducedMotion) {
              for (let j = 0; j < 6; j++) {
                state.shards.push({
                  x: clickX + (Math.random() - 0.5) * 0.04,
                  y: clickY + (Math.random() - 0.5) * 0.04,
                  seed: Math.random() * 1000.0,
                  born: timeNow
                });
              }
            }
          }
          // 2. Widen: nearest is already a hole and strike is inside
          else if (nearestImp && (nearestImp as Impact).target > 0.0 && minDist < (nearestImp as Impact).target + 0.05) {
            const imp = nearestImp as Impact;
            imp.target = Math.min(0.40, imp.target + 0.06);
            imp.crackR = Math.min(0.55, imp.crackR + 0.07);
            imp.flashAt = timeNow;
            imp.flash = 1.0;

            // Nudge center 33% toward strike point
            imp.x = imp.x + (clickX - imp.x) * 0.33;
            imp.y = imp.y + (clickY - imp.y) * 0.33;

            // Spawn 3 shards
            if (!isReducedMotion) {
              for (let j = 0; j < 3; j++) {
                state.shards.push({
                  x: clickX + (Math.random() - 0.5) * 0.04,
                  y: clickY + (Math.random() - 0.5) * 0.04,
                  seed: Math.random() * 1000.0,
                  born: timeNow
                });
              }
            }
          }
          // 3. Fresh crack
          else if (state.impacts.length < 16) {
            state.impacts.push({
              x: clickX,
              y: clickY,
              r: 0.0,
              target: 0.0,
              crack: 0.0,
              crackTarget: 1.0,
              crackR: 0.22 + Math.random() * 0.10,
              flash: 1.0,
              flashAt: timeNow
            });
          }
          // 4. Fallback (at cap)
          else if (nearestImp) {
            const imp = nearestImp as Impact;
            imp.target = Math.min(0.40, imp.target + 0.06);
            imp.crackR = Math.min(0.55, imp.crackR + 0.07);
            imp.flashAt = timeNow;
            imp.flash = 1.0;

            imp.x = imp.x + (clickX - imp.x) * 0.33;
            imp.y = imp.y + (clickY - imp.y) * 0.33;

            if (!isReducedMotion) {
              for (let j = 0; j < 3; j++) {
                state.shards.push({
                  x: clickX + (Math.random() - 0.5) * 0.04,
                  y: clickY + (Math.random() - 0.5) * 0.04,
                  seed: Math.random() * 1000.0,
                  born: timeNow
                });
              }
            }
          }

          kick();
        };

        // Pointer move helper for dragging/swinging hammer
        let lastMovePos = { x: 0, y: 0 };
        const handleCanvasPointerMove = (e: PointerEvent) => {
          if (!frozenRef.current || state.collapsing) return;

          const rect = canvas.getBoundingClientRect();
          const clickX = (e.clientX - rect.left) / rect.width;
          const clickY = 1.0 - (e.clientY - rect.top) / rect.height;

          // If button held and moved at least 0.09 UV travel, re-swing!
          if (e.buttons === 1) {
            const dist = Math.sqrt(Math.pow(clickX - lastMovePos.x, 2) + Math.pow(clickY - lastMovePos.y, 2));
            if (dist >= 0.09) {
              lastMovePos = { x: clickX, y: clickY };
              handleCanvasPointerDown(e);
            }
          } else {
            lastMovePos = { x: clickX, y: clickY };
          }
        };

        canvas.addEventListener('pointerdown', handleCanvasPointerDown);
        canvas.addEventListener('pointermove', handleCanvasPointerMove);

        // Kickoff render loop
        kick();

        // Stash the teardown closure
        glCleanup = () => {
          resizeObserver.disconnect();
          io.disconnect();
          document.removeEventListener('visibilitychange', handleVisibility);
          canvas.removeEventListener('pointerdown', handleCanvasPointerDown);
          canvas.removeEventListener('pointermove', handleCanvasPointerMove);

          if (animationFrameId !== 0) {
            cancelAnimationFrame(animationFrameId);
          }

          // Clean WebGL memory properly
          if (state.activeTex) gl.deleteTexture(state.activeTex);
          if (state.prevTex) gl.deleteTexture(state.prevTex);
          gl.deleteBuffer(buffer);
          gl.deleteShader(vs);
          gl.deleteShader(fs);
          gl.deleteProgram(program);
        };
      } else {
        // detach cleanup
        if (glCleanup) {
          glCleanup();
          glCleanup = null;
        }
        canvasRef.current = null;
      }
    };
  }

  // Trigger snapshot when refreshKey or frozen changes
  if (frozen !== lastFrozenRef.current || refreshKey !== lastRefreshKeyRef.current) {
    lastFrozenRef.current = frozen;
    lastRefreshKeyRef.current = refreshKey;
    triggerChangeRef.current?.(frozen, refreshKey);
  }

  return (
    <canvas
      ref={setCanvasRef.current}
      className={className}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        zIndex: 20,
        overflow: 'hidden',
        borderRadius: 'inherit',
        cursor: frozen ? HAMMER_NORMAL : 'default',
        pointerEvents: frozen ? 'auto' : 'none',
        touchAction: frozen ? 'none' : 'auto',
        userSelect: frozen ? 'none' : 'auto',
        WebkitUserSelect: frozen ? 'none' : 'auto',
      }}
    />
  );
};
