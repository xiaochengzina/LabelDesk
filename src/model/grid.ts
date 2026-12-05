/**
 * 网格版式模型：标签的唯一坐标权威。
 *
 * 三条基本约定，都是为了解决「绝对定位 vs 自适应」这对矛盾：
 *
 * 1. **网格定义在阅读朝向里**。竖排标签就是「一张 30×50 的竖版网格，整张转 270°
 *    落到 50×30 的纸上」——旋转是文档属性，不是每个元素各自的事，
 *    所以格子里不再有 rotation，坐标只有一套。
 * 2. **轨道可以是定值、由内容决定（auto）、或按权重分剩余空间（fr）**。
 *    auto 轨道在内容为空时塌缩成 0，这就是「空值不占位」在网格里的表达。
 * 3. **放不下是错误，不是渲染细节**。缩到下限仍超出，就点名报「哪一格、差多少点、
 *    怎么改」，而不是印出一张内容残缺的标签——标签贴上去撕不下来。
 */

/** 一条轨道（行或列） */
export type GridTrack =
  | { mm: number }
  | { auto: true }
  | { fr: number };

export const FIXED = (mm: number): GridTrack => ({ mm });
export const AUTO: GridTrack = { auto: true };
export const FR = (fr: number): GridTrack => ({ fr });

export type GridCellKind = "text" | "barcode" | "qrcode" | "image" | "line" | "spacer";

/** 格内内容的排布要求 */
export interface CellFit {
  /** 基准字号（pt）：系数 1.0 时用它 */
  basePt: number;
  /** 字号上下限（pt）。撑满时最长按 maxPt，缩小时最短按 minPt */
  minPt: number;
  maxPt: number;
  /** 行高倍数 */
  lineHeight: number;
  /** 允许折行（格子会按内容变高，auto 轨道下尤其有用） */
  wrap: boolean;
  /**
   * 缩到下限仍放不下时是否允许截断加省略号。
   * 默认 false —— 宁可不出纸，也不印一张内容残缺的标签。
   * 只有天然长文本（备注之类）才该显式打开。
   */
  allowTruncate: boolean;
}

export interface GridCell {
  id: string;
  /** 给操作员看的名字，报错时用（「格子「型号」放不下」比「格子 c1 放不下」有用） */
  name?: string;
  row: number;
  col: number;
  rowSpan?: number;
  colSpan?: number;
  kind: GridCellKind;
  /** 文本内容或变量模板，如 `CPU {{CPU}}`；变量全空时该格不占位（auto 轨道塌缩） */
  text?: string;
  /** 条码/二维码的内容模板 */
  value?: string;
  fontFamily?: "sans" | "serif" | "mono";
  bold?: boolean;
  italic?: boolean;
  letterSpacingPt?: number;
  align?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  fit?: Partial<CellFit>;
  /** 一维码格式 */
  format?: "code128" | "code39" | "ean13" | "ean8" | "upca" | "itf14";
  showText?: boolean;
  /** 二维码纠错等级 */
  ecc?: "L" | "M" | "Q" | "H";
  /** line：线宽（毫米） */
  strokeWidthMm?: number;
  /** image：data URL */
  dataUrl?: string;
}

export interface GridSpec {
  rows: GridTrack[];
  cols: GridTrack[];
  cells: GridCell[];
  /** 整张网格在阅读朝向下相对纸张的旋转，落到纸上时一次性施加 */
  rotation: 0 | 90 | 180 | 270;
  /** 网格四周留白（毫米） */
  paddingMm: number;
  /** 行距 / 列距（毫米），随整体系数一起缩 */
  gapRowMm: number;
  gapColMm: number;
  /** 内容少时是否撑满（把剩余空白摊给 fr 轨道与行距） */
  fill: boolean;
  /** 整体缩放下限 / 上限 */
  minScale: number;
  maxScale: number;
}

export const DEFAULT_GRID: GridSpec = {
  rows: [AUTO],
  cols: [FR(1)],
  cells: [],
  rotation: 0,
  paddingMm: 2,
  gapRowMm: 0.9,
  gapColMm: 0.9,
  fill: true,
  minScale: 0.55,
  maxScale: 2.4,
};

export const DEFAULT_CELL_FIT: CellFit = {
  basePt: 9,
  minPt: 5.5,
  maxPt: 20,
  lineHeight: 1.15,
  wrap: true,
  allowTruncate: false,
};

/**
 * 阅读朝向下的网格可用幅面（毫米）。
 * 转 90/270 时纸张的宽高互换——这就是「竖排」在网格模型里的全部含义。
 */
export function readingFrame(
  grid: Pick<GridSpec, "rotation" | "paddingMm">,
  sheet: { widthMm: number; heightMm: number },
): { widthMm: number; heightMm: number } {
  const rotated = grid.rotation === 90 || grid.rotation === 270;
  const w = rotated ? sheet.heightMm : sheet.widthMm;
  const h = rotated ? sheet.widthMm : sheet.heightMm;
  return {
    widthMm: Math.max(0, w - 2 * grid.paddingMm),
    heightMm: Math.max(0, h - 2 * grid.paddingMm),
  };
}

/** 行/列下标越界检查：模板是数据，宁可早报错也不要画出格外的字 */
export function gridIssues(grid: GridSpec): string[] {
  const problems: string[] = [];
  const rowCount = grid.rows.length;
  const colCount = grid.cols.length;
  for (const cell of grid.cells) {
    if (cell.row < 0 || cell.row >= rowCount) {
      problems.push(`格子「${cell.id}」的行号 ${cell.row} 超出网格（共 ${rowCount} 行）`);
    }
    if (cell.col < 0 || cell.col >= colCount) {
      problems.push(`格子「${cell.id}」的列号 ${cell.col} 超出网格（共 ${colCount} 列）`);
    }
    const spanR = cell.rowSpan ?? 1;
    const spanC = cell.colSpan ?? 1;
    if (spanR < 1 || spanC < 1) problems.push(`格子「${cell.id}」的跨行列数必须 ≥ 1`);
    if (cell.row + spanR > rowCount) problems.push(`格子「${cell.id}」跨到第 ${cell.row + spanR} 行，超出 ${rowCount} 行`);
    if (cell.col + spanC > colCount) problems.push(`格子「${cell.id}」跨到第 ${cell.col + spanC} 列，超出 ${colCount} 列`);
  }
  problems.push(...overlaps(grid));
  return problems;
}

/** 同一格被两个格子占住 —— 网格编辑最容易犯 also 最难查的错 */
function overlaps(grid: GridSpec): string[] {
  const owner = new Map<string, string>();
  const out: string[] = [];
  for (const cell of grid.cells) {
    for (let r = cell.row; r < cell.row + (cell.rowSpan ?? 1); r++) {
      for (let c = cell.col; c < cell.col + (cell.colSpan ?? 1); c++) {
        const key = `${r}:${c}`;
        const prev = owner.get(key);
        if (prev) out.push(`格子「${cell.id}」与「${prev}」都占第 ${r + 1} 行第 ${c + 1} 列`);
        else owner.set(key, cell.id);
      }
    }
  }
  return out;
}
