import type { ParsedLabel, ZplField, ZplWarning } from './types';

function verifyMod10CheckDigit(digits: string): { valid: boolean; expected: string; actual: string } {
  const payload = digits.slice(0, -1);
  const actual = digits.slice(-1);
  let sum = 0;
  for (let i = payload.length - 1, pos = 0; i >= 0; i--, pos++) {
    const d = Number(payload[i]);
    sum += pos % 2 === 0 ? d * 3 : d;
  }
  const mod = sum % 10;
  const expected = String(mod === 0 ? 0 : 10 - mod);
  return { valid: expected === actual, expected, actual };
}

function validateGs1Payload(rawData: string, line: number): ZplWarning[] {
  const warnings: ZplWarning[] = [];
  // Strip ZPL Code128 invocation codes (>8, >;, >:, >6, etc.)
  const cleaned = rawData.replace(/^>[:;98765]/, '').replace(/>[56789:;]/g, '').trim();

  // Check human-readable parenthesized GS1 format e.g. (00)3789... or (01)0789...(10)LOTE(17)280630
  if (!cleaned.includes('(')) return warnings;

  const aiRegex = /\((\d{2,4})\)([^()]*)/g;
  let match: RegExpExecArray | null;
  let foundAny = false;

  while ((match = aiRegex.exec(cleaned)) !== null) {
    foundAny = true;
    const ai = match[1];
    const value = match[2].trim();

    if (ai === '00') {
      // SSCC-18
      if (!/^\d{18}$/.test(value)) {
        warnings.push({
          severity: 'error',
          category: 'barcode',
          line,
          command: 'GS1 (00)',
          message: `Linha ${line}: AI (00) SSCC deve ter exatamente 18 dígitos numéricos (encontrado: ${value.length}).`,
        });
      } else {
        const check = verifyMod10CheckDigit(value);
        if (!check.valid) {
          warnings.push({
            severity: 'error',
            category: 'barcode',
            line,
            command: 'GS1 (00)',
            message: `Linha ${line}: Dígito verificador do SSCC (00) inválido (atual: ${check.actual}, esperado: ${check.expected}).`,
          });
        }
      }
    } else if (ai === '01' || ai === '02') {
      // GTIN-14
      if (!/^\d{14}$/.test(value)) {
        warnings.push({
          severity: 'error',
          category: 'barcode',
          line,
          command: `GS1 (${ai})`,
          message: `Linha ${line}: AI (${ai}) GTIN deve ter exatamente 14 dígitos numéricos (encontrado: ${value.length}).`,
        });
      } else {
        const check = verifyMod10CheckDigit(value);
        if (!check.valid) {
          warnings.push({
            severity: 'error',
            category: 'barcode',
            line,
            command: `GS1 (${ai})`,
            message: `Linha ${line}: Dígito verificador do GTIN (${ai}) inválido (atual: ${check.actual}, esperado: ${check.expected}).`,
          });
        }
      }
    } else if (ai === '11' || ai === '13' || ai === '15' || ai === '17') {
      // YYMMDD date
      if (!/^\d{6}$/.test(value)) {
        warnings.push({
          severity: 'warning',
          category: 'barcode',
          line,
          command: `GS1 (${ai})`,
          message: `Linha ${line}: AI (${ai}) data GS1 deve seguir formato AAMMDD com 6 dígitos (encontrado: "${value}").`,
        });
      } else {
        const mm = Number(value.slice(2, 4));
        const dd = Number(value.slice(4, 6));
        if (mm < 1 || mm > 12 || dd > 31) {
          warnings.push({
            severity: 'warning',
            category: 'barcode',
            line,
            command: `GS1 (${ai})`,
            message: `Linha ${line}: AI (${ai}) contém mês/dia inválido em "${value}" (formato AAMMDD).`,
          });
        }
      }
    } else if (ai === '10' || ai === '21') {
      if (value.length === 0 || value.length > 20) {
        warnings.push({
          severity: 'warning',
          category: 'barcode',
          line,
          command: `GS1 (${ai})`,
          message: `Linha ${line}: AI (${ai}) deve ter entre 1 e 20 caracteres (encontrado: ${value.length}).`,
        });
      }
    } else if (ai === '37') {
      if (!/^\d{1,8}$/.test(value)) {
        warnings.push({
          severity: 'warning',
          category: 'barcode',
          line,
          command: 'GS1 (37)',
          message: `Linha ${line}: AI (37) quantidade deve conter de 1 a 8 dígitos numéricos.`,
        });
      }
    }
  }

  if (!foundAny && cleaned.includes('(')) {
    warnings.push({
      severity: 'info',
      category: 'barcode',
      line,
      message: `Linha ${line}: Parênteses detectados no código de barras sem identificador GS1 válido.`,
    });
  }

  return warnings;
}

