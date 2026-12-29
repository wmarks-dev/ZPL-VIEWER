import { suggestSampleValue } from './variables';

export interface VelocityRenderResult {
  output: string;
  /** 1-based source template line number for each line in `output` (0-indexed by output line) */
  lineMap: number[];
  usedVelocity: boolean;
  jsonError: string | null;
  velocityError: string | null;
  /** Number of rendered labels if JSON input was an array of payloads */
  batchCount: number;
}

const FORBIDDEN_PROPS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

const MAX_LOOP_ITERATIONS = 500;
const MAX_OUTPUT_CHARS = 512_000;
const MAX_NESTING_DEPTH = 32;

// Common Manhattan Active WMS I18N keys used via ${DocumentTranslator.getI18NValue('...')}
const DEFAULT_MANHATTAN_I18N: Record<string, string> = {
  'lpn_label.lpn_id': 'LPN:',
  'lpn_label.item_id': 'ITEM:',
  'lpn_label.item_description': 'DESC:',
  'lpn_label.quantity': 'QTD:',
  'lpn_label.purchase_order_id': 'PO:',
  'lpn_label.asn_id': 'ASN:',
  'lpn_label.vendor_id': 'FORNECEDOR:',
  'lpn_label.manufacturing_date': 'DATA FAB:',
  'lpn_label.expiry_date': 'VALIDADE:',
  'lpn_label.manufacturing_facility_id': 'PLANTA FAB:',
  'lpn_label.batch_number': 'LOTE:',
  'lpn_label.multi_sku': 'MULTI SKU',
  'lpn_label.mixed': 'MISTO',
  'lpn_label.destination': 'DESTINO:',
  'lpn_label.location': 'ENDEREÇO:',
  'lpn_label.weight': 'PESO:',
  'lpn_label.order_id': 'PEDIDO:',
  'lpn_label.pallet_id': 'PALETE:',
  'lpn_label.shipment_id': 'EMBARQUE:',
  'lpn_label.carrier': 'TRANSP.:',
  'olpn_label.olpn_id': 'OLPN:',
  'olpn_label.order_id': 'PEDIDO:',
  'olpn_label.ship_to': 'DESTINATÁRIO:',
  'ilpn_label.ilpn_id': 'ILPN:',
};

/**
 * Detects whether the given text uses Apache Velocity directives or references
 * (without false-positiving on legacy `$VAR$` placeholders).
 */
export function isVelocityTemplate(source: string): boolean {
  if (!source) return false;
  if (/#(?:\{)?(?:if|elseif|else|end|set|foreach|macro)\b/i.test(source)) {
    return true;
  }
  if (/\$!\{[A-Za-z_][^}]*\}/.test(source)) {
    return true;
  }
  if (/\$\{[A-Za-z_][A-Za-z0-9_.]*(?:\([^)]*\))?[^}]*\}/.test(source)) {
    return true;
  }
  return false;
}

function humanizeI18nKey(key: string): string {
  const leaf = key.includes('.') ? key.slice(key.lastIndexOf('.') + 1) : key;
  const cleaned = leaf.replace(/[_-]+/g, ' ').trim().toUpperCase();
  if (!cleaned) return key;
  if (cleaned === 'MULTI SKU' || cleaned === 'MIXED') return cleaned;
  return `${cleaned}:`;
}

function createDocumentTranslator(overrides?: Record<string, unknown>) {
  const lookup = (key: unknown): string => {
    const k = String(key ?? '').trim();
    if (!k) return '';
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, k)) {
      return String(overrides[k] ?? '');
    }
    if (Object.prototype.hasOwnProperty.call(DEFAULT_MANHATTAN_I18N, k)) {
      return DEFAULT_MANHATTAN_I18N[k];
    }
    return humanizeI18nKey(k);
  };

  return {
    __isBuiltinTranslator: true,
    getI18NValue: lookup,
    getValue: lookup,
    translate: lookup,
  };
}

// ============================================================================
// Sandboxed Expression Parser & Evaluator (no eval / no Function constructor)
// ============================================================================

type ExprNode =
  | { type: 'literal'; value: unknown }
  | { type: 'stringTemplate'; raw: string }
  | { type: 'array'; items: ExprNode[] }
  | { type: 'range'; start: ExprNode; end: ExprNode }
  | { type: 'var'; name: string; quiet: boolean }
  | { type: 'member'; object: ExprNode; prop: string; quiet: boolean }
  | { type: 'index'; object: ExprNode; index: ExprNode; quiet: boolean }
  | { type: 'call'; object: ExprNode; method: string; args: ExprNode[]; quiet: boolean }
  | { type: 'unary'; op: '!' | '-'; operand: ExprNode }
  | { type: 'binary'; op: string; left: ExprNode; right: ExprNode };

interface ExprToken {
  kind:
    | 'num'
    | 'str'
    | 'dstr'
    | 'ident'
    | 'ref'
    | 'op'
    | 'punct'
    | 'eof';
  value: string;
  quiet?: boolean;
}

