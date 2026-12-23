import { paintTerrain, type TerrainScene } from "./hike-terrain";

// The land takes a few seconds to paint: do it away from the page.
self.onmessage = ({ data: { scene, detail, from, to } }: MessageEvent<{ scene: TerrainScene; detail: number; from: number; to: number }>) => {
  const canvas = new OffscreenCanvas(1, 1);
  paintTerrain(canvas, scene, detail, from, to);
  self.postMessage(canvas.transferToImageBitmap());
};
