import type {
  BarcodeSpec,
  FieldBoundingBox,
  FontSpec,
  Orientation,
  ParsedLabel,
  ZplField,
  ZplFieldKind,
  ZplWarning,
} from './types';

interface RawCommand {
  prefix: '^' | '~';
  code: string;
  params: string;
  startOffset: number;
  endOffset: number;
  line: number;
}

const VALID_ORIENTATIONS = new Set<Orientation>(['N', 'R', 'I', 'B']);

function parseOrientation(val: string | undefined, fallback: Orientation): Orientation {
  const upper = (val ?? '').trim().toUpperCase() as Orientation;
  return VALID_ORIENTATIONS.has(upper) ? upper : fallback;
}

function splitOrientationParams(
  rawParams: string,
  fallback: Orientation
): { orient: Orientation; parts: string[] } {
  let rest = rawParams.trim();
  let orient = fallback;
  if (rest.length > 0 && VALID_ORIENTATIONS.has(rest.charAt(0).toUpperCase() as Orientation)) {
    orient = rest.charAt(0).toUpperCase() as Orientation;
    rest = rest.slice(1);
  }
  if (rest.startsWith(',')) {
    rest = rest.slice(1);
  }
  return { orient, parts: rest.split(',') };
}

function parseIntSafe(val: string | undefined, fallback: number): number {
  if (val === undefined || val.trim() === '') return fallback;
  const n = parseInt(val.trim(), 10);
  return Number.isFinite(n) ? n : fallback;
}

function parseFloatSafe(val: string | undefined, fallback: number): number {
  if (val === undefined || val.trim() === '') return fallback;
  const n = parseFloat(val.trim());
  return Number.isFinite(n) ? n : fallback;
}

function decodeHexFieldData(raw: string, indicator: string): string {
  if (!indicator || !raw.includes(indicator)) return raw;
  const escaped = indicator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hexSequenceRegex = new RegExp(`((?:${escaped}[0-9A-Fa-f]{2})+)`, 'g');

  return raw.replace(hexSequenceRegex, (match) => {
    const bytes: number[] = [];
    for (let i = 0; i < match.length; i += 3) {
      const byteVal = parseInt(match.slice(i + 1, i + 3), 16);
      if (Number.isFinite(byteVal)) {
        bytes.push(byteVal);
      }
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    } catch {
      return new TextDecoder('iso-8859-1').decode(new Uint8Array(bytes));
    }
  });
}

function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(1, hi + 1);
}

function tokenizeZpl(source: string, lineMap?: number[]): RawCommand[] {
  const commands: RawCommand[] = [];
  const lineStarts = buildLineStarts(source);
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (ch !== '^' && ch !== '~') {
      i++;
      continue;
    }

    const startOffset = i;
    const rawLine = offsetToLine(lineStarts, startOffset);
    const line =
      lineMap && rawLine >= 1 && rawLine <= lineMap.length ? lineMap[rawLine - 1] : rawLine;
    const prefix = ch as '^' | '~';
    i++;
    if (i >= len) break;

    let code = '';
    if (prefix === '^' && source[i].toUpperCase() === 'A') {
      if (i + 1 < len && source[i + 1] === '@') {
        code = 'A@';
        i += 2;
      } else {
        code = 'A';
        i += 1;
      }
    } else if (i + 1 < len && /[A-Za-z0-9@]/.test(source[i]) && /[A-Za-z0-9@]/.test(source[i + 1])) {
      code = source.slice(i, i + 2).toUpperCase();
      i += 2;
    } else {
      code = source[i].toUpperCase();
      i += 1;
    }

    // For ^FD / ^FV, data continues until ^FS (or ^XZ / ^XA)
    if (prefix === '^' && (code === 'FD' || code === 'FV')) {
      const start = i;
      while (i < len) {
        if (source[i] === '^') {
          const nextTwo = source.slice(i + 1, i + 3).toUpperCase();
          if (nextTwo === 'FS' || nextTwo === 'XZ' || nextTwo === 'XA') {
            break;
          }
        }
        i++;
      }
      const params = source.slice(start, i);
      commands.push({ prefix, code, params, startOffset, endOffset: i, line });
      continue;
    }

    const start = i;
    while (i < len && source[i] !== '^' && source[i] !== '~') {
      i++;
    }
    const params = source.slice(start, i);
    commands.push({ prefix, code, params, startOffset, endOffset: i, line });
  }

  return commands;
}

