export type Dpmm = 6 | 8 | 12 | 24;
export type Unit = 'mm' | 'in' | 'cm';
export type Rotation = 0 | 90 | 180 | 270;
export type RenderEngine = 'local' | 'labelary';
export type PreviewViewMode = 'single' | 'list';
export type Orientation = 'N' | 'R' | 'I' | 'B';

export interface LabelConfig {
  dpmm: Dpmm;
  width: number;
  height: number;
  unit: Unit;
  rotation: Rotation;
  labelIndex: number;
  engine: RenderEngine;
  viewMode: PreviewViewMode;
}

export interface LabelPreset {
  id: string;
  name: string;
  dimensions: string;
  width: number;
  height: number;
  unit: Unit;
  dpmm: Dpmm;
}

export interface ZplWarning {
  severity: 'warning' | 'info' | 'error';
  message: string;
  command?: string;
  line?: number;
  category?: 'syntax' | 'margin' | 'overlap' | 'barcode';
}

export interface FieldBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ZplFieldKind = 'text' | 'barcode' | 'box' | 'graphic';

export interface FontSpec {
  name: string;
  orientation: Orientation;
  height: number;
  width: number;
}

export interface FieldBlockSpec {
  width: number;
  maxLines: number;
  lineSpacing: number;
  justification: 'L' | 'C' | 'R' | 'J';
  hangingIndent: number;
}

export interface GraphicBoxSpec {
  width: number;
  height: number;
  thickness: number;
  color: 'B' | 'W';
  rounding: number;
}

export interface GraphicCircleSpec {
  diameter: number;
  thickness: number;
  color: 'B' | 'W';
}

export interface GraphicEllipseSpec {
  width: number;
  height: number;
  thickness: number;
  color: 'B' | 'W';
}

export interface GraphicDiagonalSpec {
  width: number;
  height: number;
  thickness: number;
  color: 'B' | 'W';
  orientation: 'R' | 'L';
}

export interface GraphicFieldSpec {
  compression: 'A' | 'B' | 'C';
  binaryByteCount: number;
  totalBytes: number;
  bytesPerRow: number;
  data: string;
}

export type BarcodeType =
  | 'code128'
  | 'code39'
  | 'qrcode'
  | 'datamatrix'
  | 'ean13'
  | 'ean8'
  | 'upca'
  | 'interleaved2of5'
  | 'pdf417'
  | 'aztec';

export interface BarcodeSpec {
  type: BarcodeType;
  orientation: Orientation;
  height: number;
  moduleWidth: number;
  ratio: number;
  printInterpretation: boolean;
  interpretationAbove: boolean;
  magnification?: number;
  errorCorrection?: string;
  columns?: number;
  rows?: number;
  mode?: string;
}

export interface ZplField {
  id: number;
  x: number;
  y: number;
  isTypeset: boolean;
  reverse: boolean;
  font: FontSpec;
  fieldBlock?: FieldBlockSpec;
  graphicBox?: GraphicBoxSpec;
  graphicCircle?: GraphicCircleSpec;
  graphicEllipse?: GraphicEllipseSpec;
  graphicDiagonal?: GraphicDiagonalSpec;
  graphicField?: GraphicFieldSpec;
  barcode?: BarcodeSpec;
  data?: string;
  hexIndicator?: string;
  sourceLine: number;
  endLine: number;
  startOffset: number;
  endOffset: number;
  kind: ZplFieldKind;
  bbox: FieldBoundingBox;
}

export interface ParsedLabel {
  labelHomeX: number;
  labelHomeY: number;
  printWidth?: number;
  labelLength?: number;
  printOrientation: 'N' | 'I';
  labelReverse: boolean;
  printQuantity: number;
  fields: ZplField[];
  warnings: ZplWarning[];
}

export interface WmsVariable {
  token: string; // e.g. "{{LOTE}}", "@SKU@", "~lpn,30~"
  key: string; // e.g. "LOTE", "SKU", "lpn"
  syntax: 'double-brace' | 'single-brace' | 'tilde' | 'at' | 'percent' | 'dollar' | 'angle';
  occurrences: number;
  maxLength?: number;
}

export interface ZplTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  width: number;
  height: number;
  unit: Unit;
  dpmm: Dpmm;
  zpl: string;
  source?: 'builtin' | 'cloud' | 'override';
  archived?: boolean;
}

export interface SavedDraft {
  id: string;
  name: string;
  updatedAt: number;
  zpl: string;
  width: number;
  height: number;
  unit: Unit;
  dpmm: Dpmm;
  variableValues?: Record<string, string>;
  velocityJson?: string;
  velocityEnabled?: boolean;
}

export function toInches(value: number, unit: Unit): number {
  if (unit === 'in') return value;
  if (unit === 'cm') return value / 2.54;
  return value / 25.4;
}

export function fromInches(inches: number, unit: Unit): number {
  if (unit === 'in') return Number(inches.toFixed(2));
  if (unit === 'cm') return Number((inches * 2.54).toFixed(2));
  return Number((inches * 25.4).toFixed(1));
}

export function toMm(value: number, unit: Unit): number {
  if (unit === 'mm') return value;
  if (unit === 'cm') return value * 10;
  return value * 25.4;
}

export function toDots(value: number, unit: Unit, dpmm: Dpmm): number {
  const mm = toMm(value, unit);
  return Math.max(16, Math.round(mm * dpmm));
}

export function dpmmToDpi(dpmm: Dpmm): number {
  const map: Record<Dpmm, number> = {
    6: 152,
    8: 203,
    12: 300,
    24: 600,
  };
  return map[dpmm];
}
