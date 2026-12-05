/**
 * 网格绘制：把排布结果画到画布上。
 *
 * 两件事刻意做在这里，而不是分散到各出口：
 * 1. **阅读朝向 → 纸张的一次性变换**。旋转是文档属性，格子里没有 rotation，
 *    所以坐标只有一套，不会出现「元素存的坐标」和「算出来的坐标」打架。
 * 2. **格子 → 元素定义的桥接**。文字/条码/二维码/图片/线条的绘制内核
 *    全部复用 elements.ts 里现成的定义，网格只负责决定「画在哪、多大、画什么」。
 *
 * 桥接时 `variables` 置空：排布阶段已经把变量替换完了，绘制阶段不能再替换一次，
 * 否则用户在表格里写了一串 `{{型号}}` 就会被二次展开。
 */

import type { LabelElement, LabelLayout } from "../model/types";
import { DEFAULT_CELL_FIT, type GridCell } from "../model/grid";
import { dotsToPt, mmToPx } from "../model/units";
import type { RenderContext } from "./elements";
import { drawElement } from "./renderer";
import { layoutGrid, type GridLayoutResult, type PlacedCell } from "./grid";

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  layout: LabelLayout,
  rc: RenderContext,
): GridLayoutResult {
  const grid = layout.grid!;
  const result = layoutGrid(layout, rc);
  const sheetW = mmToPx(layout.settings.widthMm, rc.dpi);
  const sheetH = mmToPx(layout.settings.heightMm, rc.dpi);
  const pad = mmToPx(grid.paddingMm, rc.dpi);

  const drawRc: RenderContext = { ...rc, variables: {} };

  ctx.save();
  switch (grid.rotation) {
    case 90:
      ctx.translate(sheetW - pad, pad);
      ctx.rotate((90 * Math.PI) / 180);
      break;
    case 180:
      ctx.translate(sheetW - pad, sheetH - pad);
      ctx.rotate((180 * Math.PI) / 180);
      break;
    case 270:
      ctx.translate(pad, sheetH - pad);
      ctx.rotate((270 * Math.PI) / 180);
      break;
    default:
      ctx.translate(pad, pad);
  }

  for (const placed of result.cells) {
    const element = elementFor(placed, drawRc);
    if (!element) continue;
    drawElement(ctx, element, drawRc);
  }
  ctx.restore();

  return result;
}

function lineHeightOf(cell: GridCell): number {
  return cell.fit?.lineHeight ?? DEFAULT_CELL_FIT.lineHeight;
}

/** 把一格翻译成 elements.ts 认识的那个元素；不认识的种类返回 null（不画） */
function elementFor(placed: PlacedCell, rc: RenderContext): LabelElement | null {
  const { cell } = placed;
  const base = {
    id: cell.id,
    name: cell.name ?? cell.id,
    xMm: placed.xMm,
    yMm: placed.yMm,
    widthMm: placed.widthMm,
    heightMm: placed.heightMm,
    rotation: 0,
    locked: true,
    visible: true,
    opacity: 1,
  };

  switch (cell.kind) {
    case "text":
      return {
        ...base,
        kind: "text",
        text: placed.text,
        fontFamily: cell.fontFamily ?? "sans",
        // 字号由排布定死，绝不再让元素自己缩第二次（权威只能有一个）
        fontSizePt: dotsToPt(placed.dots, rc.dpi),
        bold: !!cell.bold,
        italic: !!cell.italic,
        underline: false,
        align: cell.align ?? "left",
        verticalAlign: cell.verticalAlign ?? "middle",
        lineHeight: lineHeightOf(cell),
        letterSpacingPt: cell.letterSpacingPt ?? 0,
        autoShrink: false,
        clip: true,
      } as LabelElement;
    case "line":
      return {
        ...base,
        kind: "shape",
        shape: "line",
        strokeWidthMm: cell.strokeWidthMm ?? 0.3,
        cornerRadiusMm: 0,
        filled: false,
        dash: "solid",
      } as LabelElement;
    case "barcode":
      return {
        ...base,
        kind: "barcode",
        value: placed.text,
        format: cell.format ?? "code128",
        textGapMm: 0.5,
        showText: cell.showText ?? true,
        textSizePt: 6,
        showCheckDigit: true,
        autoFit: true,
        moduleWidthMm: 0.3,
        barHeightRatio: 1,
      } as LabelElement;
    case "qrcode":
      return {
        ...base,
        kind: "qrcode",
        value: placed.text,
        ecc: cell.ecc ?? "M",
        quietZone: 4,
      } as LabelElement;
    case "image":
      return {
        ...base,
        kind: "image",
        dataUrl: cell.dataUrl ?? "",
        fit: "contain",
        dither: true,
        threshold: 160,
        grayscale: true,
      } as LabelElement;
    default:
      return null;
  }
}
