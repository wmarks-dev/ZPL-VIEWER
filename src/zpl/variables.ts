import type { WmsVariable } from './types';

// Match common WMS template placeholder syntaxes inside ^FD / ^FV:
// - {{CAMPO}} (Mustache / Handlebars / Custom)
// - {CAMPO} (Single brace)
// - ~campo~ / ~campo,30~ / ~campo,30,R~ (JDA / Blue Yonder / RedPrairie MOCA)
// - @CAMPO@ (Manhattan / ERP)
// - %CAMPO% (Bartender / Windows / WMS)
// - $CAMPO$ (Totvs / Protheus / Legacy WMS)
// - <<CAMPO>> (Loftware / NiceLabel)
const PLACEHOLDER_REGEX =
  /(\{\{[A-Za-z0-9_.-]{1,40}\}\}|\{[A-Za-z_][A-Za-z0-9_.-]{1,39}\}|~[A-Za-z_][A-Za-z0-9_.-]{0,40}(?:,[A-Za-z0-9_.-]{1,12}){0,3}~|@[A-Za-z_][A-Za-z0-9_.-]{1,39}@|%[A-Za-z_][A-Za-z0-9_.-]{1,39}%|\$[A-Za-z_][A-Za-z0-9_.-]{1,39}\$|<<[A-Za-z_][A-Za-z0-9_.-]{1,39}>>)/g;

const TILDE_PLACEHOLDER_REGEX =
  /~([A-Za-z_][A-Za-z0-9_.-]{0,40})(?:,[A-Za-z0-9_.-]{1,12}){0,3}~/g;

// JDA / RedPrairie / Blue Yonder preprocessor header directives outside ^XA...^XZ
// Example: ~CMD_FILE=dhl_hulbl.msql,30~
const JDA_DIRECTIVE_REGEX = /~[A-Za-z_][A-Za-z0-9_.-]*=[^~\r\n]*~/g;

function classifyToken(token: string): {
  key: string;
  syntax: WmsVariable['syntax'];
  maxLength?: number;
} {
  if (token.startsWith('{{') && token.endsWith('}}')) {
    return { key: token.slice(2, -2), syntax: 'double-brace' };
  }
  if (token.startsWith('{') && token.endsWith('}')) {
    return { key: token.slice(1, -1), syntax: 'single-brace' };
  }
  if (token.startsWith('~') && token.endsWith('~')) {
    const inner = token.slice(1, -1);
    const parts = inner.split(',');
    const key = parts[0] || inner;
    const maybeLen = parts[1] && /^\d+$/.test(parts[1]) ? parseInt(parts[1], 10) : undefined;
    return {
      key,
      syntax: 'tilde',
      maxLength: maybeLen && maybeLen > 0 ? maybeLen : undefined,
    };
  }
  if (token.startsWith('<<') && token.endsWith('>>')) {
    return { key: token.slice(2, -2), syntax: 'angle' };
  }
  if (token.startsWith('@') && token.endsWith('@')) {
    return { key: token.slice(1, -1), syntax: 'at' };
  }
  if (token.startsWith('%') && token.endsWith('%')) {
    return { key: token.slice(1, -1), syntax: 'percent' };
  }
  return { key: token.slice(1, -1), syntax: 'dollar' };
}

export function extractWmsDirectives(zpl: string): string[] {
  if (!zpl) return [];
  const found = new Set<string>();
  // Scan segments outside ^XA...^XZ blocks
  const strippedLabels = zpl.replace(/\^XA[\s\S]*?\^XZ/gi, ' ');
  JDA_DIRECTIVE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = JDA_DIRECTIVE_REGEX.exec(strippedLabels)) !== null) {
    found.add(match[0]);
  }
  return Array.from(found);
}

export function extractWmsVariables(zpl: string): WmsVariable[] {
  if (!zpl) return [];
  const map = new Map<string, WmsVariable>();

  // Scan only field data (^FD / ^FV) so ZPL graphic/hex payloads never produce false positives
  const fdRegex = /\^F[DV]([\s\S]*?)(?=\^FS|\^XZ|\^XA|$)/gi;
  let fdMatch: RegExpExecArray | null;

  while ((fdMatch = fdRegex.exec(zpl)) !== null) {
    const content = fdMatch[1];
    PLACEHOLDER_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = PLACEHOLDER_REGEX.exec(content)) !== null) {
      const token = match[1];
      const existing = map.get(token);
      if (existing) {
        existing.occurrences += 1;
      } else {
        const { key, syntax, maxLength } = classifyToken(token);
        map.set(token, { token, key, syntax, occurrences: 1, maxLength });
      }
    }
  }

  return Array.from(map.values());
}