function validateBarcodeField(field: ZplField): ZplWarning[] {
  const warnings: ZplWarning[] = [];
  const spec = field.barcode;
  const raw = field.data ?? '';
  if (!spec || !raw) return warnings;

  if (spec.type === 'ean13') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length !== 12 && digits.length !== 13) {
      warnings.push({
        severity: 'error',
        category: 'barcode',
        line: field.sourceLine,
        command: '^BE',
        message: `Linha ${field.sourceLine}: EAN-13 exige 12 ou 13 dígitos numéricos (encontrado: "${raw}").`,
      });
    } else if (digits.length === 13) {
      const check = verifyMod10CheckDigit(digits);
      if (!check.valid) {
        warnings.push({
          severity: 'error',
          category: 'barcode',
          line: field.sourceLine,
          command: '^BE',
          message: `Linha ${field.sourceLine}: Dígito verificador EAN-13 inválido (atual: ${check.actual}, esperado: ${check.expected}).`,
        });
      }
    }
  } else if (spec.type === 'ean8') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length !== 7 && digits.length !== 8) {
      warnings.push({
        severity: 'error',
        category: 'barcode',
        line: field.sourceLine,
        command: '^B8',
        message: `Linha ${field.sourceLine}: EAN-8 exige 7 ou 8 dígitos numéricos (encontrado: "${raw}").`,
      });
    } else if (digits.length === 8) {
      const check = verifyMod10CheckDigit(digits);
      if (!check.valid) {
        warnings.push({
          severity: 'error',
          category: 'barcode',
          line: field.sourceLine,
          command: '^B8',
          message: `Linha ${field.sourceLine}: Dígito verificador EAN-8 inválido (atual: ${check.actual}, esperado: ${check.expected}).`,
        });
      }
    }
  } else if (spec.type === 'upca') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length !== 11 && digits.length !== 12) {
      warnings.push({
        severity: 'error',
        category: 'barcode',
        line: field.sourceLine,
        command: '^BU',
        message: `Linha ${field.sourceLine}: UPC-A exige 11 ou 12 dígitos numéricos (encontrado: "${raw}").`,
      });
    } else if (digits.length === 12) {
      const check = verifyMod10CheckDigit(digits);
      if (!check.valid) {
        warnings.push({
          severity: 'error',
          category: 'barcode',
          line: field.sourceLine,
          command: '^BU',
          message: `Linha ${field.sourceLine}: Dígito verificador UPC-A inválido (atual: ${check.actual}, esperado: ${check.expected}).`,
        });
      }
    }
  } else if (spec.type === 'interleaved2of5') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length !== raw.trim().length) {
      warnings.push({
        severity: 'warning',
        category: 'barcode',
        line: field.sourceLine,
        command: '^B2',
        message: `Linha ${field.sourceLine}: Interleaved 2 of 5 (^B2) aceita apenas dígitos numéricos.`,
      });
    } else if (digits.length % 2 !== 0) {
      warnings.push({
        severity: 'warning',
        category: 'barcode',
        line: field.sourceLine,
        command: '^B2',
        message: `Linha ${field.sourceLine}: Interleaved 2 of 5 (^B2) requer quantidade par de dígitos (encontrado: ${digits.length}).`,
      });
    }
  } else if (spec.type === 'code128' || spec.type === 'datamatrix') {
    warnings.push(...validateGs1Payload(raw, field.sourceLine));
  }

  return warnings;
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  tolerance = 4
): boolean {
  const ax1 = a.x + tolerance;
  const ay1 = a.y + tolerance;
  const ax2 = a.x + a.width - tolerance;
  const ay2 = a.y + a.height - tolerance;

  const bx1 = b.x + tolerance;
  const by1 = b.y + tolerance;
  const bx2 = b.x + b.width - tolerance;
  const by2 = b.y + b.height - tolerance;

  if (ax2 <= ax1 || ay2 <= ay1 || bx2 <= bx1 || by2 <= by1) return false;
  return ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1;
}

