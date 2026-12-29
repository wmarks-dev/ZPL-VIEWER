export interface NudgeResult {
  updated: string;
  nextX: number;
  nextY: number;
}

/**
 * Updates ^FOx,y or ^FTx,y coordinates on a specific 1-based line in ZPL or Velocity templates.
 * Matches exact (oldX, oldY) first so lines containing multiple fields are nudged accurately.
 * Returns null if the coordinate is dynamic (e.g. Velocity variable) or not found on that line.
 */
export function nudgeFieldOriginOnLine(
  source: string,
  targetLine: number,
  oldX: number,
  oldY: number,
  dx: number,
  dy: number
): NudgeResult | null {
  const lines = source.split('\n');
  const idx = targetLine - 1;
  if (idx < 0 || idx >= lines.length) return null;

  const line = lines[idx];
  const regex = /(\^(?:FO|FT)\s*)(-?\d+)(\s*,\s*)(-?\d+)/gi;

  const candidates: {
    start: number;
    end: number;
    prefix: string;
    x: number;
    sep: string;
    y: number;
  }[] = [];

  let m: RegExpExecArray | null;
  while ((m = regex.exec(line)) !== null) {
    candidates.push({
      start: m.index,
      end: m.index + m[0].length,
      prefix: m[1],
      x: parseInt(m[2], 10),
      sep: m[3],
      y: parseInt(m[4], 10),
    });
  }

  if (candidates.length === 0) return null;

  const chosen =
    candidates.find((c) => c.x === oldX && c.y === oldY) ??
    (candidates.length === 1 ? candidates[0] : null);

  if (!chosen) return null;

  const nextX = Math.max(0, chosen.x + dx);
  const nextY = Math.max(0, chosen.y + dy);

  const replacement = `${chosen.prefix}${nextX}${chosen.sep}${nextY}`;
  lines[idx] = line.slice(0, chosen.start) + replacement + line.slice(chosen.end);

  return {
    updated: lines.join('\n'),
    nextX,
    nextY,
  };
}
