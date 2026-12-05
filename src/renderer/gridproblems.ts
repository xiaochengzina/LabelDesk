/**
 * 网格体检：给打印入口用的「能不能出纸」，和给编辑面板用的实时排布诊断。
 *
 * 两者共用同一个引擎、同一个 DPI，否则会出现「预览说行、真机说不行」。
 * 判据也不能借用另一套渲染路径 —— 这里只开一块 1×1 的离屏画布做文字测量，
 * 量出来的就是打印时会画出来的那一份。
 */

import type { LabelLayout } from "../model/types";
import { gridIssues, readingFrame } from "../model/grid";
import { mmToDots } from "../model/units";
import { createRenderContext } from "./renderer";
import { layoutGrid, type GridLayoutResult, type GridError, type PlacedCell } from "./grid";

export interface GridProblem extends GridError {
  /** 连同结构问题一起排好的可读行 */
  display: string;
}

export interface GridInspection {
  scale: number;
  /** 各行占用（整数点） */
  rowHeights: number[];
  usedDots: number;
  availDots: number;
  cells: PlacedCell[];
  /** 结构问题：重叠、行列越界 */
  issues: string[];
  /** 放不下 */
  errors: GridError[];
  ok: boolean;
}

function measureCanvas(): CanvasRenderingContext2D | null {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  return canvas.getContext("2d");
}

/** 完整排布结果 + 结构/容量问题，编辑面板与打印入口都读它 */
export function gridInspect(
  layout: LabelLayout,
  variables: Record<string, string>,
  dpi: number,
): GridInspection {
  const grid = layout.grid;
  if (!grid) {
    return { scale: 1, rowHeights: [], usedDots: 0, availDots: 0, cells: [], issues: [], errors: [], ok: true };
  }

  const issues = gridIssues(grid);
  const ctx = measureCanvas();
  if (!ctx) {
    const message = "无法创建画布，不能判断内容是否放得下";
    return { scale: 1, rowHeights: [], usedDots: 0, availDots: 0, cells: [], issues: [...issues, message], errors: [], ok: false };
  }

  const result: GridLayoutResult = layoutGrid(layout, createRenderContext(ctx, layout, { dpi, variables }));
  const availDots = mmToDots(readingFrame(grid, layout.settings).heightMm, dpi);
  const usedDots =
    result.rowHeights.reduce((a, b) => a + b, 0) + result.gapRowDots * Math.max(0, result.rowHeights.length - 1);

  return {
    scale: result.scale,
    rowHeights: result.rowHeights,
    usedDots,
    availDots,
    cells: result.cells,
    issues,
    errors: result.errors,
    ok: issues.length === 0 && result.errors.length === 0,
  };
}

/**
 * 打印前的问题清单。返回空数组才允许出纸 ——
 * 标签贴上去撕不下来，印一张内容残缺的比不打更糟。
 */
export function gridProblems(
  layout: LabelLayout,
  variables: Record<string, string>,
  dpi: number,
): GridProblem[] {
  if (!layout.grid) return [];
  const seen = new Set<string>();
  const out: GridProblem[] = [];
  const push = (cellId: string, message: string, neededDots = 0, availDots = 0): void => {
    if (seen.has(message)) return;
    seen.add(message);
    out.push({ cellId, message, neededDots, availDots, display: message });
  };

  const inspect = gridInspect(layout, variables, dpi);
  for (const message of inspect.issues) push("grid", message);
  for (const e of inspect.errors) push(e.cellId, e.message, e.neededDots, e.availDots);
  return out;
}
