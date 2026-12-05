/**
 * 内置版式：笔记本入库标签（50 × 30 mm，竖排）。
 *
 * 这是一份**网格版式**，随程序发布、不落盘、改不坏。竖排在这里的表达是：
 * 「一张 30 宽 × 50 高的网格，整张转 270° 落到 50×30 的纸上」——
 * 旋转是网格属性，格子只管自己那一行。
 *
 * 排布策略：
 * - 每行都是 auto 轨道，内容为空就整行塌缩（不占位，把长度让给别的行）；
 * - 「价格 / 回收人 / 备注 默认不印」用 fields[].skip 实现：列位置照常占用，
 *   变量不填 → 该行空 → 塌缩。要印就在字段映射里取消忽略，不改代码。
 * - 放不下时**拒绝出纸**并点名是哪一格、差多少点；只有「备注」这种天然长文本
 *   显式开了 allowTruncate，允许截断加省略号。
 */

import type { LabelLayout } from "../model/types";
import { DEFAULT_PRINTER_PROFILE, DEFAULT_SETTINGS } from "../model/types";
import { AUTO, FR, type GridCell, type GridSpec } from "../model/grid";

export const NOTEBOOK_TEMPLATE_ID = "builtin-notebook-50x30";

interface RowSpec {
  id: string;
  name: string;
  text: string;
  basePt: number;
  maxPt: number;
  minPt: number;
  bold?: boolean;
  /** 天然长文本才允许截断 */
  truncate?: boolean;
}

/** 自上而下（= 打印出来沿标签长边） */
const ROWS: RowSpec[] = [
  { id: "nb-model", name: "型号", text: "{{型号}}", basePt: 12, maxPt: 20, minPt: 6, bold: true },
  { id: "nb-cpu", name: "CPU", text: "CPU {{CPU}}", basePt: 10, maxPt: 16, minPt: 6, bold: true },
  { id: "nb-gpu", name: "显卡", text: "显卡 {{显卡}}", basePt: 10, maxPt: 16, minPt: 6, bold: true },
  { id: "nb-spec", name: "配置", text: "配置 {{配置}}", basePt: 11.5, maxPt: 18, minPt: 6, bold: true },
  { id: "nb-sn", name: "序列号", text: "SN {{SN}}", basePt: 10.5, maxPt: 15, minPt: 6 },
  { id: "nb-price", name: "价格", text: "价格 ¥{{价格}}", basePt: 10.5, maxPt: 15, minPt: 6 },
  { id: "nb-date", name: "入库日期", text: "{{入库日期}}", basePt: 9, maxPt: 13, minPt: 5.5 },
  { id: "nb-recycler", name: "回收人", text: "回收人 {{回收人}}", basePt: 9, maxPt: 13, minPt: 5.5 },
  { id: "nb-note", name: "备注", text: "{{备注}}", basePt: 9, maxPt: 13, minPt: 5.5, truncate: true },
];

/** 分隔线插在「配置」之后：硬件信息与标识信息之间 */
const DIVIDER_AFTER = "nb-spec";

function buildGrid(): GridSpec {
  const cells: GridCell[] = [];
  const rows: GridSpec["rows"] = [];

  const pushRow = (row: RowSpec) => {
    rows.push(AUTO);
    cells.push({
      id: row.id,
      name: row.name,
      row: rows.length - 1,
      col: 0,
      kind: "text",
      text: row.text,
      fontFamily: "sans",
      bold: !!row.bold,
      align: "left",
      verticalAlign: "middle",
      fit: {
        basePt: row.basePt,
        maxPt: row.maxPt,
        minPt: row.minPt,
        lineHeight: 1.15,
        wrap: true,
        allowTruncate: !!row.truncate,
      },
    });
  };

  for (const row of ROWS) {
    pushRow(row);
    if (row.id === DIVIDER_AFTER) {
      rows.push(AUTO);
      cells.push({
        id: "nb-divider",
        name: "分隔线",
        row: rows.length - 1,
        col: 0,
        kind: "line",
        strokeWidthMm: 0.3,
      });
    }
  }

  return {
    rows,
    cols: [FR(1)],
    cells,
    rotation: 270,
    paddingMm: 2,
    gapRowMm: 0.9,
    gapColMm: 0,
    fill: true,
    minScale: 0.55,
    maxScale: 2.4,
  };
}

/**
 * 字段映射：数组下标 = 粘贴内容的列位置（0 基）。
 * 中间三列是表格里常有的空列，标记 skip 后仍占位，
 * 这样「备注」不会因为列数对不上而跑到别的字段里。
 */
function buildFields() {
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
      "内置网格版式：竖排 9 行 + 分隔线，整张自适应缩放（内容少时撑满、" +
      "放不下时整体缩、缩到最小仍放不下就拒绝出纸并点名是哪一格）。" +
      "价格 / 回收人 / 备注 默认不印，在「字段映射」里取消忽略即可。",
    settings: {
      ...DEFAULT_SETTINGS,
      widthMm: 50,
      heightMm: 30,
      gapMm: 2,
      gapMode: "gap",
      columns: 1,
      showGrid: false,
    },
    // 网格版式没有绝对元素：坐标的唯一来源是 grid
    elements: [],
    grid: buildGrid(),
    printer: { ...DEFAULT_PRINTER_PROFILE, channel: "raw", language: "tspl", dpi: 203 },
    variables: {
      入库日期: "2026年11月12日",
      型号: "R7000",
      CPU: "R7-7840",
      显卡: "4060",
      配置: "16+1T",
      SN: "QM2HE",
      // 这三列在 fields 里是 skip（默认不印）。示例值必须留空，否则
      // 「打开预览看到 9 行、真机只出 6 行」——预览和打印又不一致了。
      // 在字段映射里取消忽略后，粘贴的值自然会填进来。
      价格: "",
      回收人: "",
      备注: "",
    },
    fields: buildFields(),
    createdAtMs: now,
    updatedAtMs: now,
  };
}

/** 内置版式不可编辑保存，但可以在设计器里查看，也可以「另存为」改成自己的 */
export const BUILTIN_TEMPLATE_IDS = [NOTEBOOK_TEMPLATE_ID];
