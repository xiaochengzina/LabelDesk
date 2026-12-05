/**
 * 内置版式的注册表策略：列在什么位置、怎么读、能不能改。
 *
 * 单独成一个模块的原因不是「分层好看」，而是可验证：
 * api/backend.ts 里的这些规则要穿过 Tauri 的 invoke 才跑得动，
 * Node 里没法直接测（钩子又跑在独立线程，环境变量注入也不生效）。
 * 把策略放这里，backend.ts 只留一行转发，规则本身就有断言了。
 */

import type { LabelLayout } from "../model/types";
import { notebookTemplate, NOTEBOOK_TEMPLATE_ID } from "./notebook";

/** 与 api/backend.ts 的 LayoutSummary 结构一致（这里不反向 import，避免循环） */
export interface TemplateSummary {
  id: string;
  name: string;
  filePath: string;
  widthMm: number | null;
  heightMm: number | null;
  updatedMs: number;
  sizeBytes: number;
}

export function isBuiltinTemplate(id: string): boolean {
  return id === NOTEBOOK_TEMPLATE_ID;
}

/**
 * 内置版式不落盘，所以每次都要给新副本：
 * 返回同一个对象的话，任何调用方就地改一笔就会污染后面所有读取。
 */
export function builtinLayoutById(id: string): LabelLayout | null {
  return isBuiltinTemplate(id) ? notebookTemplate() : null;
}

function summaryOf(layout: LabelLayout): TemplateSummary {
  return {
    id: layout.id,
    name: layout.name,
    filePath: "",
    widthMm: layout.settings.widthMm,
    heightMm: layout.settings.heightMm,
    updatedMs: layout.updatedAtMs,
    sizeBytes: 0,
  };
}

/**
 * 内置排最前（首次运行 lastTemplateId 为空时，操作员看到的就是它），
 * 并且挡掉磁盘上的同 id 文件——否则下拉框会出现两条一模一样的模板，
 * 而选中「那一条」读回来的却可能是旧档案。
 */
export function mergeTemplateList(stored: TemplateSummary[]): TemplateSummary[] {
  const builtin = [notebookTemplate()].map(summaryOf);
  return [...builtin, ...stored.filter((s) => !isBuiltinTemplate(s.id))];
}

/** 覆盖 / 删除内置版式前先拦住，并给出出路（另存为新名称） */
export function builtinGuard(id: string, action: "save" | "delete"): void {
  if (!isBuiltinTemplate(id)) return;
  throw new Error(
    action === "save"
      ? "内置版式不能直接覆盖，请在「设计模板」里另存为新名称"
      : "内置版式不能删除",
  );
}
