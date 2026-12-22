"use client";

import {
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Adjustments } from "@/lib/adjustments";
import { type CropRect, fullRect } from "@/lib/crop";
import { type ExportRequest, type ExportResult, exportImage } from "@/lib/export/exportImage";
import type { LoadedImage } from "@/lib/image";
import type { Layer } from "@/lib/layers";
import { type RenderEdit, Renderer, type RenderOptions } from "@/lib/webgl/renderer";
import { CropOverlay } from "./CropOverlay";

export interface ViewportHandle {
  maxTextureSize: number;
  /** Throws on upload failure, leaving the previous photo in place. */
  setImage(bitmap: ImageBitmap): void;
  /**
   * Export the edit with this viewport's renderer (see lib/export/exportImage.ts),
   * putting the on-screen picture back afterwards.
   */
  exportImage(request: ExportRequest): Promise<ExportResult>;
}

interface Props {
  ref?: Ref<ViewportHandle>;
  image: LoadedImage | null;
  adjustments: Adjustments;
  /** Layers as drawn on screen (a stroke being painted included). */
  layers: readonly Layer[];
  /** Index of the layer whose mask is shown in red, or -1. */
  showMask: number;
  compare: boolean;
  /** The crop in image pixels, or null for the whole image. */
  crop: CropRect | null;
  /** True while the crop is being edited: show the whole image with the crop box on it. */
  cropping: boolean;
  /** Width / height the crop box must keep, or null for a free crop. */
  cropRatio: number | null;
  onCropChange: (rect: CropRect) => void;
  onError: (message: string) => void;
  /** Drawn exactly over the picture, like the crop box (the selected layer's mask handles). */
  overlay?: React.ReactNode;
  children?: React.ReactNode; // empty-state overlay
}

export function ImageViewport({
  ref,
  image,
  adjustments,
  layers,
  showMask,
  compare,
  crop,
  cropping,
  cropRatio,
  onCropChange,
  onError,
  overlay,
  children,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  /** What the canvas last showed, so an export can put it back. Written by the render effect. */
  const displayRef = useRef<{ edit: RenderEdit; options: RenderOptions } | null>(null);
  const [container, setContainer] = useState({ w: 0, h: 0 });
  const [contextLost, setContextLost] = useState(false);

  // Restoration invalidates every GL resource. Rebuild from the open bitmap
  // and the latest edit, including changes made while the context was lost.
  const initialise = useEffectEvent((canvas: HTMLCanvasElement) => {
    try {
      const renderer = new Renderer(canvas);
      rendererRef.current = renderer;
      if (image) {
        renderer.setImage(image.bitmap);
        const display = displayRef.current;
        if (display) renderer.render(display.edit, display.options);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to initialise WebGL.");
    }
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dispose = () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
    const lost = (event: Event) => {
      event.preventDefault(); // Opt in to the browser restoring the context.
      dispose();
      setContextLost(true);
    };
    const restored = () => {
      initialise(canvas);
      setContextLost(false);
    };
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);
    initialise(canvas);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      dispose();
    };
  }, []);

  // Track container size.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setContainer({ w: Math.floor(width), h: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // What the canvas shows: the crop normally, the whole image while cropping
  // (so the box can be dragged over the parts that will be cut off).
  const whole = fullRect(image?.width ?? 0, image?.height ?? 0);
  const cropRect = crop ?? whole;
  const view = cropping ? whole : cropRect;
  // Rects are rebuilt each render; key effects on their numbers, not their identity.
  const { x: viewX, y: viewY, width: viewW, height: viewH } = view;
  const { x: cropX, y: cropY, width: cropW, height: cropH } = cropRect;

  // Compute the display size that fits the container.
  const fit = fitSize(viewW, viewH, container.w, container.h);
  const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 3) : 1;
  const pixelW = image ? Math.min(Math.round(fit.w * dpr), viewW) : 0;
  const pixelH = image ? Math.min(Math.round(fit.h * dpr), viewH) : 0;

  // Re-render whenever anything relevant changes (coalesced per frame).
  useEffect(() => {
    if (!image || pixelW === 0 || pixelH === 0) return;
    const display = {
      edit: { adjustments, layers },
      options: {
        width: pixelW,
        height: pixelH,
        bypass: compare,
        showMask,
        view: { x: viewX, y: viewY, width: viewW, height: viewH },
        crop: { x: cropX, y: cropY, width: cropW, height: cropH },
      },
    };
    displayRef.current = display;
    const id = requestAnimationFrame(() => {
      const r = rendererRef.current;
      if (r?.hasImage(image.bitmap)) r.render(display.edit, display.options);
    });
    return () => cancelAnimationFrame(id);
  }, [
    adjustments,
    layers,
    showMask,
    compare,
    image,
    pixelW,
    pixelH,
    viewX,
    viewY,
    viewW,
    viewH,
    cropX,
    cropY,
    cropW,
    cropH,
  ]);

  useImperativeHandle(
    ref,
    () => ({
      get maxTextureSize() {
        return rendererRef.current?.maxTextureSize ?? 4096;
      },
      setImage(bitmap: ImageBitmap) {
        const r = rendererRef.current;
        if (!r) throw new Error("WebGL is unavailable. Try opening the photo again later.");
        r.setImage(bitmap);
        displayRef.current = null;
      },
      exportImage(request: ExportRequest) {
        const r = rendererRef.current;
        if (!r) {
          return Promise.reject(new Error("WebGL is unavailable. Try exporting again later."));
        }
        return exportImage(r, request, () => {
          const display = displayRef.current;
          if (display) r.render(display.edit, display.options);
        });
      },
    }),
    [],
  );

  return (
    <div
      ref={containerRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      {/* Sized to the displayed image, so the crop overlay can sit exactly on top of it. */}
      <div
        className={`relative shrink-0 shadow-2xl shadow-black/60 ${image ? "" : "hidden"}`}
        style={{ width: fit.w, height: fit.h }}
      >
        <canvas ref={canvasRef} className={`block h-full w-full ${image ? "" : "hidden"}`} />
        {image && cropping && (
          <CropOverlay
            imageWidth={image.width}
            imageHeight={image.height}
            rect={cropRect}
            ratio={cropRatio}
            onChange={onCropChange}
          />
        )}
        {image && !cropping && !compare && overlay}
      </div>
      {image && compare && (
        <div className="pointer-events-none absolute left-3 top-3 rounded bg-black/70 px-2 py-1 text-[11px] font-medium uppercase tracking-wide text-zinc-200">
          Before
        </div>
      )}
      {children}
      {contextLost && (
        <div
          role="status"
          className="absolute inset-0 grid place-items-center bg-zinc-950/90 text-sm text-zinc-200"
        >
          Waiting for graphics to recover. Keep this tab open to retain your edits.
        </div>
      )}
    </div>
  );
}

function fitSize(iw: number, ih: number, cw: number, ch: number) {
  if (!iw || !ih || !cw || !ch) return { w: 0, h: 0 };
  const scale = Math.min(cw / iw, ch / ih);
  return { w: Math.max(1, Math.floor(iw * scale)), h: Math.max(1, Math.floor(ih * scale)) };
}
