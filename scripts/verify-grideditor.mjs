/**
 * 网格编辑器的**纯逻辑**验证：轨道增删、格子编辑、排布诊断。
 *
 * 为什么只测这些：React 面板本身没有组件测试环境（仓库里没有 jsdom/vitest），
 * 所以这里覆盖的是面板调用的那层纯函数与 store 提交路径。
 * UI 本身仍然只能靠启动界面确认 —— 这条在报告里要如实说明。
 *
 *   node --import ./scripts/loader-register.mjs scripts/verify-grideditor.mjs
 */
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { existsSync } from "node:fs";

if (process.platform === "win32") {
  for (const f of ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simsun.ttc"]) {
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

const { notebookTemplate } = await import("../src/templates/notebook.ts");
const { AUTO, FR, DEFAULT_CELL_FIT } = await import("../src/model/grid.ts");
const { gridInspect } = await import("../src/renderer/gridproblems.ts");
const store = await import("../src/state/store.ts");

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
const doc = () => store.getState().doc;
store.loadDocument(notebookTemplate(), "t");

// ---------------------------------------------------------------------------
console.log("\n[1] store 的网格提交入口");
{
  store.setGrid({ paddingMm: 3 });
  check("setGrid 改到文档", doc().grid.paddingMm === 3);
  check("setGrid 标脏", store.getState().dirty === true);

  store.setGridTracks("rows", [...doc().grid.rows, AUTO]);
  check("加行生效", doc().grid.rows.length === 11);

  store.setGridCells([...doc().grid.cells, { id: "c-test", name: "测试格", row: 10, col: 0, kind: "text", text: "测试 {{测试}}", fit: { ...DEFAULT_CELL_FIT } }]);
  check("加格生效", doc().grid.cells.length === 11);

  store.undo();
  check("撤销只回退加格", doc().grid.cells.length === 10 && doc().grid.rows.length === 11);
  store.undo();
  check("再撤销回退加行", doc().grid.rows.length === 10);
  store.undo();
  check("再撤销回退留白", doc().grid.paddingMm === 2);
}

// ---------------------------------------------------------------------------
console.log("\n[2] 非网格文档不受影响，也不留空撤销记录");
{
  const absolute = notebookTemplate();
  delete absolute.grid;
  absolute.elements = [{ id: "e1", name: "文本", kind: "text", xMm: 2, yMm: 2, widthMm: 20, heightMm: 8, rotation: 0, locked: false, visible: true, opacity: 1, text: "hi", fontFamily: "sans", fontSizePt: 10, bold: false, italic: false, underline: false, align: "left", verticalAlign: "top", lineHeight: 1.15, letterSpacingPt: 0, autoShrink: true, clip: true }];
  store.loadDocument(absolute, "abs");
  const before = store.getState().past.length;
  store.setGrid({ paddingMm: 9 });
  store.setGridTracks("rows", [AUTO]);
  store.setGridCells([]);
  check("绝对模板的文档没被改坏", doc().grid === undefined && doc().elements.length === 1);
  check("没有留下空撤销记录", store.getState().past.length === before, `${before} → ${store.getState().past.length}`);
}

// ---------------------------------------------------------------------------
console.log("\n[3] 删轨道必须连带处理格子，否则行号错位");
{
  store.loadDocument(notebookTemplate(), "t2");
  // 面板里删行走的是「先修格子再提交轨道」，这里复现同样的两步
  const removeRow = (index) => {
    const grid = doc().grid;
    const next = grid.rows.filter((_, i) => i !== index);
    const cells = grid.cells
      .filter((c) => c.row !== index)
      .map((c) => (c.row > index ? { ...c, row: c.row - 1 } : c));
    store.setGridCells(cells);
    store.setGridTracks("rows", next);
  };
  removeRow(0); // 删掉「型号」那一行
  const g = doc().grid;
  check("行数少 1", g.rows.length === 9);
  check("型号格被删掉", !g.cells.some((c) => c.id === "nb-model"));
  check("其余格子行号连续", Math.max(...g.cells.map((c) => c.row)) === g.rows.length - 1,
    `max row ${Math.max(...g.cells.map((c) => c.row))}, rows ${g.rows.length}`);
  const inspect = gridInspect(doc(), doc().variables, DPI);
  check("删完之后仍然自洽（无结构问题）", inspect.issues.length === 0, inspect.issues.join(" / "));
}

// ---------------------------------------------------------------------------
console.log("\n[4] 编辑诊断：改留白会立刻改变占用与系数");
{
  store.loadDocument(notebookTemplate(), "t3");
  const before = gridInspect(doc(), doc().variables, DPI);
  store.setGrid({ paddingMm: 6 });
  const after = gridInspect(doc(), doc().variables, DPI);
  check("可用长度随留白变小", after.availDots < before.availDots, `${before.availDots} → ${after.availDots}`);
  check("诊断给出 ok 标志", typeof after.ok === "boolean");

  store.setGrid({ paddingMm: 2, minScale: 0.05, maxScale: 1.0, fill: false });
  const noFill = gridInspect(doc(), doc().variables, DPI);
  check("关掉撑满后系数不超过 1", noFill.scale <= 1.0001, `scale=${noFill.scale.toFixed(3)}`);
}

// ---------------------------------------------------------------------------
console.log("\n[5] 轨道类型：定值与权重都算得出可用空间");
{
  store.loadDocument(notebookTemplate(), "t4");
  store.setGridTracks("rows", [FR(1), FR(1), FR(1)]);
  store.setGridCells([{ id: "a", name: "A", row: 0, col: 0, kind: "text", text: "甲", fit: { ...DEFAULT_CELL_FIT } },
    { id: "b", name: "B", row: 1, col: 0, kind: "text", text: "乙", fit: { ...DEFAULT_CELL_FIT } },
    { id: "c", name: "C", row: 2, col: 0, kind: "text", text: "丙", fit: { ...DEFAULT_CELL_FIT } }]);
  const fr = gridInspect(doc(), doc().variables, DPI);
  check("fr 轨道把可用长度分完", Math.abs(fr.usedDots - fr.availDots) <= 2, `${fr.usedDots}/${fr.availDots}`);
  check("三行均分", new Set(fr.rowHeights.map((h) => Math.round(h / 10))).size <= 2, JSON.stringify(fr.rowHeights));

  store.setGridTracks("rows", [{ mm: 10 }, { mm: 10 }]);
  store.setGridCells([{ id: "a", name: "A", row: 0, col: 0, kind: "text", text: "甲", fit: { ...DEFAULT_CELL_FIT } },
    { id: "b", name: "B", row: 1, col: 0, kind: "text", text: "乙", fit: { ...DEFAULT_CELL_FIT } }]);
  const fixed = gridInspect(doc(), doc().variables, DPI);
  check("定值轨道按毫米算", fixed.rowHeights.every((h) => h === 80), JSON.stringify(fixed.rowHeights));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
