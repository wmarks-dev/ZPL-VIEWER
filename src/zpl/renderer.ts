import bwipjs from 'bwip-js/browser';
import { inflate } from 'pako';
import type {
  BarcodeSpec,
  FieldBlockSpec,
  GraphicFieldSpec,
  Orientation,
  ParsedLabel,
  Rotation,
  ZplField,
  ZplWarning,
} from './types';

export interface RenderResult {
  widthDots: number;
  heightDots: number;
  warnings: ZplWarning[];
  fieldCount: number;
}

const RLE_LOWER_MAP: Record<string, number> = {
  G: 1, H: 2, I: 3, J: 4, K: 5, L: 6, M: 7, N: 8, O: 9, P: 10,
  Q: 11, R: 12, S: 13, T: 14, U: 15, V: 16, W: 17, X: 18, Y: 19, Z: 20,
};

const RLE_UPPER_MAP: Record<string, number> = {
  g: 20, h: 40, i: 60, j: 80, k: 100, l: 120, m: 140, n: 160, o: 180, p: 200,
  q: 220, r: 240, s: 260, t: 280, u: 300, v: 320, w: 340, x: 360, y: 380, z: 400,
};

function decodeZ64ToBytes(data: string): Uint8Array | null {
  try {
    const body = data.startsWith(':Z64:') ? data.slice(5) : data;
    const lastColon = body.lastIndexOf(':');
    const b64 = lastColon !== -1 ? body.slice(0, lastColon) : body;
    const binaryStr = atob(b64.replace(/\s+/g, ''));
    const compressed = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      compressed[i] = binaryStr.charCodeAt(i);
    }
    return inflate(compressed);
  } catch {
    return null;
  }
}

function decodeAsciiHexGraphic(data: string, totalBytes: number, bytesPerRow: number): Uint8Array {
  const hexPerRow = bytesPerRow * 2;
  const totalNibbles = totalBytes * 2;
  const nibbles: number[] = [];

  let i = 0;
  let repeatCount = 0;
  const len = data.length;

  while (i < len && nibbles.length < totalNibbles) {
    const ch = data[i++];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') continue;

    if (ch in RLE_UPPER_MAP) {
      repeatCount += RLE_UPPER_MAP[ch];
      continue;
    }
    if (ch in RLE_LOWER_MAP) {
      repeatCount += RLE_LOWER_MAP[ch];
      continue;
    }

    if (ch === ',') {
      // Fill rest of current row with 0
      const rem = hexPerRow - (nibbles.length % hexPerRow);
      for (let k = 0; k < rem && nibbles.length < totalNibbles; k++) {
        nibbles.push(0);
      }
      repeatCount = 0;
      continue;
    }

    if (ch === '!') {
      // Fill rest of current row with F
      const rem = hexPerRow - (nibbles.length % hexPerRow);
      for (let k = 0; k < rem && nibbles.length < totalNibbles; k++) {
        nibbles.push(15);
      }
      repeatCount = 0;
      continue;
    }

    if (ch === ':') {
      // Repeat previous row
      const rowStart = nibbles.length - hexPerRow;
      if (rowStart >= 0) {
        for (let k = 0; k < hexPerRow && nibbles.length < totalNibbles; k++) {
          nibbles.push(nibbles[rowStart + k]);
        }
      } else {
        for (let k = 0; k < hexPerRow && nibbles.length < totalNibbles; k++) {
          nibbles.push(0);
        }
      }
      repeatCount = 0;
      continue;
    }

    const hexVal = parseInt(ch, 16);
    if (!Number.isNaN(hexVal)) {
      const count = repeatCount > 0 ? repeatCount : 1;
      for (let k = 0; k < count && nibbles.length < totalNibbles; k++) {
        nibbles.push(hexVal);
      }
      repeatCount = 0;
    }
  }

  const out = new Uint8Array(totalBytes);
  for (let b = 0; b < totalBytes; b++) {
    const hi = nibbles[b * 2] ?? 0;
    const lo = nibbles[b * 2 + 1] ?? 0;
    out[b] = (hi << 4) | lo;
  }
  return out;
}

