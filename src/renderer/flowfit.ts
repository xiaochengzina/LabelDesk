/**
 * 自适应流式排布。
 *
 * 和元素自带的 `autoShrink`（只管自己那个框）不同，这里做的是**整张联合**：
 * 所有行共用一个系数，字号与行距一起变——
 *   内容少 → 把字号放到每行的上限，剩下的空白摊进行距（撑满）；
 *   内容多 → 整体一起缩；
 *   缩到下限仍放不下 → 从最高的那一行开始截断加省略号。
 *
 * 两个刻意的约束：
 * 1. **只在整数个点上搜索**。40mm@203dpi=320 点、9pt@203dpi=25.375 点，
 *    落在小数点上的字号最终由驱动或二值化决定笔画是 2 点还是 3 点，不可控。
 * 2. **测量用同一个 ctx、同一套 wrapLines**，所以预览、导出 PNG、原始指令
 *    三条出口拿到的是完全一样的结果，不存在「预览对、打出来缺一截」。
 */

import type { LabelElement, LabelLayout, TextProps } from "../model/types";
import { DEFAULT_FLOW_FIT } from "../model/types";
import { clamp, dotsToMm, dotsToPt, mmToDots, ptToDots } from "../model/units";
import { FONT_STACKS, extractVariableNames, resolveVariables, wrapLines, type RenderContext } from "./elements";

export interface FlowLineReport {
  id: string;
  name: string;
  /** 实际字号（整数点） */
  dots: number;
  /** 折成几行 */
  lines: number;
  /** 是否被截断过 */
  truncated: boolean;
  /** 这一行占用的堆叠长度（整数点） */
  thicknessDots: number;
}

export interface FlowFitResult {
  elements: LabelElement[];
  report: FlowLineReport[];
  scale: number;
  /** 缩到下限并截断后仍然放不下 */
  overflow: boolean;
  usedDots: number;
  limitDots: number;
  runDots: number;
}

/** 参与排布的一行：文字行会缩放，块元素（分隔线/图片/条码）按自身高度占位 */
interface FlowLine {
  element: LabelElement;
  scalable: boolean;
  text: string;
  baseDots: number;
  maxDots: number;
  floorDots: number;
  lineHeight: number;
  letterSpacingDots: number;
  fixedThickness: number;
}

interface Placed {
  line: FlowLine;
  dots: number;
  rows: number;
  thickness: number;
  truncated: boolean;
  text: string;
}

function setFont(
  ctx: CanvasRenderingContext2D,
  family: string,
  bold: boolean,
  italic: boolean,
  dots: number,
  letterSpacingDots: number,
): void {
  ctx.font =
    `${italic ? "italic " : ""}${bold ? "bold " : ""}${dots}px ` +
    `${FONT_STACKS[family] ?? FONT_STACKS.sans}`;
  try {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      `${letterSpacingDots}px`;
  } catch {
    /* 某些环境不支持 letterSpacing，与 elements.ts 的文本渲染保持一致地忽略 */
  }
}

/** 排布顺序 = 沿堆叠轴的位置，容差 0.05mm 内视为同一行再按另一轴排 */
function flowOrder(elements: LabelElement[], axis: "x" | "y"): LabelElement[] {
  const visible = elements.filter((e) => e.visible && e.opacity > 0);
  const primary = (e: LabelElement) => (axis === "x" ? e.xMm : e.yMm);
  const secondary = (e: LabelElement) => (axis === "x" ? e.yMm : e.xMm);
  return [...visible].sort((a, b) => {
    const d = primary(a) - primary(b);
    return Math.abs(d) > 0.05 ? d : secondary(a) - secondary(b);
  });
}

