import type { WmsVariable } from './types';

export interface ExcelParseResult {
  mode: 'header-table' | 'key-value' | 'positional';
  rows: Record<string, string>[];
  matchedTokens: string[];
  unmatchedHeaders: string[];
  rowCount: number;
}

/**
 * Normalizes a header or variable name for resilient matching across Excel, SQL/MOCA, and ZPL:
 * strips WMS delimiters ({{}}, {}, ~~, @@, %%, $$, <<>>), drops JDA length suffix (,30),
 * removes accents, and lowercases.
 */
function normalizeKey(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('{{') && s.endsWith('}}')) s = s.slice(2, -2);
  else if (s.startsWith('<<') && s.endsWith('>>')) s = s.slice(2, -2);
  else if (
    (s.startsWith('{') && s.endsWith('}')) ||
    (s.startsWith('~') && s.endsWith('~')) ||
    (s.startsWith('@') && s.endsWith('@')) ||
    (s.startsWith('%') && s.endsWith('%')) ||
    (s.startsWith('$') && s.endsWith('$'))
  ) {
    s = s.slice(1, -1);
  }
  // Drop JDA trailing parameters e.g. "lpn,30" -> "lpn"
  const commaIdx = s.indexOf(',');
  if (commaIdx !== -1) {
    s = s.slice(0, commaIdx);
  }
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function compactKey(normalized: string): string {
  return normalized.replace(/[^a-z0-9]/g, '');
}

function detectDelimiter(text: string): '\t' | ';' | ',' {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  if (firstLine.includes('\t')) return '\t';
  if (firstLine.includes(';')) return ';';
  return ',';
}

/**
 * Parses TSV/CSV pasted from Excel, Google Sheets, or SQL/MOCA result grids,
 * handling quoted fields and embedded newlines cleanly.
 */
export function parseDelimitedTable(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  const delimiter = detectDelimiter(cleaned);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else if (ch === '\r' || ch === '\n') {
        // Flatten embedded newlines inside a quoted cell so ZPL line numbers stay 1:1
        if (ch === '\r' && next === '\n') i++;
        cell += ' ';
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }

  return rows;
}

function buildVariableMatcher(variables: WmsVariable[]) {
  const exactToken = new Map<string, WmsVariable[]>();
  const byNormKey = new Map<string, WmsVariable[]>();
  const byCompactKey = new Map<string, WmsVariable[]>();

  const pushTo = (map: Map<string, WmsVariable[]>, k: string, v: WmsVariable) => {
    const list = map.get(k);
    if (list) list.push(v);
    else map.set(k, [v]);
  };

  for (const v of variables) {
    pushTo(exactToken, v.token.toLowerCase(), v);
    const nk = normalizeKey(v.key);
    pushTo(byNormKey, nk, v);
    const ck = compactKey(nk);
    if (ck) pushTo(byCompactKey, ck, v);
  }

  return (headerCell: string): WmsVariable[] => {
    const trimmedLower = headerCell.trim().toLowerCase();
    if (!trimmedLower) return [];
    const byTok = exactToken.get(trimmedLower);
    if (byTok) return byTok;

    const nk = normalizeKey(headerCell);
    if (!nk) return [];
    const byNorm = byNormKey.get(nk);
    if (byNorm) return byNorm;

    const ck = compactKey(nk);
    if (ck) {
      const byComp = byCompactKey.get(ck);
      if (byComp) return byComp;
    }
    return [];
  };
}

/**
 * Matches pasted Excel/Sheets/SQL rows to detected WMS variables.
 * Supports:
 * 1. Header table (row 1 = column headers matching variable names, rows 2..N = data)
 * 2. Key-Value 2-column vertical paste (col 1 = variable name, col 2 = value)
 * 3. Positional paste (values mapped in the order variables appear in ZPL)
 */
