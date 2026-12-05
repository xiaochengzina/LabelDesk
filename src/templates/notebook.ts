/**
 * 内置版式：笔记本入库标签（50 × 30 mm，竖排）。
 *
 * 这是一份**随程序发布的只读模板**：版式来自实际使用（型号/CPU/显卡/配置 加粗在上，
 * 分隔线，下面 SN / 价格 / 入库日期 / 回收人 / 备注），字号区间和留白都是从标签纸上
 * 试出来的，不是随手填的。
 *
 * 三个「默认不印」的字段（价格 / 回收人 / 备注）用现成的 `fields[].skip` 实现：
 * 列位置照常占用，但不填变量 → 该行解析结果为空 → 自适应排布直接把它整行去掉，
 * 连占位都不留。要印就在「字段映射」里把 skip 取消，不用改代码。
 */

import type { LabelElement, LabelLayout, TemplateField } from "../model/types";
import { DEFAULT_PRINTER_PROFILE, DEFAULT_SETTINGS } from "../model/types";

export const NOTEBOOK_TEMPLATE_ID = "builtin-notebook-50x30";

interface LineSpec {
  id: string;
  name: string;
  /** 文本内容（含变量占位符） */
  text: string;
  /** 基准字号 / 上限 / 下限（pt），下限是「缩到这里还放不下就折行或截断」 */
  basePt: number;
  maxPt: number;
  minPt: number;
  bold?: boolean;
}

/** 竖排时的行序：从上到下（= 打印出来沿标签长边从左到右） */
const LINES: LineSpec[] = [
  { id: "nb-model", name: "型号", text: "{{型号}}", basePt: 12, maxPt: 20, minPt: 6, bold: true },
  { id: "nb-cpu", name: "CPU", text: "CPU {{CPU}}", basePt: 10, maxPt: 16, minPt: 6, bold: true },
  { id: "nb-gpu", name: "显卡", text: "显卡 {{显卡}}", basePt: 10, maxPt: 16, minPt: 6, bold: true },
  { id: "nb-spec", name: "配置", text: "配置 {{配置}}", basePt: 11.5, maxPt: 18, minPt: 6, bold: true },
  { id: "nb-sn", name: "序列号", text: "SN {{SN}}", basePt: 10.5, maxPt: 15, minPt: 6 },
  { id: "nb-price", name: "价格", text: "价格 ¥{{价格}}", basePt: 10.5, maxPt: 15, minPt: 6 },
  { id: "nb-date", name: "入库日期", text: "{{入库日期}}", basePt: 9, maxPt: 13, minPt: 5.5 },
  { id: "nb-recycler", name: "回收人", text: "回收人 {{回收人}}", basePt: 9, maxPt: 13, minPt: 5.5 },
  { id: "nb-note", name: "备注", text: "{{备注}}", basePt: 9, maxPt: 13, minPt: 5.5 },
];

/** 分隔线插在「配置」之后：硬件信息与标识信息之间 */
const DIVIDER_AFTER = "nb-spec";

function textElement(spec: LineSpec, index: number): LabelElement {
  return {
    id: spec.id,
    name: spec.name,
    // 坐标由自适应排布推导，这里只给出顺序（沿堆叠轴 x 递增）与合法初值
    xMm: index,
    yMm: 2,
    widthMm: 26,
    heightMm: spec.basePt / 2,
    rotation: 270,
    locked: true,
    visible: true,
    opacity: 1,
    kind: "text",
    text: spec.text,
    fontFamily: "sans",
    fontSizePt: spec.basePt,
    fitMaxPt: spec.maxPt,
    fitMinPt: spec.minPt,
    bold: !!spec.bold,
    italic: false,
    underline: false,
    align: "left",
    verticalAlign: "top",
    lineHeight: 1.15,
    letterSpacingPt: 0,
    autoShrink: false,
    clip: true,
  } as LabelElement;
}

function dividerElement(index: number): LabelElement {
  return {
    id: "nb-divider",
    name: "分隔线",
    xMm: index,
    yMm: 2,
    widthMm: 26,
    heightMm: 0.3,
    rotation: 270,
    locked: true,
    visible: true,
    opacity: 1,
    kind: "shape",
    shape: "line",
    strokeWidthMm: 0.3,
    cornerRadiusMm: 0,
    filled: false,
    dash: "solid",
  } as LabelElement;
}

function buildElements(): LabelElement[] {
  const out: LabelElement[] = [];
  LINES.forEach((spec, i) => {
    out.push(textElement(spec, i));
    if (spec.id === DIVIDER_AFTER) out.push(dividerElement(i + 0.5));
  });
  return out;
}

/**
 * 字段映射：数组下标 = 粘贴内容的列位置（0 基）。
 * 中间三列是表格里常有的空列/序号列，标记 skip 后仍占位，
 * 这样「备注」不会因为列数对不上而跑到别的字段里。
 */
function buildFields(): TemplateField[] {
  const map: Array<[string, string, string, boolean?]> = [
    ["入库日期", "入库日期", "2026年11月12日"],
    ["型号", "笔记本型号", "R7000"],
    ["CPU", "CPU", "R7-7840"],
    ["显卡", "显卡", "4060"],
    ["配置", "配置（内存+硬盘）", "16+1T"],
    ["价格", "入库价格", "5000", true],
    ["SN", "笔记本序列号", "QM2HE"],
    ["回收人", "回收人", "曹文", true],
    ["", "（忽略）", "", true],
    ["", "（忽略）", "", true],
    ["", "（忽略）", "", true],
    ["备注", "备注", "自提 扣AC 修屏", true],
  ];
  return map.map(([variable, label, sample, skip], column) => ({
    column,
    label,
    variable,
    sample,
    skip: !!skip,
  }));
}

/** 每次调用返回一份新副本，避免调用方就地改动污染内置版式 */
export function notebookTemplate(): LabelLayout {
  const now = Date.now();
  return {
    version: 1,
    id: NOTEBOOK_TEMPLATE_ID,
    name: "笔记本入库标签 50×30",
    note:
      "内置版式：竖排 9 行 + 分隔线，整张自适应缩放（内容少时撑满、放不下时整体缩、" +
      "极端情况逐行截断加省略号）。价格 / 回收人 / 备注 默认不印，在「字段映射」里取消忽略即可。",
    settings: {
      ...DEFAULT_SETTINGS,
      widthMm: 50,
      heightMm: 30,
      gapMm: 2,
      gapMode: "gap",
      columns: 1,
      showGrid: false,
    },
    elements: buildElements(),
    fit: {
      enabled: true,
      axis: "x",
      rotation: 270,
      paddingMm: 2,
      gapMm: 0.9,
      fill: true,
      minScale: 0.55,
      maxScale: 2.4,
    },
    printer: { ...DEFAULT_PRINTER_PROFILE, channel: "raw", language: "tspl", dpi: 203 },
    variables: {
      入库日期: "2026年11月12日",
      型号: "R7000",
      CPU: "R7-7840",
      显卡: "4060",
      配置: "16+1T",
      价格: "5000",
      SN: "QM2HE",
      回收人: "曹文",
      备注: "自提 扣AC 修屏",
    },
    fields: buildFields(),
    createdAtMs: now,
    updatedAtMs: now,
  };
}

/** 内置版式不可编辑保存，但可以在设计器里查看，也可以「另存为」改成自己的 */
export const BUILTIN_TEMPLATE_IDS = [NOTEBOOK_TEMPLATE_ID];
