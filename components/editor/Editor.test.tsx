// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Renderer } from "@/lib/webgl/renderer";
import { Editor } from "./Editor";

vi.mock("@/lib/webgl/renderer", () => ({
  Renderer: vi.fn(
    class {
      maxTextureSize = 4096;
      setImage = vi.fn();
      hasImage = () => true;
      render = vi.fn();
      dispose = vi.fn();
    },
  ),
}));

let root: Root;
let host: HTMLDivElement;
const renderer = () => vi.mocked(Renderer).mock.instances.at(-1)!;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private notify: (entries: { contentRect: DOMRect }[]) => void) {}
      observe() {
        this.notify([{ contentRect: new DOMRect(0, 0, 800, 600) }]);
      }
      disconnect() {}
    },
  );
  host = document.createElement("div");
  root = createRoot(host);
  act(() => root.render(<Editor />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function openPhoto(name: string) {
  const bitmap = { width: 800, height: 600, close: vi.fn() };
  vi.stubGlobal("createImageBitmap", async () => bitmap);
  const input = host.querySelector('header input[type="file"]')!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([], name, { type: "image/jpeg" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  return bitmap;
}

function button(label: string) {
  const match = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === label);
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}
const click = (label: string) => act(() => button(label).click());

it("restores the crop rectangle, ratio and orientation on cancel", async () => {
  await openPhoto("a.jpg");
  click("4:3");
  click("Rotate ratio");
  click("Done");
  click("Rotate ratio");
  click("Square");
  expect(button("Square").getAttribute("aria-pressed")).toBe("true");
  click("Cancel");
  expect(button("3:4").getAttribute("aria-pressed")).toBe("true");
  expect(host.textContent).toContain("450 × 600 px");
  click("Free");
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(button("3:4").getAttribute("aria-pressed")).toBe("true");
});

it("keeps the open bitmap and edit history if the next upload fails", async () => {
  const first = await openPhoto("a.jpg");
  click("Square");
  click("Done");
  vi.mocked(renderer().setImage).mockImplementationOnce(() => {
    throw new Error("Upload failed");
  });
  const rejected = await openPhoto("b.jpg");
  expect(host.textContent).toContain("Upload failed");
  expect(host.querySelector("header")?.textContent).toContain("a.jpg");
  expect(first.close).not.toHaveBeenCalled();
  expect(rejected.close).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("600 × 600 px");
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
  });
  expect(button("Free").getAttribute("aria-pressed")).toBe("true");
  await openPhoto("c.jpg");
  expect(first.close).toHaveBeenCalledOnce();
});

it("rebuilds the viewport with the current photo and latest edit after context loss", async () => {
  const bitmap = await openPhoto("a.jpg");
  const canvas = host.querySelector("canvas")!;
  const previous = renderer();
  const lost = new Event("webglcontextlost", { cancelable: true });
  act(() => {
    canvas.dispatchEvent(lost);
  });
  expect(lost.defaultPrevented).toBe(true);
  expect(previous.dispose).toHaveBeenCalledOnce();
  click("Square");
  click("Done");
  act(() => {
    canvas.dispatchEvent(new Event("webglcontextrestored"));
  });
  expect(renderer()).not.toBe(previous);
  expect(renderer().setImage).toHaveBeenCalledWith(bitmap);
  expect(renderer().render).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ view: { x: 100, y: 0, width: 600, height: 600 } }),
  );
});
