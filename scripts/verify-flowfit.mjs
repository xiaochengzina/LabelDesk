/**
 * 自适应流式排布验证。
 *
 * 关注的是「整张联合」这件事成不成立，而不是某个具体像素：
 *   整数点、撑满、整体缩小、截断兜底、不越界、空值不占位、可复现。
 * 最后一条是本周真机踩出来的判据：**相同数据必须产出完全相同的位图**——
 * 页数对不上或后半截丢失，都会先在这里红。
 *
 * 变量一律走 buildFill（和「打标签」页完全同一条路径），因此
 * `fields[].skip` 造成的「默认不印」能被真实验证到。
 *
 *   node --import ./scripts/loader-register.mjs scripts/verify-flowfit.mjs
 */
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";

if (process.platform === "win32") {
  for (const f of ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simsun.ttc", "C:/Windows/Fonts/consola.ttf"]) {
    if (existsSync(f)) {
      try {
        GlobalFonts.registerFromPath(f);
      } catch {
        /* 忽略 */
      }
    }
  }
}

globalThis.document = {
  createElement() {
    return createCanvas(1, 1);
  },
};

const { notebookTemplate, NOTEBOOK_TEMPLATE_ID } = await import("../src/templates/notebook.ts");
const { fitFlow } = await import("../src/renderer/flowfit.ts");
const { createRenderContext, renderToDataUrl } = await import("../src/renderer/renderer.ts");
const { buildFill } = await import("../src/model/fill.ts");
const { ptToDots, mmToDots, rotatedCorners } = await import("../src/model/units.ts");

