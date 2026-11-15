import { CanvasTexture } from 'three';
import type { Vec3 } from '../geometry/types.ts';
import { cubeCellPosition } from '../geometry/cube.ts';
import { NUMBER_COLORS, NUMBER_COLORS_DARK, probRgba } from './palette.ts';
import type { PaintableCell, PaintOptions } from './palette.ts';

// 魔方纹理：每面一张 n×n CanvasTexture，状态变更重绘。
// 注意 three 的 CanvasTexture 默认 flipY=true：画布底行对应面片 UV v=0，
// 因此 row 0 画在画布底部（行序自下而上），配合面片 axisU/axisV 朝向。
export const CUBE_CELL_PX = 48;

export interface CubeFaceTexture {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
}

export class CubeBoardPainter {
  readonly faces: CubeFaceTexture[] = [];
  private readonly n: number;

  constructor(n: number) {
    this.n = n;
    const size = n * CUBE_CELL_PX;
    for (let face = 0; face < 6; face++) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = 'srgb';
      this.faces.push({ canvas, texture });
    }
  }

  redrawAll(
    cells: readonly PaintableCell[],
    options: PaintOptions = { darkScheme: false },
  ): void {
    for (let index = 0; index < cells.length; index++) {
      this.drawCell(index, cells[index], options);
    }
    for (const face of this.faces) face.texture.needsUpdate = true;
  }

  drawCell(
    index: number,
    cell: PaintableCell,
    options: PaintOptions = { darkScheme: false },
  ): void {
    const { face, row, col } = cubeCellPosition(index, this.n);
    const { canvas } = this.faces[face];
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    const px = CUBE_CELL_PX;
    const x = col * px;
    const y = (this.n - 1 - row) * px; // row 0 画在画布底部
    paintCellRect(ctx, x, y, px, cell, options, index);
    const target = this.faces[face];
    target.texture.needsUpdate = true;
  }
}

// 单格绘制：未开=浮雕色块(+热力叠加)，已开=平面+数字，旗/雷用 emoji
function paintCellRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  px: number,
  cell: PaintableCell,
  options: PaintOptions,
  index: number,
): void {
  const dark = options.darkScheme;
  const hiddenBase = dark ? '#3a3a3a' : '#bdbdbd';
  const hiddenLight = dark ? '#565656' : '#ffffff';
  const hiddenShadow = dark ? '#1f1f1f' : '#7b7b7b';
  const openBase = dark ? '#232323' : '#e2e2e2';
  const openBorder = dark ? '#000000' : '#9e9e9e';
  const inset = 1;

  if (cell.isOpen) {
    // 已开（含终局踩雷翻开的雷）
    const isHit = cell.isBomb && cell.isOpen;
    ctx.fillStyle = isHit ? '#e23c3c' : openBase;
    ctx.fillRect(x, y, px, px);
    ctx.strokeStyle = openBorder;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, px - 1, px - 1);
    if (cell.isBomb) {
      drawEmoji(ctx, '💣', x, y, px);
      return;
    }
    if (cell.count > 0) {
      const colors = dark ? NUMBER_COLORS_DARK : NUMBER_COLORS;
      ctx.fillStyle = colors[cell.count] ?? '#333';
      ctx.font = `bold ${Math.round(px * 0.62)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(cell.count), x + px / 2, y + px / 2 + 1);
    }
    return;
  }

  // 未开：浮雕 + 可选热力 + 旗/问号
  ctx.fillStyle = hiddenBase;
  ctx.fillRect(x, y, px, px);
  ctx.fillStyle = hiddenLight;
  ctx.fillRect(x, y, px, 2);
  ctx.fillRect(x, y, 2, px);
  ctx.fillStyle = hiddenShadow;
  ctx.fillRect(x, y + px - 2, px, 2);
  ctx.fillRect(x + px - 2, y, 2, px);

  const prob = options.probabilities?.get(index);
  if (prob != null) {
    ctx.fillStyle = probRgba(prob);
    ctx.fillRect(x + inset, y + inset, px - inset * 2, px - inset * 2);
  }
  if (cell.isFlag) drawEmoji(ctx, '🚩', x, y, px);
  else if (cell.isQuestion) drawEmoji(ctx, '❓', x, y, px);
  else if (cell.isUncovered) drawEmoji(ctx, '💣', x, y, px);
}

function drawEmoji(
  ctx: CanvasRenderingContext2D,
  emoji: string,
  x: number,
  y: number,
  px: number,
): void {
  ctx.font = `${Math.round(px * 0.6)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, x + px / 2, y + px / 2 + 1);
}

// 供 spatial-scene 定位六面面片：面中心与朝向（与 geometry/cube.ts 同一参数化）
export interface FacePlacement {
  readonly position: Vec3;
  readonly axisU: Vec3;
  readonly axisV: Vec3;
}

export function cubeFacePlacements(): FacePlacement[] {
  // 面片中心 = 各面原点 + axisU + axisV（面跨度 [-1,1]）
  return [
    { position: [0, 0, 1], axisU: [1, 0, 0], axisV: [0, 1, 0] },
    { position: [0, 0, -1], axisU: [-1, 0, 0], axisV: [0, 1, 0] },
    { position: [1, 0, 0], axisU: [0, 0, -1], axisV: [0, 1, 0] },
    { position: [-1, 0, 0], axisU: [0, 0, 1], axisV: [0, 1, 0] },
    { position: [0, 1, 0], axisU: [0, 0, 1], axisV: [1, 0, 0] },
    { position: [0, -1, 0], axisU: [0, 0, -1], axisV: [1, 0, 0] },
  ];
}