function toLines(ordered: LabelElement[], rc: RenderContext): FlowLine[] {
  const out: FlowLine[] = [];
  for (const element of ordered) {
    const textProps = element as LabelElement & Partial<TextProps>;
    if (element.kind !== "text") {
      out.push({
        element,
        scalable: false,
        text: "",
        baseDots: 0,
        maxDots: 0,
        floorDots: 0,
        lineHeight: 1,
        letterSpacingDots: 0,
        fixedThickness: Math.max(1, mmToDots(element.heightMm, rc.dpi)),
      });
      continue;
    }
    // 变量全空 → 整行不进版式（不占位，把长度让给别的行）。
    // 判据看的是变量本身而不是替换后的文本，否则「价格 ¥」这种半截行会留在标签上。
    const raw = textProps.text ?? "";
    const names = extractVariableNames(raw);
    if (names.length && names.every((n) => !(rc.variables[n] ?? "").trim())) continue;
    const text = resolveVariables(raw, rc.variables).trim();
    if (!text) continue;

    const base = Math.max(1, ptToDots(textProps.fontSizePt ?? 10, rc.dpi));
    out.push({
      element,
      scalable: true,
      text,
      baseDots: base,
      maxDots: textProps.fitMaxPt ? ptToDots(textProps.fitMaxPt, rc.dpi) : Math.round(base * 1.6),
      floorDots: textProps.fitMinPt ? ptToDots(textProps.fitMinPt, rc.dpi) : Math.round(base * 0.5),
      lineHeight: textProps.lineHeight ?? 1.15,
      letterSpacingDots: Math.max(0, ptToDots(textProps.letterSpacingPt ?? 0, rc.dpi)),
      fixedThickness: 0,
    });
  }
  return out;
}

/** 文字行的字体属性（类型上是 TextProps，但元素数组是联合类型，这里统一取） */
function fontStyleOf(element: LabelElement): { family: string; bold: boolean; italic: boolean } {
  const e = element as unknown as { fontFamily?: string; bold?: boolean; italic?: boolean };
  return { family: e.fontFamily ?? "sans", bold: !!e.bold, italic: !!e.italic };
}

/** 当前字号下能放下的最长前缀 + 省略号 */
function cutToFit(
  ctx: CanvasRenderingContext2D,
  line: FlowLine,
  dots: number,
  ls: number,
  runDots: number,
): string {
  const style = fontStyleOf(line.element);
  setFont(ctx, style.family, style.bold, style.italic, dots, ls);
  const full = line.text;
  let lo = 0;
  let hi = full.length;
  let best = 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.measureText(`${full.slice(0, mid)}…`).width <= runDots) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return `${full.slice(0, best)}…`;
}

function place(
  rc: RenderContext,
  lines: FlowLine[],
  scale: number,
  runDots: number,
  cuts: Map<string, string>,
): Placed[] {
  const { ctx } = rc;
  return lines.map((line) => {
    if (!line.scalable) {
      return { line, dots: 0, rows: 1, thickness: line.fixedThickness, truncated: false, text: "" };
    }
    const dots = clamp(Math.round(line.baseDots * scale), line.floorDots, line.maxDots);
    const ls = Math.round(line.letterSpacingDots * scale);
    const style = fontStyleOf(line.element);

    const cut = cuts.get(line.element.id);
    if (cut) {
      // 已经截断过的行保持截断结果，不再随系数展开
      const lh = Math.max(1, Math.round(dots * line.lineHeight));
      return { line, dots, rows: 1, thickness: lh, truncated: true, text: cut };
    }

    setFont(ctx, style.family, style.bold, style.italic, dots, ls);
    const rows = wrapLines(ctx, line.text, runDots);
    const lh = Math.max(1, Math.round(dots * line.lineHeight));
    return {
      line,
      dots,
      rows: Math.max(1, rows.length),
      thickness: lh * Math.max(1, rows.length),
      truncated: false,
      text: line.text,
    };
  });
}

function totalOf(placed: Placed[], pitchDots: number): number {
  if (!placed.length) return 0;
  return placed.reduce((sum, p) => sum + p.thickness, 0) + pitchDots * (placed.length - 1);
}

/**
 * 主入口：算出整张标签的联合缩放系数，并推导每行的位置与字号。
 * 返回的是**新的元素副本**——模板本身不会被改写。
 */