function tokenizeExpr(src: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Two-character operators
    const two = src.slice(i, i + 2);
    if (
      two === '==' ||
      two === '!=' ||
      two === '<=' ||
      two === '>=' ||
      two === '&&' ||
      two === '||' ||
      two === '..'
    ) {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-quoted string (literal, no interpolation)
    if (ch === "'") {
      i++;
      let out = '';
      while (i < len && src[i] !== "'") {
        if (src[i] === '\\' && i + 1 < len) {
          out += src[i + 1];
          i += 2;
        } else {
          out += src[i];
          i++;
        }
      }
      if (i < len && src[i] === "'") i++;
      tokens.push({ kind: 'str', value: out });
      continue;
    }

    // Double-quoted string (supports $var interpolation)
    if (ch === '"') {
      i++;
      let out = '';
      while (i < len && src[i] !== '"') {
        if (src[i] === '\\' && i + 1 < len) {
          const next = src[i + 1];
          out += next === 'n' ? '\n' : next === 't' ? '\t' : next;
          i += 2;
        } else {
          out += src[i];
          i++;
        }
      }
      if (i < len && src[i] === '"') i++;
      tokens.push({ kind: 'dstr', value: out });
      continue;
    }

    // Velocity reference start inside expression: $var, $!var, ${...}, $!{...}
    if (ch === '$') {
      let quiet = false;
      i++;
      if (i < len && src[i] === '!') {
        quiet = true;
        i++;
      }
      if (i < len && src[i] === '{') {
        // Balanced braces inside ${ ... }
        i++;
        let depth = 1;
        let inner = '';
        let quote: "'" | '"' | null = null;
        while (i < len && depth > 0) {
          const c = src[i];
          if (quote) {
            inner += c;
            if (c === '\\' && i + 1 < len) {
              inner += src[i + 1];
              i += 2;
              continue;
            }
            if (c === quote) quote = null;
            i++;
            continue;
          }
          if (c === "'" || c === '"') {
            quote = c;
            inner += c;
            i++;
            continue;
          }
          if (c === '{') depth++;
          else if (c === '}') {
            depth--;
            if (depth === 0) {
              i++;
              break;
            }
          }
          inner += c;
          i++;
        }
        tokens.push({ kind: 'ref', value: inner.trim(), quiet });
        continue;
      }

      // Bare $ident
      const start = i;
      while (i < len && /[A-Za-z0-9_-]/.test(src[i])) i++;
      const ident = src.slice(start, i);
      tokens.push({ kind: 'ref', value: ident, quiet });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const start = i;
      while (i < len && /[0-9]/.test(src[i])) i++;
      if (i < len && src[i] === '.' && src[i + 1] !== '.' && /[0-9]/.test(src[i + 1] ?? '')) {
        i++;
        while (i < len && /[0-9]/.test(src[i])) i++;
      }
      tokens.push({ kind: 'num', value: src.slice(start, i) });
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_-]/.test(src[i])) i++;
      const word = src.slice(start, i);
      tokens.push({ kind: 'ident', value: word });
      continue;
    }

    // Single-char operators & punctuation
    if ('+-*/%<>!='.includes(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }

    if ('()[].,'.includes(ch)) {
      tokens.push({ kind: 'punct', value: ch });
      i++;
      continue;
    }

    i++;
  }

  tokens.push({ kind: 'eof', value: '' });
  return tokens;
}

