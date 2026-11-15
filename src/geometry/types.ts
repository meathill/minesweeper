export type Vec3 = readonly [number, number, number];

// 立体棋盘几何抽象：格子仍以扁平 index 为主键，求解器/复盘/操作记录全部无感复用。
// patches 与邻接表同源：面片顶点既驱动 3D 渲染（贴图 UV / 拾取），也驱动共点邻接计算。
export interface BoardGeometry {
  readonly size: number;
  neighborsOf(index: number): readonly number[];
  /** 每个格子一个 3D 多边形面片，顶点按周向顺序排列 */
  readonly patches: readonly Vec3[][];
}