export function validateParsedLabel(
  label: ParsedLabel,
  widthDots: number,
  heightDots: number,
  dpmm: number,
  safeMarginMm: number
): ZplWarning[] {
  const warnings: ZplWarning[] = [...label.warnings];
  const safeMarginDots = Math.round(safeMarginMm * dpmm);

  // Content fields (text + barcodes) are checked for margin, overflow, and overlap
  const contentFields: ZplField[] = [];

  for (const field of label.fields) {
    if (field.barcode) {
      warnings.push(...validateBarcodeField(field));
    }

    const { x, y, width, height } = field.bbox;
    if (width <= 0 || height <= 0) continue;

    const right = x + width;
    const bottom = y + height;

    // Overflow beyond label edge
    if (x < 0 || y < 0 || right > widthDots + 2 || bottom > heightDots + 2) {
      const kindLabel =
        field.kind === 'barcode'
          ? 'Código de barras'
          : field.kind === 'text'
            ? 'Texto'
            : field.kind === 'box'
              ? 'Caixa/linha'
              : 'Gráfico';
      warnings.push({
        severity: 'warning',
        category: 'margin',
        line: field.sourceLine,
        message: `Linha ${field.sourceLine}: ${kindLabel} ultrapassa os limites da etiqueta (${Math.round(
          right
        )} × ${Math.round(bottom)} dots para área de ${widthDots} × ${heightDots} dots).`,
      });
    } else if (
      safeMarginDots > 0 &&
      (field.kind === 'text' || field.kind === 'barcode') &&
      (x < safeMarginDots ||
        y < safeMarginDots ||
        right > widthDots - safeMarginDots ||
        bottom > heightDots - safeMarginDots)
    ) {
      warnings.push({
        severity: 'info',
        category: 'margin',
        line: field.sourceLine,
        message: `Linha ${field.sourceLine}: ${
          field.kind === 'barcode' ? 'Código de barras' : 'Texto'
        } dentro da zona de corte/margem segura de ${safeMarginMm} mm.`,
      });
    }

    if (field.kind === 'text' || field.kind === 'barcode') {
      contentFields.push(field);
    }
  }

  // Pairwise overlap detection among text & barcode fields (cap at 6 overlap notices to stay concise)
  let overlapNotices = 0;
  for (let i = 0; i < contentFields.length && overlapNotices < 6; i++) {
    for (let j = i + 1; j < contentFields.length && overlapNotices < 6; j++) {
      const a = contentFields[i];
      const b = contentFields[j];
      if (boxesOverlap(a.bbox, b.bbox, 5)) {
        overlapNotices++;
        warnings.push({
          severity: 'warning',
          category: 'overlap',
          line: b.sourceLine,
          message: `Linha ${b.sourceLine}: possível sobreposição com o campo da linha ${a.sourceLine}.`,
        });
      }
    }
  }

  return warnings;
}
