import { Buffer, BufferUsage, Geometry, GlProgram, GpuProgram, Mesh, Shader, Texture, type TextureSource, UniformGroup } from "pixi.js";
import { VIEW, type Camera } from "@neon/sim";
import type { District } from "./districts";
import { farFirst, type Cut, type SkylineStyle, type Tower } from "./skyline";

const STRIDE = 13;
const FLOORS = 1500;
const FACES = 5;
const INDICES = 18;

const vertex = `#version 300 es
in vec2 aPosition;
in float aHeight;
in vec4 aFace;
in vec3 aLook;
in vec3 aTint;
out vec4 vFace;
out vec3 vLook;
out vec3 vTint;
out vec2 vGround;
out float vHeight;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uCamera;
uniform vec2 uScreen;
void main() {
  float s = 1.0 / (1.0 - aHeight / uCamera.z);
  vec2 p = uCamera.xy + (aPosition - uCamera.xy) * s;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(p, 1.0)).xy, 0.0, 1.0);
  vGround = (aPosition - uCamera.xy) * uCamera.w / uScreen + 0.5;
  vFace = aFace;
  vLook = aLook;
  vTint = aTint;
  vHeight = aHeight;
}`;

const fragment = `#version 300 es
precision highp float;
in vec4 vFace;
in vec3 vLook;
in vec3 vTint;
in vec2 vGround;
in float vHeight;
out vec4 finalColor;
uniform sampler2D uLight;
uniform vec3 uWindowA;
uniform vec3 uWindowB;
uniform vec3 uTrim;
uniform vec3 uAmbient;
uniform vec4 uMood;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 uv = vFace.xy;
  vec2 size = vFace.zw;
  float seed = vLook.x;
  vec3 light = texture(uLight, clamp(vGround, 0.002, 0.998)).rgb;
  float inside = step(0.0, vGround.x) * step(vGround.x, 1.0) * step(0.0, vGround.y) * step(vGround.y, 1.0);
  light = mix(uAmbient, light, inside);
  vec3 color;
  if (vLook.y < 0.5) {
    float style = floor(seed * 3.99);
    vec2 cell = style < 1.0 ? vec2(17.0, 21.0) : style < 2.0 ? vec2(46.0, 18.0) : style < 3.0 ? vec2(12.0, 34.0) : vec2(24.0, 26.0);
    vec2 g = uv / cell;
    vec2 id = floor(g);
    vec2 f = fract(g);
    vec2 w = max(fwidth(g), 0.001);
    vec2 pane = smoothstep(vec2(0.14) - w, vec2(0.14) + w, f) * (1.0 - smoothstep(vec2(0.80) - w, vec2(0.80) + w, f));
    float crisp = 1.0 - smoothstep(0.45, 1.1, max(w.x, w.y));
    float r = hash(id + seed * 311.0);
    float block = hash(floor(id / vec2(5.0, 3.0)) + seed * 71.0);
    float lit = step(r, uMood.x * (0.35 + 1.3 * block));
    float flick = step(0.985, r + 0.0) * step(0.5, fract(uMood.w * (0.7 + r)));
    float bright = 0.35 + 0.65 * hash(id.yx + seed * 17.0);
    vec3 pick = mix(uWindowA, uWindowB, step(0.86, hash(id + 9.0 + seed * 53.0)));
    float edge = step(3.0, uv.x) * step(uv.x, size.x - 3.0) * step(uv.y, size.y - 8.0);
    vec3 wall = vTint * (0.42 + 0.75 * light) * vLook.z;
    float up = clamp(uv.y / max(size.y, 1.0), 0.0, 1.0);
    vec3 bounce = light * light * exp(-uv.y / 120.0) * 0.55;
    bounce += uWindowA * exp(-uv.y / 45.0) * 0.3 * step(vHeight * 1500.0 - uv.y, 1.0);
    float glowMean = uMood.x * 0.36;
    float glow = mix(glowMean, lit * pane.x * pane.y * bright, crisp) * edge;
    color = wall * mix(0.55, 1.05, up) + bounce + pick * glow * (0.95 - flick * 0.8) * uMood.y;
    float strip = step(0.88, seed) * (1.0 - smoothstep(2.0, 4.0, min(uv.x, size.x - uv.x)));
    color += uTrim * strip * 0.35;
  } else {
    vec2 q = min(uv, size - uv);
    float rim = min(q.x, q.y);
    vec2 cell = floor(uv / 34.0);
    float n = hash(cell + seed * 97.0);
    vec2 inCell = fract(uv / 34.0);
    float plant = step(0.8, n) * step(18.0, rim) * step(0.16, min(inCell.x, inCell.y)) * step(max(inCell.x, inCell.y), 0.84);
    color = vTint * (0.36 + 1.05 * light + vHeight * 0.7) * (0.92 + 0.12 * n);
    vec2 bays = max(vec2(1.0), floor(size / 130.0));
    vec2 bay = uv / size * bays;
    vec2 seam = min(fract(bay), 1.0 - fract(bay)) * size / bays;
    color *= 0.8 + 0.4 * hash(floor(bay) + seed * 41.0);
    color *= 1.0 - 0.4 * (1.0 - smoothstep(1.0, 3.0, min(seam.x, seam.y)));
    float ribbed = step(0.62, hash(floor(bay) * 3.1 + seed * 23.0));
    color *= 1.0 - 0.22 * ribbed * smoothstep(0.35, 0.65, abs(fract(uv.x / 14.0) * 2.0 - 1.0));
    color = mix(color, color * 1.55 + 0.012, plant);
    color *= mix(1.0, 0.62, plant * step(0.6, inCell.y));
    float parapet = 1.0 - smoothstep(5.0, 7.0, rim);
    color += vTint * parapet * 0.4;
    float trim = step(seed, 0.2) * (1.0 - smoothstep(1.2, 2.8, abs(rim - 4.0)));
    color += uTrim * trim * 0.22;
    float sky = step(0.45, seed) * step(seed, 0.72) * step(0.9, hash(cell * 1.7 + seed * 5.0)) * step(26.0, rim) * step(0.2, min(inCell.x, inCell.y)) * step(max(inCell.x, inCell.y), 0.8);
    color += uWindowA * sky * 0.55;
    vec2 c = abs(uv - size * 0.5);
    float beacon = step(0.15, vHeight) * (1.0 - smoothstep(3.0, 5.5, length(c)));
    color += vec3(1.0, 0.12, 0.16) * beacon * (0.25 + 1.2 * step(0.55, sin(uMood.w * 2.4 + seed * 20.0)));
  }
  float haze = uMood.z * clamp(1.0 - vHeight * 5.0, 0.0, 1.0);
  color = mix(color, uAmbient * 0.55, haze);
  finalColor = vec4(color, 1.0);
}`;

