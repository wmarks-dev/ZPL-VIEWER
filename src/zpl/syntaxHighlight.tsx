import React from 'react';

export interface SearchMatch {
  start: number;
  end: number;
}

export function findSearchMatches(
  text: string,
  query: string,
  caseSensitive: boolean,
  maxMatches = 500
): SearchMatch[] {
  if (!query || !text) return [];
  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: SearchMatch[] = [];
  let from = 0;

  while (from <= haystack.length - needle.length && matches.length < maxMatches) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    matches.push({ start: idx, end: idx + needle.length });
    from = idx + Math.max(1, needle.length);
  }

  return matches;
}

const TOKEN_REGEX =
  /(##[^\n]*|#\*[\s\S]*?\*#|\^FX[^\n]*|#(?:if|elseif|else|end|set|foreach|break)\b|\$!\{[^}\n]*\}|\$\{[^}\n]*\}|\$!?[A-Za-z_][A-Za-z0-9_]*|\{\{[^{}\n]+\}\}|~[A-Za-z_][A-Za-z0-9_]*(?:,\d+)?~|@[A-Za-z_][A-Za-z0-9_]*@|%[A-Za-z_][A-Za-z0-9_]*%|<<[^<>\n]+>>|\^A@|\^A[0-9A-Z]|\^[A-Z0-9]{2}|~[A-Z]{2})/gi;

function tokenClassName(token: string): string {
  if (token.startsWith('##') || token.startsWith('#*') || /^\^FX/i.test(token)) {
    return 'text-slate-400 dark:text-slate-500 italic';
  }
  if (token.startsWith('#')) {
    return 'text-purple-700 dark:text-purple-400 font-semibold';
  }
  if (token.startsWith('$')) {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (
    token.startsWith('{{') ||
    token.startsWith('@') ||
    token.startsWith('%') ||
    token.startsWith('<<') ||
    (token.startsWith('~') && token.endsWith('~') && token.length > 3)
  ) {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (token.startsWith('^') || token.startsWith('~')) {
    return 'text-blue-700 dark:text-blue-400 font-medium';
  }
  return '';
}

function renderWithSearchHighlights(
  text: string,
  globalOffset: number,
  baseClass: string,
  matches: SearchMatch[],
  activeMatchIdx: number,
  keyPrefix: string
): React.ReactNode {
  if (matches.length === 0 || text.length === 0) {
    return baseClass ? (
      <span key={keyPrefix} className={baseClass}>
        {text}
      </span>
    ) : (
      text
    );
  }

  const endOffset = globalOffset + text.length;
  const overlapping: { idx: number; start: number; end: number }[] = [];

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (m.end <= globalOffset) continue;
    if (m.start >= endOffset) break;
    overlapping.push({
      idx: i,
      start: Math.max(m.start, globalOffset) - globalOffset,
      end: Math.min(m.end, endOffset) - globalOffset,
    });
  }

  if (overlapping.length === 0) {
    return baseClass ? (
      <span key={keyPrefix} className={baseClass}>
        {text}
      </span>
    ) : (
      text
    );
  }

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  for (const ov of overlapping) {
    if (ov.start > cursor) {
      nodes.push(text.slice(cursor, ov.start));
    }
    const isActive = ov.idx === activeMatchIdx;
    nodes.push(
      <mark
        key={`${keyPrefix}-m${ov.idx}`}
        className={
          isActive
            ? 'bg-amber-400/90 dark:bg-amber-400/60 text-transparent rounded-[2px]'
            : 'bg-amber-200/80 dark:bg-amber-500/35 text-transparent rounded-[2px]'
        }
      >
        {text.slice(ov.start, ov.end)}
      </mark>
    );
    cursor = ov.end;
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }

  return (
    <span key={keyPrefix} className={baseClass || undefined}>
      {nodes}
    </span>
  );
}

/**
 * Pure-React syntax highlighter for ZPL, Apache Velocity directives/references,
 * and WMS placeholders (no dangerouslySetInnerHTML).
 */
export function renderHighlightedZpl(
  code: string,
  matches: SearchMatch[],
  activeMatchIdx: number
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  TOKEN_REGEX.lastIndex = 0;
  let lastIndex = 0;
  let seg = 0;
  let m: RegExpExecArray | null;

  while ((m = TOKEN_REGEX.exec(code)) !== null) {
    if (m.index > lastIndex) {
      const plain = code.slice(lastIndex, m.index);
      nodes.push(
        renderWithSearchHighlights(plain, lastIndex, '', matches, activeMatchIdx, `p${seg++}`)
      );
    }
    const tok = m[0];
    const cls = tokenClassName(tok);
    nodes.push(
      renderWithSearchHighlights(tok, m.index, cls, matches, activeMatchIdx, `t${seg++}`)
    );
    lastIndex = m.index + tok.length;
  }

  if (lastIndex < code.length) {
    const rest = code.slice(lastIndex);
    nodes.push(
      renderWithSearchHighlights(rest, lastIndex, '', matches, activeMatchIdx, `p${seg++}`)
    );
  }

  // Trailing newline guarantees backdrop height matches textarea height
  if (code.endsWith('\n')) {
    nodes.push('\n');
  }

  return nodes;
}
