/**
 * LabelDesk 数据模型
 *
 * 坐标与尺寸一律使用毫米（mm），这是标签世界里的通用单位，
 * 也是它比像素方案更可靠的原因：同一个模板在 203dpi / 300dpi 打印机上物理尺寸一致。
 */

export const LAYOUT_FORMAT_VERSION = 1;

/** 常用标签纸规格，方便快速新建。 */
export interface MediaPreset {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  /** 标签之间的间隙（毫米），连续纸填 0 */
  gapMm: number;
  /** 一行的标签列数（例如三联纸） */
  columns?: number;
  note?: string;
}

export const MEDIA_PRESETS: MediaPreset[] = [
  { id: "40x30", label: "40 × 30 mm", widthMm: 40, heightMm: 30, gapMm: 2, note: "最常用的货架/商品标" },
  { id: "50x30", label: "50 × 30 mm", widthMm: 50, heightMm: 30, gapMm: 2 },
  { id: "60x40", label: "60 × 40 mm", widthMm: 60, heightMm: 40, gapMm: 2, note: "条码 + 品名" },
  { id: "70x50", label: "70 × 50 mm", widthMm: 70, heightMm: 50, gapMm: 2 },
  { id: "80x60", label: "80 × 60 mm", widthMm: 80, heightMm: 60, gapMm: 2, note: "快递面单小号" },
  { id: "100x100", label: "100 × 100 mm", widthMm: 100, heightMm: 100, gapMm: 2 },
  { id: "100x150", label: "100 × 150 mm", widthMm: 100, heightMm: 150, gapMm: 2, note: "标准快递面单" },
  { id: "30x20", label: "30 × 20 mm", widthMm: 30, heightMm: 20, gapMm: 2, note: "线缆/资产小标" },
  { id: "25x15", label: "25 × 15 mm", widthMm: 25, heightMm: 15, gapMm: 2, note: "极小标识" },
  { id: "60x40x3", label: "60 × 40 mm × 3 联", widthMm: 60, heightMm: 40, gapMm: 2, columns: 3 },
];

/** 版式与打印参数，随模板一起保存，保证换台电脑也能打出一样的尺寸。 */
export interface LabelSettings {
  widthMm: number;
  heightMm: number;
  /** 标签间隙（黑标纸请用 gapMode: "bline"） */
  gapMm: number;
  gapOffsetMm: number;
  gapMode: "gap" | "bline" | "continuous";
  /** 合并成一行的标签列数（多联纸）。1 表示单列。 */
  columns: number;
  /** 边距（毫米），仅用于设计时的对齐参考线 */
  marginMm: number;
  /** 是否显示网格 */
  showGrid: boolean;
  gridStepMm: number;
}

/** 元素通用字段 */
export interface BaseElement {
  id: string;
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** 顺时针旋转角度（度） */
  rotation: number;
  locked: boolean;
  visible: boolean;
  /** 打印浓度微调：1 表示保留，0 表示跳过（配合条件打印使用） */
  opacity: number;
}

export type TextAlign = "left" | "center" | "right";
export type VerticalAlign = "top" | "middle" | "bottom";
export type FontFamily = "sans" | "serif" | "mono";

export interface TextProps {
  kind: "text";
  text: string;
  fontFamily: FontFamily;
  /** 字号，单位 pt。1pt = 1/72 英寸，打印时按 DPI 精确换算 */
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: TextAlign;
  verticalAlign: VerticalAlign;
  /** 行距倍数 */
  lineHeight: number;
  letterSpacingPt: number;
  /** 自动缩小字号以塞进元素框，避免文字被裁切 */
  autoShrink: boolean;
  /**
   * 自适应排布时的字号上下限（pt）。
   * 只有模板开了 `fit` 才用到；留空则按基准字号 ±50% 推。
   */
  fitMaxPt?: number;
  fitMinPt?: number;
  /** 超出框时是否裁切 */
  clip: boolean;
}

export type BarcodeFormat = "code128" | "code39" | "ean13" | "ean8" | "upca" | "itf14";

