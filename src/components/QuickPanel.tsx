/**
 * 速打小窗。
 *
 * 场景：一边在表格里挑机器，一边要打标签。完整窗口太占地方，来回切换又打断节奏。
 * 所以做一个**顶置的窄条小窗**，只放四样东西：
 *
 *   模板选择 · 切回完整窗口 · 粘贴框 · 打印
 *
 * 粘贴后按 Enter（或点打印）直接出纸，打完自动清空并重新聚焦，可以连着打下一台。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  closeQuickMode,
  exitQuickMode,
  listLayouts,
  pickPrinter,
  printHistoryAppend,
  printLabel,
  readConfig,
  readLayout,
  writeConfig,
  type AppConfig,
  type PrinterInfo,
} from "../api/backend";
import { buildFill, isReadyForQuickPrint, serialCandidates, summarizeForHistory } from "../model/fill";
import { formatHoursAgo, useDuplicateGuard } from "../model/printHistory";
import { mmToPx } from "../model/units";
import { DEFAULT_PRINTER_PROFILE, type LabelLayout } from "../model/types";
import { renderToDataUrl } from "../renderer/renderer";
import { gridProblems } from "../renderer/gridproblems";
import { Icon } from "./Icon";

interface TemplateChoice {
  id: string;
  name: string;
}

export function QuickPanel(): JSX.Element {
  const [templates, setTemplates] = useState<TemplateChoice[]>([]);
  const [layout, setLayout] = useState<LabelLayout | null>(null);
  const [printer, setPrinter] = useState<PrinterInfo | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const dup = useDuplicateGuard();
  /** 打印重入锁：查重是 await，期间连按 Enter 会打两张 */
  const printingRef = useRef(false);
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  // 载入可用模板与打印机（只保留配好字段映射的模板）
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [list, config, chosen] = await Promise.all([
          listLayouts(),
          readConfig().catch(() => ({}) as AppConfig),
          pickPrinter().catch(() => null),
        ]);
        if (cancelled) return;
        setPrinter(chosen);

        const usable: TemplateChoice[] = [];
        for (const item of list) {
          try {
            const doc = await readLayout(item.id);
            if (isReadyForQuickPrint(doc)) usable.push({ id: item.id, name: item.name });
          } catch {
            /* 单个模板损坏不影响其他 */
          }
        }
        if (cancelled) return;
        setTemplates(usable);

        const preferred =
          usable.find((t) => t.id === config.lastTemplateId) ?? usable[0] ?? null;
        if (preferred) setLayout(await readLayout(preferred.id));
      } catch (e) {
        if (!cancelled) setMessage({ kind: "err", text: String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 打开就聚焦粘贴框：小窗的意义就是「粘上就打印」
  useEffect(() => {
    const t = window.setTimeout(() => pasteRef.current?.focus(), 150);
    return () => window.clearTimeout(t);
  }, []);

  // 完整窗口被恢复时（含从托盘打开），小窗自己让位
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    listen<string>("mode-switched", (e) => {
      if (e.payload === "full") setPasteText((v) => v);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => unlisten?.();
  }, []);

  const fill = useMemo(
    () => (layout && pasteText.trim() ? buildFill(layout, pasteText) : null),
    [layout, pasteText],
  );

  const profile = useMemo(
    () =>
      layout?.printer ?? {
        ...DEFAULT_PRINTER_PROFILE,
        name: printer?.name ?? "",
        channel: printer?.suggestedChannel ?? "driver",
        language: printer?.suggestedRawLanguage ?? "tspl",
      },
    [layout, printer],
  );

  const canPrint = Boolean(layout && printer && fill?.ok && !busy && !dup.checking);

  const changeTemplate = useCallback(async (id: string) => {
    try {
      const doc = await readLayout(id);
      setLayout(doc);
      setMessage(null);
      writeConfig({ lastTemplateId: id }).catch(() => undefined);
      pasteRef.current?.focus();
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  const doPrint = useCallback(async () => {
    if (!layout || !printer || !fill) return;
    setBusy(true);
    setMessage(null);
    try {
      // 放不下就不出纸：标签贴上去撕不下来，印一张内容残缺的比不打更糟。
      // 判据与绘制用的是同一个引擎、同一个 DPI，不会出现「预览说行、真机说不行」。
      const problems = gridProblems(layout, { ...layout.variables, ...fill.variables }, profile.dpi);
      if (problems.length) {
        setMessage({ kind: "err", text: problems.map((p) => p.display).join("；") });
        return;
      }
      const dataUrl = renderToDataUrl(layout, {
        dpi: profile.dpi,
        variables: { ...layout.variables, ...fill.variables },
        binaryThreshold: profile.threshold,
        offsetXMm: profile.offsetXMm,
        offsetYMm: profile.offsetYMm,
      });
      const res = await printLabel({
        printerName: printer.name,
        jobName: layout.name || "LabelDesk 速打",
        imageDataUrl: dataUrl,
        widthPx: Math.round(mmToPx(layout.settings.widthMm, profile.dpi)),
        heightPx: Math.round(mmToPx(layout.settings.heightMm, profile.dpi)),
        widthMm: layout.settings.widthMm,
        heightMm: layout.settings.heightMm,
        dpi: profile.dpi,
        channel: profile.channel,
        language: profile.language,
        copies: 1,
        threshold: profile.threshold,
        density: profile.density,
        speed: profile.speed,
        gapMm: layout.settings.gapMode === "continuous" ? 0 : layout.settings.gapMm,
        gapOffsetMm: layout.settings.gapOffsetMm,
        gapMode: layout.settings.gapMode,
        invertBits: profile.invertBits,
        paperName: profile.paperName ?? null,
      });
      setMessage({ kind: "ok", text: res.message ? `已打印 · ${res.message}` : "已打印" });

      // 记一条历史（失败不影响本次打印）
      if (fill) {
        const candidates = serialCandidates(fill);
        printHistoryAppend({
          serial: candidates[0] ?? "",
          summary: summarizeForHistory(fill),
          template: layout.name || layout.id,
          templateId: layout.id,
          printer: printer.name,
          quick: true,
          raw: pasteText,
        }).catch(() => {
          // 标签已经打出来了，但历史没记上 —— 判重会静默失效，得提示一句
          setMessage({ kind: "err", text: "已打印，但历史未记录（判重会失效）" });
        });
      }
      // 清空并把焦点还回来，便于连续作业
      setPasteText("");
      requestAnimationFrame(() => pasteRef.current?.focus());
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }, [layout, printer, fill, profile, pasteText]);

  /** 先查重；有重复就展示提醒并停下。用 ref 防重入，连按 Enter 不会打两张。 */
  const requestPrint = useCallback(async () => {
    if (!fill || printingRef.current) return;
    printingRef.current = true;
    try {
      const ok = await dup.guard(serialCandidates(fill));
      if (!ok) return;
      await doPrint();
    } finally {
      printingRef.current = false;
    }
  }, [fill, dup, doPrint]);

  /** 用户点「仍要打印」 */
  const printAnyway = useCallback(async () => {
    if (printingRef.current) return;
    printingRef.current = true;
    dup.dismiss();
    try {
      await doPrint();
    } finally {
      printingRef.current = false;
    }
  }, [dup, doPrint]);

  // 换了粘贴内容或模板，旧提醒就过期了
  useEffect(() => {
    dup.dismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pasteText, layout?.id]);
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (canPrint) void requestPrint();
      } else if (e.key === "Escape") {
        e.preventDefault();
        void exitQuickMode();
      }
    },
    [canPrint, requestPrint],
  );

  /**
   * 无边框窗口没有系统标题栏，拖动得自己做。
   *
   * 不用 `data-tauri-drag-region`：它只认「正好点在带该属性的元素上」，
   * 按在图标或文字上就拖不动（"deep" 也依赖 Tauri 注入的脚本，实测不生效）。
   * 直接调 startDragging() 最确定。
   */
  const startDrag = useCallback((e: React.MouseEvent) => {
    // 按钮要保留点击行为，不能当成拖动区
    if ((e.target as HTMLElement).closest("button")) return;
    if (e.button !== 0) return;
    e.preventDefault();
    // 需要 core:window:allow-start-dragging 权限（已写在 capabilities/default.json）
    void getCurrentWindow().startDragging();
  }, []);
  const summary = fill
    ? fill.warnings.length > 0
      ? fill.warnings[0]
      : `${fill.values.filter((v) => !v.field.skip && v.value).length} 项已识别`
    : "粘一行数据，Enter 打印";

  return (
    <div className="quick-root">
      {/*
        操作栏，同时充当小窗的「标题栏」（无边框窗口没有系统标题栏）。

        用 `data-tauri-drag-region="deep"` 而不是裸属性：
        裸属性只认「直接点在该元素上」，按在图标或文字上就拖不动；
        `deep` 让整个子树都能触发拖动，而按钮等可点击元素
        （Tauri 的 CLICKABLE_TAGS）会自动被排除，所以两个按钮照常可点。
      */}
      <div className="quick-toolbar" onMouseDown={startDrag}>
        <span className="quick-grip">
          <Icon name="printer" size={13} />
        </span>
        <span className="quick-title">速打</span>
        <span className="quick-spacer" />
        <button
          className="icon-button quick-btn"
          title="切回完整窗口 (Esc)"
          onClick={() => void exitQuickMode()}
        >
          <Icon name="maximize" size={13} />
        </button>
        <button
          className="icon-button quick-btn"
          title="关闭小窗并释放内存（程序留在托盘，随时可再打开）"
          onClick={() => void closeQuickMode()}
        >
          <Icon name="x" size={13} />
        </button>
      </div>

      <div className="quick-body">
        <div className="quick-row">
          <select
            className="quick-template"
            value={layout?.id ?? ""}
            disabled={templates.length === 0}
            onChange={(e) => void changeTemplate(e.target.value)}
            title="选择模板"
          >
            {templates.length === 0 ? <option value="">（没有可用模板）</option> : null}
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <span className="quick-printer" title={printer?.name ?? "未找到打印机"}>
            {printer?.name ?? "无打印机"}
          </span>
        </div>

        <textarea
          ref={pasteRef}
          className="quick-paste"
          value={pasteText}
          placeholder="粘贴表格里的一行，按 Enter 直接打印"
          onChange={(e) => setPasteText(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
        />

        {dup.pending ? (
          <div className="quick-dup">
            <span className="quick-dup-text">
              序列号 <strong>{dup.pending[0].serial}</strong>{" "}
              {formatHoursAgo(dup.pending[0].hoursAgo)}已打印过
            </span>
            <button className="ghost compact" onClick={() => dup.dismiss()}>
              取消
            </button>
            <button className="danger compact" onClick={() => void printAnyway()}>
              仍要打
            </button>
          </div>
        ) : null}

        <div className="quick-foot">
          <span
            className={fill && fill.warnings.length > 0 ? "quick-msg err" : "quick-msg"}
            title={fill?.warnings.join("\n") ?? ""}
          >
            {message ? message.text : dup.checking ? "正在查重…" : summary}
          </span>
          <button
            className="primary quick-print"
            disabled={!canPrint}
            onClick={() => void requestPrint()}
          >
            <Icon name="printer" size={14} />
            {busy ? "打印中…" : "打印"}
          </button>
        </div>
      </div>
    </div>
  );
}
