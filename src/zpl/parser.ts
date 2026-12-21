import type {
  BarcodeSpec,
  FontSpec,
  Orientation,
  ParsedLabel,
  ZplField,
  ZplWarning,
} from './types';

interface RawCommand {
  prefix: '^' | '~';
  code: string;
  params: string;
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

function tokenizeZpl(source: string): RawCommand[] {
  const commands: RawCommand[] = [];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (ch !== '^' && ch !== '~') {
      i++;
      continue;
    }

    const prefix = ch as '^' | '~';
    i++;
    if (i >= len) break;

    // Single-letter font command ^A (except ^A@)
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

    // For ^FD / ^FV, data continues until ^FS (or ^XZ)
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
      commands.push({ prefix, code, params });
      continue;
    }

    // For ^GF, capture until next ^ or ~ (note: Z64 / hex data does not contain ^ or ~)
    const start = i;
    while (i < len && source[i] !== '^' && source[i] !== '~') {
      i++;
    }
    const params = source.slice(start, i);
    commands.push({ prefix, code, params });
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

function parseSingleLabel(commands: RawCommand[], hadOpenXa: boolean, hadCloseXz: boolean): ParsedLabel {
  const warnings: ZplWarning[] = [];
  if (!hadOpenXa) {
    warnings.push({
      severity: 'warning',
      message: 'Comando ^XA (início da etiqueta) não encontrado. Aplicando renderização tolerante.',
      command: '^XA',
    });
  }
  if (!hadCloseXz) {
    warnings.push({
      severity: 'warning',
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

  const ensureField = (): ZplField => {
    if (!currentField) {
      currentField = {
        x: 0,
        y: 0,
        isTypeset: false,
        reverse: false,
        font: { ...defaultFont, orientation: defaultOrientation },
      };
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
        if (currentField && (currentField.data !== undefined || currentField.graphicBox || currentField.graphicCircle || currentField.graphicEllipse || currentField.graphicDiagonal || currentField.graphicField)) {
          warnings.push({
            severity: 'info',
            message: `Campo anterior sem ^FS antes de ^${code}${rawParams}. Fechado automaticamente.`,
            command: '^FS',
          });
          fields.push(currentField);
        }
        const parts = rawParams.split(',');
        currentField = {
          x: parseIntSafe(parts[0], 0),
          y: parseIntSafe(parts[1], 0),
          isTypeset: code === 'FT',
          reverse: false,
          font: { ...defaultFont, orientation: defaultOrientation },
        };
        break;
      }

      case 'FR': {
        const field = ensureField();
        field.reverse = true;
        break;
      }

      case 'FH': {
        const field = ensureField();
        field.hexIndicator = rawParams.length > 0 ? rawParams.charAt(0) : '_';
        break;
      }

      case 'A': {
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
        const parts = rawParams.split(',');
        const diameter = Math.max(3, parseIntSafe(parts[0], 20));
        const thickness = Math.max(1, parseIntSafe(parts[1], 1));
        const color = (parts[2] || 'B').trim().toUpperCase() === 'W' ? 'W' : 'B';
        field.graphicCircle = { diameter, thickness, color };
        break;
      }

      case 'GE': {
        const field = ensureField();
        const parts = rawParams.split(',');
        const width = Math.max(3, parseIntSafe(parts[0], 30));
        const height = Math.max(3, parseIntSafe(parts[1], 20));
        const thickness = Math.max(1, parseIntSafe(parts[2], 1));
        const color = (parts[3] || 'B').trim().toUpperCase() === 'W' ? 'W' : 'B';
        field.graphicEllipse = { width, height, thickness, color };
        break;
      }

      case 'GD': {
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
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
        const field = ensureField();
        let text = cmd.params.replace(/\r?\n$/, '');
        if (field.hexIndicator) {
          text = decodeHexFieldData(text, field.hexIndicator);
        }
        field.data = text;
        break;
      }

      case 'FS': {
        if (currentField) {
          fields.push(currentField);
          currentField = null;
        }
        break;
      }

      default:
        break;
    }
  }

  if (currentField) {
    fields.push(currentField);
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

export function parseZplStream(zpl: string): ParsedLabel[] {
  const trimmed = zpl.trim();
  if (!trimmed) {
    return [];
  }

  const allCommands = tokenizeZpl(trimmed);
  if (allCommands.length === 0) {
    return [];
  }

  const hasAnyXa = allCommands.some((c) => c.prefix === '^' && c.code === 'XA');
  if (!hasAnyXa) {
    const hasXz = allCommands.some((c) => c.prefix === '^' && c.code === 'XZ');
    return [parseSingleLabel(allCommands, false, hasXz)];
  }

  const labels: ParsedLabel[] = [];
  let bucket: RawCommand[] = [];
  let inLabel = false;

  for (const cmd of allCommands) {
    if (cmd.prefix === '^' && cmd.code === 'XA') {
      if (inLabel && bucket.length > 0) {
        labels.push(parseSingleLabel(bucket, true, false));
      }
      bucket = [];
      inLabel = true;
      continue;
    }

    if (cmd.prefix === '^' && cmd.code === 'XZ') {
      if (inLabel) {
        labels.push(parseSingleLabel(bucket, true, true));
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
    labels.push(parseSingleLabel(bucket, true, false));
  }

  return labels;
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
