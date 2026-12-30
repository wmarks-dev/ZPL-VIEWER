import type { Orientation, ZplFieldKind } from './types';

export interface FieldTransformPatch {
  sourceLine: number;
  endLine: number;
  oldX: number;
  oldY: number;
  isTypeset: boolean;
  kind: ZplFieldKind;
  orientation?: Orientation;
  newX?: number;
  newY?: number;
  // Shapes (^GB, ^GC, ^GE, ^GD)
  newWidth?: number;
  newHeight?: number;
  newDiameter?: number;
  wasFilledBox?: boolean;
  // Text (^A0..9 / ^A@ / ^CF fallback / ^FB)
  newFontHeight?: number;
  newFontWidth?: number;
  newFieldBlockWidth?: number;
  // Barcodes 1D/2D
  barcodeType?: string;
  newBarcodeHeight?: number;
  newModuleWidth?: number;
  newMagnification?: number;
}

export interface TransformResult {
  updated: string;
  nextX: number;
  nextY: number;
  summary: string;
}

function isDynamicParam(val: string | undefined): boolean {
  if (!val) return false;
  return /[\${}~%]/.test(val);
}

/**
 * Replaces a specific comma-separated parameter inside a ZPL command block,
 * preserving surrounding commands and existing trailing parameters.
 */
function updateCommandParams(
  block: string,
  cmdPattern: RegExp,
  updater: (params: string[]) => string[] | null
): { text: string; changed: boolean } {
  let changed = false;
  const text = block.replace(cmdPattern, (fullMatch, prefix: string, rawParams: string) => {
    if (changed) return fullMatch;
    const parts = rawParams ? rawParams.split(',') : [];
    const nextParts = updater([...parts]);
    if (!nextParts) return fullMatch;
    changed = true;
    return `${prefix}${nextParts.join(',')}`;
  });
  return { text, changed };
}

/**
 * Safely moves and/or resizes a ZPL field across its sourceLine..endLine range.
 * Works for single-line and multi-line fields (^FO on one line, ^BC/^BQ/^A0/^FD on next lines).
 * Refuses to overwrite dynamic Velocity/WMS expressions so templates are never corrupted.
 */