function parseExpression(src: string, defaultQuiet = false): ExprNode {
  const tokens = tokenizeExpr(src);
  let pos = 0;

  const peek = () => tokens[pos] ?? { kind: 'eof', value: '' };
  const consume = () => tokens[pos++] ?? { kind: 'eof', value: '' };

  function matchOp(...ops: string[]): string | null {
    const t = peek();
    if ((t.kind === 'op' || t.kind === 'ident') && ops.includes(t.value)) {
      pos++;
      return t.value;
    }
    return null;
  }

  function matchPunct(p: string): boolean {
    const t = peek();
    if (t.kind === 'punct' && t.value === p) {
      pos++;
      return true;
    }
    return false;
  }

  function parseOr(): ExprNode {
    let left = parseAnd();
    while (matchOp('||', 'or')) {
      const right = parseAnd();
      left = { type: 'binary', op: '||', left, right };
    }
    return left;
  }

  function parseAnd(): ExprNode {
    let left = parseEquality();
    while (matchOp('&&', 'and')) {
      const right = parseEquality();
      left = { type: 'binary', op: '&&', left, right };
    }
    return left;
  }

  function parseEquality(): ExprNode {
    let left = parseComparison();
    let op: string | null;
    while ((op = matchOp('==', '!=', 'eq', 'ne'))) {
      const norm = op === 'eq' ? '==' : op === 'ne' ? '!=' : op;
      const right = parseComparison();
      left = { type: 'binary', op: norm, left, right };
    }
    return left;
  }

  function parseComparison(): ExprNode {
    let left = parseAdditive();
    let op: string | null;
    while ((op = matchOp('<', '<=', '>', '>=', 'lt', 'le', 'gt', 'ge'))) {
      const norm =
        op === 'lt' ? '<' : op === 'le' ? '<=' : op === 'gt' ? '>' : op === 'ge' ? '>=' : op;
      const right = parseAdditive();
      left = { type: 'binary', op: norm, left, right };
    }
    return left;
  }

  function parseAdditive(): ExprNode {
    let left = parseMultiplicative();
    let op: string | null;
    while ((op = matchOp('+', '-'))) {
      const right = parseMultiplicative();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  function parseMultiplicative(): ExprNode {
    let left = parseUnary();
    let op: string | null;
    while ((op = matchOp('*', '/', '%'))) {
      const right = parseUnary();
      left = { type: 'binary', op, left, right };
    }
    return left;
  }

  function parseUnary(): ExprNode {
    const op = matchOp('!', 'not', '-');
    if (op) {
      return {
        type: 'unary',
        op: op === '-' ? '-' : '!',
        operand: parseUnary(),
      };
    }
    return parsePostfix();
  }

  function parsePostfix(): ExprNode {
    let node = parsePrimary();
    const quietChain =
      defaultQuiet ||
      (node.type === 'var' && node.quiet) ||
      (node.type === 'member' && node.quiet) ||
      (node.type === 'call' && node.quiet) ||
      (node.type === 'index' && node.quiet);

    while (true) {
      if (matchPunct('.')) {
        const nameTok = consume();
        const propName = nameTok.value;
        if (matchPunct('(')) {
          const args: ExprNode[] = [];
          if (!matchPunct(')')) {
            do {
              args.push(parseOr());
            } while (matchPunct(','));
            matchPunct(')');
          }
          node = { type: 'call', object: node, method: propName, args, quiet: quietChain };
        } else {
          node = { type: 'member', object: node, prop: propName, quiet: quietChain };
        }
      } else if (matchPunct('[')) {
        const idxExpr = parseOr();
        matchPunct(']');
        node = { type: 'index', object: node, index: idxExpr, quiet: quietChain };
      } else {
        break;
      }
    }

    return node;
  }

  function parsePrimary(): ExprNode {
    const t = peek();

    if (t.kind === 'num') {
      pos++;
      return { type: 'literal', value: Number(t.value) };
    }
    if (t.kind === 'str') {
      pos++;
      return { type: 'literal', value: t.value };
    }
    if (t.kind === 'dstr') {
      pos++;
      return { type: 'stringTemplate', raw: t.value };
    }
    if (t.kind === 'ref') {
      pos++;
      const q = Boolean(t.quiet || defaultQuiet);
      // If braced reference contains property/method chain (e.g. payload.ItemDescription.substring(0, 30)), parse it recursively!
      if (/[.(\[]/.test(t.value)) {
        return parseExpression(t.value, q);
      }
      return { type: 'var', name: t.value, quiet: q };
    }
    if (t.kind === 'ident') {
      pos++;
      if (t.value === 'true') return { type: 'literal', value: true };
      if (t.value === 'false') return { type: 'literal', value: false };
      if (t.value === 'null') return { type: 'literal', value: null };
      // Bare root inside ${payload.LpnId}
      return { type: 'var', name: t.value, quiet: defaultQuiet };
    }
    if (matchPunct('(')) {
      const inner = parseOr();
      matchPunct(')');
      return inner;
    }
    if (matchPunct('[')) {
      if (matchPunct(']')) return { type: 'array', items: [] };
      const first = parseOr();
      if (matchOp('..')) {
        const end = parseOr();
        matchPunct(']');
        return { type: 'range', start: first, end };
      }
      const items = [first];
      while (matchPunct(',')) {
        items.push(parseOr());
      }
      matchPunct(']');
      return { type: 'array', items };
    }

    pos++;
    return { type: 'literal', value: undefined };
  }

  return parseOr();
}

function isTruthy(val: unknown): boolean {
  if (val === null || val === undefined || val === false) return false;
  if (typeof val === 'string') return val.length > 0;
  if (typeof val === 'number') return !Number.isNaN(val) && val !== 0;
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

function safeCallMethod(
  target: unknown,
  method: string,
  args: unknown[],
  quiet: boolean
): unknown {
  // Handle null/undefined safely for Velocity quiet references ($!{payload.Foo.length()})
  if (target === null || target === undefined) {
    if (method === 'length' || method === 'size') return 0;
    if (method === 'isEmpty') return true;
    if (method === 'split') return [];
    if (
      method === 'substring' ||
      method === 'trim' ||
      method === 'toUpperCase' ||
      method === 'toLowerCase' ||
      method === 'replace' ||
      method === 'replaceAll' ||
      method === 'toString'
    ) {
      return quiet ? '' : undefined;
    }
    if (
      method === 'equals' ||
      method === 'equalsIgnoreCase' ||
      method === 'contains' ||
      method === 'startsWith' ||
      method === 'endsWith'
    ) {
      return false;
    }
    return undefined;
  }

  // Built-in DocumentTranslator / math / esc helpers
  if (typeof target === 'object' && target !== null) {
    const obj = target as Record<string, unknown>;
    if (obj.__isBuiltinTranslator) {
      if (method === 'getI18NValue' || method === 'getValue' || method === 'translate') {
        const fn = obj[method] as (k: unknown) => string;
        return fn(args[0]);
      }
      return '';
    }
    if (obj.__isBuiltinMath) {
      const a = Number(args[0] ?? 0);
      const b = Number(args[1] ?? 0);
      if (method === 'abs') return Math.abs(a);
      if (method === 'ceil') return Math.ceil(a);
      if (method === 'floor') return Math.floor(a);
      if (method === 'round') return Math.round(a);
      if (method === 'min') return Math.min(a, b);
      if (method === 'max') return Math.max(a, b);
      if (method === 'add') return a + b;
      if (method === 'sub') return a - b;
      if (method === 'mul') return a * b;
      if (method === 'div') return b === 0 ? 0 : a / b;
      if (method === 'toInteger') return Math.trunc(a);
      if (method === 'toDouble') return Number(args[0] ?? 0);
      return 0;
    }
  }

  // Array / List / org.json.JSONArray methods
  if (Array.isArray(target)) {
    const atIndex = (idxArg: unknown) => {
      const idx = Math.trunc(Number(idxArg ?? 0));
      return Number.isInteger(idx) && idx >= 0 && idx < target.length ? target[idx] : undefined;
    };
    switch (method) {
      case 'size':
      case 'length':
        return target.length;
      case 'isEmpty':
        return target.length === 0;
      case 'get':
      case 'opt':
      case 'getJSONObject':
      case 'optJSONObject':
      case 'getJSONArray':
      case 'optJSONArray':
        return atIndex(args[0]);
      case 'getString':
      case 'optString': {
        const v = atIndex(args[0]);
        return v === undefined || v === null ? String(args[1] ?? '') : String(v);
      }
      case 'getInt':
      case 'optInt':
      case 'getLong':
      case 'optLong': {
        const v = atIndex(args[0]);
        const n = Number(v);
        return v === undefined || v === null || Number.isNaN(n)
          ? Math.trunc(Number(args[1] ?? 0))
          : Math.trunc(n);
      }
      case 'getDouble':
      case 'optDouble': {
        const v = atIndex(args[0]);
        const n = Number(v);
        return v === undefined || v === null || Number.isNaN(n) ? Number(args[1] ?? 0) : n;
      }
      case 'getBoolean':
      case 'optBoolean': {
        const v = atIndex(args[0]);
        return v === undefined || v === null ? Boolean(args[1] ?? false) : Boolean(v);
      }
      case 'contains':
        return target.includes(args[0]);
      case 'join':
        return target.map((v) => String(v ?? '')).join(String(args[0] ?? ','));
      default:
        return undefined;
    }
  }

  // Plain Object / Map / org.json.JSONObject methods
  if (typeof target === 'object') {
    const rec = target as Record<string, unknown>;
    const byKey = (keyArg: unknown) => {
      const k = String(keyArg ?? '');
      if (FORBIDDEN_PROPS.has(k)) return undefined;
      return Object.prototype.hasOwnProperty.call(rec, k) ? rec[k] : undefined;
    };
    switch (method) {
      case 'get':
      case 'opt':
      case 'getJSONObject':
      case 'optJSONObject':
      case 'getJSONArray':
      case 'optJSONArray':
        return byKey(args[0]);
      case 'getString':
      case 'optString': {
        const v = byKey(args[0]);
        return v === undefined || v === null ? String(args[1] ?? '') : String(v);
      }
      case 'getInt':
      case 'optInt':
      case 'getLong':
      case 'optLong': {
        const v = byKey(args[0]);
        const n = Number(v);
        return v === undefined || v === null || Number.isNaN(n)
          ? Math.trunc(Number(args[1] ?? 0))
          : Math.trunc(n);
      }
      case 'getDouble':
      case 'optDouble': {
        const v = byKey(args[0]);
        const n = Number(v);
        return v === undefined || v === null || Number.isNaN(n) ? Number(args[1] ?? 0) : n;
      }
      case 'getBoolean':
      case 'optBoolean': {
        const v = byKey(args[0]);
        return v === undefined || v === null ? Boolean(args[1] ?? false) : Boolean(v);
      }
      case 'containsKey':
      case 'has': {
        const k = String(args[0] ?? '');
        return !FORBIDDEN_PROPS.has(k) && Object.prototype.hasOwnProperty.call(rec, k);
      }
      case 'size':
      case 'length':
        return Object.keys(rec).length;
      case 'isEmpty':
        return Object.keys(rec).length === 0;
      case 'keySet':
        return Object.keys(rec);
      case 'toString':
        return JSON.stringify(rec);
      default:
        return undefined;
    }
  }

  // Java Number methods (e.g. $!{payload.TotalLpnQty.intValue()}, $!{lpn_detail.ItemQuantity.intValue()})
  if (
    method === 'intValue' ||
    method === 'longValue' ||
    method === 'shortValue' ||
    method === 'byteValue'
  ) {
    const n = Number(target);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  }
  if (method === 'doubleValue' || method === 'floatValue') {
    const n = Number(target);
    return Number.isFinite(n) ? n : 0;
  }

  // String & Number-as-String Java/Velocity methods
  const str = String(target);
  switch (method) {
    case 'length':
      return str.length;
    case 'isEmpty':
      return str.length === 0;
    case 'trim':
      return str.trim();
    case 'toUpperCase':
      return str.toUpperCase();
    case 'toLowerCase':
      return str.toLowerCase();
    case 'substring': {
      const start = Math.max(0, Math.min(str.length, Math.trunc(Number(args[0] ?? 0))));
      if (args.length < 2 || args[1] === undefined) {
        return str.substring(start);
      }
      const end = Math.max(start, Math.min(str.length, Math.trunc(Number(args[1]))));
      return str.substring(start, end);
    }
    case 'charAt': {
      const idx = Math.trunc(Number(args[0] ?? 0));
      return idx >= 0 && idx < str.length ? str.charAt(idx) : '';
    }
    case 'contains':
      return str.includes(String(args[0] ?? ''));
    case 'startsWith':
      return str.startsWith(String(args[0] ?? ''));
    case 'endsWith':
      return str.endsWith(String(args[0] ?? ''));
    case 'indexOf':
      return str.indexOf(String(args[0] ?? ''));
    case 'lastIndexOf':
      return str.lastIndexOf(String(args[0] ?? ''));
    case 'equals':
      return str === String(args[0] ?? '');
    case 'equalsIgnoreCase':
      return str.toLowerCase() === String(args[0] ?? '').toLowerCase();
    case 'replace': {
      const search = String(args[0] ?? '');
      const repl = String(args[1] ?? '');
      return search ? str.split(search).join(repl) : str;
    }
    case 'replaceAll': {
      const pattern = String(args[0] ?? '');
      const repl = String(args[1] ?? '');
      if (!pattern || pattern.length > 80) return str;
      try {
        return str.replace(new RegExp(pattern, 'g'), repl);
      } catch {
        return str.split(pattern).join(repl);
      }
    }
    case 'split': {
      const sep = String(args[0] ?? ',');
      if (!sep) return [str];
      if (sep.length <= 40 && /[\\^$*+?.()|[\]{}]/.test(sep)) {
        try {
          return str.split(new RegExp(sep));
        } catch {
          return str.split(sep);
        }
      }
      return str.split(sep);
    }
    case 'concat':
      return str + String(args[0] ?? '');
    case 'toString':
      return str;
    default:
      return undefined;
  }
}

function getSafeProp(target: unknown, prop: string): unknown {
  if (target === null || target === undefined || FORBIDDEN_PROPS.has(prop)) {
    return undefined;
  }
  if (typeof target === 'string' && prop === 'length') {
    return target.length;
  }
  if (Array.isArray(target)) {
    if (prop === 'length' || prop === 'size') return target.length;
    const idx = Number(prop);
    if (Number.isInteger(idx) && idx >= 0 && idx < target.length) return target[idx];
    return undefined;
  }
  if (typeof target === 'object') {
    const rec = target as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(rec, prop)) {
      return rec[prop];
    }
    // Java Bean getter fallback: e.g. $payload.itemId vs ItemId (case-insensitive single fallback)
    const lowerProp = prop.toLowerCase();
    for (const k of Object.keys(rec)) {
      if (k.toLowerCase() === lowerProp) {
        return rec[k];
      }
    }
  }
  return undefined;
}

function evalExpr(node: ExprNode, env: Record<string, unknown>): unknown {
  switch (node.type) {
    case 'literal':
      return node.value;

    case 'stringTemplate':
      return interpolateDoubleQuoted(node.raw, env);

    case 'array':
      return node.items.map((item) => evalExpr(item, env));

    case 'range': {
      const start = Math.trunc(Number(evalExpr(node.start, env) ?? 0));
      const end = Math.trunc(Number(evalExpr(node.end, env) ?? 0));
      const arr: number[] = [];
      const step = start <= end ? 1 : -1;
      for (let v = start; step > 0 ? v <= end : v >= end; v += step) {
        arr.push(v);
        if (arr.length >= MAX_LOOP_ITERATIONS) break;
      }
      return arr;
    }

    case 'var': {
      if (FORBIDDEN_PROPS.has(node.name)) return undefined;
      return Object.prototype.hasOwnProperty.call(env, node.name)
        ? env[node.name]
        : undefined;
    }

    case 'member': {
      const obj = evalExpr(node.object, env);
      return getSafeProp(obj, node.prop);
    }

    case 'index': {
      const obj = evalExpr(node.object, env);
      const idx = evalExpr(node.index, env);
      if (obj === null || obj === undefined) return undefined;
      if (Array.isArray(obj)) {
        const n = Number(idx);
        return Number.isInteger(n) && n >= 0 && n < obj.length ? obj[n] : undefined;
      }
      return getSafeProp(obj, String(idx ?? ''));
    }

    case 'call': {
      const obj = evalExpr(node.object, env);
      const args = node.args.map((a) => evalExpr(a, env));
      return safeCallMethod(obj, node.method, args, node.quiet);
    }

    case 'unary': {
      const v = evalExpr(node.operand, env);
      if (node.op === '!') return !isTruthy(v);
      return -Number(v ?? 0);
    }

    case 'binary': {
      if (node.op === '&&') {
        return isTruthy(evalExpr(node.left, env)) && isTruthy(evalExpr(node.right, env));
      }
      if (node.op === '||') {
        return isTruthy(evalExpr(node.left, env)) || isTruthy(evalExpr(node.right, env));
      }
      const l = evalExpr(node.left, env);
      const r = evalExpr(node.right, env);
      switch (node.op) {
        case '==':
          if (l === r) return true;
          if ((l === null || l === undefined) && (r === null || r === undefined)) return true;
          if (typeof l === 'number' && typeof r === 'string' && r.trim() !== '') {
            return l === Number(r);
          }
          if (typeof r === 'number' && typeof l === 'string' && l.trim() !== '') {
            return Number(l) === r;
          }
          return String(l ?? '') === String(r ?? '') && l !== undefined && r !== undefined;
        case '!=':
          return !evalExpr({ type: 'binary', op: '==', left: node.left, right: node.right }, env);
        case '<':
          return Number(l ?? 0) < Number(r ?? 0);
        case '<=':
          return Number(l ?? 0) <= Number(r ?? 0);
        case '>':
          return Number(l ?? 0) > Number(r ?? 0);
        case '>=':
          return Number(l ?? 0) >= Number(r ?? 0);
        case '+':
          if (typeof l === 'string' || typeof r === 'string') {
            return String(l ?? '') + String(r ?? '');
          }
          return Number(l ?? 0) + Number(r ?? 0);
        case '-':
          return Number(l ?? 0) - Number(r ?? 0);
        case '*':
          return Number(l ?? 0) * Number(r ?? 0);
        case '/': {
          const num = Number(l ?? 0);
          const denom = Number(r ?? 0);
          if (denom === 0) return 0;
          // Apache Velocity / Java performs integer division when both operands are integers
          if (Number.isInteger(num) && Number.isInteger(denom)) {
            return Math.trunc(num / denom);
          }
          return num / denom;
        }
        case '%': {
          const denom = Number(r ?? 0);
          return denom === 0 ? 0 : Number(l ?? 0) % denom;
        }
        default:
          return undefined;
      }
    }
  }
}

function interpolateDoubleQuoted(raw: string, env: Record<string, unknown>): string {
  if (!raw.includes('$')) return raw;
  return renderInlineText(raw, env);
}

// ============================================================================
// Template Block Parser & Renderer
// ============================================================================

type TemplateNode =
  | { kind: 'text'; text: string; startLine: number }
  | { kind: 'set'; varName: string; exprSrc: string }
  | { kind: 'if'; branches: { condSrc: string | null; body: TemplateNode[] }[] }
  | { kind: 'foreach'; varName: string; listExprSrc: string; body: TemplateNode[] }
  | { kind: 'break' };

function stripVelocityComments(source: string): string {
  // Remove block comments #* ... *# while preserving exact newline counts for line mapping
  let out = source.replace(/#\*[\s\S]*?\*#/g, (m) => m.replace(/[^\n]/g, ''));
  // Remove line comments ## ... (preserves trailing newline automatically)
  out = out.replace(/(^|[ \t])##[^\r\n]*/gm, '$1');
  return out;
}

function buildSourceLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') starts.push(i + 1);
  }
  return starts;
}

function offsetToSourceLine(lineStarts: number[], offset: number): number {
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

function readBalancedParens(src: string, openIndex: number): { content: string; endIndex: number } | null {
  if (src[openIndex] !== '(') return null;
  let i = openIndex + 1;
  let depth = 1;
  let quote: "'" | '"' | null = null;
  const len = src.length;

  while (i < len && depth > 0) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(openIndex + 1, i), endIndex: i + 1 };
      }
    }
    i++;
  }

  return null;
}

function readBalancedBrackets(
  src: string,
  openIndex: number
): { content: string; endIndex: number } | null {
  if (src[openIndex] !== '[') return null;
  let i = openIndex + 1;
  let depth = 1;
  let quote: "'" | '"' | null = null;
  const len = src.length;

  while (i < len && depth > 0) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return { content: src.slice(openIndex + 1, i), endIndex: i + 1 };
      }
    }
    i++;
  }

  return null;
}