const wgsl = `struct Global { uProjectionMatrix: mat3x3<f32>, uWorldTransformMatrix: mat3x3<f32>, uWorldColorAlpha: vec4<f32>, uResolution: vec2<f32> };
struct Local { uTransformMatrix: mat3x3<f32>, uColor: vec4<f32>, uRound: f32 };
struct City { uCamera: vec4<f32>, uScreen: vec2<f32>, uWindowA: vec3<f32>, uWindowB: vec3<f32>, uTrim: vec3<f32>, uAmbient: vec3<f32>, uMood: vec4<f32> };
@group(0) @binding(0) var<uniform> globalUniforms: Global;
@group(1) @binding(0) var<uniform> localUniforms: Local;
@group(2) @binding(0) var<uniform> city: City;
@group(2) @binding(1) var uLight: texture_2d<f32>;
@group(2) @binding(2) var uLightSampler: sampler;
struct Out {
  @builtin(position) position: vec4<f32>,
  @location(0) face: vec4<f32>,
  @location(1) look: vec3<f32>,
  @location(2) tint: vec3<f32>,
  @location(3) ground: vec2<f32>,
  @location(4) height: f32,
};
@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>, @location(1) aHeight: f32, @location(2) aFace: vec4<f32>, @location(3) aLook: vec3<f32>, @location(4) aTint: vec3<f32>) -> Out {
  let s = 1.0 / (1.0 - aHeight / city.uCamera.z);
  let p = city.uCamera.xy + (aPosition - city.uCamera.xy) * s;
  let clip = globalUniforms.uProjectionMatrix * globalUniforms.uWorldTransformMatrix * localUniforms.uTransformMatrix * vec3<f32>(p, 1.0);
  var out: Out;
  out.position = vec4<f32>(clip.xy, 0.0, 1.0);
  out.ground = (aPosition - city.uCamera.xy) * city.uCamera.w / city.uScreen + 0.5;
  out.face = aFace;
  out.look = aLook;
  out.tint = aTint;
  out.height = aHeight;
  return out;
}
fn hash(p: vec2<f32>) -> f32 {
  var q = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  q = q + dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
@fragment
fn mainFragment(in: Out) -> @location(0) vec4<f32> {
  let uv = in.face.xy;
  let size = in.face.zw;
  let seed = in.look.x;
  let style = floor(seed * 3.99);
  var cell = vec2<f32>(24.0, 26.0);
  if (style < 1.0) { cell = vec2<f32>(17.0, 21.0); } else if (style < 2.0) { cell = vec2<f32>(46.0, 18.0); } else if (style < 3.0) { cell = vec2<f32>(12.0, 34.0); }
  let g = uv / cell;
  let w = max(fwidth(g), vec2<f32>(0.001));
  let sampled = textureSample(uLight, uLightSampler, clamp(in.ground, vec2<f32>(0.002), vec2<f32>(0.998))).rgb;
  let inside = step(0.0, in.ground.x) * step(in.ground.x, 1.0) * step(0.0, in.ground.y) * step(in.ground.y, 1.0);
  let light = mix(city.uAmbient, sampled, inside);
  let time = city.uMood.w;
  var color: vec3<f32>;
  if (in.look.y < 0.5) {
    let id = floor(g);
    let f = fract(g);
    let pane = smoothstep(vec2<f32>(0.14) - w, vec2<f32>(0.14) + w, f) * (1.0 - smoothstep(vec2<f32>(0.80) - w, vec2<f32>(0.80) + w, f));
    let crisp = 1.0 - smoothstep(0.45, 1.1, max(w.x, w.y));
    let r = hash(id + seed * 311.0);
    let block = hash(floor(id / vec2<f32>(5.0, 3.0)) + seed * 71.0);
    let lit = step(r, city.uMood.x * (0.35 + 1.3 * block));
    let flick = step(0.985, r) * step(0.5, fract(time * (0.7 + r)));
    let bright = 0.35 + 0.65 * hash(id.yx + seed * 17.0);
    let pick = mix(city.uWindowA, city.uWindowB, step(0.86, hash(id + 9.0 + seed * 53.0)));
    let edge = step(3.0, uv.x) * step(uv.x, size.x - 3.0) * step(uv.y, size.y - 8.0);
    let wall = in.tint * (0.42 + 0.75 * light) * in.look.z;
    let up = clamp(uv.y / max(size.y, 1.0), 0.0, 1.0);
    let bounce = light * light * exp(-uv.y / 120.0) * 0.55 + city.uWindowA * exp(-uv.y / 45.0) * 0.3 * step(in.height * 1500.0 - uv.y, 1.0);
    let glow = mix(city.uMood.x * 0.36, lit * pane.x * pane.y * bright, crisp) * edge;
    color = wall * mix(0.55, 1.05, up) + bounce + pick * glow * (0.95 - flick * 0.8) * city.uMood.y;
    let strip = step(0.88, seed) * (1.0 - smoothstep(2.0, 4.0, min(uv.x, size.x - uv.x)));
    color = color + city.uTrim * strip * 0.35;
  } else {
    let q = min(uv, size - uv);
    let rim = min(q.x, q.y);
    let id = floor(uv / 34.0);
    let n = hash(id + seed * 97.0);
    let c = fract(uv / 34.0);
    let plant = step(0.8, n) * step(18.0, rim) * step(0.16, min(c.x, c.y)) * step(max(c.x, c.y), 0.84);
    color = in.tint * (0.36 + 1.05 * light + in.height * 0.7) * (0.92 + 0.12 * n);
    let bays = max(vec2<f32>(1.0), floor(size / 130.0));
    let bay = uv / size * bays;
    let seam = min(fract(bay), 1.0 - fract(bay)) * size / bays;
    color = color * (0.8 + 0.4 * hash(floor(bay) + seed * 41.0));
    color = color * (1.0 - 0.4 * (1.0 - smoothstep(1.0, 3.0, min(seam.x, seam.y))));
    let ribbed = step(0.62, hash(floor(bay) * 3.1 + seed * 23.0));
    color = color * (1.0 - 0.22 * ribbed * smoothstep(0.35, 0.65, abs(fract(uv.x / 14.0) * 2.0 - 1.0)));
    color = mix(color, color * 1.55 + 0.012, plant);
    color = color * mix(1.0, 0.62, plant * step(0.6, c.y));
    color = color + in.tint * (1.0 - smoothstep(5.0, 7.0, rim)) * 0.4;
    color = color + city.uTrim * step(seed, 0.2) * (1.0 - smoothstep(1.2, 2.8, abs(rim - 4.0))) * 0.22;
    let sky = step(0.45, seed) * step(seed, 0.72) * step(0.9, hash(id * 1.7 + seed * 5.0)) * step(26.0, rim) * step(0.2, min(c.x, c.y)) * step(max(c.x, c.y), 0.8);
    color = color + city.uWindowA * sky * 0.55;
    let beacon = step(0.15, in.height) * (1.0 - smoothstep(3.0, 5.5, length(uv - size * 0.5)));
    color = color + vec3<f32>(1.0, 0.12, 0.16) * beacon * (0.25 + 1.2 * step(0.55, sin(time * 2.4 + seed * 20.0)));
  }
  let haze = city.uMood.z * clamp(1.0 - in.height * 5.0, 0.0, 1.0);
  return vec4<f32>(mix(color, city.uAmbient * 0.55, haze), 1.0);
}`;

