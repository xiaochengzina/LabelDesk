/**
 * 网格排布引擎：把 GridSpec + 变量值算成「每格落在哪里、用多大字号、放不放得下」。
 *
 * 三条不可让步的点：
 * 1. **只在整数个点上是**（40mm@203dpi=320 点、9pt→25 点）。落在小数点上的字号，
 *    最后由驱动或二值化决定那一笔是 2 点还是 3 点，不可控。
 * 2. **测量用画布 ctx 和 elements.ts 里同一套 wrapLines**，量的和画的不会分家。
 * 3. **放不下是错误**：返回带格名、需要多少点、可用多少点的清单，由打印入口决定不出纸。
 *    只有显式 `allowTruncate` 的格才会被截断加省略号。
 *
 * 跨行/跨列的文字格不参与轨道尺寸计算（只在自己的合并盒子里判定），
 * 这是当前实现的边界，网格编辑器要避开「跨行格撑高」这类需求。
 */

import type { LabelLayout } from "../model/types";
import { DEFAULT_CELL_FIT, readingFrame, type CellFit, type GridCell, type GridSpec, type GridTrack } from "../model/grid";
import { dotsToMm, mmToDots, ptToDots } from "../model/units";
import { FONT_STACKS, extractVariableNames, resolveVariables, wrapLines, type RenderContext } from "./elements";

export interface PlacedCell {
  cell: GridCell;
  /** 阅读朝向下的格子矩形（毫米） */
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** 实际字号（整数点）；非文字格为 0 */
  dots: number;
  rows: number;
  /** 截断后的文本（未截断时为原文） */
  text: string;
  truncated: boolean;
}

export interface GridError {
  cellId: string;
  /** 给操作员看的话：这一格为什么放不下 */
  message: string;
  neededDots: number;
  availDots: number;
}

export interface GridLayoutResult {
  cells: PlacedCell[];
  errors: GridError[];
  scale: number;
  frame: { widthMm: number; heightMm: number };
  rowHeights: number[];
  colWidths: number[];
  gapRowDots: number;
}

interface Meas {
  ctx: CanvasRenderingContext2D;
  dpi: number;
}

function fitOf(cell: GridCell): CellFit {
  return { ...DEFAULT_CELL_FIT, ...(cell.fit ?? {}) };
}

/** 变量全空 → 该格视为无内容（auto 轨道随之塌缩），这就是「空值不占位」 */
function cellContent(cell: GridCell, variables: Record<string, string>): string {
  const raw = cell.kind === "text" ? cell.text ?? "" : cell.value ?? cell.text ?? "";
  if (!raw) return "";
  const names = extractVariableNames(raw);
  if (names.length && names.every((n) => !(variables[n] ?? "").trim())) return "";
  return resolveVariables(raw, variables).trim();
}