interface DirectiveMatch {
  name: 'if' | 'elseif' | 'else' | 'end' | 'set' | 'foreach' | 'break';
  start: number;
  end: number;
  arg?: string;
}

function findNextDirective(src: string, fromIndex: number): DirectiveMatch | null {
  const regex =
    /#(?:\{(if|elseif|else|end|set|foreach|break)\}|(if|elseif|else|end|set|foreach|break)\b)/gi;
  regex.lastIndex = fromIndex;

  let m: RegExpExecArray | null;
  while ((m = regex.exec(src)) !== null) {
    const name = (m[1] || m[2]).toLowerCase() as DirectiveMatch['name'];
    const start = m.index;
    let end = regex.lastIndex;

    if (name === 'if' || name === 'elseif' || name === 'set' || name === 'foreach') {
      let j = end;
      while (j < src.length && /[ \t]/.test(src[j])) j++;
      if (src[j] !== '(') continue;
      const paren = readBalancedParens(src, j);
      if (!paren) continue;
      end = paren.endIndex;
      return { name, start, end, arg: paren.content.trim() };
    }

    return { name, start, end };
  }

  return null;
}

function consumeDirectiveLineBreak(src: string, directiveStart: number, directiveEnd: number): {
  trimLeadingWs: number;
  nextIndex: number;
} {
  // Check if only spaces/tabs precede the directive on its line
  let lineStart = directiveStart;
  while (lineStart > 0 && (src[lineStart - 1] === ' ' || src[lineStart - 1] === '\t')) {
    lineStart--;
  }
  const atLineStart = lineStart === 0 || src[lineStart - 1] === '\n' || src[lineStart - 1] === '\r';

  let j = directiveEnd;
  while (j < src.length && (src[j] === ' ' || src[j] === '\t')) j++;
  const atLineEnd = j >= src.length || src[j] === '\n' || src[j] === '\r';

  if (atLineStart && atLineEnd) {
    let next = j;
    if (src[next] === '\r' && src[next + 1] === '\n') next += 2;
    else if (src[next] === '\n' || src[next] === '\r') next += 1;
    return { trimLeadingWs: directiveStart - lineStart, nextIndex: next };
  }

  return { trimLeadingWs: 0, nextIndex: directiveEnd };
}