const rgb = (c: number) => new Float32Array([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]);

interface Placed {
  tower: Tower;
  first: number;
}

export interface City {
  readonly view: Mesh<Geometry, Shader>;
  update(camera: Camera, screen: { w: number; h: number; zoom: number }, light: Texture, t: number): void;
  destroy(): void;
}

export function createCity(tree: Cut<Tower | null>, district: District, style: SkylineStyle): City {
  const verts: number[] = [];
  let count = 0;
  let boxes = 0;
  const place = (tower: Tower): Placed => {
    const first = count;
    for (const b of tower.blocks) {
      boxes++;
      const [r, g, bl] = rgb(b.tint);
      const tall = (b.top - b.base) * FLOORS;
      const vert = (x: number, y: number, h: number, u: number, v: number, w: number, d: number, roof: number, shade: number) => {
        verts.push(x, y, h, u, v, w, d, b.seed, roof, shade, r!, g!, bl!);
        count++;
      };
      const wall = (x0: number, y0: number, x1: number, y1: number, len: number, shade: number) => {
        vert(x0, y0, b.base, 0, 0, len, tall, 0, shade);
        vert(x1, y1, b.base, len, 0, len, tall, 0, shade);
        vert(x1, y1, b.top, len, tall, len, tall, 0, shade);
        vert(x0, y0, b.top, 0, tall, len, tall, 0, shade);
      };
      const x1 = b.x + b.w;
      const y1 = b.y + b.h;
      wall(b.x, b.y, b.x, y1, b.h, 0.8);
      wall(x1, b.y, x1, y1, b.h, 1.15);
      wall(b.x, b.y, x1, b.y, b.w, 0.62);
      wall(b.x, y1, x1, y1, b.w, 1);
      vert(b.x, b.y, b.top, 0, 0, b.w, b.h, 1, 1);
      vert(x1, b.y, b.top, b.w, 0, b.w, b.h, 1, 1);
      vert(x1, y1, b.top, b.w, b.h, b.w, b.h, 1, 1);
      vert(b.x, y1, b.top, 0, b.h, b.w, b.h, 1, 1);
    }
    return { tower, first };
  };
  const placedTree = mapPlaced(tree, place);

  const indices = new Uint32Array(Math.max(3, boxes * INDICES));
  const buffer = new Buffer({ data: new Float32Array(verts.length ? verts : new Array<number>(STRIDE).fill(0)), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  const indexBuffer = new Buffer({ data: indices, usage: BufferUsage.INDEX | BufferUsage.COPY_DST });
  const stride = STRIDE * 4;
  const geometry = new Geometry({
    attributes: {
      aPosition: { buffer, format: "float32x2", stride, offset: 0 },
      aHeight: { buffer, format: "float32", stride, offset: 8 },
      aFace: { buffer, format: "float32x4", stride, offset: 12 },
      aLook: { buffer, format: "float32x3", stride, offset: 28 },
      aTint: { buffer, format: "float32x3", stride, offset: 40 },
    },
    indexBuffer,
  });
  const uniforms = new UniformGroup({
    uCamera: { value: new Float32Array([0, 0, 1, 1]), type: "vec4<f32>" },
    uScreen: { value: new Float32Array([1, 1]), type: "vec2<f32>" },
    uWindowA: { value: rgb(district.wall.windows), type: "vec3<f32>" },
    uWindowB: { value: rgb(district.accents[0]!), type: "vec3<f32>" },
    uTrim: { value: rgb(district.roofLight), type: "vec3<f32>" },
    uAmbient: { value: rgb(district.ambient), type: "vec3<f32>" },
    uMood: { value: new Float32Array([style.lit, 0.78, 0.25, 0]), type: "vec4<f32>" },
  });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex, fragment, name: "city" }),
    gpuProgram: GpuProgram.from({ vertex: { source: wgsl, entryPoint: "mainVertex" }, fragment: { source: wgsl, entryPoint: "mainFragment" } }),
    resources: { city: uniforms, uLight: Texture.WHITE.source, uLightSampler: Texture.WHITE.source.style },
  });
  const view = new Mesh({ geometry, shader });
  let source: TextureSource = Texture.WHITE.source;
  let used = 0;

  return {
    view,
    update(camera, screen, light, t) {
      const u = uniforms.uniforms;
      u.uCamera.set([camera.x, camera.y, camera.scale, screen.zoom]);
      u.uScreen.set([screen.w, screen.h]);
      u.uMood[3] = t;
      if (light.source !== source) {
        source = light.source;
        shader.resources.uLight = source;
        shader.resources.uLightSampler = source.style;
      }

      const hw = (VIEW.width * camera.scale) / 2;
      const hh = (VIEW.height * camera.scale) / 2;
      let n = 0;
      const face = (v: number) => {
        indices[n++] = v;
        indices[n++] = v + 1;
        indices[n++] = v + 2;
        indices[n++] = v;
        indices[n++] = v + 2;
        indices[n++] = v + 3;
      };
      farFirst(placedTree, camera.x, camera.y, (leaf) => {
        if (!leaf) return;
        const { tower, first } = leaf;
        // Buildings only lean outwards, so one whose foot is off screen can't come back into view.
        if (tower.x > camera.x + hw || tower.x + tower.w < camera.x - hw || tower.y > camera.y + hh || tower.y + tower.h < camera.y - hh) return;
        tower.blocks.forEach((b, k) => {
          const v = first + k * FACES * 4;
          if (camera.x < b.x) face(v);
          if (camera.x > b.x + b.w) face(v + 4);
          if (camera.y < b.y) face(v + 8);
          if (camera.y > b.y + b.h) face(v + 12);
          face(v + 16);
        });
      });
      if (used > n) indices.fill(0, n, used);
      used = n;
      indexBuffer.update();
    },
    destroy() {
      view.destroy();
      geometry.destroy(true);
      shader.destroy();
    },
  };
}

function mapPlaced(tree: Cut<Tower | null>, place: (tower: Tower) => Placed): Cut<Placed | null> {
  if ("leaf" in tree) return { leaf: tree.leaf && place(tree.leaf) };
  return { ...tree, lo: mapPlaced(tree.lo, place), hi: mapPlaced(tree.hi, place) };
}