export function parseExcelToVariableRows(
  rawText: string,
  variables: WmsVariable[]
): ExcelParseResult {
  const grid = parseDelimitedTable(rawText);
  if (grid.length === 0 || variables.length === 0) {
    return {
      mode: 'positional',
      rows: [],
      matchedTokens: [],
      unmatchedHeaders: [],
      rowCount: 0,
    };
  }

  const matchHeader = buildVariableMatcher(variables);

  // Check if vertical 2-column key-value layout:
  // Every row has 2 cells and at least half of col-0 cells match known variables,
  // while row 0's col-1 does NOT look like another variable header.
  const allTwoCols = grid.every((r) => r.length === 2);
  if (allTwoCols && grid.length >= 1) {
    const col0Matches = grid.filter((r) => matchHeader(r[0]).length > 0);
    const row0Col1Matches = matchHeader(grid[0][1]).length > 0;
    const isLikelyHeaderRow = grid.length >= 2 && matchHeader(grid[0][0]).length > 0 && row0Col1Matches;

    if (!isLikelyHeaderRow && col0Matches.length > 0 && col0Matches.length >= Math.ceil(grid.length / 2)) {
      const singleRow: Record<string, string> = {};
      const matchedSet = new Set<string>();
      const unmatched: string[] = [];

      for (const r of grid) {
        const targets = matchHeader(r[0]);
        if (targets.length > 0) {
          for (const t of targets) {
            singleRow[t.token] = r[1] ?? '';
            matchedSet.add(t.token);
          }
        } else if (r[0]) {
          unmatched.push(r[0]);
        }
      }

      return {
        mode: 'key-value',
        rows: [singleRow],
        matchedTokens: Array.from(matchedSet),
        unmatchedHeaders: unmatched,
        rowCount: 1,
      };
    }
  }

  // Check if Row 0 is a header row (at least 1 column matches a variable & there is >=1 data row)
  if (grid.length >= 2) {
    const headerRow = grid[0];
    const colTargets: WmsVariable[][] = headerRow.map((cell) => matchHeader(cell));
    const matchedColsCount = colTargets.filter((t) => t.length > 0).length;

    if (matchedColsCount > 0) {
      const matchedSet = new Set<string>();
      const unmatched: string[] = [];

      headerRow.forEach((cell, idx) => {
        if (colTargets[idx].length > 0) {
          colTargets[idx].forEach((v) => matchedSet.add(v.token));
        } else if (cell.trim()) {
          unmatched.push(cell.trim());
        }
      });

      const dataRows = grid.slice(1).map((r) => {
        const obj: Record<string, string> = {};
        colTargets.forEach((targets, colIdx) => {
          const val = (r[colIdx] ?? '').replace(/[\r\n]+/g, ' ');
          for (const t of targets) {
            obj[t.token] = val;
          }
        });
        return obj;
      });

      return {
        mode: 'header-table',
        rows: dataRows,
        matchedTokens: Array.from(matchedSet),
        unmatchedHeaders: unmatched,
        rowCount: dataRows.length,
      };
    }
  }

  // Fallback: Positional mapping (col i -> variables[i])
  const matchedSet = new Set<string>();
  const dataRows = grid.map((r) => {
    const obj: Record<string, string> = {};
    const count = Math.min(r.length, variables.length);
    for (let i = 0; i < count; i++) {
      const v = variables[i];
      obj[v.token] = (r[i] ?? '').replace(/[\r\n]+/g, ' ');
      matchedSet.add(v.token);
    }
    return obj;
  });

  return {
    mode: 'positional',
    rows: dataRows,
    matchedTokens: Array.from(matchedSet),
    unmatchedHeaders: [],
    rowCount: dataRows.length,
  };
}

/**
 * Builds a tab-separated header string (e.g. "lpn\ttipo") ready to paste directly into Excel row 1.
 */
export function buildExcelHeaderTsv(variables: WmsVariable[]): string {
  return variables.map((v) => v.key).join('\t');
}