function defaultBitmapFontSize(fontName: string): { height: number; width: number } {
  switch (fontName.toUpperCase()) {
    case 'A':
      return { height: 9, width: 5 };
    case 'B':
      return { height: 11, width: 7 };
    case 'C':
    case 'D':
      return { height: 18, width: 10 };
    case 'E':
      return { height: 28, width: 15 };
    case 'F':
      return { height: 26, width: 13 };
    case 'G':
      return { height: 60, width: 40 };
    case 'H':
      return { height: 21, width: 13 };
    case 'P':
      return { height: 20, width: 18 };
    case 'Q':
      return { height: 28, width: 24 };
    case 'R':
      return { height: 35, width: 31 };
    case 'S':
      return { height: 40, width: 35 };
    case 'T':
      return { height: 48, width: 42 };
    case 'U':
      return { height: 59, width: 53 };
    case 'V':
      return { height: 80, width: 71 };
    case '0':
    default:
      return { height: 28, width: 24 };
  }
}

function rotateBBox(
  originX: number,
  originY: number,
  w: number,
  h: number,
  orient: Orientation,
  isTypeset: boolean
): FieldBoundingBox {
  if (isTypeset) {
    if (orient === 'R') return { x: originX, y: originY, width: h, height: w };
    if (orient === 'I') return { x: originX - w, y: originY, width: w, height: h };
    if (orient === 'B') return { x: originX - h, y: originY - w, width: h, height: w };
    return { x: originX, y: originY - h, width: w, height: h };
  }

  if (orient === 'R') return { x: originX, y: originY, width: h, height: w };
  if (orient === 'I') return { x: originX - w, y: originY - h, width: w, height: h };
  if (orient === 'B') return { x: originX, y: originY, width: h, height: w };
  return { x: originX, y: originY, width: w, height: h };
}

function estimateBarcodeSize(spec: BarcodeSpec, rawData: string): { w: number; h: number } {
  const cleaned = rawData.replace(/^>[:;98765]/, '').replace(/>[56789:;]/g, '');
  const len = Math.max(1, cleaned.length);
  const mw = Math.max(1, spec.moduleWidth);
  const textExtra = spec.printInterpretation ? Math.round(14 + mw * 4) : 0;

  switch (spec.type) {
    case 'qrcode': {
      const stripped = cleaned.replace(/^[HQML][AM],?/i, '');
      const chars = stripped.length;
      const modules = chars <= 14 ? 21 : chars <= 26 ? 25 : chars <= 42 ? 29 : chars <= 62 ? 33 : 37;
      const mag = Math.max(1, spec.magnification ?? mw);
      return { w: modules * mag, h: modules * mag };
    }
    case 'datamatrix': {
      const modules = len <= 12 ? 14 : len <= 24 ? 18 : len <= 40 ? 22 : 26;
      const cell = Math.max(1, spec.magnification ?? mw);
      return { w: modules * cell, h: modules * cell };
    }
    case 'aztec': {
      const modules = len <= 20 ? 19 : 23;
      const mag = Math.max(1, spec.magnification ?? mw);
      return { w: modules * mag, h: modules * mag };
    }
    case 'pdf417': {
      const cols = spec.columns && spec.columns > 0 ? spec.columns : Math.max(3, Math.ceil(len / 8));
      const rows = spec.rows && spec.rows > 0 ? spec.rows : Math.max(4, Math.ceil(len / cols));
      return { w: (cols * 17 + 69) * mw, h: rows * Math.max(3, spec.height) };
    }
    case 'ean13':
      return { w: 95 * mw, h: spec.height + textExtra };
    case 'ean8':
      return { w: 67 * mw, h: spec.height + textExtra };
    case 'upca':
      return { w: 95 * mw, h: spec.height + textExtra };
    case 'code39':
      return { w: Math.round(((len + 2) * (6 + 3 * spec.ratio) + len) * mw), h: spec.height + textExtra };
    case 'interleaved2of5':
      return { w: Math.round((len * (3 + 2 * spec.ratio) + 9) * mw), h: spec.height + textExtra };
    case 'code128':
    default: {
      // Numeric pairs in Code 128C pack 2 digits per 11 modules
      const isAllDigits = /^\d+$/.test(cleaned);
      const codewords = isAllDigits ? Math.ceil(len / 2) : len;
      const modules = codewords * 11 + 35;
      return { w: modules * mw, h: spec.height + textExtra };
    }
  }
}

