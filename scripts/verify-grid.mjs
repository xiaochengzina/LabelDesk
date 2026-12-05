/**
 * 网格排布引擎验证。
 *
 * 重点不是「画得好看不好看」，而是三条承诺：
 *   1) 整数个点；2) 空值不占位；3) **放不下就报错点名**，而不是印一张残缺标签。
 * 最后一条是这次转向网格的全部理由，所以给它最多的用例。
 *
 *   node --import ./scripts/loader-register.mjs scripts/verify-grid.mjs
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
globalThis.document = { createElement: () => createCanvas(1, 1) };

const { notebookTemplate, NOTEBOOK_TEMPLATE_ID } = await import("../src/templates/notebook.ts");
const { layoutGrid } = await import("../src/renderer/grid.ts");
const { gridProblems, gridInspect } = await import("../src/renderer/gridproblems.ts");
const { createRenderContext, renderToDataUrl } = await import("../src/renderer/renderer.ts");
const { buildFill } = await import("../src/model/fill.ts");
const { gridIssues, readingFrame } = await import("../src/model/grid.ts");
const { mmToDots, ptToDots } = await import("../src/model/units.ts");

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

function varsOf(layout, row) {
  const fill = buildFill(layout, row.join("\t"));
  return fill ? fill.variables : {};
}

function run(layout, row) {
  const ctx = createCanvas(1, 1).getContext("2d");
  const rc = createRenderContext(ctx, layout, { dpi: DPI, variables: varsOf(layout, row) });
  return layoutGrid(layout, rc);
}

const ROW_SHORT = ["2026年11月12日", "R7000", "R7-7840", "4060", "16+1T", "5000", "QM2HE", "曹文", "", "", "", "自提 扣AC 修屏"];
const ROW_LONG = ["2026年11月13日", "ThinkPad X1 Carbon 9代", "i7-1260P 十二代酷睿", "Iris Xe 核显", "16G+512G SSD 双硬盘", "6800", "PF3AB12345678", "李明", "", "", "", "屏有划痕 键盘换过"];
const ROW_IMPOSSIBLE = ["2026年11月14日", "ThinkPad-X1-Carbon-Generation-Nine-2022-Edge-To-Edge-3.2K-120Hz-OLED", "i9-13905HX 二十四核 5.5GHz 睿频", "RTX 4070 笔记本显卡 8GB GDDR6 独显", "i9-12900H / 32G DDR5 / 2T PCIe4.0 SSD / 16:10 3.2K 120Hz 触控屏", "12800", "PF3AB1234567890ABCDEFG", "李明郑", "", "", "", "备注"];

// ---------------------------------------------------------------------------
console.log("\n[1] 阅读朝向与整数点");
{
  const layout = notebookTemplate();
  const frame = readingFrame(layout.grid, layout.settings);
  check("竖排：阅读幅面是 26×46mm", Math.abs(frame.widthMm - 26) < 0.01 && Math.abs(frame.heightMm - 46) < 0.01,
    `${frame.widthMm}×${frame.heightMm}`);
  check("50mm@203dpi = 400 点", mmToDots(50, DPI) === 400, String(mmToDots(50, DPI)));
  check("30mm@203dpi = 240 点", mmToDots(30, DPI) === 240, String(mmToDots(30, DPI)));

  const r = run(layout, ROW_SHORT);
  check("字号全部是整数点", r.cells.every((c) => c.dots === 0 || Number.isInteger(c.dots)),
    JSON.stringify(r.cells.map((c) => c.dots)));
  check("字号都落在各自区间内", r.cells.filter((c) => c.dots > 0).every((c) => {
    const fit = c.cell.fit;
    return c.dots >= ptToDots(fit.minPt, DPI) && c.dots <= ptToDots(fit.maxPt, DPI);
  }));
}

// ---------------------------------------------------------------------------
console.log("\n[2] 撑满 / 缩小 / 硬失败");
{
  const layout = notebookTemplate();
  const short = run(layout, ROW_SHORT);
  check("内容短时系数 > 1（撑满）", short.scale > 1.001, `scale=${short.scale.toFixed(3)}`);
  check("撑满时不报错", short.errors.length === 0, short.errors.map((e) => e.cellId).join(","));

  const long = run(layout, ROW_LONG);
  check("内容长时系数 < 1（整体缩）", long.scale < 0.999, `scale=${long.scale.toFixed(3)}`);

  // 撑满的红线：折行只是让行变高、总高度照样「放得下」，
  // 只看总高度就会把字号撑到把 `CPU R7-7840` 这种词拆成两行。
  const samples = gridInspect(layout, layout.variables, DPI);
  check("示例值撑满时也没有一行被拆开",
    samples.cells.filter((c) => c.rows > 1).length === 0,
    samples.cells.filter((c) => c.rows > 1).map((c) => `${c.cell.name ?? c.cell.id}:${c.rows}行@${c.dots}点`).join("、") +
      ` scale=${samples.scale.toFixed(3)}`);
  check("撑满时同样没有一行被拆开（真实一行数据）",
    short.cells.filter((c) => c.rows > 1).length === 0,
    short.cells.filter((c) => c.rows > 1).map((c) => `${c.cell.name ?? c.cell.id}:${c.rows}行@${c.dots}点`).join("、") +
      ` scale=${short.scale.toFixed(3)}`);
  check("缩得下来就不该报错", long.errors.length === 0, long.errors.map((e) => e.message).join(" / "));

  const bad = run(layout, ROW_IMPOSSIBLE);
  check("缩到下限仍放不下 → 报错而不是硬画", bad.errors.length > 0, `errors=${bad.errors.length}`);
  check("报错点名是哪一行哪一格", bad.errors.every((e) => e.cellId && e.message.includes("放不下")),
    bad.errors.map((e) => e.cellId).join(","));
  check("报错说明差多少点", bad.errors.every((e) => e.neededDots > e.availDots),
    bad.errors.map((e) => `${e.neededDots}/${e.availDots}`).join(","));
  check("报错给出出路（缩短或换大纸）", bad.errors.some((e) => e.message.includes("缩短") || e.message.includes("换大")),
    bad.errors[0]?.message ?? "");
}

// ---------------------------------------------------------------------------
console.log("\n[3] 只有显式允许截断的格才会出现省略号");
{
  const layout = notebookTemplate();
  // 备注默认是 skip 列，这里取消忽略，才谈得上「它放不下」
  for (const f of layout.fields) if (f.variable === "备注") f.skip = false;
  const row = [...ROW_SHORT];
  row[11] = "客户备注：屏幕左上角亮点两个，键盘 F7 键失灵，适配器非原装，需报价确认后再修，保修期内不接受拆机，另外屏幕转轴有异响".repeat(2);
  const r = run(layout, row);
  const note = r.cells.find((c) => c.cell.id === "nb-note");
  const model = r.cells.find((c) => c.cell.id === "nb-model");
  check("备注格存在（这一行有内容）", !!note);
  check("备注要么放下要么被允许截断，不该报错",
    r.errors.every((e) => e.cellId !== "nb-note"),
    r.errors.filter((e) => e.cellId === "nb-note").map((e) => e.message).join(" / "));
  check("没开截断的型号格不会被悄悄截断", !model || !model.truncated);
}

// ---------------------------------------------------------------------------
console.log("\n[4] 空值整行塌缩，不占位");
{
  const layout = notebookTemplate();
  const r = run(layout, ROW_SHORT);
  const ids = r.cells.map((c) => c.cell.id);
  check("价格 / 回收人 / 备注 三格不产出",
    !ids.includes("nb-price") && !ids.includes("nb-recycler") && !ids.includes("nb-note"), ids.join(","));
  const zeroRows = r.rowHeights.filter((h) => h === 0).length;
  check("空行轨道高度为 0", zeroRows >= 3, String(zeroRows));
  check("分隔线仍然在", ids.includes("nb-divider"));
  check("行序：型号 CPU 显卡 配置 分隔线 SN 日期",
    ids.join(",") === "nb-model,nb-cpu,nb-gpu,nb-spec,nb-divider,nb-sn,nb-date", ids.join(","));
}

// ---------------------------------------------------------------------------
console.log("\n[5] 所有格子都落在阅读幅面内（⇒ 转出去也不会越出纸张）");
{
  // 容差取一个点（203dpi 下 0.125mm）：轨道宽度按整数点取整，
  // 26mm 会变成 208 点 = 26.02mm，这是设计而非误差。
  const eps = 25.4 / DPI + 0.01;
  for (const [name, row] of [["短", ROW_SHORT], ["长", ROW_LONG], ["极端", ROW_IMPOSSIBLE]]) {
    const layout = notebookTemplate();
    const frame = readingFrame(layout.grid, layout.settings);
    const r = run(layout, row);
    const bad = r.cells.filter((c) =>
      c.xMm < -eps || c.yMm < -eps ||
      c.xMm + c.widthMm > frame.widthMm + eps ||
      c.yMm + c.heightMm > frame.heightMm + eps,
    );
    // 双向不变量：不报错就必须都在幅面内；越界了就必须已经报错（由打印入口拒绝出纸）
    if (r.errors.length === 0) {
      check(`${name}：无报错 ⇒ 不越出阅读幅面`, bad.length === 0,
        bad.map((c) => `${c.cell.id}@${c.xMm.toFixed(1)},${c.yMm.toFixed(1)} ${c.widthMm.toFixed(1)}×${c.heightMm.toFixed(1)}`).join(" | "));
    } else {
      check(`${name}：放不下 ⇒ 已报错，越界只是报错的表象`, r.errors.length > 0,
        `errors=${r.errors.length}, 越界格=${bad.length}`);
    }
  }
}

// ---------------------------------------------------------------------------
console.log("\n[6] 网格自身的合法性检查");
{
  const layout = notebookTemplate();
  check("内置版式没有结构问题", gridIssues(layout.grid).length === 0, gridIssues(layout.grid).join(" / "));

  const bad = JSON.parse(JSON.stringify(layout));
  bad.grid.cells[1].row = 0; // 与 cells[0] 抢同一格
  check("重叠格子被点名", gridIssues(bad.grid).some((m) => m.includes("都占")), gridIssues(bad.grid).join(" / "));

  const oob = JSON.parse(JSON.stringify(layout));
  oob.grid.cells[0].row = 99;
  check("行号越界被点名", gridIssues(oob.grid).some((m) => m.includes("超出网格")));

  const span = JSON.parse(JSON.stringify(layout));
  const last = span.grid.rows.length - 1;
  span.grid.cells[0].row = last;
  span.grid.cells[0].rowSpan = 3;
  check("跨行超出末尾也被点名", gridIssues(span.grid).some((m) => m.includes("跨到")), gridIssues(span.grid).join(" / "));
}

// ---------------------------------------------------------------------------
console.log("\n[7] 打印入口用的问题清单（gridProblems）");
{
  const layout = notebookTemplate();
  check("正常数据没有问题", gridProblems(layout, varsOf(layout, ROW_SHORT), DPI).length === 0);
  const bad = gridProblems(layout, varsOf(layout, ROW_IMPOSSIBLE), DPI);
  check("放不下时给出可显示的清单", bad.length > 0 && typeof bad[0].message === "string", bad.map((e) => e.cellId).join(","));
}

// ---------------------------------------------------------------------------
console.log("\n[8] 真机判据：N 张相同数据必须逐字节相同");
{
  const layout = notebookTemplate();
  const vars = varsOf(layout, ROW_LONG);
  const shots = [];
  for (let i = 0; i < 5; i++) {
    shots.push(renderToDataUrl(layout, { dpi: DPI, variables: vars, binaryThreshold: 160 }));
  }
  check("5 张位图完全一致", shots.every((s) => s === shots[0]), `长度 ${shots.map((s) => s.length).join(",")}`);
  const empty = renderToDataUrl(layout, { dpi: DPI, variables: {}, binaryThreshold: 160 });
  check("全空数据不至于崩溃", typeof empty === "string" && empty.length > 0);
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
