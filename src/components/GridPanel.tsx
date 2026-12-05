/**
 * 网格版式的编辑面板。
 *
 * 网格模板在设计器里是「数值编辑 + 只读实时预览」：坐标由轨道和排布决定，
 * 拖拽没有意义（改了也不会被存下来），所以这里给的是朝向、间距、轨道、格子四组数值，
 * 外加一条**实时排布诊断** —— 编辑时就能看到「这样放不下」，而不是打完一批才后悔。
 *
 * 诊断用的 DPI 取模板里记的打印机 DPI，因为要回答的问题就是「在这台机器上放不放得下」。
 */

import { useMemo } from "react";
import type { JSX } from "react";
import { AUTO, DEFAULT_CELL_FIT, FR, type CellFit, type GridCell, type GridTrack } from "../model/grid";
import { newElementId } from "../model/types";
import { gridInspect } from "../renderer/gridproblems";
import { fmt } from "../model/units";
import { setGrid, setGridCells, setGridTracks, useEditor } from "../state/store";

function trackKind(t: GridTrack): "auto" | "mm" | "fr" {
  if ("auto" in t) return "auto";
  if ("mm" in t) return "mm";
  return "fr";
}
function trackValue(t: GridTrack): number {
  if ("mm" in t) return t.mm;
  if ("fr" in t) return t.fr;
  return 0;
}

/**
 * 删掉一条轨道时，落在它上面的格子必须一起处理：
 * 直接留下会让行号错位，整张版式悄悄挪位 —— 宁可删掉内容，也不要印出错位的标签。
 */
function removeTrackAndFixCells(tracks: GridTrack[], index: number, cells: GridCell[], axis: "row" | "col"): GridCell[] {
  return cells
    .filter((c) => c[axis] !== index)
    .map((c) => (c[axis] > index ? { ...c, [axis]: c[axis] - 1 } : c))
    .filter((c) => c[axis] < tracks.length - 1);
}