function finalizeFieldMetadata(
  field: ZplField,
  homeX: number,
  homeY: number
): ZplField {
  const absX = homeX + field.x;
  const absY = homeY + field.y;

  if (field.graphicBox) {
    field.kind = 'box';
    field.bbox = {
      x: absX,
      y: field.isTypeset ? absY - field.graphicBox.height : absY,
      width: field.graphicBox.width,
      height: field.graphicBox.height,
    };
    return field;
  }

  if (field.graphicCircle) {
    field.kind = 'graphic';
    field.bbox = {
      x: absX,
      y: field.isTypeset ? absY - field.graphicCircle.diameter : absY,
      width: field.graphicCircle.diameter,
      height: field.graphicCircle.diameter,
    };
    return field;
  }

  if (field.graphicEllipse) {
    field.kind = 'graphic';
    field.bbox = {
      x: absX,
      y: field.isTypeset ? absY - field.graphicEllipse.height : absY,
      width: field.graphicEllipse.width,
      height: field.graphicEllipse.height,
    };
    return field;
  }

  if (field.graphicDiagonal) {
    field.kind = 'graphic';
    field.bbox = {
      x: absX,
      y: field.isTypeset ? absY - field.graphicDiagonal.height : absY,
      width: field.graphicDiagonal.width,
      height: field.graphicDiagonal.height,
    };
    return field;
  }

  if (field.graphicField) {
    field.kind = 'graphic';
    const w = field.graphicField.bytesPerRow * 8;
    const h = Math.max(1, Math.ceil(field.graphicField.totalBytes / Math.max(1, field.graphicField.bytesPerRow)));
    field.bbox = { x: absX, y: field.isTypeset ? absY - h : absY, width: w, height: h };
    return field;
  }

  if (field.barcode) {
    field.kind = 'barcode';
    const { w, h } = estimateBarcodeSize(field.barcode, field.data ?? '');
    const qrTopOffset = field.barcode.type === 'qrcode' && !field.isTypeset ? 10 : 0;
    field.bbox = rotateBBox(
      absX,
      absY + qrTopOffset,
      w,
      h,
      field.barcode.orientation,
      field.isTypeset
    );
    return field;
  }

  field.kind = 'text';
  const rawText = field.data ?? '';
  if (!rawText) {
    field.bbox = { x: absX, y: absY, width: 0, height: 0 };
    return field;
  }

  const isZero = field.font.name === '0';
  const charAdvance = field.font.width * (isZero ? 0.48 : 0.85);
  const capH = Math.round(field.font.height * 0.85);

  if (field.fieldBlock && field.fieldBlock.width > 0) {
    const paragraphs = rawText.split(/\\&|\n/);
    let totalLines = 0;
    for (const para of paragraphs) {
      const estW = Math.max(1, para.length) * charAdvance;
      totalLines += Math.max(1, Math.ceil(estW / Math.max(1, field.fieldBlock.width)));
    }
    const usedLines = Math.min(field.fieldBlock.maxLines, Math.max(1, totalLines));
    const blockH =
      usedLines * field.font.height + Math.max(0, usedLines - 1) * field.fieldBlock.lineSpacing;
    field.bbox = rotateBBox(
      absX,
      absY,
      field.fieldBlock.width,
      Math.max(capH, blockH),
      field.font.orientation,
      field.isTypeset
    );
  } else {
    const lines = rawText.split(/\\&|\n/);
    const maxChars = Math.max(...lines.map((l) => l.length), 1);
    const estW = Math.round(maxChars * charAdvance);
    const estH =
      lines.length === 1
        ? capH
        : Math.round(lines.length * field.font.height * 1.15);
    field.bbox = rotateBBox(absX, absY, estW, estH, field.font.orientation, field.isTypeset);
  }

  return field;
}

