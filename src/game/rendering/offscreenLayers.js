// ============================================================
//  offscreenLayers.js
//  Offscreen canvas layering for performance optimization.
//  Static layers (grid, path) are drawn once to offscreen canvases
//  and blitted each frame instead of re-drawing from scratch.
// ============================================================

import { COLS, ROWS, TILE_SIZE, PATH_TILE_SET, getCurrentPathGrid } from '../constants';

const CANVAS_W = COLS * TILE_SIZE;
const CANVAS_H = ROWS * TILE_SIZE;

const FIELD_PALETTES = {
  forest: ['#263f35', '#2d4a3d', '#21382f', '#426050', '#8a7354', '#be9e70'],
  desert: ['#635340', '#6e5c45', '#514333', '#807058', '#9d794d', '#d8b682'],
  ice: ['#344c59', '#3c5662', '#2b414e', '#53717e', '#576e77', '#abc2c7'],
  volcanic: ['#443333', '#4c3836', '#32292b', '#61443f', '#704942', '#bb7d60'],
  cosmic: ['#302e47', '#393552', '#27263c', '#514668', '#645475', '#a691ad'],
};

/**
 * Create offscreen canvas layers.
 * Returns { staticLayer, pathLayer } — each is an OffscreenCanvas or canvas element.
 */
export function createOffscreenLayers(world = 'forest') {
  function createLayer() {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(CANVAS_W, CANVAS_H);
    const layer = document.createElement('canvas');
    layer.width = CANVAS_W;
    layer.height = CANVAS_H;
    return layer;
  }

  const palette = FIELD_PALETTES[world] || FIELD_PALETTES.forest;
  const staticLayer = createLayer();
  const pathLayer = createLayer();

  const staticCtx = staticLayer.getContext('2d');
  const pathCtx = pathLayer.getContext('2d');

  if (staticCtx) {
    staticCtx.imageSmoothingEnabled = false;
    drawGridStatic(staticCtx, palette);
  }
  if (pathCtx) {
    pathCtx.imageSmoothingEnabled = false;
    drawPathStatic(pathCtx, palette);
  }

  return { staticLayer, pathLayer, staticCtx, pathCtx, palette };
}

/**
 * Draw grid to offscreen canvas (static — never changes).
 */
function drawGridStatic(ctx, palette) {
  const [ground, light, dark, detail] = palette;
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const x = col * TILE_SIZE;
      const y = row * TILE_SIZE;
      const elevation = Math.sin(col * 0.74 + row * 0.25) + Math.cos(row * 0.82 - col * 0.19);
      ctx.fillStyle = elevation > 0.85 ? light : ground;
      ctx.fillRect(x, y, TILE_SIZE - 1, TILE_SIZE - 1);
      if (elevation > 0.45 && (col * 11 + row * 13) % 9 < 3) {
        ctx.fillStyle = detail;
        ctx.beginPath();
        ctx.moveTo(x + 24, y + 16);
        ctx.lineTo(x + 18, y + 28);
        ctx.lineTo(x + 30, y + 28);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

function drawPathStatic(ctx, palette) {
  const [, , , , edge, road] = palette;
  for (const key of PATH_TILE_SET) {
    const [col, row] = key.split(',').map(Number);
    const x = col * TILE_SIZE;
    const y = row * TILE_SIZE;
    ctx.fillStyle = edge;
    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
    ctx.fillStyle = road;
    ctx.fillRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
    ctx.fillStyle = edge;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(x + 10 + (col * 7) % 11, y + 13 + (row * 5) % 14, 2, 2);
    ctx.fillRect(x + 33, y + 21 + (col + row) % 5, 3, 1);
    ctx.globalAlpha = 1;
  }

  const waypoints = getCurrentPathGrid();
  if (!waypoints?.length) return;
  const [[entryCol, entryRow], [exitCol, exitRow]] = [waypoints[0], waypoints[waypoints.length - 1]];
  const entryX = (entryCol + 0.5) * TILE_SIZE;
  const entryY = (entryRow + 0.5) * TILE_SIZE;
  ctx.fillStyle = '#35443b';
  ctx.beginPath();
  ctx.moveTo(entryX - 10, entryY - 9);
  ctx.lineTo(entryX + 5, entryY);
  ctx.lineTo(entryX - 10, entryY + 9);
  ctx.closePath();
  ctx.fill();

  const exitX = (exitCol + 0.5) * TILE_SIZE;
  const exitY = (exitRow + 0.5) * TILE_SIZE;
  ctx.fillStyle = '#35443b';
  ctx.fillRect(exitX - 12, exitY - 15, 24, 30);
  ctx.strokeStyle = '#efd49b';
  ctx.lineWidth = 2;
  ctx.strokeRect(exitX - 12, exitY - 15, 24, 30);
  ctx.fillStyle = '#efd49b';
  ctx.fillRect(exitX - 4, exitY - 6, 8, 12);
}

/**
 * Blit offscreen layers onto the main canvas.
 * Call this at the start of renderFrame instead of drawing grid/path manually.
 *
 * @param {CanvasRenderingContext2D} mainCtx
 * @param {object} layers - { staticLayer, pathLayer }
 */
export function blitOffscreenLayers(mainCtx, layers) {
  const { staticLayer, pathLayer } = layers;

  // Draw static grid background
  if (staticLayer) {
    mainCtx.drawImage(staticLayer, 0, 0, CANVAS_W, CANVAS_H);
  }

  // Draw path overlay
  if (pathLayer) {
    mainCtx.drawImage(pathLayer, 0, 0, CANVAS_W, CANVAS_H);
  }
}

/**
 * Rebuild the path layer (call only when path changes).
 */
export function rebuildPathLayer(layers) {
  if (!layers.pathCtx) return;

  const ctx = layers.pathCtx;
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  drawPathStatic(ctx, layers.palette);
}

/**
 * Rebuild the static grid layer (call when visual settings change).
 */
export function rebuildStaticLayer(layers) {
  if (!layers.staticCtx) return;

  const ctx = layers.staticCtx;
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  drawGridStatic(ctx, layers.palette);
}