function parseTemplateNodes(
  src: string,
  startIdx: number,
  stopOn: Set<string>,
  lineStarts: number[],
  depth = 0
): { nodes: TemplateNode[]; nextIdx: number; stoppedBy: DirectiveMatch | null } {
  if (depth > MAX_NESTING_DEPTH) {
    throw new Error('Aninhamento máximo de diretivas Velocity excedido.');
  }

  const nodes: TemplateNode[] = [];
  let cursor = startIdx;

  while (cursor < src.length) {
    const dir = findNextDirective(src, cursor);
    if (!dir) {
      if (cursor < src.length) {
        nodes.push({
          kind: 'text',
          text: src.slice(cursor),
          startLine: offsetToSourceLine(lineStarts, cursor),
        });
      }
      return { nodes, nextIdx: src.length, stoppedBy: null };
    }

    const { trimLeadingWs, nextIndex } = consumeDirectiveLineBreak(src, dir.start, dir.end);
    const textEnd = Math.max(cursor, dir.start - trimLeadingWs);
    if (textEnd > cursor) {
      nodes.push({
        kind: 'text',
        text: src.slice(cursor, textEnd),
        startLine: offsetToSourceLine(lineStarts, cursor),
      });
    }

    if (stopOn.has(dir.name)) {
      return { nodes, nextIdx: nextIndex, stoppedBy: dir };
    }

    if (dir.name === 'set') {
      const arg = dir.arg ?? '';
      const eqIdx = arg.indexOf('=');
      if (eqIdx !== -1) {
        const lhs = arg.slice(0, eqIdx).trim();
        const rhs = arg.slice(eqIdx + 1).trim();
        const varName = lhs.replace(/^\$!?\{?/, '').replace(/\}$/, '').trim();
        if (varName) {
          nodes.push({ kind: 'set', varName, exprSrc: rhs });
        }
      }
      cursor = nextIndex;
      continue;
    }

    if (dir.name === 'break') {
      nodes.push({ kind: 'break' });
      cursor = nextIndex;
      continue;
    }

    if (dir.name === 'if') {
      const branches: { condSrc: string | null; body: TemplateNode[] }[] = [];
      let currentCond: string | null = dir.arg ?? 'false';
      let bodyCursor = nextIndex;

      while (true) {
        const parsed = parseTemplateNodes(
          src,
          bodyCursor,
          new Set(['elseif', 'else', 'end']),
          lineStarts,
          depth + 1
        );
        branches.push({ condSrc: currentCond, body: parsed.nodes });

        if (!parsed.stoppedBy) {
          throw new Error('Bloco #if sem #end correspondente.');
        }

        if (parsed.stoppedBy.name === 'elseif') {
          currentCond = parsed.stoppedBy.arg ?? 'false';
          bodyCursor = parsed.nextIdx;
        } else if (parsed.stoppedBy.name === 'else') {
          currentCond = null;
          bodyCursor = parsed.nextIdx;
        } else {
          cursor = parsed.nextIdx;
          break;
        }
      }

      nodes.push({ kind: 'if', branches });
      continue;
    }

    if (dir.name === 'foreach') {
      const arg = dir.arg ?? '';
      const match = arg.match(/^\$([A-Za-z_][A-Za-z0-9_-]*)\s+in\s+([\s\S]+)$/i);
      const parsed = parseTemplateNodes(src, nextIndex, new Set(['end']), lineStarts, depth + 1);
      if (!parsed.stoppedBy) {
        throw new Error('Bloco #foreach sem #end correspondente.');
      }
      if (match) {
        nodes.push({
          kind: 'foreach',
          varName: match[1],
          listExprSrc: match[2].trim(),
          body: parsed.nodes,
        });
      }
      cursor = parsed.nextIdx;
      continue;
    }

    // Stray #else/#elseif/#end ignored safely
    cursor = nextIndex;
  }

  return { nodes, nextIdx: cursor, stoppedBy: null };
}

