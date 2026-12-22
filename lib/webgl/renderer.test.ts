import { expect, it, vi } from "vitest";
import { fullRect } from "../crop";
import { createLayer } from "../layers";
import { DEFAULT_BRUSH } from "../masks/brush";
import { BrushMasks } from "./brushMasks";
import { Renderer } from "./renderer";

vi.mock("./program", () => ({ createProgram: () => ({}) }));

// Give each texture a distinct identity and simulate driver failures without
// needing a GPU. Shader output and pixel contents still need a browser.
function makeGL() {
  const noop = () => {};
  let id = 0;
  return {
    NO_ERROR: 0,
    OUT_OF_MEMORY: 0x0505,
    getError: vi.fn(() => 0),
    isContextLost: vi.fn(() => false),
    getParameter: () => 4096,
    createTexture: vi.fn(() => ({ id: ++id })),
    deleteTexture: vi.fn(),
    texImage2D: vi.fn(),
    createVertexArray: () => ({}),
    createBuffer: () => ({}),
    createFramebuffer: () => ({}),
    bindVertexArray: noop,
    bindBuffer: noop,
    enableVertexAttribArray: noop,
    vertexAttribPointer: noop,
    vertexAttribDivisor: noop,
    bufferData: noop,
    activeTexture: noop,
    bindTexture: noop,
    texParameteri: noop,
    texStorage3D: noop,
    generateMipmap: noop,
    pixelStorei: noop,
    getUniformLocation: noop,
    useProgram: noop,
    uniform1i: noop,
    uniform1f: noop,
    uniform2f: noop,
    enable: noop,
    disable: noop,
    viewport: noop,
    bindFramebuffer: noop,
    framebufferTextureLayer: noop,
    colorMask: noop,
    blendFunc: noop,
    drawArraysInstanced: noop,
  };
}

it("discards painted mask slices when the next photo needs the same texture size", () => {
  const gl = makeGL();
  const masks = new BrushMasks(gl as unknown as WebGL2RenderingContext);
  const layer = createLayer("brush", {
    id: "first",
    name: "Brush",
    view: fullRect(3000, 2000),
    imageWidth: 3000,
    imageHeight: 2000,
  });
  layer.strokes.push({ ...DEFAULT_BRUSH, erase: false, points: [0.2, 0.5] });
  masks.setImageSize(3000, 2000);
  masks.sync([layer]);
  const painted = masks.texture;
  masks.setImageSize(6000, 4000);
  masks.sync([]);
  masks.sync([{ ...layer, id: "second" }]);
  expect(masks.texture).not.toBe(painted);
  expect(gl.deleteTexture).toHaveBeenCalledWith(painted);
});

it.each(["exception", "upload", "mipmap"])(
  "preserves the original texture on %s failure",
  (failure) => {
    const gl = makeGL();
    const renderer = new Renderer({ getContext: () => gl } as unknown as HTMLCanvasElement);
    const photo = { width: 300, height: 200 } as ImageBitmap;
    renderer.setImage(photo);
    const original = gl.createTexture.mock.results.at(-1)!.value;
    if (failure === "exception") {
      gl.texImage2D.mockImplementationOnce(() => {
        throw new Error("Upload failed");
      });
    } else {
      if (failure === "mipmap") gl.getError.mockReturnValueOnce(gl.NO_ERROR);
      gl.getError.mockReturnValueOnce(gl.OUT_OF_MEMORY);
    }
    expect(() => renderer.setImage({ width: 600, height: 400 } as ImageBitmap)).toThrow();
    const rejected = gl.createTexture.mock.results.at(-1)!.value;
    expect(gl.deleteTexture).toHaveBeenCalledWith(rejected);
    expect(gl.deleteTexture).not.toHaveBeenCalledWith(original);
    expect(renderer.hasImage(photo)).toBe(true);
    expect(renderer.imageSize).toEqual({ width: 300, height: 200 });
  },
);
