import { CanvasTexture } from 'three';
import type { Vec3 } from '../geometry/types.ts';
import { NUMBER_COLORS, NUMBER_COLORS_DARK, probRgba } from './palette.ts';
import type { PaintableCell, PaintOptions } from './palette.ts';

// 通用多面体 atlas 纹理：每格的多边形面片画进图集的一个 tile，
// 顶点 UV 直接取其在图集内的坐标（足球使用，后续形状库复用）。
// CanvasTexture 关闭 flipY，UV v = y / canvasHeight。
export const ATLAS_TILE_PX = 96;
const TILE_PAD = 6;

interface CellTile {
  /** 面片各顶点在图集内的像素坐标 */
  readonly points: Vec2[];
  readonly centroid: Vec2;
}

type Vec2 = readonly [number, number];

export class PolyhedronPainter {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  private readonly tiles: CellTile[] = [];

  constructor(patches: readonly Vec3[][]) {
    const count = patches.length;
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    this.canvas = document.createElement('canvas');
    this.canvas.width = cols * ATLAS_TILE_PX;
    this.canvas.height = rows * ATLAS_TILE_PX;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = 'srgb';
    this.texture.flipY = false;

    patches.forEach((patch, cell) => {
      // 投影到面片自身平面：丢弃法向分量最大的轴
      const normal = polygonNormal(patch);
      const dominant = dominantAxis(normal);
      const flat = patch.map((p) => dropAxis(p, dominant) as Vec2);
      // 等比缩放居中进 tile（保持形状，留边防跨 tile 采样）
      const col = cell % cols;
      const row = Math.floor(cell / cols);
      const originX = col * ATLAS_TILE_PX;
      const originY = row * ATLAS_TILE_PX;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y] of flat) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      const span = Math.max(maxX - minX, maxY - minY) || 1;
      const scale = (ATLAS_TILE_PX - TILE_PAD * 2) / span;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const points = flat.map(
        ([x, y]) =>
          [
            originX + ATLAS_TILE_PX / 2 + (x - cx) * scale,
            originY + ATLAS_TILE_PX / 2 + (y - cy) * scale,
          ] as Vec2,
      );
      this.tiles.push({ points, centroid: tileCentroid(points) });
    });
  }

  // 面片顶点的图集 UV（u = x/W, v = y/H，flipY=false）
  getUVs(cell: number): number[] {
    const uvs: number[] = [];
    for (const [x, y] of this.tiles[cell].points) {
      uvs.push(x / this.canvas.width, y / this.canvas.height);
    }
    return uvs;
  }

  redrawAll(
    cells: readonly PaintableCell[],
    options: PaintOptions = { darkScheme: false },
  ): void {
    const ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (let index = 0; index < this.tiles.length; index++) {
      this.drawCell(ctx, index, cells[index], options);
    }
    this.texture.needsUpdate = true;
  }

  private drawCell(
    ctx: CanvasRenderingContext2D,
    index: number,
    cell: PaintableCell,
    options: PaintOptions,
  ): void {
    const tile = this.tiles[index];
    const dark = options.darkScheme;
    // 底色铺满 tile（防边缘采样露底），多边形描边区分格线
    ctx.fillStyle = dark ? '#181818' : '#f2f2f2';
    const tileX = Math.floor(tile.points[0][0] / ATLAS_TILE_PX) * ATLAS_TILE_PX;
    const tileY = Math.floor(tile.points[0][1] / ATLAS_TILE_PX) * ATLAS_TILE_PX;
    ctx.fillRect(tileX, tileY, ATLAS_TILE_PX, ATLAS_TILE_PX);

    ctx.beginPath();
    ctx.moveTo(tile.points[0][0], tile.points[0][1]);
    for (let i = 1; i < tile.points.length; i++) {
      ctx.lineTo(tile.points[i][0], tile.points[i][1]);
    }
    ctx.closePath();

    // 填充状态色
    if (cell.isOpen) {
      ctx.fillStyle = cell.isBomb ? '#e23c3c' : dark ? '#2b2b2b' : '#dcdcdc';
    } else {
      ctx.fillStyle = dark ? '#3f3f3f' : '#bdbdbd';
    }
    ctx.fill();
    ctx.strokeStyle = dark ? '#111111' : '#8a8a8a';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 未开格热力叠加
    const prob = options.probabilities?.get(index);
    if (!cell.isOpen && prob != null) {
      ctx.fillStyle = probRgba(prob);
      ctx.fill();
    }

    // 中心内容：数字 / 旗 / 雷
    const [cx, cy] = tile.centroid;
    if (cell.isOpen && !cell.isBomb && cell.count > 0) {
      const colors = dark ? NUMBER_COLORS_DARK : NUMBER_COLORS;
      ctx.fillStyle = colors[cell.count] ?? '#333';
      ctx.font = `bold ${Math.round(ATLAS_TILE_PX * 0.42)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cell.count), cx, cy + 1);
    } else {
      const emoji = cell.isFlag
        ? '🚩'
        : cell.isQuestion
          ? '❓'
          : cell.isBomb && (cell.isUncovered || cell.isOpen)
            ? '💣'
            : '';
      if (emoji) {
        ctx.font = `${Math.round(ATLAS_TILE_PX * 0.4)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(emoji, cx, cy + 1);
      }
    }
  }
}

function polygonNormal(patch: readonly Vec3[]): Vec3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < patch.length; i++) {
    const a = patch[i];
    const b = patch[(i + 1) % patch.length];
    nx += a[1] * b[2] - a[2] * b[1];
    ny += a[2] * b[0] - a[0] * b[2];
    nz += a[0] * b[1] - a[1] * b[0];
  }
  return [nx, ny, nz];
}

function dominantAxis(normal: Vec3): 0 | 1 | 2 {
  const abs = [Math.abs(normal[0]), Math.abs(normal[1]), Math.abs(normal[2])];
  if (abs[0] >= abs[1] && abs[0] >= abs[2]) return 0;
  if (abs[1] >= abs[2]) return 1;
  return 2;
}

function dropAxis(p: Vec3, axis: 0 | 1 | 2): Vec2 {
  if (axis === 0) return [p[1], p[2]];
  if (axis === 1) return [p[0], p[2]];
  return [p[0], p[1]];
}

function tileCentroid(points: readonly Vec2[]): Vec2 {
  // 多边形面积质心（比顶点平均更能代表视觉中心）
  let cx = 0;
  let cy = 0;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  area /= 2;
  if (Math.abs(area) < 1e-6) {
    const avgX = points.reduce((s, p) => s + p[0], 0) / points.length;
    const avgY = points.reduce((s, p) => s + p[1], 0) / points.length;
    return [avgX, avgY];
  }
  return [cx / (6 * area), cy / (6 * area)];
}