function renderInlineText(text: string, env: Record<string, unknown>): string {
  if (!text.includes('$')) return text;

  let out = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    if (text[i] !== '$') {
      out += text[i];
      i++;
      continue;
    }

    // Escaped \$
    if (i > 0 && text[i - 1] === '\\') {
      out = out.slice(0, -1) + '$';
      i++;
      continue;
    }

    const start = i;
    i++;
    let quiet = false;
    if (i < len && text[i] === '!') {
      quiet = true;
      i++;
    }

    // Formal braced reference: ${...} or $!{...}
    if (i < len && text[i] === '{') {
      i++;
      let depth = 1;
      let inner = '';
      let quote: "'" | '"' | null = null;
      while (i < len && depth > 0) {
        const c = text[i];
        if (quote) {
          inner += c;
          if (c === '\\' && i + 1 < len) {
            inner += text[i + 1];
            i += 2;
            continue;
          }
          if (c === quote) quote = null;
          i++;
          continue;
        }
        if (c === "'" || c === '"') {
          quote = c;
          inner += c;
          i++;
          continue;
        }
        if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        inner += c;
        i++;
      }

      if (depth === 0 && inner.trim().length > 0) {
        const expr = parseExpression(inner.trim(), quiet);
        const val = evalExpr(expr, env);
        if (val === undefined || val === null) {
          out += quiet ? '' : text.slice(start, i);
        } else {
          out += String(val);
        }
      } else {
        out += text.slice(start, i);
      }
      continue;
    }

    // Shorthand reference: $ident(.prop|.method(...)|[index])*
    if (i < len && /[A-Za-z_]/.test(text[i])) {
      let end = i;
      while (end < len && /[A-Za-z0-9_-]/.test(text[end])) end++;

      // Continue scanning dotted properties, method calls, and array/map indexing ([...])
      while (end < len) {
        if (text[end] === '.' && /[A-Za-z_]/.test(text[end + 1] ?? '')) {
          end++;
          while (end < len && /[A-Za-z0-9_-]/.test(text[end])) end++;
          if (text[end] === '(') {
            const p = readBalancedParens(text, end);
            if (p) {
              end = p.endIndex;
            } else {
              break;
            }
          }
          continue;
        }
        if (text[end] === '[') {
          const b = readBalancedBrackets(text, end);
          if (b) {
            end = b.endIndex;
            continue;
          }
        }
        break;
      }

      // Do not consume legacy $VAR$ placeholder if immediately closed by '$' and not in env
      const rawExpr = text.slice(i, end);
      const isLegacyDollarToken =
        !quiet && text[end] === '$' && !rawExpr.includes('.') && !rawExpr.includes('[');
      const expr = parseExpression(rawExpr, quiet);
      const val = evalExpr(expr, env);

      if (val === undefined || val === null) {
        if (isLegacyDollarToken) {
          out += text.slice(start, end + 1);
          i = end + 1;
        } else {
          out += quiet ? '' : text.slice(start, end);
          i = end;
        }
      } else {
        out += String(val);
        i = end;
      }
      continue;
    }

    // Literal '$'
    out += text.slice(start, i);
  }

  return out;
}

interface ExecutionState {
  output: string;
  lineMap: number[];
  currentLineIdx: number;
  broken: boolean;
}