function renderGraphicFieldToCanvas(gf: GraphicFieldSpec): HTMLCanvasElement | null {
  const bytesPerRow = Math.max(1, gf.bytesPerRow);
  let bytes: Uint8Array | null = null;

  if (gf.data.startsWith(':Z64:')) {
    bytes = decodeZ64ToBytes(gf.data);
  } else if (gf.compression === 'B') {
    const arr = new Uint8Array(gf.totalBytes);
    for (let i = 0; i < Math.min(gf.totalBytes, gf.data.length); i++) {
      arr[i] = gf.data.charCodeAt(i) & 0xff;
    }
    bytes = arr;
  } else {
    bytes = decodeAsciiHexGraphic(gf.data, gf.totalBytes, bytesPerRow);
  }

  if (!bytes || bytes.length === 0) return null;

  const widthPx = bytesPerRow * 8;
  const heightPx = Math.max(1, Math.ceil(bytes.length / bytesPerRow));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = ctx.createImageData(widthPx, heightPx);
  const px = imgData.data;

  for (let y = 0; y < heightPx; y++) {
    for (let bx = 0; bx < bytesPerRow; bx++) {
      const byteIdx = y * bytesPerRow + bx;
      const byte = byteIdx < bytes.length ? bytes[byteIdx] : 0;
      for (let bit = 0; bit < 8; bit++) {
        const isBlack = (byte & (0x80 >> bit)) !== 0;
        const x = bx * 8 + bit;
        const idx = (y * widthPx + x) * 4;
        if (isBlack) {
          px[idx] = 0;
          px[idx + 1] = 0;
          px[idx + 2] = 0;
          px[idx + 3] = 255;
        } else {
          px[idx + 3] = 0;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function renderGraphicBox(ctx: CanvasRenderingContext2D, x: number, y: number, field: ZplField) {
  const gb = field.graphicBox;
  if (!gb) return;

  const { width, height, thickness, color, rounding } = gb;
  const fillStyle = color === 'W' ? '#FFFFFF' : '#000000';
  const shorterSide = Math.min(width, height);
  const cornerRadius = rounding > 0 ? (rounding / 8) * (shorterSide / 2) : 0;

  ctx.save();
  if (thickness * 2 >= shorterSide) {
    ctx.fillStyle = fillStyle;
    drawRoundedRectPath(ctx, x, y, width, height, cornerRadius);
    ctx.fill();
  } else {
    ctx.strokeStyle = fillStyle;
    ctx.lineWidth = thickness;
    const half = thickness / 2;
    drawRoundedRectPath(
      ctx,
      x + half,
      y + half,
      Math.max(0, width - thickness),
      Math.max(0, height - thickness),
      Math.max(0, cornerRadius - half / 2)
    );
    ctx.stroke();
  }
  ctx.restore();
}

function renderGraphicCircle(ctx: CanvasRenderingContext2D, x: number, y: number, field: ZplField) {
  const gc = field.graphicCircle;
  if (!gc) return;

  const radius = gc.diameter / 2;
  const cx = x + radius;
  const cy = y + radius;
  const fillStyle = gc.color === 'W' ? '#FFFFFF' : '#000000';

  ctx.save();
  ctx.beginPath();
  if (gc.thickness >= radius) {
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = fillStyle;
    ctx.fill();
  } else {
    ctx.arc(cx, cy, Math.max(0.5, radius - gc.thickness / 2), 0, Math.PI * 2);
    ctx.strokeStyle = fillStyle;
    ctx.lineWidth = gc.thickness;
    ctx.stroke();
  }
  ctx.restore();
}

function renderGraphicEllipse(ctx: CanvasRenderingContext2D, x: number, y: number, field: ZplField) {
  const ge = field.graphicEllipse;
  if (!ge) return;

  const rx = ge.width / 2;
  const ry = ge.height / 2;
  const cx = x + rx;
  const cy = y + ry;
  const fillStyle = ge.color === 'W' ? '#FFFFFF' : '#000000';

  ctx.save();
  ctx.beginPath();
  if (ge.thickness >= Math.min(rx, ry)) {
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fillStyle;
    ctx.fill();
  } else {
    ctx.ellipse(
      cx,
      cy,
      Math.max(0.5, rx - ge.thickness / 2),
      Math.max(0.5, ry - ge.thickness / 2),
      0,
      0,
      Math.PI * 2
    );
    ctx.strokeStyle = fillStyle;
    ctx.lineWidth = ge.thickness;
    ctx.stroke();
  }
  ctx.restore();
}

function renderGraphicDiagonal(ctx: CanvasRenderingContext2D, x: number, y: number, field: ZplField) {
  const gd = field.graphicDiagonal;
  if (!gd) return;

  ctx.save();
  ctx.strokeStyle = gd.color === 'W' ? '#FFFFFF' : '#000000';
  ctx.lineWidth = gd.thickness;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  if (gd.orientation === 'L') {
    ctx.moveTo(x, y);
    ctx.lineTo(x + gd.width, y + gd.height);
  } else {
    ctx.moveTo(x, y + gd.height);
    ctx.lineTo(x + gd.width, y);
  }
  ctx.stroke();
  ctx.restore();
}

function applyOrientationTransform(
  ctx: CanvasRenderingContext2D,
  orientation: Orientation,
  x: number,
  y: number
) {
  ctx.translate(x, y);
  if (orientation === 'R') {
    ctx.rotate(Math.PI / 2);
  } else if (orientation === 'I') {
    ctx.rotate(Math.PI);
  } else if (orientation === 'B') {
    ctx.rotate(-Math.PI / 2);
  }
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  scaleX: number
): string[] {
  const effectiveMaxWidth = maxWidth / Math.max(0.2, scaleX);
  const paragraphs = text.split(/\\&|\n/);
  const result: string[] = [];

  for (const para of paragraphs) {
    if (result.length >= maxLines) break;
    if (para === '') {
      result.push('');
      continue;
    }

    const words = para.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= effectiveMaxWidth || !current) {
        current = candidate;
      } else {
        result.push(current);
        current = word;
        if (result.length >= maxLines) break;
      }
    }

    if (current && result.length < maxLines) {
      result.push(current);
    }
  }

  return result.slice(0, maxLines);
}

function renderTextField(ctx: CanvasRenderingContext2D, x: number, y: number, field: ZplField) {
  const rawText = field.data ?? '';
  if (!rawText) return;

  const { name, orientation, height, width } = field.font;
  const isScalableZero = name === '0';
  const fontFamily = isScalableZero
    ? '"Arial Narrow", "Liberation Sans Narrow", "Helvetica Neue", Arial, sans-serif'
    : '"JetBrains Mono", "Courier New", monospace';
  const fontWeight = isScalableZero ? '700' : '600';

  // Measure reference glyph at nominal font size to match Zebra Font 0 exact cap-height & condensed advance
  const baseFontPx = Math.max(8, height);
  ctx.save();
  ctx.font = `${fontWeight} ${baseFontPx}px ${fontFamily}`;

  const hMetrics = ctx.measureText('H');
  const zeroMetrics = ctx.measureText('0');
  const measuredCapH =
    hMetrics.actualBoundingBoxAscent > 0 ? hMetrics.actualBoundingBoxAscent : baseFontPx * 0.715;
  const measuredCharW = zeroMetrics.width > 0 ? zeroMetrics.width : baseFontPx * 0.56;

  // Zebra Font 0 (Swiss 721 Bold Condensed): cap-height ≈ 0.80 * h, digit/cap advance ≈ 0.478 * w
  // Bitmap fonts (A-H, P-V): cap-height ≈ 0.80 * h, monospace advance ≈ 0.85 * w
  const targetCapH = height * 0.80;
  const targetCharW = width * (isScalableZero ? 0.478 : 0.85);

  const fontSizePx = Math.max(6, baseFontPx * (targetCapH / Math.max(1, measuredCapH)));
  ctx.font = `${fontWeight} ${fontSizePx}px ${fontFamily}`;

  const scaledCharW = ctx.measureText('0').width || measuredCharW * (fontSizePx / baseFontPx);
  const scaleX = Math.max(0.25, Math.min(4.0, targetCharW / Math.max(1, scaledCharW)));

  applyOrientationTransform(ctx, orientation, x, y);
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  ctx.lineJoin = 'round';
  ctx.textBaseline = 'alphabetic';

  // Compensate vertical stroke thinning when a standard sans font is horizontally condensed
  const needsWeightBoost = isScalableZero && scaleX < 0.96;
  const strokeWidth = needsWeightBoost ? Math.max(0.4, fontSizePx * 0.028) : 0;

  // For ^FO, uppercase cap top sits flush with y (baseline = y + targetCapH)
  // For ^FT, baseline sits directly at y
  const baselineOffsetY = field.isTypeset ? 0 : Math.round(targetCapH);

  const drawTextLine = (line: string, dx: number, dy: number) => {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.scale(scaleX, 1);
    if (strokeWidth > 0) {
      ctx.lineWidth = strokeWidth;
      ctx.strokeText(line, 0, 0);
    }
    ctx.fillText(line, 0, 0);
    ctx.restore();
  };

  const fb: FieldBlockSpec | undefined = field.fieldBlock;
  if (fb && fb.width > 0) {
    const lines = wrapTextLines(ctx, rawText, fb.width, fb.maxLines, scaleX);
    const lineStep = height + fb.lineSpacing;

    lines.forEach((line, idx) => {
      const indent = idx > 0 ? fb.hangingIndent : 0;
      const measuredW = ctx.measureText(line).width * scaleX;
      let drawX = indent;

      if (fb.justification === 'C') {
        drawX = (fb.width - measuredW) / 2;
      } else if (fb.justification === 'R') {
        drawX = fb.width - measuredW;
      }

      drawTextLine(line, drawX, baselineOffsetY + idx * lineStep);
    });
  } else {
    const lines = rawText.split(/\\&|\n/);
    lines.forEach((line, idx) => {
      drawTextLine(line, 0, baselineOffsetY + idx * Math.round(height * 1.15));
    });
  }

  ctx.restore();
}

function cleanBarcodeData(spec: BarcodeSpec, rawData: string): {
  text: string;
  altText?: string;
  eclevel?: string;
} {
  let text = rawData;

  if (spec.type === 'code128') {
    // Strip ZPL Code 128 invocation codes (>:, >;, >9, >8, >6, >5, >7)
    text = text.replace(/^>[:;98765]/, '');
    // Replace embedded subset switches cleanly
    text = text.replace(/>[56789:;]/g, '');
    return { text };
  }

  if (spec.type === 'qrcode') {
    // ZPL ^BQ data format:
    // Automatic: [H|Q|M|L]A,[data]  (e.g. QA,hello or MA,12345)
    // Manual:    [H|Q|M|L]M,[A|N|B|K][data]
    let eclevel = spec.errorCorrection || 'Q';
    const autoMatch = text.match(/^([HQML])A,?(.*)$/is);
    const manualMatch = text.match(/^([HQML])M,[ANBK]?(.*)$/is);
    if (autoMatch) {
      eclevel = autoMatch[1].toUpperCase();
      text = autoMatch[2];
    } else if (manualMatch) {
      eclevel = manualMatch[1].toUpperCase();
      text = manualMatch[2];
    } else if (/^[AM],/i.test(text)) {
      text = text.slice(2);
    }
    return { text, eclevel };
  }

  if (spec.type === 'ean13') {
    const digits = text.replace(/\D/g, '');
    return { text: digits.length >= 12 ? digits.slice(0, 13) : digits.padEnd(12, '0') };
  }

  if (spec.type === 'ean8') {
    const digits = text.replace(/\D/g, '');
    return { text: digits.length >= 7 ? digits.slice(0, 8) : digits.padEnd(7, '0') };
  }

  if (spec.type === 'upca') {
    const digits = text.replace(/\D/g, '');
    return { text: digits.length >= 11 ? digits.slice(0, 12) : digits.padEnd(11, '0') };
  }

  if (spec.type === 'interleaved2of5') {
    let digits = text.replace(/\D/g, '');
    if (digits.length % 2 !== 0) digits = '0' + digits;
    return { text: digits || '00' };
  }

  return { text };
}

function renderBarcodeField(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  field: ZplField,
  warnings: ZplWarning[]
) {
  const spec = field.barcode;
  const rawData = field.data ?? '';
  if (!spec || !rawData) return;

  const { text, eclevel } = cleanBarcodeData(spec, rawData);
  if (!text) return;

  const tempCanvas = document.createElement('canvas');

  const bcidMap: Record<BarcodeSpec['type'], string> = {
    code128: 'code128',
    code39: 'code39',
    qrcode: 'qrcode',
    datamatrix: 'datamatrix',
    ean13: 'ean13',
    ean8: 'ean8',
    upca: 'upca',
    interleaved2of5: 'interleaved2of5',
    pdf417: 'pdf417',
    aztec: 'azteccode',
  };

  try {
    const isMatrix2D =
      spec.type === 'qrcode' || spec.type === 'datamatrix' || spec.type === 'aztec';
    const is2D = isMatrix2D || spec.type === 'pdf417';

    // In bwip-js, 2D matrix codes (qrcode, datamatrix, azteccode) render at 2px per module when scale=1.
    // Render at scale=1 and draw at exact (modules * magnification) dots with crisp nearest-neighbor scaling.
    const options: Parameters<typeof bwipjs.toCanvas>[1] & {
      eclevel?: string;
      columns?: number;
      rows?: number;
    } = {
      bcid: bcidMap[spec.type],
      text,
      scale: isMatrix2D ? 1 : Math.max(1, spec.moduleWidth),
      includetext: spec.printInterpretation && !is2D,
      textxalign: 'center',
      paddingwidth: 0,
      paddingheight: 0,
      barcolor: '000000',
    };

    if (!is2D) {
      // bwip-js height is in millimeters at 72dpi (~2.835 px per mm * scale)
      const scaleVal = Math.max(1, spec.moduleWidth);
      const heightMm = Math.max(4, spec.height / (2.835 * scaleVal));
      options.height = heightMm;
      if (spec.printInterpretation) {
        options.textsize = Math.max(8, Math.min(14, 9 + scaleVal));
        if (spec.interpretationAbove) {
          options.textyalign = 'above';
        }
      }
    } else if (spec.type === 'qrcode') {
      if (eclevel && ['L', 'M', 'Q', 'H'].includes(eclevel)) {
        options.eclevel = eclevel;
      }
    } else if (spec.type === 'pdf417') {
      options.scaleX = Math.max(1, spec.moduleWidth);
      options.scaleY = Math.max(2, spec.height || 6);
      if (spec.columns && spec.columns > 0) options.columns = spec.columns;
      if (spec.rows && spec.rows > 0) options.rows = spec.rows;
    }

    bwipjs.toCanvas(tempCanvas, options);

    const mag = Math.max(1, spec.magnification ?? spec.moduleWidth);
    const drawW = isMatrix2D ? Math.round((tempCanvas.width / 2) * mag) : tempCanvas.width;
    const drawH = isMatrix2D ? Math.round((tempCanvas.height / 2) * mag) : tempCanvas.height;
    // Zebra ^BQ adds a 10-dot top margin when positioned with ^FO
    const qrTopOffset = spec.type === 'qrcode' && !field.isTypeset ? 10 : 0;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (field.isTypeset) {
      // For ^FT, y is the bottom of the barcode
      ctx.translate(x, y);
      if (spec.orientation === 'R') {
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(tempCanvas, 0, -drawH, drawW, drawH);
      } else if (spec.orientation === 'I') {
        ctx.rotate(Math.PI);
        ctx.drawImage(tempCanvas, 0, -drawH, drawW, drawH);
      } else if (spec.orientation === 'B') {
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(tempCanvas, 0, -drawH, drawW, drawH);
      } else {
        ctx.drawImage(tempCanvas, 0, -drawH, drawW, drawH);
      }
    } else {
      ctx.translate(x, y + qrTopOffset);
      if (spec.orientation === 'R') {
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(tempCanvas, 0, -drawH, drawW, drawH);
      } else if (spec.orientation === 'I') {
        ctx.rotate(Math.PI);
        ctx.drawImage(tempCanvas, -drawW, -drawH, drawW, drawH);
      } else if (spec.orientation === 'B') {
        ctx.rotate(-Math.PI / 2);
        ctx.drawImage(tempCanvas, -drawW, 0, drawW, drawH);
      } else {
        ctx.drawImage(tempCanvas, 0, 0, drawW, drawH);
      }
    }
    ctx.restore();
  } catch (err) {
    warnings.push({
      severity: 'warning',
      message: `Não foi possível gerar código ${spec.type.toUpperCase()} para "${text.slice(0, 24)}": ${
        err instanceof Error ? err.message : 'dado inválido'
      }`,
      command: spec.type.toUpperCase(),
    });
  }
}

function drawFieldToContext(
  ctx: CanvasRenderingContext2D,
  field: ZplField,
  homeX: number,
  homeY: number,
  warnings: ZplWarning[]
) {
  const x = homeX + field.x;
  const y = homeY + field.y;

  if (field.graphicBox) {
    renderGraphicBox(ctx, x, y, field);
    return;
  }
  if (field.graphicCircle) {
    renderGraphicCircle(ctx, x, y, field);
    return;
  }
  if (field.graphicEllipse) {
    renderGraphicEllipse(ctx, x, y, field);
    return;
  }
  if (field.graphicDiagonal) {
    renderGraphicDiagonal(ctx, x, y, field);
    return;
  }
  if (field.graphicField) {
    const gfCanvas = renderGraphicFieldToCanvas(field.graphicField);
    if (gfCanvas) {
      ctx.drawImage(gfCanvas, x, y);
    } else {
      warnings.push({
        severity: 'warning',
        message: 'Bloco gráfico ^GF inválido ou incompleto.',
        command: '^GF',
      });
    }
    return;
  }
  if (field.barcode) {
    renderBarcodeField(ctx, x, y, field, warnings);
    return;
  }
  if (field.data !== undefined) {
    renderTextField(ctx, x, y, field);
  }
}

function applyReverseField(
  baseCtx: CanvasRenderingContext2D,
  fieldCanvas: HTMLCanvasElement,
  width: number,
  height: number
) {
  const baseImg = baseCtx.getImageData(0, 0, width, height);
  const fCtx = fieldCanvas.getContext('2d');
  if (!fCtx) return;
  const fieldImg = fCtx.getImageData(0, 0, width, height);

  const bData = baseImg.data;
  const fData = fieldImg.data;

  for (let i = 0; i < fData.length; i += 4) {
    // If field pixel is black (alpha > 100 and dark)
    if (fData[i + 3] > 100 && fData[i] < 128) {
      // Invert destination pixel (white -> black, black -> white)
      bData[i] = 255 - bData[i];
      bData[i + 1] = 255 - bData[i + 1];
      bData[i + 2] = 255 - bData[i + 2];
      bData[i + 3] = 255;
    }
  }

  baseCtx.putImageData(baseImg, 0, 0);
}

export function renderParsedLabel(
  targetCanvas: HTMLCanvasElement,
  label: ParsedLabel,
  widthDots: number,
  heightDots: number,
  viewerRotation: Rotation
): RenderResult {
  const warnings: ZplWarning[] = [...label.warnings];

  // Create unrotated working buffer at exact printer dot resolution
  const workCanvas = document.createElement('canvas');
  workCanvas.width = widthDots;
  workCanvas.height = heightDots;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { widthDots, heightDots, warnings, fieldCount: label.fields.length };
  }

  // Crisp white thermal paper stock
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthDots, heightDots);

  let outOfBoundsCount = 0;

  for (const field of label.fields) {
    const absX = label.labelHomeX + field.x;
    const absY = label.labelHomeY + field.y;
    if (absX > widthDots || absY > heightDots) {
      outOfBoundsCount++;
    }

    const isReverse = label.labelReverse ? !field.reverse : field.reverse;

    if (isReverse) {
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = widthDots;
      tempCanvas.height = heightDots;
      const tCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
      if (tCtx) {
        drawFieldToContext(tCtx, field, label.labelHomeX, label.labelHomeY, warnings);
        applyReverseField(ctx, tempCanvas, widthDots, heightDots);
      }
    } else {
      drawFieldToContext(ctx, field, label.labelHomeX, label.labelHomeY, warnings);
    }
  }

  if (outOfBoundsCount > 0) {
    warnings.push({
      severity: 'info',
      message: `${outOfBoundsCount} ${
        outOfBoundsCount === 1 ? 'campo posicionado' : 'campos posicionados'
      } além da área configurada (${widthDots} × ${heightDots} dots). Verifique o tamanho ou densidade da etiqueta.`,
    });
  }

  // Compute total rotation (^PO inverted adds 180°)
  const totalRotation = ((viewerRotation + (label.printOrientation === 'I' ? 180 : 0)) % 360) as Rotation;

  const swapped = totalRotation === 90 || totalRotation === 270;
  const finalW = swapped ? heightDots : widthDots;
  const finalH = swapped ? widthDots : heightDots;

  targetCanvas.width = finalW;
  targetCanvas.height = finalH;
  const outCtx = targetCanvas.getContext('2d');
  if (outCtx) {
    outCtx.fillStyle = '#FFFFFF';
    outCtx.fillRect(0, 0, finalW, finalH);
    outCtx.save();
    if (totalRotation === 90) {
      outCtx.translate(finalW, 0);
      outCtx.rotate(Math.PI / 2);
    } else if (totalRotation === 180) {
      outCtx.translate(finalW, finalH);
      outCtx.rotate(Math.PI);
    } else if (totalRotation === 270) {
      outCtx.translate(0, finalH);
      outCtx.rotate(-Math.PI / 2);
    }
    outCtx.drawImage(workCanvas, 0, 0);
    outCtx.restore();
  }

  return {
    widthDots: finalW,
    heightDots: finalH,
    warnings,
    fieldCount: label.fields.length,
  };
}
