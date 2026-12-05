/**
 * 内置版式注册表策略验证（不依赖打印机、不依赖窗口、不依赖 Tauri）。
 *
 * 覆盖的是集成部分里最容易「跑起来才发现不对」的几条：
 * 排在什么位置、同名磁盘文件会不会冒成两条、读回来的是代码还是磁盘、
 * 副本会不会互相污染、内置的能不能被覆盖或删除、用户模板有没有被顺手挡掉。
 *
 *   node --import ./scripts/loader-register.mjs scripts/verify-builtin.mjs
 */
const { NOTEBOOK_TEMPLATE_ID, notebookTemplate } = await import("../src/templates/notebook.ts");
const { mergeTemplateList, builtinLayoutById, builtinGuard, isBuiltinTemplate } = await import("../src/templates/registry.ts");
const { buildFill, serialCandidates, applyFillVariables } = await import("../src/model/fill.ts");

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

function messageOf(fn) {
  try {
    fn();
    return null;
  } catch (e) {
    return String(e && e.message ? e.message : e);
  }
}

const USER_A = { id: "我的货架标", name: "我的货架标", filePath: "data/layouts/a.json", widthMm: 40, heightMm: 30, updatedMs: 1, sizeBytes: 900 };
const USER_B = { id: "快递面单", name: "快递面单", filePath: "data/layouts/b.json", widthMm: 100, heightMm: 150, updatedMs: 2, sizeBytes: 1200 };
const STALE_BUILTIN = { id: NOTEBOOK_TEMPLATE_ID, name: "被改坏的内置副本", filePath: "data/layouts/x.json", widthMm: 40, heightMm: 30, updatedMs: 3, sizeBytes: 50 };

// ---------------------------------------------------------------------------
console.log("\n[1] 列表：内置排最前，用户模板照常");
{
  const list = mergeTemplateList([USER_A, USER_B]);
  check("第一条是内置版式", list[0].id === NOTEBOOK_TEMPLATE_ID, list.map((l) => l.id).join(" / "));
  check("用户的两条都在", list.some((l) => l.id === "我的货架标") && list.some((l) => l.id === "快递面单"));
  check("带尺寸（下拉框要显示）", list[0].widthMm === 50 && list[0].heightMm === 30,
    `${list[0].widthMm}×${list[0].heightMm}`);
  check("名字可读", String(list[0].name).includes("笔记本"), list[0].name);
  check("用户模板顺序不变", list[1].id === "我的货架标" && list[2].id === "快递面单");
}

// ---------------------------------------------------------------------------
console.log("\n[2] 磁盘上出现同 id 文件时，不冒成两条、也不读旧档案");
{
  const list = mergeTemplateList([STALE_BUILTIN, USER_B]);
  const hits = list.filter((l) => l.id === NOTEBOOK_TEMPLATE_ID);
  check("同 id 只有一条", hits.length === 1, `${hits.length} 条：${list.map((l) => l.name).join(" / ")}`);
  check("显示的是内置名字，不是磁盘残档", hits[0].name === notebookTemplate().name, hits[0].name);
}

// ---------------------------------------------------------------------------
console.log("\n[3] 读取：内置来自代码，用户模板不受影响");
{
  check("内置 id 认得", isBuiltinTemplate(NOTEBOOK_TEMPLATE_ID));
  check("用户 id 不认得", !isBuiltinTemplate("我的货架标"));

  const layout = builtinLayoutById(NOTEBOOK_TEMPLATE_ID);
  check("内置读得到", !!layout && layout.id === NOTEBOOK_TEMPLATE_ID);
  check("读出来就是网格版式（竖排 270°）", !!layout?.grid && layout.grid.rotation === 270);
  check("网格没有绝对元素（坐标只有一个来源）", Array.isArray(layout?.elements) && layout.elements.length === 0);
  check("格子齐全：9 行文字 + 1 条分隔线", layout?.grid?.cells?.length === 10, String(layout?.grid?.cells?.length));
  check("轨道数与格子对得上", layout?.grid?.rows?.length === 10, String(layout?.grid?.rows?.length));
  check("字段映射 12 列", (layout?.fields ?? []).length === 12);
  check("非内置 id 返回 null（交给磁盘去读）", builtinLayoutById("我的货架标") === null);

  const again = builtinLayoutById(NOTEBOOK_TEMPLATE_ID);
  check("每次返回新副本", again !== layout && again.grid?.cells !== layout.grid?.cells);
  again.grid.cells[0].name = "被改坏的名字";
  const third = builtinLayoutById(NOTEBOOK_TEMPLATE_ID);
  check("改一份不污染下一份", third.grid.cells[0].name === "型号", third.grid.cells[0].name);
}