export function fitFlow(layout: LabelLayout, rc: RenderContext): FlowFitResult {
  const fit = { ...DEFAULT_FLOW_FIT, ...(layout.fit ?? {}) };
  const axis = fit.axis;
  const padDots = mmToDots(fit.paddingMm, rc.dpi);
  const shortDots = mmToDots(axis === "x" ? layout.settings.heightMm : layout.settings.widthMm, rc.dpi);
  const longDots = mmToDots(axis === "x" ? layout.settings.widthMm : layout.settings.heightMm, rc.dpi);
  const runDots = Math.max(1, shortDots - 2 * padDots);
  const limitDots = Math.max(1, longDots - 2 * padDots);
  const gapDots = mmToDots(fit.gapMm, rc.dpi);

  const lines = toLines(flowOrder(layout.elements, axis), rc);
  const cuts = new Map<string, string>();
  const pitchAt = (f: number) => Math.round(gapDots * Math.min(f, 1.35));

  let scale = 1;
  let placed = place(rc, lines, scale, runDots, cuts);

  // 撑满：只接受「没有任何一行折行、且整体不超出」的系数
  if (fit.fill && totalOf(placed, pitchAt(scale)) <= limitDots && placed.every((p) => p.rows === 1)) {
    let lo = 1;
    let hi = fit.maxScale;
    for (let i = 0; i < 14 && hi - lo > 0.01; i++) {
      const mid = (lo + hi) / 2;
      const tryPlaced = place(rc, lines, mid, runDots, cuts);
      const ok = tryPlaced.every((p) => p.rows === 1) && totalOf(tryPlaced, pitchAt(mid)) <= limitDots;
      if (ok) lo = mid;
      else hi = mid;
    }
    scale = lo;
    placed = place(rc, lines, scale, runDots, cuts);
  }

  // 整体缩小
  if (totalOf(placed, pitchAt(scale)) > limitDots) {
    let lo = fit.minScale;
    let hi = scale;
    for (let i = 0; i < 14 && hi - lo > 0.01; i++) {
      const mid = (lo + hi) / 2;
      if (totalOf(place(rc, lines, mid, runDots, cuts), pitchAt(mid)) <= limitDots) lo = mid;
      else hi = mid;
    }
    scale = lo;
    placed = place(rc, lines, scale, runDots, cuts);
  }

  // 仍放不下 → 从当前最高的一行开始截断
  let guard = 0;
  while (totalOf(placed, pitchAt(scale)) > limitDots && guard++ < 12) {
    const victim = placed
      .filter((p) => p.line.scalable && !cuts.has(p.line.element.id))
      .sort((a, b) => b.thickness - a.thickness)[0];
    if (!victim) break;
    cuts.set(
      victim.line.element.id,
      cutToFit(rc.ctx, victim.line, victim.dots, Math.round(victim.line.letterSpacingDots * scale), runDots),
    );
    placed = place(rc, lines, scale, runDots, cuts);
  }

  // 撑满后剩下的空白摊进行距（与网页版 space-between 等价，但保持整数点）
  let pitch = pitchAt(scale);
  const used = totalOf(placed, pitch);
  if (fit.fill && placed.length > 1 && used < limitDots) {
    pitch += Math.floor((limitDots - used) / (placed.length - 1));
  }

  // 由「沿堆叠轴的槽位」反推元素盒子；竖排时盒子要先按旋转角度换算回去
  const crossStart = padDots;
  let cursor = padDots;
  const elements: LabelElement[] = placed.map((p) => {
    const thicknessMm = dotsToMm(p.thickness, rc.dpi);
    const runMm = dotsToMm(runDots, rc.dpi);
    const base = { ...p.line.element } as LabelElement & Partial<TextProps>;
    if (p.line.scalable) base.fontSizePt = dotsToPt(p.dots, rc.dpi);
    if (p.truncated) base.text = cuts.get(p.line.element.id) ?? p.text;

    if (axis === "y") {
      base.xMm = dotsToMm(crossStart, rc.dpi);
      base.yMm = dotsToMm(cursor, rc.dpi);
      base.widthMm = runMm;
      base.heightMm = thicknessMm;
      base.rotation = 0;
    } else {
      // 竖排：盒子绕自身中心旋转 90/270 后，要让「旋转后的外接框」落在槽位里
      const fx = cursor;
      const fy = crossStart;
      base.widthMm = runMm;
      base.heightMm = thicknessMm;
      base.xMm = dotsToMm(fx + p.thickness / 2 - runDots / 2, rc.dpi);
      base.yMm = dotsToMm(fy + runDots / 2 - p.thickness / 2, rc.dpi);
      base.rotation = fit.rotation;
    }
    cursor += p.thickness + pitch;
    return base as LabelElement;
  });

  return {
    elements,
    report: placed.map((p) => ({
      id: p.line.element.id,
      name: p.line.element.name,
      dots: p.dots,
      lines: p.rows,
      truncated: p.truncated,
      thicknessDots: p.thickness,
    })),
    scale,
    overflow: totalOf(placed, pitchAt(scale)) > limitDots,
    usedDots: totalOf(placed, pitch),
    limitDots,
    runDots,
  };
}

/** 只要元素数组的场合（渲染入口用） */
export function applyFlowFit(layout: LabelLayout, rc: RenderContext): LabelElement[] {
  return fitFlow(layout, rc).elements;
}
