/**
 * 打印前的网格体检：把「放不下」在出纸之前挑出来。
 *
 * 单独成一个入口是因为打印链路和预览链路都需要它，而它必须与绘制用**同一套
 * 引擎和同一个 DPI**，否则「预览说放得下、真机说放不下」又会变成两套判断。
 *
 * 返回的是可以直接显示给操作员的消息，不做吞掉错误的兜底：
 * 标签贴上去撕不下来，宁可让操作员改表格，也不要印一张内容残缺的标签。
 */

import type { LabelLayout } from "../model/types";
import { gridIssues } from "../model/grid";
import { createRenderContext } from "./renderer";
import { layoutGrid, type GridError } from "./grid";

export interface GridProblem extends GridError {
  /** 连同结构问题一起排好的可读行 */
  display: string;
}

export function gridProblems(
  layout: LabelLayout,
  variables: Record<string, string>,
  dpi: number,
): GridProblem[] {
  if (!layout.grid) return [];

  const structural = gridIssues(layout.grid).map((message) => ({
    cellId: "grid",
    message,
    neededDots: 0,
    availDots: 0,
    display: message,
  }));

  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return [...structural, {
      cellId: "grid",
      message: "无法创建画布，不能判断内容是否放得下",
      neededDots: 0,
      availDots: 0,
      display: "无法创建画布，不能判断内容是否放得下",
    }];
  }

  const rc = createRenderContext(ctx, layout, { dpi, variables });
  const result = layoutGrid(layout, rc);
  return [
    ...structural,
    ...result.errors.map((e) => ({ ...e, display: e.message })),
  ];
}
