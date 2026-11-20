import { describe, expect, it } from "vitest";
import { createImage } from "@/lib/shared/design/document";
import { historyOf, pushHistory, undoHistory } from "@/lib/shared/design/history";
import { createPath, defaultPathStroke } from "@/lib/shared/design/path";
import { pathRasterFrame } from "@/lib/shared/design/vector/path-paint";
import {
  adjustBrightnessContrast,
  rasterizedElement,
  rasterizedPixelSize,
  replaceElement,
} from "@/lib/shared/design/rasterize";
import type { DesignPage } from "@/lib/shared/design/schemas";
import { DESIGN_LIMITS, DesignElementKind, DesignPreset } from "@/lib/shared/design/types";

const IMAGE_ID = "33333333-3333-4333-8333-333333333333";

describe("rasterizedPixelSize", () => {
  it("keeps the frame size when it fits", () => {
    expect(rasterizedPixelSize(300, 200)).toEqual({ pixelWidth: 300, pixelHeight: 200 });
  });

  it("scales down to the raster side limit keeping the ratio", () => {
    const size = rasterizedPixelSize(DESIGN_LIMITS.maxRasterSide * 2, DESIGN_LIMITS.maxRasterSide);
    expect(size).toEqual({
      pixelWidth: DESIGN_LIMITS.maxRasterSide,
      pixelHeight: DESIGN_LIMITS.maxRasterSide / 2,
    });
  });
});

describe("rasterizedElement", () => {
  const page = { id: "p1", background: null, elements: [] };
  const source = {
    ...createImage("img", DesignPreset.FeedSquare, IMAGE_ID, null),
    name: "Foto",
    opacity: 0.5,
    blendMode: "multiply" as const,
    x: 10,
    y: 20,
  };

  it("keeps frame, name, blend and opacity under a new id", () => {
    const layer = rasterizedElement(source, "new-id");
    expect(layer.kind).toBe(DesignElementKind.Raster);
    expect(layer).toMatchObject({
      id: "new-id",
      name: "Foto",
      opacity: 0.5,
      blendMode: "multiply",
      x: 10,
      y: 20,
      width: source.width,
      height: source.height,
      pixelsVersionId: null,
    });
  });

  it("replaces the element in the same stack position", () => {
    const layer = rasterizedElement(source, "new-id");
    const stacked = { ...page, elements: [source, { ...source, id: "top" }] };
    const next = replaceElement(stacked, source.id, layer);
    expect(next.elements.map((item) => item.id)).toEqual(["new-id", "top"]);
  });
});

describe("adjustBrightnessContrast", () => {
  it("leaves pixels untouched with zero values and never alters alpha", () => {
    const data = new Uint8ClampedArray([10, 100, 200, 77]);
    adjustBrightnessContrast(data, 0, 0);
    expect([...data]).toEqual([10, 100, 200, 77]);
  });

  it("brightens and clamps", () => {
    const data = new Uint8ClampedArray([100, 250, 0, 255]);
    adjustBrightnessContrast(data, 0.5, 0);
    expect(data[0]).toBeGreaterThanOrEqual(227);
    expect(data[0]).toBeLessThanOrEqual(228);
    expect([data[1], data[3]]).toEqual([255, 255]);
  });
});

describe("flattening a path layer", () => {
  const page = { id: "p1", background: null, elements: [] };
  const path = createPath(
    {
      id: "vec",
      d: "M0 0L10 0L10 10Z",
      width: 40,
      height: 30,
      fill: { kind: "solid", color: `#${"ff0000"}` },
      stroke: { ...defaultPathStroke(`#${"000000"}`), width: 6, join: "bevel" },
    },
    { width: 100, height: 100 },
  );

  it("is one history step, keeps the stroke padded bounds and undoes to the same path", () => {
    const frame = pathRasterFrame(path);
    const raster = rasterizedElement(path, "raster", frame);
    const before: DesignPage = { ...page, elements: [path] };
    const start = historyOf(before);
    const after = pushHistory(
      start,
      replaceElement(before, path.id, raster),
      DESIGN_LIMITS.history,
    );
    expect(after.past).toHaveLength(1);
    expect(after.present.elements.map((item) => item.id)).toEqual(["raster"]);
    expect([raster.x, raster.y, raster.width, raster.height]).toEqual([
      path.x - 3,
      path.y - 3,
      path.width + 6,
      path.height + 6,
    ]);
    const undone = undoHistory(after);
    expect(undone.present).toBe(before);
    expect(undone.present.elements[0]).toBe(path);
  });

  it("keeps the exact bounds of a path without a stroke", () => {
    const bare = { ...path, stroke: null };
    const raster = rasterizedElement(bare, "raster", pathRasterFrame(bare));
    expect([raster.x, raster.y, raster.width, raster.height]).toEqual([
      bare.x,
      bare.y,
      bare.width,
      bare.height,
    ]);
  });
});