export interface BarcodeProps {
  kind: "barcode";
  value: string;
  format: BarcodeFormat;
  /** 条码与下方文字的间距（毫米） */
  textGapMm: number;
  showText: boolean;
  /** 文字字号（pt） */
  textSizePt: number;
  /** 是否显示校验位（EAN/UPC 常用） */
  showCheckDigit: boolean;
  /** 窄条宽度自动铺满元素框；关闭后用 moduleWidthMm 固定 */
  autoFit: boolean;
  moduleWidthMm: number;
  /** 条码高度占元素框的比例（0.1 - 1） */
  barHeightRatio: number;
}

export type QrEcc = "L" | "M" | "Q" | "H";

export interface QrProps {
  kind: "qrcode";
  value: string;
  ecc: QrEcc;
  /** 静区（模块数），标准为 4 */
  quietZone: number;
}

export interface ImageProps {
  kind: "image";
  /** data URL；为空时画占位框 */
  dataUrl: string;
  /** contain = 完整显示，cover = 铺满裁切，stretch = 拉伸 */
  fit: "contain" | "cover" | "stretch";
  /** 是否按亮度阈值转为纯黑白（热敏打印推荐开启） */
  dither: boolean;
  /** 二值化阈值 */
  threshold: number;
  grayscale: boolean;
}

export type ShapeKind = "rect" | "roundRect" | "line" | "ellipse";

export interface ShapeProps {
  kind: "shape";
  shape: ShapeKind;
  strokeWidthMm: number;
  cornerRadiusMm: number;
  /** 是否填充内部 */
  filled: boolean;
  /** 线型 */
  dash: "solid" | "dot" | "dash";
}

export type LabelElement =
  | (BaseElement & TextProps)
  | (BaseElement & BarcodeProps)
  | (BaseElement & QrProps)
  | (BaseElement & ImageProps)
  | (BaseElement & ShapeProps);

export type ElementType = LabelElement["kind"];

/** 每台打印机的建议参数，可保存进模板以便一键复用。 */
export interface PrinterProfile {
  name: string;
  /** driver = 走 Windows 驱动（通用）；raw = 直接下发指令（热敏机更稳） */
  channel: "driver" | "raw";
  language: "tspl" | "escpos" | "zpl";
  /** 目标打印头分辨率（dpi） */
  dpi: number;
  /** 打印浓度 0-15（TSPL DENSITY） */
  density: number;
  /** 走纸速度 1-15 ips（TSPL SPEED） */
  speed: number;
  copies: number;
  /** 二值化阈值 0-255 */
  threshold: number;
  /** 反转 TSPL 位极性（部分国产固件与手册相反） */
  invertBits: boolean;
  /** 驱动通路的纸张名（留空使用打印机默认纸张） */
  paperName?: string;
  /**
   * 横向内容偏移（毫米，正数向右）。
   *
   * 热敏标签机的 TSPL 坐标原点 (0,0) 是「打印头能打到的位置」，
   * 并不等于标签纸的左边缘；再加上标签在纸道里可以左右晃动几毫米，
   * 所以同一份位图在不同机器/装纸状态下会整体偏移。
   * 这里给一个按打印机保存的补偿量，试打一张就能调准。
   */
  offsetXMm: number;
  /** 纵向内容偏移（毫米，正数向下） */
  offsetYMm: number;
}

export const DEFAULT_PRINTER_PROFILE: PrinterProfile = {
  name: "",
  channel: "driver",
  language: "tspl",
  dpi: 203,
  density: 8,
  speed: 4,
  copies: 1,
  threshold: 160,
  invertBits: false,
  offsetXMm: 0,
  offsetYMm: 0,
};

/**
 * 模板字段定义（供「打标签」页按列位置解析用户粘贴的一行数据）。
 *
 * 使用场景：操作员从 Excel/WPS 复制**一行**（只有值、没有表头），
 * 因此只能靠列的位置对应。这里的数组顺序 = 粘贴内容的列顺序。
 */