function appendTextWithLineMap(
  rawText: string,
  startLine: number,
  env: Record<string, unknown>,
  state: ExecutionState
): void {
  const rawLines = rawText.split('\n');
  for (let i = 0; i < rawLines.length; i++) {
    const origLine = startLine + i;
    const isLastFragment = i === rawLines.length - 1;
    const rendered = renderInlineText(rawLines[i], env);

    if (rendered.length > 0) {
      const renderedParts = rendered.split('\n');
      for (let p = 0; p < renderedParts.length; p++) {
        if (state.lineMap[state.currentLineIdx] === undefined) {
          state.lineMap[state.currentLineIdx] = origLine;
        }
        state.output += renderedParts[p];
        if (p < renderedParts.length - 1) {
          state.output += '\n';
          state.currentLineIdx++;
        }
      }
    }

    if (!isLastFragment) {
      if (state.lineMap[state.currentLineIdx] === undefined) {
        state.lineMap[state.currentLineIdx] = origLine;
      }
      state.output += '\n';
      state.currentLineIdx++;
    }
  }
}

function executeNodes(
  nodes: TemplateNode[],
  env: Record<string, unknown>,
  state: ExecutionState
): void {
  for (const node of nodes) {
    if (state.broken || state.output.length > MAX_OUTPUT_CHARS) return;

    switch (node.kind) {
      case 'text':
        appendTextWithLineMap(node.text, node.startLine, env, state);
        break;

      case 'set': {
        if (!FORBIDDEN_PROPS.has(node.varName)) {
          const val = evalExpr(parseExpression(node.exprSrc, false), env);
          if (val === null || (val === undefined && /^\$!?\{?null\}?$/.test(node.exprSrc))) {
            env[node.varName] = null;
          } else {
            env[node.varName] = val === undefined ? '' : val;
          }
        }
        break;
      }

      case 'break':
        state.broken = true;
        return;

      case 'if': {
        for (const branch of node.branches) {
          if (branch.condSrc === null) {
            executeNodes(branch.body, env, state);
            break;
          }
          const condVal = evalExpr(parseExpression(branch.condSrc, false), env);
          if (isTruthy(condVal)) {
            executeNodes(branch.body, env, state);
            break;
          }
        }
        break;
      }

      case 'foreach': {
        const listVal = evalExpr(parseExpression(node.listExprSrc, false), env);
        const items: unknown[] = Array.isArray(listVal)
          ? listVal
          : listVal && typeof listVal === 'object'
            ? Object.values(listVal as Record<string, unknown>)
            : [];
        const prevItem = env[node.varName];
        const prevForeach = env.foreach;
        const prevVelocityCount = env.velocityCount;
        const prevVelocityHasNext = env.velocityHasNext;
        const limit = Math.min(items.length, MAX_LOOP_ITERATIONS);

        for (let idx = 0; idx < limit; idx++) {
          env[node.varName] = items[idx];
          env.velocityCount = idx + 1;
          env.velocityHasNext = idx < limit - 1;
          env.foreach = {
            index: idx,
            count: idx + 1,
            first: idx === 0,
            last: idx === limit - 1,
            hasNext: idx < limit - 1,
            parent: prevForeach,
          };
          executeNodes(node.body, env, state);
          if (state.broken) {
            state.broken = false;
            break;
          }
        }

        if (prevItem === undefined) delete env[node.varName];
        else env[node.varName] = prevItem;
        if (prevForeach === undefined) delete env.foreach;
        else env.foreach = prevForeach;
        if (prevVelocityCount === undefined) delete env.velocityCount;
        else env.velocityCount = prevVelocityCount;
        if (prevVelocityHasNext === undefined) delete env.velocityHasNext;
        else env.velocityHasNext = prevVelocityHasNext;
        break;
      }
    }
  }
}

function buildContextFromJsonItem(rawObj: Record<string, unknown>): Record<string, unknown> {
  const i18nOverrides =
    rawObj.i18n && typeof rawObj.i18n === 'object' && !Array.isArray(rawObj.i18n)
      ? (rawObj.i18n as Record<string, unknown>)
      : rawObj.DocumentTranslator &&
          typeof rawObj.DocumentTranslator === 'object' &&
          !Array.isArray(rawObj.DocumentTranslator)
        ? (rawObj.DocumentTranslator as Record<string, unknown>)
        : undefined;

  const hasExplicitPayload =
    Object.prototype.hasOwnProperty.call(rawObj, 'payload') &&
    rawObj.payload !== null &&
    typeof rawObj.payload === 'object';

  const payload = hasExplicitPayload ? rawObj.payload : rawObj;
  const translator = createDocumentTranslator(i18nOverrides);

  const env: Record<string, unknown> = {
    Engine: 'Velocity',
    Version: 'MAWM',
    DeviceType: 'ZEBRA',
    DocumentTranslator: translator,
    translator,
    math: { __isBuiltinMath: true },
    ...rawObj,
    payload,
  };

  // Ensure built-in translator isn't overwritten by a plain JSON i18n map
  env.DocumentTranslator = translator;
  return env;
}

/**
 * Evaluates an Apache Velocity ZPL template against a JSON payload (object or array of objects).
 */
