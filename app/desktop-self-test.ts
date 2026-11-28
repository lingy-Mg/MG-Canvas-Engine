import type { ShapeObject } from "../core/document.ts";
import { createHistory, dispatch, redo, undo } from "../core/history.ts";
import { AssetVault } from "../features/image-assets.ts";
import { decodeProject, encodeProject } from "../platform/project.ts";
import { renderPng } from "./png-render.ts";

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error("Desktop self-test: " + message);
}

export async function renderSelfTest(canvas: HTMLCanvasElement) {
  const shape: ShapeObject = {
    id: "test-shape", kind: "shape", shape: "rect", at: { x: -32, y: -16 },
    width: 128, height: 64, rotation: 0, cornerRadius: 8,
    fill: "#3070c0", stroke: "#1b3a64", strokeWidth: 2, label: "渲染自检",
  };
  const empty = createHistory({
    id: "desktop-self-test", schemaVersion: 1, theme: "paper",
    order: [], objects: {}, assets: {},
  });
  const added = dispatch(empty, { label: "Self-test", patches: [{ op: "putObject", value: shape }] });
  const undone = undo(added.state).state;
  const restored = redo(undone).state;
  check(added.changeSet.added[0] === shape.id && undone.doc.order.length === 0 &&
    !undone.doc.objects[shape.id] && restored.doc.order[0] === shape.id,
    "Creating, undoing, or redoing the sample shape failed");

  const encoded = encodeProject(restored.doc, new AssetVault());
  const reopened = decodeProject(encoded).document;
  const saved = reopened.objects[shape.id];
  check(reopened.id === empty.doc.id && reopened.order.length === 1 && reopened.order[0] === shape.id &&
    saved?.kind === "shape" && saved.label === shape.label && saved.fill === shape.fill &&
    saved.at.x === shape.at.x && saved.at.y === shape.at.y &&
    saved.width === shape.width && saved.height === shape.height,
    "The saved sample did not reopen with the same shape");

  const { png, metadata } = await renderPng(canvas, encoded, { scale: 1 });
  const bitmap = await createImageBitmap(png);
  try {
    check(bitmap.width === metadata.width && bitmap.height === metadata.height && metadata.objectCount === 1,
      "The PNG size or object count is incorrect");
    const decoded = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true });
    check(decoded, "A Canvas 2D context was unavailable");
    decoded.drawImage(bitmap, 0, 0);
    const x = Math.round(metadata.offset.x + shape.at.x + 12);
    const y = Math.round(metadata.offset.y + shape.at.y + 12);
    const fill = decoded.getImageData(x, y, 1, 1).data;
    const background = decoded.getImageData(0, 0, 1, 1).data;
    check([48, 112, 192, 255].every((channel, index) => fill[index] === channel) &&
      background[3] === 255 && fill.some((channel, index) => background[index] !== channel),
      "The decoded PNG is missing the sample shape or background");
  } finally {
    bitmap.close();
  }

  return { png, metadata: { ...metadata, checks: ["edit-undo-redo", "project-round-trip", "png-pixels"] } };
}
