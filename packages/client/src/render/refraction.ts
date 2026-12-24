import { Filter, GlProgram, GpuProgram } from "pixi.js";
import { vertex, wgslVertex } from "pixi-filters";
import { RING, ringRadius } from "./explosion-math";

const SLOTS = 3;
/** The last quarter of a wave bends the picture by under two pixels, which is not worth a full-screen pass. */
const SEEN = 0.75;
export const WAVE = { band: 95, push: 30, fringe: 0.12 };

interface Wave {
  x: number;
  y: number;
  scale: number;
  age: number;
}

export const wavePush = (age: number, scale: number) => {
  const p = Math.min(1, age / RING.life);
  return WAVE.push * scale * Math.min(1, age / 0.04) * (1 - p) * (1 - p);
};

const fragment = `precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uInputSize;
uniform vec4 uInputClamp;
uniform vec4 uWave0;
uniform vec4 uWave1;
uniform vec4 uWave2;
uniform float uBand;
uniform float uFringe;

vec2 bend(vec4 wave, vec2 px) {
  vec2 away = px - wave.xy;
  float d = max(length(away), 0.001);
  float q = clamp((d - wave.z) / uBand, -1.0, 1.0);
  float k = 1.0 - q * q;
  return away / d * wave.w * k * k;
}

vec2 held(vec2 uv) { return clamp(uv, uInputClamp.xy, uInputClamp.zw); }

void main(void)
{
  vec2 px = vTextureCoord * uInputSize.xy;
  vec2 off = (bend(uWave0, px) + bend(uWave1, px) + bend(uWave2, px)) * uInputSize.zw;
  vec4 c = texture(uTexture, held(vTextureCoord - off));
  c.r = texture(uTexture, held(vTextureCoord - off * (1.0 + uFringe))).r;
  c.b = texture(uTexture, held(vTextureCoord - off * (1.0 - uFringe))).b;
  finalColor = c;
}
`;

const source = `struct WaveUniforms {
  uWave0: vec4<f32>,
  uWave1: vec4<f32>,
  uWave2: vec4<f32>,
  uBand: f32,
  uFringe: f32,
};

struct GlobalFilterUniforms {
  uInputSize: vec4<f32>,
  uInputPixel: vec4<f32>,
  uInputClamp: vec4<f32>,
  uOutputFrame: vec4<f32>,
  uGlobalFrame: vec4<f32>,
  uOutputTexture: vec4<f32>,
};

@group(0) @binding(0) var<uniform> gfu: GlobalFilterUniforms;
@group(0) @binding(1) var uTexture: texture_2d<f32>;
@group(0) @binding(2) var uSampler: sampler;
@group(1) @binding(0) var<uniform> waveUniforms: WaveUniforms;

fn bend(wave: vec4<f32>, px: vec2<f32>) -> vec2<f32> {
  let away = px - wave.xy;
  let d = max(length(away), 0.001);
  let q = clamp((d - wave.z) / waveUniforms.uBand, -1.0, 1.0);
  let k = 1.0 - q * q;
  return away / d * wave.w * k * k;
}

fn at(uv: vec2<f32>) -> vec4<f32> {
  return textureSample(uTexture, uSampler, clamp(uv, gfu.uInputClamp.xy, gfu.uInputClamp.zw));
}

@fragment
fn mainFragment(@builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let px = uv * gfu.uInputSize.xy;
  let off = (bend(waveUniforms.uWave0, px) + bend(waveUniforms.uWave1, px) + bend(waveUniforms.uWave2, px)) * gfu.uInputSize.zw;
  var c = at(uv - off);
  c.r = at(uv - off * (1.0 + waveUniforms.uFringe)).r;
  c.b = at(uv - off * (1.0 - waveUniforms.uFringe)).b;
  return c;
}
`;

/** Shockwaves that bend the city and road surface as they pass. Road edges, the line, cars and names stay straight, because players steer by them. */
export function createRefraction() {
  const filter = new Filter({
    glProgram: GlProgram.from({ vertex, fragment, name: "shockwave-filter" }),
    gpuProgram: GpuProgram.from({ vertex: { source: wgslVertex, entryPoint: "mainVertex" }, fragment: { source, entryPoint: "mainFragment" } }),
    resources: {
      waveUniforms: {
        uWave0: { value: new Float32Array(4), type: "vec4<f32>" },
        uWave1: { value: new Float32Array(4), type: "vec4<f32>" },
        uWave2: { value: new Float32Array(4), type: "vec4<f32>" },
        uBand: { value: WAVE.band, type: "f32" },
        uFringe: { value: WAVE.fringe, type: "f32" },
      },
    },
  });
  const uniforms = filter.resources.waveUniforms.uniforms as Record<string, Float32Array | number>;
  let waves: Wave[] = [];

  return {
    filter,
    active: () => waves.length > 0,
    add(x: number, y: number, scale: number) {
      waves = [...waves, { x, y, scale, age: 0 }].slice(-SLOTS);
    },
    update(dt: number, zoom: number, toScreen: (x: number, y: number) => [number, number]) {
      waves = waves.filter((w) => (w.age += dt) < RING.life * SEEN);
      uniforms.uBand = WAVE.band * zoom;
      for (let i = 0; i < SLOTS; i++) {
        const w = waves[i];
        const slot = uniforms[`uWave${i}`] as Float32Array;
        if (w) slot.set([...toScreen(w.x, w.y), ringRadius(w.age, w.scale) * zoom, wavePush(w.age, w.scale) * zoom]);
        else slot.fill(0);
      }
    },
    destroy() {
      filter.destroy();
    },
  };
}