export function renderVelocityTemplate(
  template: string,
  rawJson: string
): VelocityRenderResult {
  if (!isVelocityTemplate(template)) {
    return {
      output: template,
      lineMap: [],
      usedVelocity: false,
      jsonError: null,
      velocityError: null,
      batchCount: 1,
    };
  }

  let parsedJson: unknown = {};
  if (rawJson.trim().length > 0) {
    try {
      parsedJson = JSON.parse(rawJson);
    } catch (err) {
      return {
        output: template,
        lineMap: [],
        usedVelocity: true,
        jsonError:
          err instanceof Error ? `JSON inválido: ${err.message}` : 'JSON inválido.',
        velocityError: null,
        batchCount: 1,
      };
    }
  }

  let ast: TemplateNode[];
  try {
    const cleaned = stripVelocityComments(template);
    const lineStarts = buildSourceLineStarts(cleaned);
    ast = parseTemplateNodes(cleaned, 0, new Set(), lineStarts).nodes;
  } catch (err) {
    return {
      output: template,
      lineMap: [],
      usedVelocity: true,
      jsonError: null,
      velocityError:
        err instanceof Error ? err.message : 'Erro de sintaxe Apache Velocity.',
      batchCount: 1,
    };
  }

  try {
    if (Array.isArray(parsedJson) && parsedJson.length > 0) {
      const limited = parsedJson.slice(0, 50);
      const outputs: string[] = [];
      const combinedLineMap: number[] = [];

      for (let i = 0; i < limited.length; i++) {
        const item = limited[i];
        const rec =
          item && typeof item === 'object' && !Array.isArray(item)
            ? (item as Record<string, unknown>)
            : {};
        const env = buildContextFromJsonItem(rec);
        const state: ExecutionState = { output: '', lineMap: [], currentLineIdx: 0, broken: false };
        executeNodes(ast, env, state);

        const outLines = state.output.split('\n');
        const normalizedMap = outLines.map((_, idx) => state.lineMap[idx] ?? 1);
        if (i > 0) {
          combinedLineMap.push(1);
        }
        outputs.push(state.output);
        combinedLineMap.push(...normalizedMap);
      }

      return {
        output: outputs.join('\n\n'),
        lineMap: combinedLineMap,
        usedVelocity: true,
        jsonError: null,
        velocityError: null,
        batchCount: limited.length,
      };
    }

    const rec =
      parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)
        ? (parsedJson as Record<string, unknown>)
        : {};
    const env = buildContextFromJsonItem(rec);
    const state: ExecutionState = { output: '', lineMap: [], currentLineIdx: 0, broken: false };
    executeNodes(ast, env, state);

    const outLines = state.output.split('\n');
    const normalizedMap = outLines.map((_, idx) => state.lineMap[idx] ?? 1);

    return {
      output: state.output,
      lineMap: normalizedMap,
      usedVelocity: true,
      jsonError: null,
      velocityError: null,
      batchCount: 1,
    };
  } catch (err) {
    return {
      output: template,
      lineMap: [],
      usedVelocity: true,
      jsonError: null,
      velocityError:
        err instanceof Error ? err.message : 'Erro ao avaliar expressão Velocity.',
      batchCount: 1,
    };
  }
}

// ============================================================================
// Automatic Manhattan Active JSON Payload Generator from Velocity Template
// ============================================================================

function setNestedPath(root: Record<string, unknown>, path: string[], value: unknown) {
  let curr = root;
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (FORBIDDEN_PROPS.has(key)) return;
    if (!curr[key] || typeof curr[key] !== 'object' || Array.isArray(curr[key])) {
      curr[key] = {};
    }
    curr = curr[key] as Record<string, unknown>;
  }
  const leaf = path[path.length - 1];
  if (leaf && !FORBIDDEN_PROPS.has(leaf) && curr[leaf] === undefined) {
    curr[leaf] = value;
  }
}

function suggestVelocityFieldValue(leafKey: string, mode: 'normal' | 'stress'): unknown {
  const k = leafKey.toLowerCase();
  if (k === 'epczeb') return '';
  if (k.includes('quantity') || k === 'qty' || k.includes('lpnquantity')) {
    return mode === 'stress' ? 1250 : 48;
  }
  if (k.includes('destinationlocation') || k.includes('locationid')) {
    return mode === 'stress' ? 'CD02-R14-P08-N04-A02' : 'A-04-02-01';
  }
  if (k.includes('manufacturingdate')) {
    return '15/12/2026';
  }
  if (k.includes('expirydate') || k.includes('expirationdate')) {
    return '30/06/2028';
  }
  if (k.includes('manufacturingfacility')) {
    return mode === 'stress' ? 'mixed' : 'FAB-SP02';
  }
  if (k.includes('vendor')) {
    return mode === 'stress' ? 'FORN-99482-BR' : 'VEND-4082';
  }
  if (k.includes('asn')) {
    return mode === 'stress' ? 'ASN-2026-00098412' : 'ASN-004821';
  }
  if (k.includes('purchaseorder')) {
    return mode === 'stress' ? 'PO-2026-000904812' : 'PO-884120';
  }
  if (k.includes('batch')) {
    return mode === 'stress' ? 'LT2026-BR-SP04-9988' : 'L26-8841A';
  }
  if (k.includes('itemdescription')) {
    return mode === 'stress'
      ? 'CONJUNTO SENSOR OPTICO INDUSTRIAL XR-420 ALTA PRECISAO 24V'
      : 'CAIXA SENSOR OPTICO INDUSTRIAL XR-420 24V';
  }
  if (k === 'itemid') {
    return mode === 'stress' ? 'multi_sku' : 'SKU-40291';
  }
  if (k === 'lpnid') {
    return mode === 'stress' ? 'LPN000084920199' : 'LPN0000849201';
  }
  return suggestSampleValue(leafKey, mode);
}

/**
 * Inspects a Velocity template and automatically builds a clean, ready-to-edit JSON payload
 * containing every `payload.*` field referenced in the template.
 */
export function buildSampleVelocityJson(
  template: string,
  mode: 'normal' | 'stress' = 'normal'
): string {
  const payload: Record<string, unknown> = {};
  const knownMethods = new Set([
    'length',
    'substring',
    'trim',
    'toUpperCase',
    'toLowerCase',
    'size',
    'isEmpty',
    'equals',
    'equalsIgnoreCase',
    'contains',
    'startsWith',
    'endsWith',
    'replace',
    'replaceAll',
    'split',
    'toString',
    'get',
    'getJSONObject',
    'optJSONObject',
    'getJSONArray',
    'optJSONArray',
    'getString',
    'optString',
    'getInt',
    'optInt',
    'getDouble',
    'optDouble',
    'intValue',
    'longValue',
    'doubleValue',
    'floatValue',
  ]);

  // Match payload.Foo.Bar references
  const pathRegex = /\bpayload((?:\.[A-Za-z_][A-Za-z0-9_]*)+)/g;
  let m: RegExpExecArray | null;
  while ((m = pathRegex.exec(template)) !== null) {
    const segments = m[1].slice(1).split('.');
    // Strip trailing method names (e.g. payload.ItemDescription.length -> ['ItemDescription'])
    while (segments.length > 0 && knownMethods.has(segments[segments.length - 1])) {
      segments.pop();
    }
    if (segments.length > 0) {
      const leaf = segments[segments.length - 1];
      setNestedPath(payload, segments, suggestVelocityFieldValue(leaf, mode));
    }
  }

  // Fallback sample if no payload.* references were found yet
  if (Object.keys(payload).length === 0) {
    payload.LpnId = 'LPN0000849201';
    payload.ItemId = 'SKU-40291';
    payload.ItemDescription = 'CAIXA SENSOR OPTICO INDUSTRIAL XR-420';
    payload.LpnQuantity = 48;
  }

  const root: Record<string, unknown> = {
    Engine: 'Velocity',
    Version: '24.2',
    DeviceType: 'ZEBRA',
    payload,
  };

  return JSON.stringify(root, null, 2);
}