let pass = 0;
let fail = 0;
function check(name, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  \u2713 ${name}`);
  } else {
    fail++;
    console.log(`  \u2717 ${name}${detail ? ` -- ${detail}` : ""}`);
  }
}

const DPI = 203;

/** 表格里的真实一行：12 列（第 6/8/12 列默认被 skip，即「价格 / 回收人 / 备注」） */
const ROW_SHORT = [
  "2026年11月12日", "R7000", "R7-7840", "4060", "16+1T", "5000", "QM2HE", "曹文", "", "", "", "自提 扣AC 修屏",
];
const ROW_LONG = [
  "2026年11月13日", "ThinkPad X1 Carbon 9代", "i7-1260P 十二代酷睿", "Iris Xe 核显",
  "16G+512G SSD 双硬盘", "6800", "PF3AB12345678", "李明", "", "", "", "屏有划痕 键盘换过 适配器非原装",
];
const ROW_EXTREME = [
  "2026年11月14日", "ThinkPad-X1-Carbon-Generation-Nine-2022-Edge-To-Edge",
  "i9-13905HX 二十四核 5.5GHz", "RTX 4070 笔记本显卡 8GB GDDR6",
  "i9-12900H / 32G DDR5 / 2T PCIe4.0 SSD / 16:10 3.2K 120Hz", "12800",
  "PF3AB1234567890ABCDEFG", "李明郑", "", "", "",
  "客户备注：屏幕左上角亮点两个，键盘 F7 键失灵，适配器非原装，需报价确认后再修，保修期内不接受拆机",
];

/** 把「默认不印」的三列取消忽略，模拟管理员在字段映射里打开它们 */
function layoutAllOn() {
  const layout = notebookTemplate();
  for (const field of layout.fields ?? []) {
    if (field.variable) field.skip = false;
  }
  return layout;
}

function varsOf(layout, row) {
  const fill = buildFill(layout, row.join("\t"));
  return fill ? fill.variables : {};
}

function renderFit(layout, variables) {
  const ctx = createCanvas(1, 1).getContext("2d");
  const rc = createRenderContext(ctx, layout, { dpi: DPI, variables });
  return fitFlow(layout, rc);
}

/** 元素旋转后的外接框是否仍在标签纸内（毫米，容差 0.05） */
function insideLabel(layout, element, eps = 0.05) {
  const corners = rotatedCorners(
    { x: element.xMm, y: element.yMm, width: element.widthMm, height: element.heightMm },
    element.rotation,
  );
  return corners.every(
    (p) =>
      p.x >= -eps && p.y >= -eps &&
      p.x <= layout.settings.widthMm + eps && p.y <= layout.settings.heightMm + eps,
  );
}

// ---------------------------------------------------------------------------
console.log("\n[1] 整数点阵：字号与几何都落在整数个点上");
{
  const layout = notebookTemplate();
  const result = renderFit(layout, varsOf(layout, ROW_SHORT));
  const dotsOk = result.report
    .filter((r) => r.dots > 0)
    .every((r) => {
      const el = result.elements.find((e) => e.id === r.id);
      return el && ptToDots(el.fontSizePt, DPI) === r.dots;
    });
  check("每行的字号都是整数个点", dotsOk, JSON.stringify(result.report.map((r) => r.dots)));
  check("可用长度是整数点", Number.isInteger(result.runDots) && Number.isInteger(result.limitDots),
    `run=${result.runDots} limit=${result.limitDots}`);
  check("50mm@203dpi = 400 点", mmToDots(50, DPI) === 400, String(mmToDots(50, DPI)));
  check("30mm@203dpi = 240 点", mmToDots(30, DPI) === 240, String(mmToDots(30, DPI)));
  check("9pt@203dpi 吸附到 25 点", ptToDots(9, DPI) === 25, String(ptToDots(9, DPI)));
  check("12pt@203dpi 吸附到 34 点", ptToDots(12, DPI) === 34, String(ptToDots(12, DPI)));
}

// ---------------------------------------------------------------------------
console.log("\n[2] 内容少时撑满，内容多时整体缩小");
{
  const layout = notebookTemplate();
  const short = renderFit(layout, varsOf(layout, ROW_SHORT));
  check("短内容 scale > 1（撑满）", short.scale > 1.001, `scale=${short.scale.toFixed(3)}`);
  check("短内容没有一行折行", short.report.every((r) => r.lines <= 1));
  check("短内容不溢出", !short.overflow);

  const all = layoutAllOn();
  const long = renderFit(all, varsOf(all, ROW_LONG));
  check("长内容 scale < 1（整体缩）", long.scale < 0.999, `scale=${long.scale.toFixed(3)}`);
  check("长内容不溢出", !long.overflow, `used=${long.usedDots}/${long.limitDots}`);

  const extreme = renderFit(all, varsOf(all, ROW_EXTREME));
  check("极端内容缩到接近下限", extreme.scale < 0.7, `scale=${extreme.scale.toFixed(3)}`);
  check("极端内容仍然不溢出", !extreme.overflow, `used=${extreme.usedDots}/${extreme.limitDots}`);
}

// ---------------------------------------------------------------------------
console.log("\n[3] 空值整行不占位（默认不印 = fields 里 skip）");
{
  const layout = notebookTemplate();
  const result = renderFit(layout, varsOf(layout, ROW_SHORT));
  const ids = result.elements.map((e) => e.id);
  check("价格 / 回收人 / 备注 三行不进版式",
    !ids.includes("nb-price") && !ids.includes("nb-recycler") && !ids.includes("nb-note"),
    ids.join(","));
  check("分隔线仍在（配置之后）", ids.includes("nb-divider"));
  check("行序：型号 CPU 显卡 配置 | SN 日期",
    ids.join(",") === "nb-model,nb-cpu,nb-gpu,nb-spec,nb-divider,nb-sn,nb-date", ids.join(","));
  check("没有「价格 ¥」这种半截行",
    !result.elements.some((e) => e.kind === "text" && /[¥]\s*$/.test(String(e.text ?? ""))));

  const all = layoutAllOn();
  const withAll = renderFit(all, varsOf(all, ROW_LONG)).elements.map((e) => e.id);
  check("取消 skip 后三行都回来了",
    withAll.includes("nb-price") && withAll.includes("nb-recycler") && withAll.includes("nb-note"),
    withAll.join(","));
}

// ---------------------------------------------------------------------------
console.log("\n[4] 任何情况下内容都不越界");
{
  const cases = [
    ["极短", ROW_SHORT.map((c, i) => (i === 1 ? "X" : i === 2 ? "N" : i === 3 ? "" : c))],
    ["常规", ROW_SHORT],
    ["偏长", ROW_LONG],
    ["极端", ROW_EXTREME],
    ["全中文", ["2026年11月15日", "联想小新空气本", "锐龙七七八四零", "核芯显卡", "十六G一T", "3200", "无", "张三", "", "", "", "无"]],
    ["带空格断词", [...ROW_SHORT.slice(0, 4), "i7-1165G7 / 16G / 512G SSD", ...ROW_SHORT.slice(5)]],
    ["只有型号", ["", "R7000", "", "", "", "", "", "", "", "", "", ""]],
  ];
  for (const [name, row] of cases) {
    const layout = notebookTemplate();
    const result = renderFit(layout, varsOf(layout, row));
    const bad = result.elements.filter((e) => !insideLabel(layout, e));
    check(`${name}：不越界且不溢出`, bad.length === 0 && !result.overflow,
      bad.map((e) => e.id).join(",") || `used=${result.usedDots}/${result.limitDots} scale=${result.scale.toFixed(2)}`);
  }
}

// ---------------------------------------------------------------------------
console.log("\n[5] 极端长度：优先整体缩，缩到底才截断，绝不溢出");
{
  const all = layoutAllOn();
  const result = renderFit(all, varsOf(all, ROW_EXTREME));
  const cut = result.report.filter((r) => r.truncated);
  check("缩到下限仍放不下时发生截断", cut.length > 0,
    JSON.stringify(result.report.map((r) => [r.name, r.dots, r.lines])));
  check("截断后不溢出", !result.overflow);
  check("被截断的行以省略号结尾", cut.every((r) => {
    const el = result.elements.find((e) => e.id === r.id);
    return el && String(el.text ?? "").endsWith("…");
  }));
  check("未截断的行仍是原文", result.elements
    .filter((e) => e.kind === "text" && !cut.some((c) => c.id === e.id))
    .every((e) => !String(e.text ?? "").includes("…")));
}

// ---------------------------------------------------------------------------
console.log("\n[6] 可复现：同样数据 → 同样结果");
{
  const layout = layoutAllOn();
  const a = renderFit(layout, varsOf(layout, ROW_LONG));
  const b = renderFit(layout, varsOf(layout, ROW_LONG));
  check("排布报告逐字段一致", JSON.stringify(a.report) === JSON.stringify(b.report));
  check("元素几何一致", JSON.stringify(a.elements) === JSON.stringify(b.elements));
}

// ---------------------------------------------------------------------------
console.log("\n[7] 真机判据：N 张相同数据必须逐字节相同");
{
  const layout = notebookTemplate();
  const vars = varsOf(layout, ROW_LONG);
  const shots = [];
  for (let i = 0; i < 5; i++) {
    shots.push(renderToDataUrl(layout, { dpi: DPI, variables: vars, binaryThreshold: 160 }));
  }
  check("5 张位图完全一致", shots.every((s) => s === shots[0]),
    `长度 ${shots.map((s) => s.length).join(",")}`);
  const empty = renderToDataUrl(layout, { dpi: DPI, variables: {}, binaryThreshold: 160 });
  check("全空数据不至于崩溃", typeof empty === "string" && empty.length > 0);
}

// ---------------------------------------------------------------------------
console.log("\n[8] 内置版式自身可用");
{
  const layout = notebookTemplate();
  check("模板 id 固定", layout.id === NOTEBOOK_TEMPLATE_ID);
  check("开了自适应且为竖排", layout.fit?.enabled === true && layout.fit?.axis === "x" && layout.fit?.rotation === 270);
  check("纸张 50×30", layout.settings.widthMm === 50 && layout.settings.heightMm === 30);
  check("字段映射 12 列", (layout.fields ?? []).length === 12);
  const skipped = (layout.fields ?? []).filter((f) => f.skip).map((f) => f.column);
  check("默认不印 = 价格/回收人/备注 被忽略", skipped.join(",") === "5,7,8,9,10,11", skipped.join(","));
  const dup = new Set(layout.elements.map((e) => e.id));
  check("元素 id 不重复", dup.size === layout.elements.length);
  check("变量语法用的是双花括号",
    layout.elements.every((e) => !String(e.text ?? "").includes("{") || String(e.text ?? "").includes("{{")));
  const filled = buildFill(layout, ROW_LONG.join("\t"));
  check("真实一行数据能解析出 6 个变量", Object.keys(filled.variables).length === 6,
    JSON.stringify(filled.variables));
  check("解析无告警", filled.warnings.length === 0, filled.warnings.join(" / "));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