function setFont(m: Meas, cell: GridCell, dots: number, lsDots: number): void {
  const style = cell.italic ? "italic " : "";
  const weight = cell.bold ? "bold " : "";
  m.ctx.font = `${style}${weight}${dots}px ${FONT_STACKS[cell.fontFamily ?? "sans"] ?? FONT_STACKS.sans}`;
  try {
    (m.ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${lsDots}px`;
  } catch {
    /* 不支持 letterSpacing 的环境忽略即可，与 elements.ts 的处理保持一致 */
  }
}

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** 当前系数下这一格的字号（整数点）与字距 */
function sizeFor(m: Meas, cell: GridCell, scale: number): { dots: number; ls: number; fit: CellFit } {
  const fit = fitOf(cell);
  const dots = clampInt(
    Math.round(ptToDots(fit.basePt, m.dpi) * scale),
    ptToDots(fit.minPt, m.dpi),
    ptToDots(fit.maxPt, m.dpi),
  );
  return { dots, ls: Math.round(ptToDots(cell.letterSpacingPt ?? 0, m.dpi) * scale), fit };
}

/** 单行文字在当前字号下占多高（点） */
function lineHeightFor(m: Meas, cell: GridCell, scale: number): number {
  const { dots, fit } = sizeFor(m, cell, scale);
  return Math.max(1, Math.round(dots * fit.lineHeight));
}

function trackMm(t: GridTrack): number | null {
  return "mm" in t ? t.mm : null;
}
function trackIsAuto(t: GridTrack): boolean {
  return "auto" in t;
}
function trackFr(t: GridTrack): number | null {
  return "fr" in t ? t.fr : null;
}

export function layoutGrid(layout: LabelLayout, rc: RenderContext): GridLayoutResult {
  const grid = layout.grid as GridSpec;
  const m: Meas = { ctx: rc.ctx, dpi: rc.dpi };
  const frame = readingFrame(grid, layout.settings);
  const availW = mmToDots(frame.widthMm, m.dpi);
  const availH = mmToDots(frame.heightMm, m.dpi);
  const gapCol = mmToDots(grid.gapColMm, m.dpi);
  const gapRow = mmToDots(grid.gapRowMm, m.dpi);
  const colCount = grid.cols.length;
  const rowCount = grid.rows.length;

  /** 列宽：定值 / auto 取该列最宽的单行文本 / fr 平分剩余 */
  const computeCols = (scale: number): number[] => {
    const widths = new Array<number>(colCount).fill(0);
    let used = 0;
    let frSum = 0;
    for (let i = 0; i < colCount; i++) {
      const t = grid.cols[i];
      const mm = trackMm(t);
      if (mm !== null) {
        widths[i] = mmToDots(mm, m.dpi);
        used += widths[i];
        continue;
      }
      if (trackIsAuto(t)) {
        let widest = 0;
        for (const cell of grid.cells) {
          if (cell.col !== i || cell.kind !== "text" || (cell.colSpan ?? 1) !== 1) continue;
          const content = cellContent(cell, rc.variables);
          if (!content) continue;
          const { dots, ls } = sizeFor(m, cell, scale);
          setFont(m, cell, dots, ls);
          widest = Math.max(widest, Math.ceil(m.ctx.measureText(content).width));
        }
        widths[i] = widest;
        used += widest;
        continue;
      }
      frSum += trackFr(t) ?? 0;
    }
    const leftover = Math.max(0, availW - used - gapCol * Math.max(0, colCount - 1));
    return frSum > 0 ? distribute(widths, grid.cols, leftover, frSum, gapCol) : widths;
  };

  /** 行高：定值 / auto 取该行内容高 / fr 平分剩余 */
  const computeRows = (scale: number, colWidths: number[]) => {
    const heights = new Array<number>(rowCount).fill(0);
    const needs: Array<Map<string, { dots: number; rows: number; lineHeight: number }>> = [];
    let used = 0;
    let frSum = 0;

    for (let r = 0; r < rowCount; r++) {
      const perCell = new Map<string, { dots: number; rows: number; lineHeight: number }>();
      let tallest = 0;
      for (const cell of grid.cells) {
        if (cell.row !== r || (cell.rowSpan ?? 1) !== 1) continue;
        if (cell.kind === "line") {
          const h = Math.max(1, mmToDots(cell.strokeWidthMm ?? 0.3, m.dpi));
          perCell.set(cell.id, { dots: 0, rows: 1, lineHeight: h });
          tallest = Math.max(tallest, h);
          continue;
        }
        const content = cellContent(cell, rc.variables);
        if (cell.kind !== "text") {
          perCell.set(cell.id, { dots: 0, rows: 1, lineHeight: 0 });
          continue;
        }
        if (!content) {
          perCell.set(cell.id, { dots: 0, rows: 1, lineHeight: 0 });
          continue;
        }
        const { dots, ls, fit } = sizeFor(m, cell, scale);
        const lineHeight = Math.max(1, Math.round(dots * fit.lineHeight));
        const width = colWidths[cell.col] ?? 0;
        setFont(m, cell, dots, ls);
        const rows = fit.wrap ? Math.max(1, wrapLines(m.ctx, content, width).length) : 1;
        perCell.set(cell.id, { dots, rows, lineHeight });
        tallest = Math.max(tallest, lineHeight * rows);
      }
      needs.push(perCell);

      const t = grid.rows[r];
      const mm = trackMm(t);
      if (mm !== null) {
        heights[r] = mmToDots(mm, m.dpi);
        used += heights[r];
      } else if (trackIsAuto(t)) {
        heights[r] = tallest;
        used += tallest;
      } else {
        frSum += trackFr(t) ?? 0;
      }
    }

    const leftover = Math.max(0, availH - used - gapRow * Math.max(0, rowCount - 1));
    let out = heights;
    if (frSum > 0) out = distribute(heights, grid.rows, leftover, frSum, gapRow);
    return { heights: out, needs };
  };

  const totalAt = (heights: number[]) => heights.reduce((a, b) => a + b, 0) + gapRow * Math.max(0, heights.length - 1);

  // --- 系数搜索：先按 1.0 试；能撑满就往上二分，放不下就往下二分 ---
  let scale = 1;
  let colWidths = computeCols(scale);
  let { heights, needs } = computeRows(scale, colWidths);

  if (grid.fill && totalAt(heights) <= availH) {
    /**
     * 撑满的接受条件必须是两条：整体不超出 **且没有任何一行折行**。
     * 只看总高度的话，折行只是让行变高、总数照样「放得下」，
     * 于是字号会被撑到把 `CPU R7-7840` 这种词拆成两行 —— 那才是真的难看。
     */
    const fitsUnwrapped = (f: number) => {
      const probe = computeRows(f, computeCols(f));
      const noWrap = probe.needs.every((map) => [...map.values()].every((v) => v.rows <= 1));
      return noWrap && totalAt(probe.heights) <= availH;
    };
    let lo = 1;
    let hi = grid.maxScale;
    for (let i = 0; i < 16 && hi - lo > 0.005; i++) {
      const mid = (lo + hi) / 2;
      if (fitsUnwrapped(mid)) lo = mid;
      else hi = mid;
    }
    scale = lo;
  }

  colWidths = computeCols(scale);
  ({ heights, needs } = computeRows(scale, colWidths));

  if (totalAt(heights) > availH) {
    let lo = grid.minScale;
    let hi = scale;
    for (let i = 0; i < 16 && hi - lo > 0.005; i++) {
      const mid = (lo + hi) / 2;
      if (totalAt(computeRows(mid, computeCols(mid)).heights) <= availH) lo = mid;
      else hi = mid;
    }
    scale = lo;
  }

  colWidths = computeCols(scale);
  ({ heights, needs } = computeRows(scale, colWidths));

  /**
   * 整张放不下时的处理顺序，刻意是「先让步、后报错」：
   *   1) 只让**显式允许截断**的行收缩（备注这类天然长文本），其余行一个字都不许少；
   *   2) 让步之后还放不下就报错点名。
   *
   * 为什么必须在这里判：auto 轨道的高度是从内容算出来的，所以「内容超出自己的
   * 格子」在结构上不可能发生 —— 唯一真实的失败判据是**各行需求之和超过可用长度**。
   */
  const cellsInRow = (r: number) =>
    grid.cells.filter((c) => c.row === r && c.kind === "text" && (c.rowSpan ?? 1) === 1);
  const clipped = new Set<number>();
  let deficit = totalAt(heights) - availH;
  if (deficit > 0) {
    const truncatableRows = grid.rows
      .map((_, r) => r)
      .filter((r) => {
        const inRow = cellsInRow(r);
        return inRow.length > 0 && inRow.every((c) => fitOf(c).allowTruncate);
      })
      .sort((a, b) => heights[b] - heights[a]);
    for (const r of truncatableRows) {
      if (deficit <= 0) break;
      const give = Math.min(deficit, Math.floor(heights[r] / 2));
      if (give <= 0) continue;
      heights[r] -= give;
      clipped.add(r);
      deficit -= give;
    }
  }
  const stillOver = totalAt(heights) - availH;

  // 撑满后剩下的空白：有 fr 行就落在 fr 行里（computeRows 已经分掉），没有就摊给行距
  let pitch = gapRow;
  const total = totalAt(heights);
  const hasFrRow = grid.rows.some((t) => trackFr(t) !== null);
  if (grid.fill && total < availH && !hasFrRow && rowCount > 1) {
    pitch += Math.floor((availH - total) / (rowCount - 1));
  }

  // --- 轨道起点 ---
  const rowTops: number[] = [];
  let yCursor = 0;
  for (let r = 0; r < rowCount; r++) {
    rowTops.push(yCursor);
    yCursor += heights[r] + pitch;
  }
  const colLefts: number[] = [];
  let xCursor = 0;
  for (let c = 0; c < colCount; c++) {
    colLefts.push(xCursor);
    xCursor += colWidths[c] + gapCol;
  }

  // --- 逐格落位与判定 ---
  const errors: GridError[] = [];
  const placed: PlacedCell[] = [];

  for (const cell of grid.cells) {
    const spanR = cell.rowSpan ?? 1;
    const spanC = cell.colSpan ?? 1;
    const xDots = colLefts[cell.col] ?? 0;
    const yDots = rowTops[cell.row] ?? 0;
    const wDots = sumSlice(colWidths, cell.col, spanC) + gapCol * (spanC - 1);
    const hDots = sumSlice(heights, cell.row, spanR) + pitch * (spanR - 1);
    const box = (text: string, rows: number, dots: number, truncated: boolean): PlacedCell => ({
      cell,
      xMm: dotsToMm(xDots, m.dpi),
      yMm: dotsToMm(yDots, m.dpi),
      widthMm: dotsToMm(wDots, m.dpi),
      heightMm: dotsToMm(hDots, m.dpi),
      dots,
      rows,
      text,
      truncated,
    });

    const content = cellContent(cell, rc.variables);

    if (cell.kind === "line" || cell.kind === "spacer") {
      placed.push(box("", 1, 0, false));
      continue;
    }
    if (!content) continue; // 空值不占位，也不产出格子
    if (cell.kind !== "text") {
      placed.push(box(content, 1, 0, false));
      continue;
    }

    const singleSpan = spanR === 1 && spanC === 1;
    const info = singleSpan ? needs[cell.row]?.get(cell.id) : undefined;
    const { dots, ls, fit } = sizeFor(m, cell, scale);
    const lineHeight = info?.lineHeight ?? lineHeightFor(m, cell, scale);

    setFont(m, cell, dots, ls);
    const wrapped = fit.wrap ? wrapLines(m.ctx, content, wDots) : [content];
    const rowCount2 = Math.max(1, wrapped.length);
    const singleWidth = Math.ceil(m.ctx.measureText(content).width);
    const needed = lineHeight * rowCount2;
    const label = cell.name ?? cell.id;

    if (!fit.wrap && singleWidth > wDots) {
      if (fit.allowTruncate) {
        placed.push(box(cutPrefix(m.ctx, content, wDots), 1, dots, true));
      } else {
        errors.push({
          cellId: cell.id,
          message: `格子「${label}」单行需要 ${singleWidth} 点，可用 ${wDots} 点。请缩短这一列的内容。`,
          neededDots: singleWidth,
          availDots: wDots,
        });
        placed.push(box(content, 1, dots, false));
      }
      continue;
    }

    if (needed > hDots) {
      if (fit.allowTruncate) {
        const maxRows = Math.max(1, Math.floor(hDots / lineHeight));
        const kept = wrapped.slice(0, maxRows).join("\n");
        const didCut = rowCount2 > maxRows;
        placed.push(box(didCut ? `${kept}…` : kept, Math.min(rowCount2, maxRows), dots, didCut));
      } else {
        errors.push({
          cellId: cell.id,
          message:
            `格子「${label}」缩到最小字号仍需要 ${needed} 点，可用 ${hDots} 点。` +
            `请缩短这一列的内容，或换大一号标签纸。`,
          neededDots: needed,
          availDots: hDots,
        });
        placed.push(box(content, rowCount2, dots, false));
      }
      continue;
    }

    placed.push(box(content, rowCount2, dots, false));
  }

  // 让步也用尽：整张还是放不下，点名需求最大的几行，直到够上超出量
  if (stillOver > 0) {
    const ranked = heights
      .map((h, r) => ({ r, h }))
      .filter((x) => x.h > 0)
      .sort((a, b) => b.h - a.h);
    let accounted = 0;
    for (const { r, h } of ranked) {
      if (accounted >= stillOver) break;
      const names = cellsInRow(r).map((c) => c.name ?? c.id);
      errors.push({
        cellId: names[0] ?? `row-${r}`,
        message:
          `第 ${r + 1} 行（${names.join("、") || "内容"}）缩到最小字号仍放不下：` +
          `整张超出 ${stillOver} 点，这一行占 ${h} 点。请缩短这一列的内容，或换大一号标签纸。`,
        neededDots: h,
        availDots: Math.max(0, Math.floor((h * availH) / totalAt(heights))),
      });
      accounted += h;
    }
  }

  return {
    cells: placed,
    errors,
    scale,
    frame,
    rowHeights: heights,
    colWidths,
    gapRowDots: pitch,
  };
}

/** 把剩余空间按 fr 权重分进轨道，最后一条吃掉取整误差 */
function distribute(
  sizes: number[],
  tracks: GridTrack[],
  leftover: number,
  frSum: number,
  gap: number,
): number[] {
  const out = [...sizes];
  const indices = tracks.map((t, i) => (trackFr(t) !== null ? i : -1)).filter((i) => i >= 0);
  let assigned = 0;
  indices.forEach((i, order) => {
    const t = tracks[i] as { fr: number };
    const room = Math.max(0, leftover - gap * 0);
    const share = order === indices.length - 1 ? room - assigned : Math.floor((room * t.fr) / frSum);
    out[i] += share;
    assigned += share;
  });
  return out;
}

function sumSlice(values: number[], from: number, count: number): number {
  return values.slice(from, from + count).reduce((a, b) => a + b, 0);
}

/** 当前字号下能放下的最长前缀 + 省略号 */
function cutPrefix(ctx: CanvasRenderingContext2D, text: string, widthDots: number): string {
  let lo = 0;
  let hi = text.length;
  let best = 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= widthDots) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return `${text.slice(0, best)}…`;
}