export interface TemplateField {
  /** 列在粘贴内容中的位置（0 开始），等于数组下标；显式存下来便于将来支持乱序 */
  column: number;
  /** 该列的显示名，例如「笔记本型号」。用于向操作员展示解析结果 */
  label: string;
  /** 对应模板里的哪个变量名（不含花括号）。为空的列会被忽略 */
  variable: string;
  /** 示例值，方便管理员自测映射是否正确 */
  sample: string;
  /**
   * 忽略该列。
   *
   * 实际表格常带序号、复选框、备注等不需要印上标签的列。
   * 由于是按列位置解析，中间夹一列就会让后面全部错位，
   * 因此必须能显式声明「这一列跳过」——它占用列位置，但不填入任何变量。
   */
  skip?: boolean;
}

/**
 * 自适应流式排布。
 *
 * 与元素自带的 `autoShrink` 的区别是「联合」的：整张标签的所有行共用一个缩放系数，
 * 字号与行距一起变——内容少时把空隙摊开、字号放到各自上限（撑满），
 * 内容多时整体一起缩，缩到下限仍放不下才逐行截断加省略号。
 * 元素的坐标由这里推导，不再由设计器手调（因此这类模板的元素建议锁住）。
 */
export interface FlowFit {
  enabled: boolean;
  /** 行堆叠方向：y = 横排文字逐行往下堆；x = 竖排（文字沿短边、行沿长边排开） */
  axis: "x" | "y";
  /** 竖排时文字的阅读朝向（顺时针角度），仅 axis = "x" 用到 */
  rotation: 90 | 270;
  /** 四周留白（毫米） */
  paddingMm: number;
  /** 基准行距（毫米），随整体系数一起缩 */
  gapMm: number;
  /** 内容少时是否撑满 */
  fill: boolean;
  /** 整体缩小的下限倍数（0.55 = 缩到基准字号的 55%） */
  minScale: number;
  /** 撑满时的上限倍数 */
  maxScale: number;
}

export const DEFAULT_FLOW_FIT: FlowFit = {
  enabled: false,
  axis: "y",
  rotation: 270,
  paddingMm: 2,
  gapMm: 0.9,
  fill: true,
  minScale: 0.55,
  maxScale: 2.4,
};

export interface LabelLayout {
  version: number;
  id: string;
  name: string;
  /** 模板说明 */
  note: string;
  settings: LabelSettings;
  elements: LabelElement[];
  /** 自适应流式排布；开启后元素坐标由排布结果推导 */
  fit?: FlowFit;
  /** 打印参数（按打印机保存最近一次使用的配置） */
  printer?: PrinterProfile;
  /** 变量默认值，可在打印时覆盖 */
  variables: Record<string, string>;
  /**
   * 「打标签」页的字段映射：按顺序对应操作员粘贴的一行数据。
   * 未配置时该模板不能在快速打标签页使用（只提示，不阻塞设计）。
   */
  fields?: TemplateField[];
  createdAtMs: number;
  updatedAtMs: number;
}

/** 应用级配置（与模板无关的本地偏好） */
export interface AppConfig {
  /** 操作员上次使用的模板，启动时自动选中 */
  lastTemplateId: string;
  /** 上次使用的打印机；为空时自动挑默认标签机 */
  lastPrinterName: string;
}

export const DEFAULT_SETTINGS: LabelSettings = {
  widthMm: 40,
  heightMm: 30,
  gapMm: 2,
  gapOffsetMm: 0,
  gapMode: "gap",
  columns: 1,
  marginMm: 1,
  showGrid: true,
  gridStepMm: 5,
};

export function createLayout(name = "未命名标签", settings?: Partial<LabelSettings>): LabelLayout {
  const now = Date.now();
  return {
    version: LAYOUT_FORMAT_VERSION,
    id: name,
    name,
    note: "",
    settings: { ...DEFAULT_SETTINGS, ...settings },
    elements: [],
    printer: undefined,
    variables: {},
    fields: [],
    createdAtMs: now,
    updatedAtMs: now,
  };
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  lastTemplateId: "",
  lastPrinterName: "",
};

let idCounter = 0;
/** 生成稳定且可读的元素 id（避免依赖 crypto，方便测试）。 */
export function newElementId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}