// ---------------------------------------------------------------------------
console.log("\n[4] 覆盖与删除内置要先拦住，用户模板不受牵连");
{
  const saveErr = messageOf(() => builtinGuard(NOTEBOOK_TEMPLATE_ID, "save"));
  check("覆盖内置会报错", !!saveErr && saveErr.includes("内置"), saveErr ?? "没报错");
  check("报错文案给了出路（另存为新名称）", !!saveErr && saveErr.includes("另存"), saveErr ?? "");

  const delErr = messageOf(() => builtinGuard(NOTEBOOK_TEMPLATE_ID, "delete"));
  check("删除内置会报错", !!delErr && delErr.includes("内置"), delErr ?? "没报错");

  check("用户模板保存不被拦", messageOf(() => builtinGuard("我的货架标", "save")) === null);
  check("用户模板删除不被拦", messageOf(() => builtinGuard("我的货架标", "delete")) === null);
}

// ---------------------------------------------------------------------------
console.log("\n[5] 内置版式接得上真实解析与判重");
{
  const layout = builtinLayoutById(NOTEBOOK_TEMPLATE_ID);
  const row = [
    "2026年11月12日", "R7000", "R7-7840", "4060", "16+1T", "5000", "QM2HE", "曹文", "", "", "", "自提 扣AC 修屏",
  ].join("\t");
  const fill = buildFill(layout, row);
  check("真实一行数据解析成功", !!fill && fill.ok);
  check("默认不印的三个字段没进变量表",
    !("价格" in fill.variables) && !("回收人" in fill.variables) && !("备注" in fill.variables),
    Object.keys(fill.variables).join(","));
  check("解析无告警", fill.warnings.length === 0, fill.warnings.join(" / "));
  check("序列号被识别为判重标识", serialCandidates(fill).includes("QM2HE"),
    serialCandidates(fill).join(","));
  check("型号不会被误当成判重标识", !serialCandidates(fill).includes("R7000"),
    serialCandidates(fill).join(","));

  // skip 规则只允许有一处实现：合并进示例变量后，被忽略的列也不许把示例值顶掉
  const merged = applyFillVariables(layout.variables, fill.values);
  check("skip 列不覆盖示例变量（价格仍是空）",
    merged["价格"] === "" && merged["回收人"] === "" && merged["备注"] === "",
    JSON.stringify({ 价格: merged["价格"], 回收人: merged["回收人"], 备注: merged["备注"] }));
  check("非 skip 列照常填入", merged["型号"] === "R7000" && merged["SN"] === "QM2HE");
  check("内置版式三个默认不印字段的示例值为空（预览与打印才一致）",
    layout.variables["价格"] === "" && layout.variables["回收人"] === "" && layout.variables["备注"] === "");

  const allOn = notebookTemplate();
  for (const f of allOn.fields) if (f.variable) f.skip = false;
  const mergedAll = applyFillVariables(allOn.variables, buildFill(allOn, row).values);
  check("取消忽略后三列就回来了",
    mergedAll["价格"] === "5000" && mergedAll["回收人"] === "曹文" && mergedAll["备注"] === "自提 扣AC 修屏",
    JSON.stringify({ 价格: mergedAll["价格"], 回收人: mergedAll["回收人"] }));
}

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