function parseSingleLabel(commands: RawCommand[], hadOpenXa: boolean, hadCloseXz: boolean): ParsedLabel {
  const warnings: ZplWarning[] = [];
  if (!hadOpenXa) {
    warnings.push({
      severity: 'warning',
      category: 'syntax',
      line: commands[0]?.line ?? 1,
      message: 'Comando ^XA (início da etiqueta) não encontrado. Aplicando renderização tolerante.',
      command: '^XA',
    });
  }
  if (!hadCloseXz) {
    warnings.push({
      severity: 'warning',
      category: 'syntax',
      line: commands[commands.length - 1]?.line ?? 1,
      message: 'Comando ^XZ (fim da etiqueta) ausente no fechamento do bloco.',
      command: '^XZ',
    });
  }

  let labelHomeX = 0;
  let labelHomeY = 0;
  let printWidth: number | undefined;
  let labelLength: number | undefined;
  let printOrientation: 'N' | 'I' = 'N';
  let labelReverse = false;
  let printQuantity = 1;

  let defaultOrientation: Orientation = 'N';
  let defaultFont: FontSpec = {
    name: '0',
    orientation: 'N',
    height: 28,
    width: 24,
  };
  let barcodeModuleWidth = 2;
  let barcodeRatio = 3.0;
  let barcodeDefaultHeight = 50;

  const fields: ZplField[] = [];
  let currentField: ZplField | null = null;
  let nextFieldId = 1;

  const createField = (cmd: RawCommand, x = 0, y = 0, isTypeset = false): ZplField => ({
    id: nextFieldId++,
    x,
    y,
    isTypeset,
    reverse: false,
    font: { ...defaultFont, orientation: defaultOrientation },
    sourceLine: cmd.line,
    endLine: cmd.line,
    startOffset: cmd.startOffset,
    endOffset: cmd.endOffset,
    kind: 'text',
    bbox: { x: 0, y: 0, width: 0, height: 0 },
  });

  const ensureField = (cmd: RawCommand): ZplField => {
    if (!currentField) {
      currentField = createField(cmd);
    } else {
      currentField.endLine = cmd.line;
      currentField.endOffset = cmd.endOffset;
    }
    return currentField;
  };

  for (const cmd of commands) {
    if (cmd.prefix === '~') continue;

    const code = cmd.code;
    const rawParams = cmd.params.replace(/\r?\n/g, '').trim();

    switch (code) {
      case 'XA':
      case 'XZ':
      case 'FX':
      case 'CI':
      case 'PR':
      case 'MD':
      case 'MM':
      case 'MN':
      case 'MT':
      case 'PM':
      case 'LS':
      case 'LT':
      case 'MU':
      case 'JM':
      case 'MC':
      case 'TA':
        break;

      case 'LH': {
        const parts = rawParams.split(',');
        labelHomeX = parseIntSafe(parts[0], 0);
        labelHomeY = parseIntSafe(parts[1], 0);
        break;
      }

      case 'PW': {
        const pw = parseIntSafe(rawParams, 0);
        if (pw > 0) printWidth = pw;
        break;
      }

      case 'LL': {
        const ll = parseIntSafe(rawParams, 0);
        if (ll > 0) labelLength = ll;
        break;
      }

      case 'PO': {
        const o = rawParams.toUpperCase().charAt(0);
        printOrientation = o === 'I' ? 'I' : 'N';
        break;
      }

      case 'LR': {
        labelReverse = rawParams.toUpperCase().startsWith('Y');
        break;
      }

      case 'PQ': {
        const parts = rawParams.split(',');
        printQuantity = Math.max(1, parseIntSafe(parts[0], 1));
        break;
      }

      case 'FW': {
        const parts = rawParams.split(',');
        defaultOrientation = parseOrientation(parts[0], 'N');
        defaultFont = { ...defaultFont, orientation: defaultOrientation };
        if (currentField) {
          currentField.font = { ...currentField.font, orientation: defaultOrientation };
        }
        break;
      }

      case 'CF': {
        const parts = rawParams.split(',');
        const rawFont = (parts[0] ?? '').trim().toUpperCase();
        const fontName = rawFont ? rawFont.charAt(0) : defaultFont.name || '0';
        const baseSize = defaultBitmapFontSize(fontName);
        const h = parseIntSafe(parts[1], fontName === '0' ? defaultFont.height : baseSize.height);
        const w = parseIntSafe(
          parts[2],
          fontName === '0' ? h : Math.max(1, Math.round((h / baseSize.height) * baseSize.width))
        );
        defaultFont = {
          name: fontName,
          orientation: defaultOrientation,
          height: h > 0 ? h : baseSize.height,
          width: w > 0 ? w : h > 0 ? h : baseSize.width,
        };
        if (currentField) {
          currentField.font = { ...defaultFont };
        }
        break;
      }

      case 'BY': {
        const parts = rawParams.split(',');
        const w = parseIntSafe(parts[0], barcodeModuleWidth);
        if (w >= 1 && w <= 10) barcodeModuleWidth = w;
        const r = parseFloatSafe(parts[1], barcodeRatio);
        if (r >= 2.0 && r <= 3.0) barcodeRatio = r;
        const h = parseIntSafe(parts[2], barcodeDefaultHeight);
        if (h > 0) barcodeDefaultHeight = h;
        break;
      }

      case 'FO':
      case 'FT': {
        if (
          currentField &&
          (currentField.data !== undefined ||
            currentField.graphicBox ||
            currentField.graphicCircle ||
            currentField.graphicEllipse ||
            currentField.graphicDiagonal ||
            currentField.graphicField)
        ) {
          warnings.push({
            severity: 'info',
            category: 'syntax',
            line: cmd.line,
            message: `Linha ${cmd.line}: campo anterior sem ^FS antes de ^${code}${rawParams}.`,
            command: '^FS',
          });
          fields.push(finalizeFieldMetadata(currentField, labelHomeX, labelHomeY));
        }
        const parts = rawParams.split(',');
        currentField = createField(
          cmd,
          parseIntSafe(parts[0], 0),
          parseIntSafe(parts[1], 0),
          code === 'FT'
        );
        break;
      }

      case 'FR': {
        const field = ensureField(cmd);
        field.reverse = true;
        break;
      }

      case 'FH': {
        const field = ensureField(cmd);
        field.hexIndicator = rawParams.length > 0 ? rawParams.charAt(0) : '_';
        break;
      }

      case 'A': {
        const field = ensureField(cmd);
        const fontName = rawParams.charAt(0).toUpperCase() || defaultFont.name;
        let rest = rawParams.slice(1);
        let orient = defaultOrientation;
        if (rest.length > 0 && VALID_ORIENTATIONS.has(rest.charAt(0).toUpperCase() as Orientation)) {
          orient = rest.charAt(0).toUpperCase() as Orientation;
          rest = rest.slice(1);
        }
        if (rest.startsWith(',')) {
          rest = rest.slice(1);
        }
        const parts = rest.split(',');
        const base = defaultBitmapFontSize(fontName);
        const rawH = parts[0]?.trim() ?? '';
        const rawW = parts[1]?.trim() ?? '';
        const parsedH = rawH !== '' ? parseInt(rawH, 10) : NaN;
        const parsedW = rawW !== '' ? parseInt(rawW, 10) : NaN;

        let h: number;
        let w: number;
        if (Number.isFinite(parsedH) && parsedH > 0) {
          h = parsedH;
          w =
            Number.isFinite(parsedW) && parsedW > 0
              ? parsedW
              : fontName === '0'
                ? h
                : Math.max(1, Math.round((h / base.height) * base.width));
        } else if (Number.isFinite(parsedW) && parsedW > 0) {
          w = parsedW;
          h = fontName === '0' ? w : Math.max(1, Math.round((w / base.width) * base.height));
        } else {
          h = fontName === '0' ? defaultFont.height : base.height;
          w = fontName === '0' ? defaultFont.width : base.width;
        }

        field.font = {
          name: fontName,
          orientation: orient,
          height: h,
          width: w,
        };
        break;
      }

      case 'A@': {
        const field = ensureField(cmd);
        let rest = rawParams;
        let orient = defaultOrientation;
        if (rest.length > 0 && VALID_ORIENTATIONS.has(rest.charAt(0).toUpperCase() as Orientation)) {
          orient = rest.charAt(0).toUpperCase() as Orientation;
          rest = rest.slice(1);
        }
        if (rest.startsWith(',')) rest = rest.slice(1);
        const parts = rest.split(',');
        const h = parseIntSafe(parts[0], defaultFont.height);
        const w = parseIntSafe(parts[1], h);
        field.font = {
          name: '0',
          orientation: orient,
          height: h > 0 ? h : 28,
          width: w > 0 ? w : h > 0 ? h : 24,
        };
        break;
      }

      case 'FB': {
        const field = ensureField(cmd);
        const parts = rawParams.split(',');
        const justRaw = (parts[3] || 'L').trim().toUpperCase();
        const justification =
          justRaw === 'C' || justRaw === 'R' || justRaw === 'J' ? justRaw : 'L';
        field.fieldBlock = {
          width: Math.max(0, parseIntSafe(parts[0], 0)),
          maxLines: Math.max(1, parseIntSafe(parts[1], 1)),
          lineSpacing: parseIntSafe(parts[2], 0),
          justification,
          hangingIndent: Math.max(0, parseIntSafe(parts[4], 0)),
        };
        break;
      }

      case 'GB': {
        const field = ensureField(cmd);
        const parts = rawParams.split(',');
        const thickness = Math.max(1, parseIntSafe(parts[2], 1));
        const width = Math.max(thickness, parseIntSafe(parts[0], thickness));
        const height = Math.max(thickness, parseIntSafe(parts[1], thickness));
        const color = (parts[3] || 'B').trim().toUpperCase() === 'W' ? 'W' : 'B';
        const rounding = Math.min(8, Math.max(0, parseIntSafe(parts[4], 0)));
        field.graphicBox = { width, height, thickness, color, rounding };
        break;
      }

      case 'GC': {
        const field = ensureField(cmd);
        const parts = rawParams.split(',');
        const diameter = Math.max(3, parseIntSafe(parts[0], 20));
        const thickness = Math.max(1, parseIntSafe(parts[1], 1));
        const color = (parts[2] || 'B').trim().toUpperCase() === 'W' ? 'W' : 'B';
        field.graphicCircle = { diameter, thickness, color };
        break;
      }

      case 'GE': {
        const field = ensureField(cmd);
        const parts = rawParams.split(',');
        const width = Math.max(3, parseIntSafe(parts[0], 30));
        const height = Math.max(3, parseIntSafe(parts[1], 20));
        const thickness = Math.max(1, parseIntSafe(parts[2], 1));
        const color = (parts[3] || 'B').trim().toUpperCase() === 'W' ? 'W' : 'B';
        field.graphicEllipse = { width, height, thickness, color };
        break;
      }

      case 'GD': {
        const field = ensureField(cmd);
        const parts = rawParams.split(',');
        const width = Math.max(3, parseIntSafe(parts[0], 30));
        const height = Math.max(3, parseIntSafe(parts[1], 30));
        const thickness = Math.max(1, parseIntSafe(parts[2], 1));
        const color = (parts[3] || 'B').trim().toUpperCase() === 'W' ? 'W' : 'B';
        const orientation = (parts[4] || 'R').trim().toUpperCase() === 'L' ? 'L' : 'R';
        field.graphicDiagonal = { width, height, thickness, color, orientation };
        break;
      }

      case 'GF': {
        const field = ensureField(cmd);
        const rawGf = cmd.params.replace(/\r?\n/g, '');
        const firstComma = rawGf.indexOf(',');
        const secondComma = rawGf.indexOf(',', firstComma + 1);
        const thirdComma = rawGf.indexOf(',', secondComma + 1);
        const fourthComma = rawGf.indexOf(',', thirdComma + 1);
        if (firstComma !== -1 && secondComma !== -1 && thirdComma !== -1 && fourthComma !== -1) {
          const compRaw = rawGf.slice(0, firstComma).trim().toUpperCase();
          const compression = compRaw === 'B' ? 'B' : compRaw === 'C' ? 'C' : 'A';
          const binaryByteCount = parseIntSafe(rawGf.slice(firstComma + 1, secondComma), 0);
          const totalBytes = parseIntSafe(rawGf.slice(secondComma + 1, thirdComma), binaryByteCount);
          const bytesPerRow = parseIntSafe(rawGf.slice(thirdComma + 1, fourthComma), 1);
          const data = rawGf.slice(fourthComma + 1).trim();
          field.graphicField = {
            compression,
            binaryByteCount,
            totalBytes,
            bytesPerRow: Math.max(1, bytesPerRow),
            data,
          };
        }
        break;
      }

      case 'BC': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        const spec: BarcodeSpec = {
          type: 'code128',
          orientation: orient,
          height: parseIntSafe(parts[0], barcodeDefaultHeight),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: (parts[1] ?? 'Y').trim().toUpperCase() !== 'N',
          interpretationAbove: (parts[2] ?? 'N').trim().toUpperCase() === 'Y',
          mode: (parts[4] ?? 'N').trim().toUpperCase(),
        };
        field.barcode = spec;
        break;
      }

      case 'B3': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        field.barcode = {
          type: 'code39',
          orientation: orient,
          height: parseIntSafe(parts[1], barcodeDefaultHeight),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: (parts[2] ?? 'Y').trim().toUpperCase() !== 'N',
          interpretationAbove: (parts[3] ?? 'N').trim().toUpperCase() === 'Y',
        };
        break;
      }

      case 'BQ': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, 'N');
        const mag = Math.min(10, Math.max(1, parseIntSafe(parts[1], 3)));
        field.barcode = {
          type: 'qrcode',
          orientation: orient,
          height: mag * 21,
          moduleWidth: mag,
          ratio: 1,
          printInterpretation: false,
          interpretationAbove: false,
          magnification: mag,
          errorCorrection: (parts[2] ?? 'Q').trim().toUpperCase(),
        };
        break;
      }

      case 'BX': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        const cellH = Math.min(20, Math.max(1, parseIntSafe(parts[0], 4)));
        field.barcode = {
          type: 'datamatrix',
          orientation: orient,
          height: cellH * 14,
          moduleWidth: cellH,
          ratio: 1,
          printInterpretation: false,
          interpretationAbove: false,
          magnification: cellH,
          columns: parseIntSafe(parts[2], 0),
          rows: parseIntSafe(parts[3], 0),
        };
        break;
      }

      case 'BE': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        field.barcode = {
          type: 'ean13',
          orientation: orient,
          height: parseIntSafe(parts[0], barcodeDefaultHeight),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: (parts[1] ?? 'Y').trim().toUpperCase() !== 'N',
          interpretationAbove: (parts[2] ?? 'N').trim().toUpperCase() === 'Y',
        };
        break;
      }

      case 'B8': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        field.barcode = {
          type: 'ean8',
          orientation: orient,
          height: parseIntSafe(parts[0], barcodeDefaultHeight),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: (parts[1] ?? 'Y').trim().toUpperCase() !== 'N',
          interpretationAbove: (parts[2] ?? 'N').trim().toUpperCase() === 'Y',
        };
        break;
      }

      case 'BU': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        field.barcode = {
          type: 'upca',
          orientation: orient,
          height: parseIntSafe(parts[0], barcodeDefaultHeight),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: (parts[1] ?? 'Y').trim().toUpperCase() !== 'N',
          interpretationAbove: (parts[2] ?? 'N').trim().toUpperCase() === 'Y',
        };
        break;
      }

      case 'B2': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        field.barcode = {
          type: 'interleaved2of5',
          orientation: orient,
          height: parseIntSafe(parts[0], barcodeDefaultHeight),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: (parts[1] ?? 'Y').trim().toUpperCase() !== 'N',
          interpretationAbove: (parts[2] ?? 'N').trim().toUpperCase() === 'Y',
        };
        break;
      }

      case 'B7': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        field.barcode = {
          type: 'pdf417',
          orientation: orient,
          height: parseIntSafe(parts[0], 6),
          moduleWidth: barcodeModuleWidth,
          ratio: barcodeRatio,
          printInterpretation: false,
          interpretationAbove: false,
          columns: parseIntSafe(parts[2], 0),
          rows: parseIntSafe(parts[3], 0),
        };
        break;
      }

      case 'BO': {
        const field = ensureField(cmd);
        const { orient, parts } = splitOrientationParams(rawParams, defaultOrientation);
        const mag = Math.min(10, Math.max(1, parseIntSafe(parts[0], 3)));
        field.barcode = {
          type: 'aztec',
          orientation: orient,
          height: mag * 20,
          moduleWidth: mag,
          ratio: 1,
          printInterpretation: false,
          interpretationAbove: false,
          magnification: mag,
        };
        break;
      }

      case 'FD':
      case 'FV': {
        const field = ensureField(cmd);
        let text = cmd.params.replace(/\r?\n$/, '');
        if (field.hexIndicator) {
          text = decodeHexFieldData(text, field.hexIndicator);
        }
        field.data = text;
        break;
      }

      case 'FS': {
        if (currentField) {
          currentField.endLine = cmd.line;
          currentField.endOffset = cmd.endOffset;
          fields.push(finalizeFieldMetadata(currentField, labelHomeX, labelHomeY));
          currentField = null;
        }
        break;
      }

      default:
        break;
    }
  }

  if (currentField) {
    fields.push(finalizeFieldMetadata(currentField, labelHomeX, labelHomeY));
  }

  return {
    labelHomeX,
    labelHomeY,
    printWidth,
    labelLength,
    printOrientation,
    labelReverse,
    printQuantity,
    fields,
    warnings,
  };
}