export function GridPanel(): JSX.Element {
  const doc = useEditor((s) => s.doc);
  const grid = doc.grid;
  const dpi = doc.printer?.dpi ?? 203;

  const report = useMemo(() => (grid ? gridInspect(doc, doc.variables, dpi) : null), [doc, grid, dpi]);

  if (!grid || !report) {
    return (
      <div className="panel">
        <div className="panel-title">网格</div>
        <div className="empty-hint">这不是网格模板。</div>
      </div>
    );
  }

  const wrapped = report.cells.filter((c) => c.rows > 1);
  const truncated = report.cells.filter((c) => c.truncated);

  const addTrack = (which: "rows" | "cols") => setGridTracks(which, [...grid[which], AUTO]);
  const dropTrack = (which: "rows" | "cols", index: number) => {
    if (grid[which].length <= 1) return;
    const next = grid[which].filter((_, i) => i !== index);
    setGridCells(removeTrackAndFixCells(next, index, grid.cells, which === "rows" ? "row" : "col"));
    setGridTracks(which, next);
  };
  const setTrack = (which: "rows" | "cols", index: number, track: GridTrack) =>
    setGridTracks(which, grid[which].map((t, i) => (i === index ? track : t)));

  const patchCell = (id: string, patch: Partial<GridCell>) =>
    setGridCells(grid.cells.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const patchCellFit = (id: string, fitPatch: Partial<CellFit>) =>
    setGridCells(
      grid.cells.map((c) =>
        c.id === id ? { ...c, fit: { ...DEFAULT_CELL_FIT, ...(c.fit ?? {}), ...fitPatch } } : c,
      ),
    );

  const addCell = () => {
    const row = Math.max(0, grid.rows.length - 1);
    setGridCells([
      ...grid.cells,
      {
        id: newElementId("gcell"),
        name: "新格子",
        row,
        col: 0,
        kind: "text",
        text: "新内容 {{新变量}}",
        fontFamily: "sans",
        align: "left",
        verticalAlign: "middle",
        fit: { ...DEFAULT_CELL_FIT },
      },
    ]);
  };

  return (
    <div className="panel">
      <div className="panel-title">
        网格版式
        <span className="panel-subtitle">画布只读</span>
      </div>
      <div className="panel-body">
        <div className="hint">
          坐标由轨道与排布决定，拖拽不会改变结果，所以画布是只读预览。
          要调整就改下面的数值；<b>放不下时不会出纸</b>。
        </div>

        {/* ------------------------------------------------------------ 诊断 */}
        <div className="section-title">排布诊断（按 {dpi} dpi）</div>
        <div className="field-row inline">
          <label>系数</label>
          <span className="field-value">{(report.scale * 100).toFixed(1)}%</span>
          <label>占用</label>
          <span className="field-value">
            {report.usedDots} / {report.availDots} 点
          </span>
        </div>
        {wrapped.length > 0 ? (
          <div className="hint">
            折了行：{wrapped.map((c) => `${c.cell.name ?? c.cell.id}（${c.rows} 行）`).join("、")}
          </div>
        ) : null}
        {truncated.length > 0 ? (
          <div className="hint">
            被截断（该格允许截断）：{truncated.map((c) => c.cell.name ?? c.cell.id).join("、")}
          </div>
        ) : null}
        {report.issues.map((m) => (
          <div className="hint" key={m}>
            ⚠ {m}
          </div>
        ))}
        {report.errors.map((e) => (
          <div className="hint" key={e.cellId}>
            ⚠ {e.message}
          </div>
        ))}

        {/* -------------------------------------------------------- 朝向与间距 */}
        <div className="section-title">朝向与间距</div>
        <div className="field-row inline">
          <label>阅读朝向</label>
          <select value={String(grid.rotation)} onChange={(e) => setGrid({ rotation: Number(e.target.value) as 0 | 90 | 180 | 270 })}>
            <option value="0">0°（横排，与纸张同向）</option>
            <option value="90">90°（顺时针转过来读）</option>
            <option value="270">270°（逆时针转过来读）</option>
            <option value="180">180°</option>
          </select>
        </div>
        <div className="grid-2">
          <div className="field-row">
            <label>留白（mm）</label>
            <input type="number" step="0.1" value={grid.paddingMm} onChange={(e) => setGrid({ paddingMm: Number(e.target.value) || 0 })} />
          </div>
          <div className="field-row">
            <label>行距（mm）</label>
            <input type="number" step="0.1" value={grid.gapRowMm} onChange={(e) => setGrid({ gapRowMm: Number(e.target.value) || 0 })} />
          </div>
          <div className="field-row">
            <label>列距（mm）</label>
            <input type="number" step="0.1" value={grid.gapColMm} onChange={(e) => setGrid({ gapColMm: Number(e.target.value) || 0 })} />
          </div>
          <div className="field-row">
            <label>缩放区间</label>
            <span className="field-value">
              {fmt(grid.minScale, 2)} – {fmt(grid.maxScale, 2)}
            </span>
          </div>
        </div>
        <label className="check-row">
          <input type="checkbox" checked={grid.fill} onChange={(e) => setGrid({ fill: e.target.checked })} />
          <span>内容少时撑满整张</span>
        </label>

        {/* ------------------------------------------------------------ 轨道 */}
        {(["rows", "cols"] as const).map((which) => (
          <div key={which}>
            <div className="section-title">
              {which === "rows" ? "行轨道" : "列轨道"}
              <button className="ghost" onClick={() => addTrack(which)}>
                加{which === "rows" ? "行" : "列"}
              </button>
            </div>
            {grid[which].map((t, i) => (
              <div className="field-row inline" key={i}>
                <label>
                  {which === "rows" ? i + 1 : String.fromCharCode(65 + i)}
                </label>
                <select
                  value={trackKind(t)}
                  onChange={(e) => {
                    const kind = e.target.value;
                    setTrack(which, i, kind === "auto" ? AUTO : kind === "mm" ? { mm: 5 } : FR(1));
                  }}
                >
                  <option value="auto">内容</option>
                  <option value="mm">定值 mm</option>
                  <option value="fr">权重</option>
                </select>
                {trackKind(t) !== "auto" ? (
                  <input
                    type="number"
                    step={trackKind(t) === "mm" ? 0.1 : 0.5}
                    value={trackValue(t)}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 0;
                      setTrack(which, i, trackKind(t) === "mm" ? { mm: v } : { fr: v });
                    }}
                  />
                ) : null}
                {which === "rows" ? (
                  <span className="field-value">{report.rowHeights[i] ?? 0} 点</span>
                ) : null}
                <button className="ghost" onClick={() => dropTrack(which, i)} disabled={grid[which].length <= 1}>
                  删
                </button>
              </div>
            ))}
          </div>
        ))}

        {/* ------------------------------------------------------------ 格子 */}
        <div className="section-title">
          格子（{grid.cells.length}）
          <button className="ghost" onClick={addCell}>
            加格
          </button>
        </div>
        {grid.cells.map((cell) => {
          const fit = { ...DEFAULT_CELL_FIT, ...(cell.fit ?? {}) };
          return (
            <div className="cell-editor" key={cell.id}>
              <div className="field-row inline">
                <input
                  className="cell-name"
                  value={cell.name ?? ""}
                  onChange={(e) => patchCell(cell.id, { name: e.target.value })}
                  title="报错时显示的名字"
                />
                <select
                  value={String(cell.row)}
                  onChange={(e) => patchCell(cell.id, { row: Number(e.target.value) })}
                  title="所在行"
                >
                  {grid.rows.map((_, i) => (
                    <option key={i} value={i}>{`第 ${i + 1} 行`}</option>
                  ))}
                </select>
                <select
                  value={String(cell.col)}
                  onChange={(e) => patchCell(cell.id, { col: Number(e.target.value) })}
                  title="所在列"
                >
                  {grid.cols.map((_, i) => (
                    <option key={i} value={i}>{`第 ${i + 1} 列`}</option>
                  ))}
                </select>
                <button
                  className="ghost"
                  onClick={() => setGridCells(grid.cells.filter((c) => c.id !== cell.id))}
                >
                  删
                </button>
              </div>
              <div className="field-row">
                <label>内容</label>
                <input value={cell.text ?? cell.value ?? ""} onChange={(e) => patchCell(cell.id, { text: e.target.value })} />
              </div>
              <div className="field-row inline">
                <label>字号</label>
                <input type="number" step="0.5" value={fit.basePt} title="基准" onChange={(e) => patchCellFit(cell.id, { basePt: Number(e.target.value) || 1 })} />
                <input type="number" step="0.5" value={fit.maxPt} title="上限" onChange={(e) => patchCellFit(cell.id, { maxPt: Number(e.target.value) || 1 })} />
                <input type="number" step="0.5" value={fit.minPt} title="下限" onChange={(e) => patchCellFit(cell.id, { minPt: Number(e.target.value) || 1 })} />
                <span className="field-value">pt</span>
              </div>
              <div className="field-row inline">
                <label className="check-row">
                  <input type="checkbox" checked={!!cell.bold} onChange={(e) => patchCell(cell.id, { bold: e.target.checked })} />
                  <span>粗体</span>
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={fit.wrap} onChange={(e) => patchCellFit(cell.id, { wrap: e.target.checked })} />
                  <span>允许折行</span>
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={fit.allowTruncate} onChange={(e) => patchCellFit(cell.id, { allowTruncate: e.target.checked })} />
                  <span>允许截断</span>
                </label>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