function computeGs1Mod10CheckDigit(digitsWithoutCheck: string): string {
  const digits = digitsWithoutCheck.replace(/\D/g, '');
  let sum = 0;
  for (let i = digits.length - 1, pos = 0; i >= 0; i--, pos++) {
    const d = Number(digits[i]);
    sum += pos % 2 === 0 ? d * 3 : d;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

function fitToMaxLength(val: string, mode: 'normal' | 'stress', maxLength?: number): string {
  if (!maxLength || maxLength <= 0) return val;
  if (val.length > maxLength) {
    return val.slice(0, maxLength);
  }
  if (mode === 'stress' && val.length < maxLength) {
    const cap = Math.min(maxLength, 80);
    const padUnit = '0123456789';
    let out = val;
    while (out.length < cap) {
      out += padUnit;
    }
    return out.slice(0, cap);
  }
  return val;
}

export function suggestSampleValue(
  key: string,
  mode: 'normal' | 'stress',
  maxLength?: number
): string {
  const k = key.toUpperCase();

  if (k.includes('SSCC')) {
    const base = '37891234560000123';
    return base + computeGs1Mod10CheckDigit(base);
  }
  if (k.includes('GTIN') || k.includes('DUN')) {
    const base = '1789835741002';
    return base + computeGs1Mod10CheckDigit(base);
  }
  if (k.includes('EAN8')) {
    const base = '7891234';
    return base + computeGs1Mod10CheckDigit(base);
  }
  if (k.includes('EAN') || k.includes('BARRAS') || k.includes('CODBAR')) {
    const base = '789835741002';
    return base + computeGs1Mod10CheckDigit(base);
  }
  if (k.includes('LPN') || k.includes('LODNUM') || k.includes('SUBNUM') || k === 'HU') {
    const base = mode === 'stress' ? 'LPN0000849201998877665544' : 'LPN0000849201';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('TIPO') || k === 'TYPE' || k.includes('CLASSE') || k.includes('STATUS')) {
    const base = mode === 'stress' ? 'PALETE EXPEDIÇÃO PRIORITÁRIA' : 'PALETE PADRÃO';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('CEP')) {
    return '04794-000';
  }
  if (k.includes('CNPJ')) {
    return '12.345.678/0001-90';
  }
  if (k.includes('DATA') || k.includes('EMISSAO') || k.includes('DATE')) {
    return '22/12/2026';
  }
  if (k.includes('VAL_GS1') || k.includes('VALGS1')) {
    return '280630';
  }
  if (k.includes('VAL') || k.includes('VENC') || k.includes('EXPIRE')) {
    return '30/06/2028';
  }
  if (k.includes('LOTE') || k.includes('LOT')) {
    const base = mode === 'stress' ? 'LT2026-BR-SP04-998877A' : 'L26-8841A';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('SKU') || k.includes('PRTNUM') || k.includes('COD_PROD') || k.includes('ITEM')) {
    const base = mode === 'stress' ? 'SKU-IND-994827-XL-PRETO' : 'SKU-40291';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (
    k.includes('STOLOC') ||
    k.includes('ENDERECO_PICK') ||
    k.includes('POSICAO') ||
    k.includes('LOCAL')
  ) {
    const base = mode === 'stress' ? 'CD02-R14-P08-N04-A02' : 'A-04-02-01';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('ENDERECO') || k.includes('RUA') || k.includes('LOGRADOURO')) {
    const base =
      mode === 'stress'
        ? 'Av. Engenheiro Luís Carlos Berrini, 1748 - Bloco B - Sala 1402 - São Paulo / SP'
        : 'Rua Visconde de Pirajá, 414 - Rio de Janeiro / RJ';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('DESTINATARIO') || k.includes('CLIENTE') || k.includes('RAZAO')) {
    const base =
      mode === 'stress'
        ? 'DISTRIBUIDORA LOGÍSTICA SULAMERICANA DE SUPRIMENTOS INDUSTRIAIS LTDA'
        : 'MARIANA OLIVEIRA COSTA';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('FORNECEDOR') || k.includes('REMETENTE')) {
    const base =
      mode === 'stress'
        ? 'INDÚSTRIA E COMÉRCIO DE COMPONENTES METÁLICOS DO BRASIL S/A'
        : 'ATLAS LOGÍSTICA LTDA';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('PRODUTO') || k.includes('DESC')) {
    const base =
      mode === 'stress'
        ? 'CONJUNTO MOTORREDUTOR INDUSTRIAL TRIFÁSICO 220/380V 60HZ ALTA EFICIÊNCIA'
        : 'CAIXA SENSOR ÓPTICO XR-420';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('ORDNUM') || k.includes('PEDIDO') || k.includes('ORDEM') || k.includes('DOC')) {
    const base = mode === 'stress' ? 'PED-2026-000904812-REV02' : 'PED-904812';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('NFE') || k.includes('NF') || k.includes('NOTA')) {
    return '000.482.910';
  }
  if (k.includes('VOLUME') || k.includes('VOL')) {
    return mode === 'stress' ? '125 / 125' : '01 / 04';
  }
  if (k.includes('PESO') || k.includes('KG')) {
    return mode === 'stress' ? '1.245,50 kg' : '14,80 kg';
  }
  if (k.includes('UNTQTY') || k.includes('QTD') || k.includes('QUANT') || k.includes('QTY')) {
    return mode === 'stress' ? '1200 UN' : '48 UN';
  }
  if (k.includes('RASTREIO') || k.includes('TRACK') || k.includes('ETIQUETA')) {
    return 'BR2026987451230';
  }
  if (k.includes('ROTA') || k.includes('HUB') || k.includes('DOCA') || k.includes('WH_ID')) {
    const base = mode === 'stress' ? 'DOCA-14 / SUL-EXPRESSO' : 'DOCA-07';
    return fitToMaxLength(base, mode, maxLength);
  }
  if (k.includes('TRANSPORT') || k.includes('CARCOD')) {
    const base =
      mode === 'stress' ? 'TRANSPORTADORA RODOVIÁRIA EXPRESSO NACIONAL' : 'BRASPRESS EXPRESS';
    return fitToMaxLength(base, mode, maxLength);
  }

  const fallback = mode === 'stress' ? `${key.toUpperCase()}_TESTE_EXTENSO_000123456` : `${key.toUpperCase()}_01`;
  return fitToMaxLength(fallback, mode, maxLength);
}

export function applyVariablesToZpl(
  rawZpl: string,
  values: Record<string, string>,
  enabled: boolean
): string {
  if (!enabled || !rawZpl) return rawZpl;
  const entries = Object.entries(values).filter(([, v]) => v !== '');
  if (entries.length === 0) return rawZpl;

  return rawZpl.replace(
    /\^F([DV])([\s\S]*?)(?=\^FS|\^XZ|\^XA|$)/gi,
    (_full, kind, content: string) => {
      let updated = content;
      for (const [token, val] of entries) {
        if (updated.includes(token)) {
          updated = updated.split(token).join(val);
        }
      }
      return `^F${kind}${updated}`;
    }
  );
}

function stripDirectivesOutsideLabels(source: string): string {
  // Split around ^XA...^XZ blocks so we only strip preprocessor directives outside actual labels,
  // preserving every newline so editor line numbers remain 1:1.
  const parts = source.split(/(\^XA[\s\S]*?\^XZ)/gi);
  return parts
    .map((part, idx) => {
      // Odd indices are the captured ^XA...^XZ blocks
      if (idx % 2 === 1) return part;
      return part.replace(JDA_DIRECTIVE_REGEX, '');
    })
    .join('');
}

/**
 * Prepares ZPL for rendering in both Zebrash (Motor Local) and Labelary API without altering
 * the user's source template or line numbers:
 * 1. Strips JDA/MOCA header directives like `~CMD_FILE=dhl_hulbl.msql,30~` outside `^XA...^XZ`.
 * 2. Applies active WMS variable values inside `^FD` / `^FV`.
 * 3. Neutralizes any remaining unfilled `~var,30~` tilde placeholders inside `^FD` / `^FV`
 *    into `[var]` so Zebra/Labelary/Zebrash never treats `~` as a ZPL control command prefix.
 */
export function prepareZplForRendering(
  rawZpl: string,
  values: Record<string, string>,
  enabled: boolean
): string {
  if (!rawZpl) return rawZpl;

  const withoutDirectives = stripDirectivesOutsideLabels(rawZpl);
  const entries = enabled
    ? Object.entries(values).filter(([, v]) => v !== '')
    : [];

  return withoutDirectives.replace(
    /\^F([DV])([\s\S]*?)(?=\^FS|\^XZ|\^XA|$)/gi,
    (_full, kind, content: string) => {
      let updated = content;

      // 1. Substitute filled WMS variables
      for (const [token, val] of entries) {
        if (updated.includes(token)) {
          updated = updated.split(token).join(val);
        }
      }

      // 2. Replace any remaining raw ~var,30~ placeholders with ZPL-safe [var] so ~ doesn't corrupt ^FD/^FS
      updated = updated.replace(TILDE_PLACEHOLDER_REGEX, (_match, key: string) => `[${key}]`);

      return `^F${kind}${updated}`;
    }
  );
}

/**
 * Generates a multi-label ZPL stream by rendering the template once per Excel row
 * (capped at maxRows to keep rendering responsive in both local WASM and Labelary API).
 */
export function prepareBatchZplForRendering(
  rawZpl: string,
  baseValues: Record<string, string>,
  rows: Record<string, string>[],
  enabled: boolean,
  maxRows = 50
): string {
  if (!rawZpl || !enabled || rows.length === 0) {
    return prepareZplForRendering(rawZpl, baseValues, enabled);
  }
  const limited = rows.slice(0, maxRows);
  return limited
    .map((row) => prepareZplForRendering(rawZpl, { ...baseValues, ...row }, true))
    .join('\n\n');
}