function normalizeFormatKey(raw: string): string {
  const cleaned = raw.trim().toUpperCase().split(',')[0].trim();
  return cleaned.endsWith('.ZPL') ? cleaned : `${cleaned}.ZPL`;
}

export function parseZplStream(zpl: string, lineMap?: number[]): ParsedLabel[] {
  const trimmed = zpl.trim();
  if (!trimmed) {
    return [];
  }

  const allCommands = tokenizeZpl(zpl, lineMap);
  if (allCommands.length === 0) {
    return [];
  }

  const hasAnyXa = allCommands.some((c) => c.prefix === '^' && c.code === 'XA');
  if (!hasAnyXa) {
    const hasXz = allCommands.some((c) => c.prefix === '^' && c.code === 'XZ');
    return [parseSingleLabel(allCommands, false, hasXz)];
  }

  const rawBlocks: { commands: RawCommand[]; hasXz: boolean }[] = [];
  let bucket: RawCommand[] = [];
  let inLabel = false;

  for (const cmd of allCommands) {
    if (cmd.prefix === '^' && cmd.code === 'XA') {
      if (inLabel && bucket.length > 0) {
        rawBlocks.push({ commands: bucket, hasXz: false });
      }
      bucket = [];
      inLabel = true;
      continue;
    }

    if (cmd.prefix === '^' && cmd.code === 'XZ') {
      if (inLabel) {
        rawBlocks.push({ commands: bucket, hasXz: true });
        bucket = [];
        inLabel = false;
      }
      continue;
    }

    if (inLabel) {
      bucket.push(cmd);
    }
  }

  if (inLabel && bucket.length > 0) {
    rawBlocks.push({ commands: bucket, hasXz: false });
  }

  // Resolve Zebra stored formats (^DF / ^XF / ^ID) and propagate setup-only defaults
  const storedFormats = new Map<string, ParsedLabel>();
  const printableLabels: ParsedLabel[] = [];
  let fallbackSetupLabel: ParsedLabel | null = null;
  let inheritedWidth: number | undefined;
  let inheritedLength: number | undefined;

  for (const block of rawBlocks) {
    const dfCmd = block.commands.find((c) => c.prefix === '^' && c.code === 'DF');
    const xfCmd = block.commands.find((c) => c.prefix === '^' && c.code === 'XF');
    const idCmd = block.commands.find((c) => c.prefix === '^' && c.code === 'ID');

    const parsed = parseSingleLabel(block.commands, true, block.hasXz);
    if (parsed.printWidth !== undefined) inheritedWidth = parsed.printWidth;
    if (parsed.labelLength !== undefined) inheritedLength = parsed.labelLength;

    if (dfCmd) {
      const key = normalizeFormatKey(dfCmd.params);
      storedFormats.set(key, {
        ...parsed,
        printWidth: parsed.printWidth ?? inheritedWidth,
        labelLength: parsed.labelLength ?? inheritedLength,
      });
      continue;
    }

    if (idCmd && parsed.fields.length === 0 && !xfCmd) {
      const key = normalizeFormatKey(idCmd.params);
      storedFormats.delete(key);
      continue;
    }

    if (xfCmd) {
      const key = normalizeFormatKey(xfCmd.params);
      const recalled = storedFormats.get(key);
      if (recalled) {
        printableLabels.push({
          ...recalled,
          printQuantity: parsed.printQuantity || recalled.printQuantity,
          printWidth: parsed.printWidth ?? recalled.printWidth ?? inheritedWidth,
          labelLength: parsed.labelLength ?? recalled.labelLength ?? inheritedLength,
          fields: [...recalled.fields, ...parsed.fields],
          warnings: [...recalled.warnings, ...parsed.warnings],
        });
        continue;
      }
    }

    if (parsed.fields.length === 0) {
      fallbackSetupLabel = parsed;
      continue;
    }

    printableLabels.push({
      ...parsed,
      printWidth: parsed.printWidth ?? inheritedWidth,
      labelLength: parsed.labelLength ?? inheritedLength,
    });
  }

  if (printableLabels.length > 0) {
    return printableLabels;
  }

  // If user defined a ^DF without ^XF yet, still show its fields for inspection
  if (storedFormats.size > 0) {
    return Array.from(storedFormats.values());
  }

  return fallbackSetupLabel ? [fallbackSetupLabel] : [];
}