export function applyFieldTransform(
  source: string,
  patch: FieldTransformPatch
): TransformResult | null {
  const lines = source.split('\n');
  const startIdx = Math.max(0, patch.sourceLine - 1);
  const endIdx = Math.min(lines.length - 1, Math.max(startIdx, patch.endLine - 1));
  if (startIdx >= lines.length) return null;

  let block = lines.slice(startIdx, endIdx + 1).join('\n');
  let nextX = patch.oldX;
  let nextY = patch.oldY;
  let anyChange = false;
  const summaryParts: string[] = [];

  // 1. Move origin (^FOx,y or ^FTx,y)
  if (patch.newX !== undefined || patch.newY !== undefined) {
    const targetX = Math.max(0, Math.round(patch.newX ?? patch.oldX));
    const targetY = Math.max(0, Math.round(patch.newY ?? patch.oldY));
    if (targetX !== patch.oldX || targetY !== patch.oldY) {
      const originRegex = /(\^(?:FO|FT)\s*)(-?\d+)(\s*,\s*)(-?\d+)/gi;
      const matches: { start: number; end: number; prefix: string; x: number; sep: string; y: number }[] = [];
      let m: RegExpExecArray | null;
      while ((m = originRegex.exec(block)) !== null) {
        matches.push({
          start: m.index,
          end: m.index + m[0].length,
          prefix: m[1],
          x: parseInt(m[2], 10),
          sep: m[3],
          y: parseInt(m[4], 10),
        });
      }

      const chosen =
        matches.find((c) => c.x === patch.oldX && c.y === patch.oldY) ??
        (matches.length === 1 ? matches[0] : null);

      if (chosen) {
        const replacement = `${chosen.prefix}${targetX}${chosen.sep}${targetY}`;
        block = block.slice(0, chosen.start) + replacement + block.slice(chosen.end);
        nextX = targetX;
        nextY = targetY;
        anyChange = true;
        summaryParts.push(`${patch.isTypeset ? '^FT' : '^FO'}${targetX},${targetY}`);
      }
    }
  }

  // 2. Shapes (^GB, ^GC, ^GE, ^GD)
  if (patch.kind === 'box') {
    if (patch.newWidth !== undefined || patch.newHeight !== undefined) {
      const gbRes = updateCommandParams(block, /(\^GB)([^\^\r\n]*)/i, (params) => {
        if (isDynamicParam(params[0]) || isDynamicParam(params[1])) return null;
        const curW = parseInt(params[0] ?? '0', 10) || 1;
        const curH = parseInt(params[1] ?? '0', 10) || 1;
        const curT = parseInt(params[2] ?? '1', 10) || 1;
        const w = Math.max(1, Math.round(patch.newWidth ?? curW));
        const h = Math.max(1, Math.round(patch.newHeight ?? curH));
        params[0] = String(w);
        params[1] = String(h);
        if (patch.wasFilledBox || curT >= Math.min(curW, curH)) {
          // Keep solid filled bars/rectangles filled at the new size
          if (Math.min(curW, curH) > 4) {
            params[2] = String(Math.max(1, Math.min(w, h)));
          }
        }
        summaryParts.push(`^GB${w},${h}`);
        return params;
      });
      let shapeChanged = gbRes.changed;
      if (gbRes.changed) {
        block = gbRes.text;
        anyChange = true;
      }

      if (!shapeChanged) {
        const geRes = updateCommandParams(block, /(\^GE)([^\^\r\n]*)/i, (params) => {
          if (isDynamicParam(params[0]) || isDynamicParam(params[1])) return null;
          const w = Math.max(3, Math.round(patch.newWidth ?? (parseInt(params[0] ?? '10', 10) || 10)));
          const h = Math.max(3, Math.round(patch.newHeight ?? (parseInt(params[1] ?? '10', 10) || 10)));
          params[0] = String(w);
          params[1] = String(h);
          summaryParts.push(`^GE${w},${h}`);
          return params;
        });
        if (geRes.changed) {
          block = geRes.text;
          anyChange = true;
          shapeChanged = true;
        }
      }

      if (!shapeChanged) {
        const gdRes = updateCommandParams(block, /(\^GD)([^\^\r\n]*)/i, (params) => {
          if (isDynamicParam(params[0]) || isDynamicParam(params[1])) return null;
          const w = Math.max(1, Math.round(patch.newWidth ?? (parseInt(params[0] ?? '10', 10) || 10)));
          const h = Math.max(1, Math.round(patch.newHeight ?? (parseInt(params[1] ?? '10', 10) || 10)));
          params[0] = String(w);
          params[1] = String(h);
          summaryParts.push(`^GD${w},${h}`);
          return params;
        });
        if (gdRes.changed) {
          block = gdRes.text;
          anyChange = true;
        }
      }
    }

    if (patch.newDiameter !== undefined) {
      const gcRes = updateCommandParams(block, /(\^GC)([^\^\r\n]*)/i, (params) => {
        if (isDynamicParam(params[0])) return null;
        const d = Math.max(3, Math.round(patch.newDiameter ?? 20));
        params[0] = String(d);
        summaryParts.push(`^GC${d}`);
        return params;
      });
      if (gcRes.changed) {
        block = gcRes.text;
        anyChange = true;
      }
    }
  }

  // 3. Text (^A{f}{o},{h},{w} and ^FB{width},...)
  if (patch.kind === 'text') {
    if (patch.newFieldBlockWidth !== undefined) {
      const fbRes = updateCommandParams(block, /(\^FB)([^\^\r\n]*)/i, (params) => {
        if (isDynamicParam(params[0])) return null;
        const fbW = Math.max(10, Math.round(patch.newFieldBlockWidth ?? 100));
        params[0] = String(fbW);
        summaryParts.push(`^FB${fbW}`);
        return params;
      });
      if (fbRes.changed) {
        block = fbRes.text;
        anyChange = true;
      }
    }

    if (patch.newFontHeight !== undefined || patch.newFontWidth !== undefined) {
      const aRes = updateCommandParams(block, /(\^A[A-Z0-9][NRIB]?,)([^\^\r\n]*)/i, (params) => {
        // After ^A{font}{ori}, -> params[0]=height, params[1]=width
        if (isDynamicParam(params[0]) || isDynamicParam(params[1])) return null;
        const curH = parseInt(params[0] ?? '28', 10) || 28;
        const curW = parseInt(params[1] ?? String(curH), 10) || curH;
        const nextH = Math.max(8, Math.min(400, Math.round(patch.newFontHeight ?? curH)));
        const nextW = Math.max(8, Math.min(400, Math.round(patch.newFontWidth ?? curW)));
        params[0] = String(nextH);
        params[1] = String(nextW);
        summaryParts.push(`^A ${nextH}×${nextW}`);
        return params;
      });
      if (aRes.changed) {
        block = aRes.text;
        anyChange = true;
      } else {
        // Field inherited ^CF font — insert explicit ^A0{ori},{h},{w} before ^FD so shared ^CF stays untouched
        const fdMatch = block.match(/\^FD/i);
        if (fdMatch && fdMatch.index !== undefined) {
          const ori = patch.orientation ?? 'N';
          const nextH = Math.max(8, Math.min(400, Math.round(patch.newFontHeight ?? 28)));
          const nextW = Math.max(8, Math.min(400, Math.round(patch.newFontWidth ?? nextH)));
          const insert = `^A0${ori},${nextH},${nextW}`;
          block = block.slice(0, fdMatch.index) + insert + block.slice(fdMatch.index);
          summaryParts.push(insert);
          anyChange = true;
        }
      }
    }
  }

  // 4. Barcodes (^BC, ^B3, ^BE, ^B8, ^BU, ^B2, ^B7, ^BQ, ^BX, ^BO, ^BY)
  if (patch.kind === 'barcode') {
    if (patch.newModuleWidth !== undefined) {
      const mw = Math.max(1, Math.min(10, Math.round(patch.newModuleWidth)));
      const byRes = updateCommandParams(block, /(\^BY)([^\^\r\n]*)/i, (params) => {
        if (isDynamicParam(params[0])) return null;
        params[0] = String(mw);
        summaryParts.push(`^BY${mw}`);
        return params;
      });
      if (byRes.changed) {
        block = byRes.text;
        anyChange = true;
      } else {
        const bcMatch = block.match(/\^B(?:C|3|E|8|U|2|7)/i);
        if (bcMatch && bcMatch.index !== undefined) {
          block = block.slice(0, bcMatch.index) + `^BY${mw}` + block.slice(bcMatch.index);
          summaryParts.push(`^BY${mw}`);
          anyChange = true;
        }
      }
    }

    if (patch.newBarcodeHeight !== undefined) {
      const h = Math.max(10, Math.min(800, Math.round(patch.newBarcodeHeight)));
      const heightCmds: { regex: RegExp; paramIdx: number; label: string }[] = [
        { regex: /(\^BC[NRIB]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^BC' },
        { regex: /(\^B3[NRIB]?,[YN]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^B3' },
        { regex: /(\^BE[NRIB]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^BE' },
        { regex: /(\^B8[NRIB]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^B8' },
        { regex: /(\^BU[NRIB]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^BU' },
        { regex: /(\^B2[NRIB]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^B2' },
        { regex: /(\^B7[NRIB]?,)([^\^\r\n]*)/i, paramIdx: 0, label: '^B7' },
      ];
      for (const spec of heightCmds) {
        const res = updateCommandParams(block, spec.regex, (params) => {
          if (isDynamicParam(params[spec.paramIdx])) return null;
          params[spec.paramIdx] = String(h);
          summaryParts.push(`${spec.label} h=${h}`);
          return params;
        });
        if (res.changed) {
          block = res.text;
          anyChange = true;
          break;
        }
      }
    }

    if (patch.newMagnification !== undefined) {
      const mag = Math.max(1, Math.min(10, Math.round(patch.newMagnification)));
      const bqRes = updateCommandParams(block, /(\^BQ[NRIB]?,)([^\^\r\n]*)/i, (params) => {
        // ^BQ{o},{model},{mag},... -> after ^BQ{o}, params[0]=model, params[1]=mag
        if (isDynamicParam(params[1])) return null;
        if (params.length < 1) params[0] = '2';
        params[1] = String(mag);
        summaryParts.push(`^BQ mag=${mag}`);
        return params;
      });
      if (bqRes.changed) {
        block = bqRes.text;
        anyChange = true;
      } else {
        const bxRes = updateCommandParams(block, /(\^BX[NRIB]?,)([^\^\r\n]*)/i, (params) => {
          if (isDynamicParam(params[0])) return null;
          const cell = Math.max(1, Math.min(20, Math.round(patch.newMagnification ?? 4)));
          params[0] = String(cell);
          summaryParts.push(`^BX h=${cell}`);
          return params;
        });
        if (bxRes.changed) {
          block = bxRes.text;
          anyChange = true;
        } else {
          const boRes = updateCommandParams(block, /(\^BO[NRIB]?,)([^\^\r\n]*)/i, (params) => {
            if (isDynamicParam(params[0])) return null;
            params[0] = String(mag);
            summaryParts.push(`^BO mag=${mag}`);
            return params;
          });
          if (boRes.changed) {
            block = boRes.text;
            anyChange = true;
          }
        }
      }
    }
  }

  if (!anyChange) return null;

  const updatedLines = [...lines];
  updatedLines.splice(startIdx, endIdx - startIdx + 1, ...block.split('\n'));

  return {
    updated: updatedLines.join('\n'),
    nextX,
    nextY,
    summary: summaryParts.join(' · '),
  };
}

export interface FieldDeleteTarget {
  sourceLine: number;
  endLine: number;
  oldX: number;
  oldY: number;
}

/**
 * Safely deletes a ZPL field across its sourceLine..endLine range.
 * - Standalone single-line or multi-line fields remove their lines cleanly.
 * - Inline fields sharing a line with ^XA, ^XZ, or sibling fields only remove the matched ^FO/^FT...^FS slice.
 * - Returns null when the origin cannot be uniquely matched (e.g., dynamic Velocity coordinate).
 */
export function deleteFieldFromZpl(
  source: string,
  target: FieldDeleteTarget
): { updated: string; summary: string } | null {
  const lines = source.split('\n');
  const startIdx = Math.max(0, target.sourceLine - 1);
  const endIdx = Math.min(lines.length - 1, Math.max(startIdx, target.endLine - 1));
  if (startIdx >= lines.length) return null;

  const block = lines.slice(startIdx, endIdx + 1).join('\n');

  const originRegex = /\^(?:FO|FT)\s*(-?\d+)\s*,\s*(-?\d+)/gi;
  const matches: { start: number; end: number; x: number; y: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = originRegex.exec(block)) !== null) {
    matches.push({
      start: m.index,
      end: m.index + m[0].length,
      x: parseInt(m[1], 10),
      y: parseInt(m[2], 10),
    });
  }

  const chosen =
    matches.find((c) => c.x === target.oldX && c.y === target.oldY) ??
    (matches.length === 1 ? matches[0] : null);

  if (!chosen) return null;

  const hasStructural = /\^(?:XA|XZ)\b/i.test(block);
  const hasMultipleOrigins = matches.length > 1;
  const hasPrefixBeforeField = /\S/.test(block.slice(0, chosen.start));

  // Case 1: Block owns the full line(s) with no ^XA/^XZ, sibling fields, or leading commands
  if (!hasStructural && !hasMultipleOrigins && !hasPrefixBeforeField) {
    const afterStart = block.slice(chosen.start);
    const fsMatch = /\^FS/i.exec(afterStart);
    const trailingAfterFs = fsMatch ? afterStart.slice(fsMatch.index + fsMatch[0].length) : '';
    const hasTrailingContent = /\S/.test(trailingAfterFs);

    if (!hasTrailingContent) {
      const updatedLines = [...lines];
      updatedLines.splice(startIdx, endIdx - startIdx + 1);
      return {
        updated: updatedLines.join('\n'),
        summary: `L${target.sourceLine} removido`,
      };
    }
  }

  // Case 2: Inline field sharing a line with ^XA, ^XZ, or another field — remove ^FO/^FT...^FS slice only
  const rest = block.slice(chosen.start);
  let sliceEnd = block.length;
  const fsInRest = /\^FS/i.exec(rest);
  if (fsInRest) {
    sliceEnd = chosen.start + fsInRest.index + fsInRest[0].length;
  } else {
    // No closing ^FS: stop before the next ^FO/^FT/^XZ
    const nextCmd = /\^(?:FO|FT|XZ)/i.exec(rest.slice(chosen.end - chosen.start));
    if (nextCmd) {
      sliceEnd = chosen.end + nextCmd.index;
    }
  }

  const updatedBlock = block.slice(0, chosen.start) + block.slice(sliceEnd);
  const updatedLines = [...lines];
  if (updatedBlock.trim().length === 0) {
    updatedLines.splice(startIdx, endIdx - startIdx + 1);
  } else {
    updatedLines.splice(startIdx, endIdx - startIdx + 1, ...updatedBlock.split('\n'));
  }

  return {
    updated: updatedLines.join('\n'),
    summary: `L${target.sourceLine} removido`,
  };
}

