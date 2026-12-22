import { afterEach, expect, it, vi } from "vitest";
import { createDefaultAdjustments } from "../adjustments";
import { fullRect } from "../crop";
import { encodeJpeg } from "../jpeg/encoder";
import { resizePixels } from "../resize/resizer";
import { exportImage, type ExportRequest } from "./exportImage";

vi.mock("../jpeg/encoder", () => ({ encodeJpeg: vi.fn() }));
vi.mock("../resize/resizer", () => ({ resizePixels: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const jpeg = new Blob(["photo"], { type: "image/jpeg" });

function startExport(longEdge: number | null = null) {
  const photo = { width: 4, height: 2 } as ImageBitmap;
  let current = photo;
  const request: ExportRequest = {
    bitmap: photo,
    adjustments: createDefaultAdjustments(),
    layers: [],
    crop: fullRect(4, 2),
    format: "image/jpeg",
    quality: 85,
    longEdge,
  };
  const toBlob = vi.fn((callback: BlobCallback) => callback(jpeg));
  const renderer = {
    canvas: { toBlob } as unknown as HTMLCanvasElement,
    hasImage: (source: ImageBitmap) => source === current,
    render: vi.fn(),
    readPixels: () => ({ data: new Uint8Array(32), width: 4, height: 2 }),
    withSource: vi.fn(),
  };
  const redraw = vi.fn();
  const result = exportImage(renderer, request, redraw);
  // Switch to a photo of identical dimensions before the worker resumes.
  const replace = () => {
    current = { ...photo };
  };
  return { result, replace, renderer, redraw, toBlob };
}

it("never re-renders another photo when encoding fails", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(encodeJpeg).mockRejectedValueOnce(new Error("Encoder failed"));
  const { result, replace, renderer, redraw, toBlob } = startExport();
  replace();
  await expect(result).rejects.toThrow(/photo changed/);
  expect(renderer.render).toHaveBeenCalledOnce();
  expect(redraw).toHaveBeenCalledOnce();
  expect(toBlob).not.toHaveBeenCalled();
});

it("doesn't apply a resized crop using another photo's mask geometry", async () => {
  vi.mocked(resizePixels).mockResolvedValueOnce({
    data: new Uint8Array(8),
    width: 2,
    height: 1,
    flipY: false,
  });
  const { result, replace, renderer } = startExport(2);
  replace();
  await expect(result).rejects.toThrow(/photo changed/);
  expect(renderer.withSource).not.toHaveBeenCalled();
  expect(encodeJpeg).not.toHaveBeenCalled();
});

it("finishes encoding pixels already captured from the original photo", async () => {
  vi.mocked(encodeJpeg).mockResolvedValueOnce(jpeg);
  const { result, replace } = startExport();
  replace();
  await expect(result).resolves.toMatchObject({ blob: jpeg, usedBuiltInEncoder: false });
});

it("still uses the canvas fallback and restores the display for the same photo", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(encodeJpeg).mockRejectedValueOnce(new Error("Encoder failed"));
  const { result, redraw, toBlob } = startExport();
  await expect(result).resolves.toMatchObject({ blob: jpeg, usedBuiltInEncoder: true });
  expect(toBlob).toHaveBeenCalledOnce();
  expect(redraw).toHaveBeenCalledTimes(2);
});
