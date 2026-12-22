import { describe, expect, it } from "vitest";
import { createDefaultAdjustments } from "./adjustments";
import { calibrationMatrix } from "./calibration";

/** Column-major 3x3 matrix times a vector, as the shader computes it. */
function apply(m: Float32Array, v: [number, number, number]) {
  return [0, 1, 2].map((row) => m[row] * v[0] + m[3 + row] * v[1] + m[6 + row] * v[2]);
}

describe("calibrationMatrix", () => {
  it("is the identity at the defaults", () => {
    const m = calibrationMatrix(createDefaultAdjustments());
    const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    m.forEach((v, i) => expect(v).toBeCloseTo(identity[i], 6));
  });

  it("keeps white neutral when every primary moves together", () => {
    const adj = {
      ...createDefaultAdjustments(),
      calRedSaturation: 40,
      calGreenSaturation: 40,
      calBlueSaturation: 40,
    };
    for (const c of apply(calibrationMatrix(adj), [1, 1, 1])) expect(c).toBeCloseTo(1, 5);
  });

  it("keeps white neutral when a single primary is adjusted", () => {
    const adj = { ...createDefaultAdjustments(), calRedSaturation: 100 };
    const matrix = calibrationMatrix(adj);
    for (const c of apply(matrix, [1, 1, 1])) expect(c).toBeCloseTo(1, 5);
    expect(apply(matrix, [1, 0, 0])[0]).toBeGreaterThan(1);
  });

  it("preserves grey at opposite hue and saturation extremes", () => {
    const matrix = calibrationMatrix({
      ...createDefaultAdjustments(),
      calRedSaturation: -100,
      calGreenHue: 100,
      calGreenSaturation: 100,
      calBlueHue: -100,
      calBlueSaturation: 100,
    });
    for (const c of apply(matrix, [0.4, 0.4, 0.4])) expect(c).toBeCloseTo(0.4, 5);
  });
});
