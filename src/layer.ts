import * as T from "three";

// Seed a separate framebuffer: WebGL forbids sampling an attachment during its draw.
export class Layer {
  readonly target: T.WebGLRenderTarget;
  private quad: T.Mesh<T.PlaneGeometry, T.RawShaderMaterial>;
  private screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  constructor(
    readonly outputs: number[],
    type: T.TextureDataType,
    limit: number,
  ) {
    if (outputs.length > limit)
      throw Error(
        `Geometry requires ${outputs.length} draw buffers; limit ${limit}`,
      );
    this.target = new T.WebGLRenderTarget(1, 1, {
      type,
      count: outputs.length,
      depthTexture: new T.DepthTexture(1, 1),
    });
    const uniforms: Record<string, T.IUniform> = {
      previousDepth: { value: null },
    };
    let header = "",
      body = "";
    outputs.forEach((_, i) => {
      uniforms["src" + i] = { value: null };
      uniforms["available" + i] = { value: false };
      header += `uniform sampler2D src${i}; uniform bool available${i}; layout(location=${i}) out vec4 dst${i};\n`;
      body += `dst${i}=available${i}?texelFetch(src${i},p,0):vec4(0.);\n`;
    });
    this.quad = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        uniforms,
        depthFunc: T.AlwaysDepth,
        vertexShader:
          "in vec3 position; void main(){gl_Position=vec4(position.xy,0.,1.);}",
        fragmentShader: `precision highp float; precision highp sampler2D; uniform sampler2D previousDepth;
 ${header}void main(){ivec2 p=ivec2(gl_FragCoord.xy);gl_FragDepth=texelFetch(previousDepth,p,0).r;${body}}`,
      }),
    );
    this.quad.frustumCulled = false;
  }
  render(
    r: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.Camera,
    previous: T.WebGLRenderTarget,
    buffers: Map<number, T.Texture>,
    include: (o: T.Object3D) => boolean,
  ) {
    this.target.setSize(previous.width, previous.height);
    const u = this.quad.material.uniforms;
    u.previousDepth.value = previous.depthTexture;
    this.outputs.forEach((id, i) => {
      u["src" + i].value = buffers.get(id) ?? null;
      u["available" + i].value = buffers.has(id);
    });
    const auto = r.autoClear,
      bg = scene.background;
    try {
      r.setRenderTarget(this.target);
      r.render(this.quad, this.screen);
      r.autoClear = false;
      scene.background = null;
      select(scene, include, () => r.render(scene, camera));
      this.outputs.forEach((id, i) => buffers.set(id, this.target.textures[i]));
    } finally {
      scene.background = bg;
      r.autoClear = auto;
    }
  }
  dispose() {
    this.target.dispose();
    this.quad.material.dispose();
    this.quad.geometry.dispose();
  }
}
// A layer mask excludes a parent draw without hiding its children.
export function select(
  scene: T.Scene,
  include: (o: T.Object3D) => boolean,
  draw: () => void,
) {
  const masked = new Map<T.Object3D, number>();
  try {
    scene.traverseVisible((o) => {
      if (
        (o instanceof T.Mesh ||
          o instanceof T.Line ||
          o instanceof T.Points ||
          o instanceof T.Sprite) &&
        !include(o)
      ) {
        masked.set(o, o.layers.mask);
        o.layers.mask = 0;
      }
    });
    draw();
  } finally {
    for (const [o, mask] of masked) o.layers.mask = mask;
  }
}
