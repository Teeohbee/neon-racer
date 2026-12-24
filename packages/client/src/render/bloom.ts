import { Container, Geometry, GlProgram, GpuProgram, Mesh, RenderTexture, Shader, Sprite, UniformGroup, type Application, type TextureSource } from "pixi.js";

const LEVELS = 6;
/** How much each size of glow adds, tightest first. */
const SPREAD = [0.9, 0.95, 0.95, 0.9, 0.8];

const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vUV = aPosition;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

const wgslHead = `struct Global { uProjectionMatrix: mat3x3<f32>, uWorldTransformMatrix: mat3x3<f32>, uWorldColorAlpha: vec4<f32>, uResolution: vec2<f32> };
struct Local { uTransformMatrix: mat3x3<f32>, uColor: vec4<f32>, uRound: f32 };
struct Pass { uTexel: vec2<f32>, uGain: f32, uFrom: f32 };
@group(0) @binding(0) var<uniform> globalUniforms: Global;
@group(1) @binding(0) var<uniform> localUniforms: Local;
@group(2) @binding(0) var<uniform> stage: Pass;
@group(2) @binding(1) var uFrame: texture_2d<f32>;
@group(2) @binding(2) var uFrameSampler: sampler;
struct Out { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>) -> Out {
  var out: Out;
  let clip = globalUniforms.uProjectionMatrix * globalUniforms.uWorldTransformMatrix * localUniforms.uTransformMatrix * vec3<f32>(aPosition, 1.0);
  out.position = vec4<f32>(clip.xy, 0.0, 1.0);
  out.uv = aPosition;
  return out;
}
fn at(uv: vec2<f32>, x: f32, y: f32) -> vec3<f32> { return textureSample(uFrame, uFrameSampler, uv + vec2<f32>(x, y) * stage.uTexel).rgb; }
@fragment
fn mainFragment(in: Out) -> @location(0) vec4<f32> {
`;
const glHead = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uFrame;
uniform vec2 uTexel;
uniform float uGain;
uniform float uFrom;
vec3 at(float x, float y) { return texture(uFrame, vUV + vec2(x, y) * uTexel).rgb; }
void main() {
`;

const box = (v: string, f: string) => `(${f}(${v}-1.0, -1.0) + ${f}(${v}1.0, -1.0) + ${f}(${v}-1.0, 1.0) + ${f}(${v}1.0, 1.0)) * 0.125 + ${f}(${v}0.0, 0.0) * 0.5`;
const tent = (v: string, f: string) =>
  `(${f}(${v}-1.0, -1.0) + ${f}(${v}1.0, -1.0) + ${f}(${v}-1.0, 1.0) + ${f}(${v}1.0, 1.0) + 2.0 * (${f}(${v}0.0, -1.0) + ${f}(${v}0.0, 1.0) + ${f}(${v}-1.0, 0.0) + ${f}(${v}1.0, 0.0)) + 4.0 * ${f}(${v}0.0, 0.0)) / 16.0`;

const BRIGHT = {
  gl: `${glHead}vec3 c = ${box("", "at")};
  float peak = max(c.r, max(c.g, c.b));
  finalColor = vec4(c * smoothstep(uFrom, uFrom + 0.45, peak) * uGain, 1.0); }`,
  gpu: `${wgslHead}let c = ${box("in.uv, ", "at")};
  let peak = max(c.r, max(c.g, c.b));
  return vec4<f32>(c * smoothstep(stage.uFrom, stage.uFrom + 0.45, peak) * stage.uGain, 1.0); }`,
};
const SHRINK = { gl: `${glHead}finalColor = vec4((${box("", "at")}) * uGain, 1.0); }`, gpu: `${wgslHead}return vec4<f32>((${box("in.uv, ", "at")}) * stage.uGain, 1.0); }` };
const GROW = { gl: `${glHead}finalColor = vec4((${tent("", "at")}) * uGain, 1.0); }`, gpu: `${wgslHead}return vec4<f32>((${tent("in.uv, ", "at")}) * stage.uGain, 1.0); }` };

function pass(geometry: Geometry, code: { gl: string; gpu: string }, name: string, source: TextureSource) {
  const uniforms = new UniformGroup({
    uTexel: { value: new Float32Array([1, 1]), type: "vec2<f32>" },
    uGain: { value: 1, type: "f32" },
    uFrom: { value: 0, type: "f32" },
  });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex, fragment: code.gl, name }),
    gpuProgram: GpuProgram.from({ vertex: { source: code.gpu, entryPoint: "mainVertex" }, fragment: { source: code.gpu, entryPoint: "mainFragment" } }),
    resources: { stage: uniforms, uFrame: source, uFrameSampler: source.style },
  });
  const mesh = new Mesh({ geometry, shader });
  const scene = new Container();
  scene.addChild(mesh);
  return { scene, mesh, uniforms: uniforms.uniforms, shader };
}

export interface BloomLevels {
  bloomScale: number;
  threshold: number;
}

/** Draws a layer to its own texture, then adds its light back at five sizes, from a tight halo to a wide wash. */
export function createBloom(app: Application, layer: Container) {
  const levels: BloomLevels = { bloomScale: 0.62, threshold: 0.34 };
  const picture = RenderTexture.create({ width: 2, height: 2, antialias: true });
  const chain = Array.from({ length: LEVELS }, () => RenderTexture.create({ width: 2, height: 2 }));
  const quad = new Geometry({ attributes: { aPosition: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) }, indexBuffer: new Uint32Array([0, 1, 2, 0, 2, 3]) });
  const bright = pass(quad, BRIGHT, "bloom-bright", picture.source);
  const shrink = chain.slice(1).map((_, i) => pass(quad, SHRINK, "bloom-shrink", chain[i]!.source));
  const grow = chain.slice(1).map((from) => pass(quad, GROW, "bloom-grow", from.source));
  for (const g of grow) g.mesh.blendMode = "add";
  const view = new Container();
  const glow = new Sprite(chain[0]!);
  glow.blendMode = "screen";
  view.addChild(new Sprite(picture), glow);
  let size = "";

  const fit = (w: number, h: number) => {
    const key = `${w}x${h}`;
    if (key === size) return;
    size = key;
    picture.resize(w, h);
    chain.forEach((t, i) => t.resize(Math.max(2, Math.ceil(w / 2 ** (i + 1))), Math.max(2, Math.ceil(h / 2 ** (i + 1)))));
    const aim = (p: ReturnType<typeof pass>, from: RenderTexture, to: RenderTexture) => {
      p.uniforms.uTexel.set([1 / from.width, 1 / from.height]);
      p.mesh.scale.set(to.width, to.height);
    };
    aim(bright, picture, chain[0]!);
    shrink.forEach((p, i) => aim(p, chain[i]!, chain[i + 1]!));
    grow.forEach((p, i) => aim(p, chain[i + 1]!, chain[i]!));
    glow.scale.set(w / chain[0]!.width, h / chain[0]!.height);
  };

  return {
    view,
    levels,
    render(w: number, h: number) {
      fit(w, h);
      const draw = (container: Container, target: RenderTexture, clear: boolean) => app.renderer.render({ container, target, clear, clearColor: [0, 0, 0, 0] });
      draw(layer, picture, true);
      bright.uniforms.uFrom = levels.threshold;
      bright.uniforms.uGain = levels.bloomScale;
      draw(bright.scene, chain[0]!, true);
      shrink.forEach((p, i) => draw(p.scene, chain[i + 1]!, true));
      for (let i = grow.length - 1; i >= 0; i--) {
        grow[i]!.uniforms.uGain = SPREAD[i]!;
        draw(grow[i]!.scene, chain[i]!, false);
      }
    },
    destroy() {
      view.destroy({ children: true });
      for (const p of [bright, ...shrink, ...grow]) {
        p.scene.destroy({ children: true });
        p.shader.destroy();
      }
      quad.destroy();
      picture.destroy(true);
      for (const t of chain) t.destroy(true);
    },
  };
}