export function formatZpl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const commands = tokenizeZpl(trimmed);
  if (commands.length === 0) return trimmed;

  const lines: string[] = [];
  let currentLine = '';

  const flushLine = () => {
    if (currentLine.trim()) {
      lines.push(currentLine.trim());
    }
    currentLine = '';
  };

  for (const cmd of commands) {
    const token = `${cmd.prefix}${cmd.code}${cmd.params.replace(/\r?\n/g, '')}`;

    if (cmd.code === 'XA') {
      flushLine();
      if (lines.length > 0) lines.push('');
      lines.push('^XA');
      continue;
    }

    if (cmd.code === 'XZ') {
      flushLine();
      lines.push('^XZ');
      continue;
    }

    if (
      cmd.code === 'FO' ||
      cmd.code === 'FT' ||
      cmd.code === 'FX' ||
      cmd.code === 'LH' ||
      cmd.code === 'PW' ||
      cmd.code === 'LL' ||
      cmd.code === 'CF' ||
      cmd.code === 'BY' ||
      cmd.code === 'CI' ||
      cmd.code === 'PO' ||
      cmd.code === 'PQ'
    ) {
      flushLine();
      currentLine = token;
      if (
        cmd.code === 'FX' ||
        cmd.code === 'LH' ||
        cmd.code === 'PW' ||
        cmd.code === 'LL' ||
        cmd.code === 'CF' ||
        cmd.code === 'BY' ||
        cmd.code === 'CI' ||
        cmd.code === 'PO' ||
        cmd.code === 'PQ'
      ) {
        flushLine();
      }
      continue;
    }

    currentLine += token;
    if (cmd.code === 'FS') {
      flushLine();
    }
  }

  flushLine();
  return lines.join('\n');
}
