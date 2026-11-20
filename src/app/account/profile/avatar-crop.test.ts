import { describe, expect, it } from "vitest";
import { clampView, cropRect, zoomView } from "./avatar-crop";

const wide = { width: 1000, height: 500 };
const round = (value: Record<string, number>) => Object.fromEntries(Object.entries(value).map(([k, v]) => [k, Math.round(v * 1000) / 1000 + 0]));

describe("avatar crop math", () => {
  it("crops the centered square at zoom 1", () => {
    expect(round(cropRect(wide, { zoom: 1, x: 0, y: 0 }))).toEqual({ x: 250, y: 0, side: 500 });
  });

  it("keeps the image covering the crop area when dragged too far", () => {
    expect(round(clampView(wide, { zoom: 1, x: 999, y: -50 }))).toEqual({ zoom: 1, x: 140, y: 0 });
    expect(round(cropRect(wide, clampView(wide, { zoom: 1, x: 999, y: 0 })))).toEqual({ x: 0, y: 0, side: 500 });
    expect(round(cropRect(wide, clampView(wide, { zoom: 1, x: -999, y: 0 })))).toEqual({ x: 500, y: 0, side: 500 });
  });

  it("zooms around the center and limits zoom to 1..4", () => {
    const view = zoomView(wide, { zoom: 1, x: 100, y: 0 }, 2);
    expect(round(view)).toEqual({ zoom: 2, x: 200, y: 0 });
    expect(cropRect(wide, view).side).toBeCloseTo(250);
    expect(zoomView(wide, view, 10).zoom).toBe(4);
    expect(round(zoomView(wide, view, 0.2))).toEqual({ zoom: 1, x: 100, y: 0 });
  });
});
