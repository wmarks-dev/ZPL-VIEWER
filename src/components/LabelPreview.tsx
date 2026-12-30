import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Download,
  FileDown,
  GitCompare,
  Grid,
  Loader2,
  Maximize2,
  Move,
  Printer,
  RefreshCw,
  Rows3,
  Ruler,
  Scan,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  dpmmToDpi,
  toMm,
  type FieldBoundingBox,
  type LabelConfig,
  type PreviewViewMode,
  type Rotation,
  type ZplField,
} from '../zpl/types';
import { drawDataUrlToCanvas } from '../zpl/zebrashEngine';
import type {
  FieldDeleteTarget,
  FieldTransformPatch,
  TransformResult,
} from '../zpl/transform';

type TransformHandle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface DragState {
  mode: TransformHandle;
  field: ZplField;
  startClientX: number;
  startClientY: number;
  curScreenDx: number;
  curScreenDy: number;
  labelDx: number;
  labelDy: number;
  shiftKey: boolean;
}

function screenToLabelDelta(
  screenDx: number,
  screenDy: number,
  totalRot: number
): { dx: number; dy: number } {
  if (totalRot === 90) return { dx: screenDy, dy: -screenDx };
  if (totalRot === 180) return { dx: -screenDx, dy: -screenDy };
  if (totalRot === 270) return { dx: -screenDy, dy: screenDx };
  return { dx: screenDx, dy: screenDy };
}

function computeResizedGeometry(
  mode: TransformHandle,
  field: ZplField,
  labelDx: number,
  labelDy: number
): {
  nextBox: FieldBoundingBox;
  dLeft: number;
  dTop: number;
  dRight: number;
  dBottom: number;
} {
  const b = field.bbox;
  if (mode === 'move') {
    return {
      nextBox: { x: Math.max(0, b.x + labelDx), y: Math.max(0, b.y + labelDy), width: b.width, height: b.height },
      dLeft: labelDx,
      dTop: labelDy,
      dRight: labelDx,
      dBottom: labelDy,
    };
  }
  const hasL = mode.includes('w');
  const hasR = mode.includes('e');
  const hasT = mode.includes('n');
  const hasB = mode.includes('s');

  const minSize = field.kind === 'box' ? 2 : 12;
  let dLeft = hasL ? labelDx : 0;
  let dRight = hasR ? labelDx : 0;
  let dTop = hasT ? labelDy : 0;
  let dBottom = hasB ? labelDy : 0;

  if (b.width + dRight - dLeft < minSize) {
    if (hasL) dLeft = b.width - minSize;
    else dRight = minSize - b.width;
  }
  if (b.height + dBottom - dTop < minSize) {
    if (hasT) dTop = b.height - minSize;
    else dBottom = minSize - b.height;
  }

  return {
    nextBox: {
      x: Math.max(0, b.x + dLeft),
      y: Math.max(0, b.y + dTop),
      width: Math.max(minSize, b.width + dRight - dLeft),
      height: Math.max(minSize, b.height + dBottom - dTop),
    },
    dLeft,
    dTop,
    dRight,
    dBottom,
  };
}

function buildTransformPatch(
  drag: DragState
): FieldTransformPatch | null {
  const { mode, field, labelDx, labelDy } = drag;
  if (Math.abs(labelDx) < 1 && Math.abs(labelDy) < 1) return null;

  const base: FieldTransformPatch = {
    sourceLine: field.sourceLine,
    endLine: field.endLine,
    oldX: field.x,
    oldY: field.y,
    isTypeset: field.isTypeset,
    kind: field.kind,
    orientation: field.font.orientation,
  };

  if (mode === 'move') {
    return {
      ...base,
      newX: Math.max(0, Math.round(field.x + labelDx)),
      newY: Math.max(0, Math.round(field.y + labelDy)),
    };
  }

  const { nextBox, dLeft, dTop, dRight, dBottom } = computeResizedGeometry(
    mode,
    field,
    labelDx,
    labelDy
  );
  const b = field.bbox;
  const hasL = mode.includes('w');
  const hasT = mode.includes('n');

  if (field.kind === 'box') {
    if (field.graphicCircle) {
      const nextDiam = Math.max(4, Math.round(Math.max(nextBox.width, nextBox.height)));
      return {
        ...base,
        newX: hasL ? Math.max(0, Math.round(field.x + (b.width - nextDiam))) : undefined,
        newY: hasT ? Math.max(0, Math.round(field.y + (b.height - nextDiam))) : undefined,
        newDiameter: nextDiam,
      };
    }
    const gb = field.graphicBox;
    const wasFilledBox = Boolean(
      gb && Math.min(gb.width, gb.height) > 4 && gb.thickness >= Math.min(gb.width, gb.height)
    );
    return {
      ...base,
      newX: hasL ? Math.max(0, Math.round(field.x + dLeft)) : undefined,
      newY: hasT ? Math.max(0, Math.round(field.y + dTop)) : undefined,
      newWidth: Math.max(1, Math.round(nextBox.width)),
      newHeight: Math.max(1, Math.round(nextBox.height)),
      wasFilledBox,
    };
  }

  if (field.kind === 'text') {
    const isHorizontalEdge = mode === 'e' || mode === 'w';
    const isVerticalEdge = mode === 'n' || mode === 's';
    if (isHorizontalEdge && field.fieldBlock) {
      return {
        ...base,
        newX: hasL ? Math.max(0, Math.round(field.x + dLeft)) : undefined,
        newFieldBlockWidth: Math.max(20, Math.round(field.fieldBlock.width + dRight - dLeft)),
      };
    }
    const scaleX = nextBox.width / Math.max(1, b.width);
    const scaleY = nextBox.height / Math.max(1, b.height);
    const isCorner = !isHorizontalEdge && !isVerticalEdge;
    const uniformScale =
      Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;

    const nextFontH = isHorizontalEdge
      ? undefined
      : Math.max(8, Math.min(400, Math.round(field.font.height * (isCorner ? uniformScale : scaleY))));
    const nextFontW = isVerticalEdge
      ? undefined
      : Math.max(8, Math.min(400, Math.round(field.font.width * (isCorner ? uniformScale : scaleX))));

    return {
      ...base,
      newX: hasL ? Math.max(0, Math.round(field.x + dLeft)) : undefined,
      newY: hasT ? Math.max(0, Math.round(field.y + dTop)) : undefined,
      newFontHeight: nextFontH,
      newFontWidth: nextFontW,
    };
  }

  if (field.kind === 'barcode' && field.barcode) {
    const bcType = field.barcode.type;
    const is2D = bcType === 'qrcode' || bcType === 'datamatrix' || bcType === 'aztec';
    const scaleX = nextBox.width / Math.max(1, b.width);
    const scaleY = nextBox.height / Math.max(1, b.height);

    if (is2D) {
      const ratio = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
      const curMag =
        field.barcode.magnification ??
        (bcType === 'datamatrix' ? field.barcode.moduleWidth || 4 : 4);
      const maxMag = bcType === 'datamatrix' ? 20 : 10;
      const nextMag = Math.max(1, Math.min(maxMag, Math.round(curMag * ratio)));
      if (nextMag === curMag) return null;
      return {
        ...base,
        barcodeType: bcType,
        newX: hasL ? Math.max(0, Math.round(field.x + dLeft)) : undefined,
        newY: hasT ? Math.max(0, Math.round(field.y + dTop)) : undefined,
        newMagnification: nextMag,
      };
    }

    const isHorizontalEdge = mode === 'e' || mode === 'w';
    const isVerticalEdge = mode === 'n' || mode === 's';
    const curMw = field.barcode.moduleWidth || 2;
    const nextMw = isVerticalEdge
      ? undefined
      : Math.max(1, Math.min(10, Math.round(curMw * scaleX)));
    const nextH = isHorizontalEdge
      ? undefined
      : Math.max(10, Math.min(800, Math.round(field.barcode.height + dBottom - dTop)));

    return {
      ...base,
      barcodeType: bcType,
      newX: hasL ? Math.max(0, Math.round(field.x + dLeft)) : undefined,
      newY: hasT ? Math.max(0, Math.round(field.y + dTop)) : undefined,
      newBarcodeHeight: nextH,
      newModuleWidth: nextMw,
    };
  }

  return null;
}

interface LabelPreviewProps {
  config: LabelConfig;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  labelaryImageUrl: string | null;
  allPages: (string | null)[];
  isLoading: boolean;
  errorMessage: string | null;
  totalLabels: number;
  widthDots: number;
  heightDots: number;
  hasZplContent: boolean;
  // Visual Inspector & Safe Margin props
  fields: ZplField[];
  printOrientation: 'N' | 'I';
  highlightedLine: number | null;
  inspectorEnabled: boolean;
  inspectorEditEnabled: boolean;
  onToggleInspector: () => void;
  onToggleInspectorEdit: () => void;
  onInspectFieldLine: (line: number) => void;
  onNudgeField: (
    line: number,
    oldX: number,
    oldY: number,
    dx: number,
    dy: number
  ) => { nextX: number; nextY: number } | null;
  onTransformField: (patch: FieldTransformPatch) => TransformResult | null;
  onDeleteField: (target: FieldDeleteTarget) => boolean;
  onUndoCanvasEdit: () => boolean;
  showSafeMargin: boolean;
  safeMarginMm: number;
  onToggleSafeMargin: () => void;
  onChangeSafeMarginMm: (mm: number) => void;
  // Auto-size from ^PW / ^LL
  suggestedSize: { widthDots: number; heightDots: number } | null;
  onApplySuggestedSize: () => void;
  // Before / After snapshot provider & auto-tracked renders
  onCaptureSnapshot: () => Promise<string | null>;
  currentRenderUrl: string | null;
  previousSnapshotUrl: string | null;
  // Existing actions
  onChangeLabelIndex: (nextIndex: number) => void;
  onChangeViewMode: (mode: PreviewViewMode) => void;
  onDownloadPagePng: (index: number) => void;
  onDownloadPdf: () => void;
  onCopyImage: () => Promise<boolean>;
  onPrintLabel: () => void;
  onRetryLabelary: () => void;
  onSwitchToLocal: () => void;
  onLoadDefaultTemplate: () => void;
}

interface PageSurfaceProps {
  src: string | null;
  rotation: Rotation;
  applyRotation: boolean;
  alt: string;
}

function PageSurface({ src, rotation, applyRotation, alt }: PageSurfaceProps) {
  const localCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!applyRotation || !src || !localCanvasRef.current) return;
    drawDataUrlToCanvas(localCanvasRef.current, src, rotation).catch(() => {
      // Ignore canceled decode
    });
  }, [src, rotation, applyRotation]);

  if (!src) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-white text-slate-400">
        <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
        <span className="text-[11px] font-medium text-slate-500">Renderizando...</span>
      </div>
    );
  }

  if (applyRotation) {
    return <canvas ref={localCanvasRef} className="block w-full h-full" />;
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className="block w-full h-full object-contain bg-white"
    />
  );
}

function transformBboxForRotation(
  bbox: FieldBoundingBox,
  widthDots: number,
  heightDots: number,
  totalRotation: number
): FieldBoundingBox {
  const rot = ((totalRotation % 360) + 360) % 360;
  if (rot === 90) {
    return {
      x: heightDots - (bbox.y + bbox.height),
      y: bbox.x,
      width: bbox.height,
      height: bbox.width,
    };
  }
  if (rot === 180) {
    return {
      x: widthDots - (bbox.x + bbox.width),
      y: heightDots - (bbox.y + bbox.height),
      width: bbox.width,
      height: bbox.height,
    };
  }
  if (rot === 270) {
    return {
      x: bbox.y,
      y: widthDots - (bbox.x + bbox.width),
      width: bbox.height,
      height: bbox.width,
    };
  }
  return bbox;
}

function getFieldKindLabel(kind: ZplField['kind']): string {
  if (kind === 'barcode') return 'Código de barras';
  if (kind === 'text') return 'Texto';
  if (kind === 'box') return 'Caixa/linha';
  return 'Gráfico';
}

function loadImgElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

async function computeVisualDiff(
  beforeSrc: string,
  afterSrc: string
): Promise<{ diffUrl: string; changedPct: number; changedPixels: number }> {
  const [beforeImg, afterImg] = await Promise.all([
    loadImgElement(beforeSrc),
    loadImgElement(afterSrc),
  ]);

  const w = Math.max(1, Math.min(1200, Math.max(beforeImg.naturalWidth, afterImg.naturalWidth)));
  const h = Math.max(1, Math.min(1600, Math.max(beforeImg.naturalHeight, afterImg.naturalHeight)));

  const canvasA = document.createElement('canvas');
  canvasA.width = w;
  canvasA.height = h;
  const ctxA = canvasA.getContext('2d');

  const canvasB = document.createElement('canvas');
  canvasB.width = w;
  canvasB.height = h;
  const ctxB = canvasB.getContext('2d');

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctxOut = out.getContext('2d');

  if (!ctxA || !ctxB || !ctxOut) {
    return { diffUrl: afterSrc, changedPct: 0, changedPixels: 0 };
  }

  ctxA.fillStyle = '#ffffff';
  ctxA.fillRect(0, 0, w, h);
  ctxA.drawImage(beforeImg, 0, 0, beforeImg.naturalWidth, beforeImg.naturalHeight);

  ctxB.fillStyle = '#ffffff';
  ctxB.fillRect(0, 0, w, h);
  ctxB.drawImage(afterImg, 0, 0, afterImg.naturalWidth, afterImg.naturalHeight);

  const dataA = ctxA.getImageData(0, 0, w, h).data;
  const dataB = ctxB.getImageData(0, 0, w, h).data;
  const outImg = ctxOut.createImageData(w, h);
  const outData = outImg.data;

  let changedPixels = 0;
  for (let i = 0; i < dataA.length; i += 4) {
    const lumA = (dataA[i] * 299 + dataA[i + 1] * 587 + dataA[i + 2] * 114) / 1000;
    const lumB = (dataB[i] * 299 + dataB[i + 1] * 587 + dataB[i + 2] * 114) / 1000;
    const inkA = lumA < 200;
    const inkB = lumB < 200;

    if (inkA && !inkB) {
      // Present only in "Antes" -> red
      outData[i] = 220;
      outData[i + 1] = 38;
      outData[i + 2] = 38;
      outData[i + 3] = 255;
      changedPixels++;
    } else if (!inkA && inkB) {
      // Present only in "Depois" -> emerald green
      outData[i] = 5;
      outData[i + 1] = 150;
      outData[i + 2] = 105;
      outData[i + 3] = 255;
      changedPixels++;
    } else if (inkA && inkB) {
      // Unchanged ink -> subtle slate gray so changes pop cleanly
      outData[i] = 180;
      outData[i + 1] = 188;
      outData[i + 2] = 200;
      outData[i + 3] = 255;
    } else {
      // Paper background stays crisp white
      outData[i] = 255;
      outData[i + 1] = 255;
      outData[i + 2] = 255;
      outData[i + 3] = 255;
    }
  }

  ctxOut.putImageData(outImg, 0, 0);
  const changedPct = Number(((changedPixels / (w * h)) * 100).toFixed(2));
  return { diffUrl: out.toDataURL('image/png'), changedPct, changedPixels };
}

export function LabelPreview({
  config,
  canvasRef,
  labelaryImageUrl,
  allPages,
  isLoading,
  errorMessage,
  totalLabels,
  widthDots,
  heightDots,
  hasZplContent,
  fields,
  printOrientation,
  highlightedLine,
  inspectorEnabled,
  inspectorEditEnabled,
  onToggleInspector,
  onToggleInspectorEdit,
  onInspectFieldLine,
  onNudgeField,
  onTransformField,
  onDeleteField,
  onUndoCanvasEdit,
  showSafeMargin,
  safeMarginMm,
  onToggleSafeMargin,
  onChangeSafeMarginMm,
  suggestedSize,
  onApplySuggestedSize,
  onCaptureSnapshot,
  currentRenderUrl,
  previousSnapshotUrl,
  onChangeLabelIndex,
  onChangeViewMode,
  onDownloadPagePng,
  onDownloadPdf,
  onCopyImage,
  onPrintLabel,
  onRetryLabelary,
  onSwitchToLocal,
  onLoadDefaultTemplate,
}: LabelPreviewProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);
  const didDragRef = useRef<boolean>(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualZoom, setManualZoom] = useState<number>(1);
  const [fitScale, setFitScale] = useState<number>(0.55);
  const [showRulers, setShowRulers] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [copiedImg, setCopiedImg] = useState<boolean>(false);
  const [copiedCoords, setCopiedCoords] = useState<string | null>(null);
  const [hoveredFieldId, setHoveredFieldId] = useState<number | null>(null);
  const [selectedRef, setSelectedRef] = useState<{
    line: number;
    x: number;
    y: number;
    isTypeset: boolean;
  } | null>(null);
  const [nudgeToast, setNudgeToast] = useState<string | null>(null);

  // Before / After comparator state
  const [compareSnapshotUrl, setCompareSnapshotUrl] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'curtain' | 'diff' | 'side'>('curtain');
  const [compareSplitPct, setCompareSplitPct] = useState<number>(50);
  const [diffResult, setDiffResult] = useState<{
    url: string;
    changedPct: number;
    changedPixels: number;
  } | null>(null);

  const [hoverCoords, setHoverCoords] = useState<{
    xDots: number;
    yDots: number;
    xMm: number;
    yMm: number;
    labelNum?: number;
  } | null>(null);

  const isListMode = config.viewMode === 'list' && totalLabels > 1;
  const isSideBySide = !isListMode && Boolean(compareSnapshotUrl) && compareMode === 'side';
  const isSwapped = config.rotation === 90 || config.rotation === 270;
  const displayWidthDots = isSwapped ? heightDots : widthDots;
  const displayHeightDots = isSwapped ? widthDots : heightDots;

  const displayWidthMm = isSwapped
    ? toMm(config.height, config.unit)
    : toMm(config.width, config.unit);
  const displayHeightMm = isSwapped
    ? toMm(config.width, config.unit)
    : toMm(config.height, config.unit);

  // Measure available stage space to compute accurate Fit-to-Screen scale
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateFit = () => {
      const padding = !isListMode && !isSideBySide && showRulers ? 96 : 64;
      const availW = isSideBySide
        ? Math.max(140, (el.clientWidth - padding - 28) / 2)
        : Math.max(160, el.clientWidth - padding);
      const availH = isSideBySide
        ? Math.max(160, el.clientHeight - padding - 28)
        : Math.max(160, el.clientHeight - padding);
      const scaleW = availW / Math.max(1, displayWidthDots);
      const scaleH = availH / Math.max(1, displayHeightDots);
      const computed = isListMode
        ? Math.min(scaleW, scaleH * 0.82, 1.2)
        : Math.min(scaleW, scaleH, 1.5);
      setFitScale(Math.max(0.15, Number(computed.toFixed(3))));
    };

    updateFit();
    const observer = new ResizeObserver(updateFit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [displayWidthDots, displayHeightDots, showRulers, isListMode, isSideBySide]);

  // Repaint the visible canvas whenever switching back from side-by-side or list mode
  useEffect(() => {
    if (config.engine !== 'local' || isListMode || isSideBySide) return;
    if (!currentRenderUrl || !canvasRef.current) return;
    drawDataUrlToCanvas(canvasRef.current, currentRenderUrl, 0).catch(() => {
      // Ignore canceled image decode
    });
  }, [config.engine, isListMode, isSideBySide, currentRenderUrl, canvasRef]);

  const activeScale = zoomMode === 'fit' ? fitScale : manualZoom;
  const renderedPxW = Math.round(displayWidthDots * activeScale);
  const renderedPxH = Math.round(displayHeightDots * activeScale);

  const safeMarginPx = Math.max(2, Math.round(safeMarginMm * config.dpmm * activeScale));

  // Pre-compute rotated field boxes + hollow-frame metadata for accurate geometric hit-testing
  const overlayFields = useMemo(() => {
    const totalRot = (config.rotation + (printOrientation === 'I' ? 180 : 0)) % 360;
    const mapped = fields
      .filter((f) => f.bbox.width > 0 && f.bbox.height > 0)
      .map((field) => {
        const box = transformBboxForRotation(field.bbox, widthDots, heightDots, totalRot);
        const area = Math.max(1, box.width * box.height);
        const gb = field.graphicBox;
        const minSide = Math.min(box.width, box.height);
        // A hollow frame is a ^GB box larger than 20 dots on both sides whose border thickness is less than half the smaller side
        const isHollowFrame = Boolean(
          gb && minSide > 20 && gb.thickness < minSide / 2
        );
        const strokeThickness = gb ? gb.thickness : 2;
        // Priority tier: 0 = text/barcode/graphic content, 1 = solid shapes/lines, 2 = hollow outer frames
        const tier =
          field.kind === 'text' || field.kind === 'barcode' || field.kind === 'graphic'
            ? 0
            : isHollowFrame
              ? 2
              : 1;
        return { field, box, area, isHollowFrame, strokeThickness, tier };
      });

    // Render larger boxes first, smaller content boxes last
    mapped.sort((a, b) => b.area - a.area);
    return mapped;
  }, [fields, widthDots, heightDots, config.rotation, printOrientation]);

  const hitTestFieldAt = (xDots: number, yDots: number) => {
    let best: (typeof overlayFields)[number] | null = null;

    for (const item of overlayFields) {
      const { box, isHollowFrame, strokeThickness } = item;
      const padX = box.width < 12 ? 6 : 2;
      const padY = box.height < 12 ? 6 : 2;

      const insideOuter =
        xDots >= box.x - padX &&
        xDots <= box.x + box.width + padX &&
        yDots >= box.y - padY &&
        yDots <= box.y + box.height + padY;

      if (!insideOuter) continue;

      // For hollow ^GB frames (like a border around the entire label), only match along the 4 edges
      // so inner text, barcodes, and inner boxes are never blocked
      if (isHollowFrame) {
        const edgeBand = Math.max(strokeThickness + 4, 10);
        const nearLeft = xDots <= box.x + edgeBand;
        const nearRight = xDots >= box.x + box.width - edgeBand;
        const nearTop = yDots <= box.y + edgeBand;
        const nearBottom = yDots >= box.y + box.height - edgeBand;
        if (!nearLeft && !nearRight && !nearTop && !nearBottom) {
          continue;
        }
      }

      if (
        !best ||
        item.tier < best.tier ||
        (item.tier === best.tier && item.area < best.area)
      ) {
        best = item;
      }
    }

    return best;
  };

  const hoveredFieldObj = useMemo(
    () =>
      inspectorEnabled
        ? overlayFields.find((o) => o.field.id === hoveredFieldId) ?? null
        : null,
    [inspectorEnabled, overlayFields, hoveredFieldId]
  );

  // Clear selected Inspector field when leaving Inspector mode
  useEffect(() => {
    if (!inspectorEnabled) {
      setSelectedRef(null);
      setDragState(null);
    }
  }, [inspectorEnabled]);

  useEffect(() => {
    if (!inspectorEditEnabled) {
      setDragState(null);
    }
  }, [inspectorEditEnabled]);

  // Clear nudge toast timer on unmount
  useEffect(() => {
    return () => {
      if (nudgeTimerRef.current !== null) {
        window.clearTimeout(nudgeTimerRef.current);
      }
    };
  }, []);

  // Recompute pixel diff whenever "Antes" snapshot or live render changes
  useEffect(() => {
    if (!compareSnapshotUrl || !currentRenderUrl) {
      setDiffResult(null);
      return;
    }
    if (compareSnapshotUrl === currentRenderUrl) {
      setDiffResult({ url: currentRenderUrl, changedPct: 0, changedPixels: 0 });
      return;
    }
    let cancelled = false;
    computeVisualDiff(compareSnapshotUrl, currentRenderUrl)
      .then((res) => {
        if (!cancelled) {
          setDiffResult({
            url: res.diffUrl,
            changedPct: res.changedPct,
            changedPixels: res.changedPixels,
          });
        }
      })
      .catch(() => {
        if (!cancelled) setDiffResult(null);
      });
    return () => {
      cancelled = true;
    };
  }, [compareSnapshotUrl, currentRenderUrl]);

  const showToast = (msg: string, ms = 1800) => {
    setNudgeToast(msg);
    if (nudgeTimerRef.current !== null) {
      window.clearTimeout(nudgeTimerRef.current);
    }
    nudgeTimerRef.current = window.setTimeout(() => {
      setNudgeToast(null);
      nudgeTimerRef.current = null;
    }, ms);
  };

  // Pointer drag/resize lifecycle on window so fast mouse moves stay locked
  useEffect(() => {
    if (!dragState) return;
    const totalRot = (config.rotation + (printOrientation === 'I' ? 180 : 0)) % 360;

    const onPointerMove = (e: PointerEvent) => {
      const rawScreenDx = (e.clientX - dragState.startClientX) / Math.max(0.05, activeScale);
      const rawScreenDy = (e.clientY - dragState.startClientY) / Math.max(0.05, activeScale);
      const snappedScreenDx = e.shiftKey
        ? Math.round(rawScreenDx / 10) * 10
        : Math.round(rawScreenDx);
      const snappedScreenDy = e.shiftKey
        ? Math.round(rawScreenDy / 10) * 10
        : Math.round(rawScreenDy);
      const { dx, dy } = screenToLabelDelta(snappedScreenDx, snappedScreenDy, totalRot);
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              curScreenDx: snappedScreenDx,
              curScreenDy: snappedScreenDy,
              labelDx: dx,
              labelDy: dy,
              shiftKey: e.shiftKey,
            }
          : null
      );
    };

    const onPointerUp = () => {
      const current = dragState;
      setDragState(null);
      if (Math.abs(current.curScreenDx) >= 2 || Math.abs(current.curScreenDy) >= 2) {
        didDragRef.current = true;
      }
      const patch = buildTransformPatch(current);
      if (!patch) return;
      const res = onTransformField(patch);
      if (res) {
        setSelectedRef({
          line: current.field.sourceLine,
          x: res.nextX,
          y: res.nextY,
          isTypeset: current.field.isTypeset,
        });
        showToast(`L${current.field.sourceLine} · ${res.summary || 'atualizado'}`);
      } else {
        showToast(
          `Propriedade dinâmica na linha ${current.field.sourceLine} (edite manualmente no ZPL)`
        );
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [dragState, activeScale, config.rotation, printOrientation, onTransformField]);

  // Arrow-key nudging, Delete removal, and Ctrl+Z undo when Inspector edit mode is active
  useEffect(() => {
    if (!inspectorEnabled || !inspectorEditEnabled || isListMode) return;
    const totalRot = (config.rotation + (printOrientation === 'I' ? 180 : 0)) % 360;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (onUndoCanvasEdit()) {
          showToast('Última alteração desfeita');
        }
        return;
      }

      if (!selectedRef) return;

      if (e.key === 'Escape') {
        setSelectedRef(null);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const match = fields.find(
          (f) =>
            f.sourceLine === selectedRef.line &&
            f.x === selectedRef.x &&
            f.y === selectedRef.y
        );
        const removed = onDeleteField({
          sourceLine: match ? match.sourceLine : selectedRef.line,
          endLine: match ? match.endLine : selectedRef.line,
          oldX: selectedRef.x,
          oldY: selectedRef.y,
        });
        if (removed) {
          setSelectedRef(null);
          showToast(`Campo L${selectedRef.line} apagado · Ctrl+Z desfaz`, 2200);
        } else {
          showToast(
            `Não foi possível apagar automaticamente a linha ${selectedRef.line} (edite manualmente no ZPL)`,
            2200
          );
        }
        return;
      }

      const step = e.shiftKey ? 10 : 1;
      let screenDx = 0;
      let screenDy = 0;
      if (e.key === 'ArrowLeft') screenDx = -step;
      else if (e.key === 'ArrowRight') screenDx = step;
      else if (e.key === 'ArrowUp') screenDy = -step;
      else if (e.key === 'ArrowDown') screenDy = step;
      else return;

      e.preventDefault();

      const { dx, dy } = screenToLabelDelta(screenDx, screenDy, totalRot);
      const prefix = selectedRef.isTypeset ? '^FT' : '^FO';
      const moved = onNudgeField(selectedRef.line, selectedRef.x, selectedRef.y, dx, dy);
      if (moved) {
        setSelectedRef({
          line: selectedRef.line,
          x: moved.nextX,
          y: moved.nextY,
          isTypeset: selectedRef.isTypeset,
        });
        showToast(`L${selectedRef.line} movido para ${prefix}${moved.nextX},${moved.nextY}`, 1600);
      } else {
        showToast(
          `Coordenada dinâmica na linha ${selectedRef.line} (edite manualmente no ZPL)`,
          1800
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    inspectorEnabled,
    inspectorEditEnabled,
    selectedRef,
    fields,
    isListMode,
    config.rotation,
    printOrientation,
    onNudgeField,
    onDeleteField,
    onUndoCanvasEdit,
  ]);

  const handleToggleCompare = async () => {
    if (compareSnapshotUrl) {
      setCompareSnapshotUrl(null);
      setDiffResult(null);
      return;
    }
    // If the user already edited the label before clicking Comparar, immediately load the previous render
    if (previousSnapshotUrl && previousSnapshotUrl !== currentRenderUrl) {
      setCompareSnapshotUrl(previousSnapshotUrl);
      setCompareSplitPct(50);
      return;
    }
    const snap = currentRenderUrl ?? (await onCaptureSnapshot());
    if (snap) {
      setCompareSnapshotUrl(snap);
      setCompareSplitPct(50);
    }
  };

  const handleRefreshSnapshot = async () => {
    const snap = currentRenderUrl ?? (await onCaptureSnapshot());
    if (snap) {
      setCompareSnapshotUrl(snap);
    }
  };

  const handleZoomIn = () => {
    setZoomMode('manual');
    setManualZoom((prev) => {
      const base = zoomMode === 'fit' ? fitScale : prev;
      return Math.min(2.5, Number((base + 0.15).toFixed(2)));
    });
  };

  const handleZoomOut = () => {
    setZoomMode('manual');
    setManualZoom((prev) => {
      const base = zoomMode === 'fit' ? fitScale : prev;
      return Math.max(0.15, Number((base - 0.15).toFixed(2)));
    });
  };

  const handleFit = () => {
    setZoomMode('fit');
  };

  const handleMouseMoveLabel = (
    e: React.MouseEvent<HTMLDivElement>,
    labelNum?: number
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    const xDots = Math.round(relX * displayWidthDots);
    const yDots = Math.round(relY * displayHeightDots);
    const xMm = Number((relX * displayWidthMm).toFixed(1));
    const yMm = Number((relY * displayHeightMm).toFixed(1));
    setHoverCoords({ xDots, yDots, xMm, yMm, labelNum });

    if (inspectorEnabled && labelNum === undefined) {
      const hit = hitTestFieldAt(xDots, yDots);
      setHoveredFieldId(hit ? hit.field.id : null);
    }
  };

  const handlePointerDownLabel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!inspectorEnabled || !inspectorEditEnabled || isListMode || e.button !== 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const xDots = Math.round(relX * displayWidthDots);
    const yDots = Math.round(relY * displayHeightDots);
    const hit = hitTestFieldAt(xDots, yDots);
    if (!hit) return;

    didDragRef.current = false;
    setHoveredFieldId(hit.field.id);
    setSelectedRef({
      line: hit.field.sourceLine,
      x: hit.field.x,
      y: hit.field.y,
      isTypeset: hit.field.isTypeset,
    });
    onInspectFieldLine(hit.field.sourceLine);
    paperRef.current?.focus({ preventScroll: true });

    setDragState({
      mode: 'move',
      field: hit.field,
      startClientX: e.clientX,
      startClientY: e.clientY,
      curScreenDx: 0,
      curScreenDy: 0,
      labelDx: 0,
      labelDy: 0,
      shiftKey: e.shiftKey,
    });
  };

  const handleStartResize = (
    e: React.PointerEvent<HTMLDivElement>,
    field: ZplField,
    mode: TransformHandle
  ) => {
    e.stopPropagation();
    e.preventDefault();
    didDragRef.current = false;
    paperRef.current?.focus({ preventScroll: true });
    setDragState({
      mode,
      field,
      startClientX: e.clientX,
      startClientY: e.clientY,
      curScreenDx: 0,
      curScreenDy: 0,
      labelDx: 0,
      labelDy: 0,
      shiftKey: e.shiftKey,
    });
  };

  const handleClickLabel = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (inspectorEnabled && !isListMode) {
      if (didDragRef.current) {
        didDragRef.current = false;
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const xDots = Math.round(relX * displayWidthDots);
        const yDots = Math.round(relY * displayHeightDots);
        const hit = hitTestFieldAt(xDots, yDots);
        if (hit) {
          setHoveredFieldId(hit.field.id);
          setSelectedRef({
            line: hit.field.sourceLine,
            x: hit.field.x,
            y: hit.field.y,
            isTypeset: hit.field.isTypeset,
          });
          onInspectFieldLine(hit.field.sourceLine);
          // Move keyboard focus to the label preview so ↑↓←→ nudging works immediately
          paperRef.current?.focus({ preventScroll: true });
        } else {
          setSelectedRef(null);
        }
      }
      return;
    }

    if (!hoverCoords) return;
    const snippet = `^FO${hoverCoords.xDots},${hoverCoords.yDots}`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedCoords(snippet);
      setTimeout(() => setCopiedCoords(null), 1600);
    } catch {
      // Ignore clipboard permission errors silently
    }
  };

  const handleCopyImageClick = async () => {
    const ok = await onCopyImage();
    if (ok) {
      setCopiedImg(true);
      setTimeout(() => setCopiedImg(false), 1800);
    }
  };

  // Ruler ticks (every 10mm or every 0.5in)
  const horizontalTicks = useMemo(() => {
    const stepMm = config.unit === 'in' ? 12.7 : 10;
    const ticks: { posPct: number; label: string; major: boolean }[] = [];
    const count = Math.floor(displayWidthMm / stepMm);
    for (let i = 0; i <= count; i++) {
      const mm = i * stepMm;
      const pct = (mm / displayWidthMm) * 100;
      const label =
        config.unit === 'in'
          ? `${(i * 0.5).toFixed(i % 2 === 0 ? 0 : 1)}`
          : config.unit === 'cm'
            ? `${i}`
            : `${Math.round(mm)}`;
      ticks.push({ posPct: pct, label, major: i % 2 === 0 });
    }
    return ticks;
  }, [displayWidthMm, config.unit]);

  const verticalTicks = useMemo(() => {
    const stepMm = config.unit === 'in' ? 12.7 : 10;
    const ticks: { posPct: number; label: string; major: boolean }[] = [];
    const count = Math.floor(displayHeightMm / stepMm);
    for (let i = 0; i <= count; i++) {
      const mm = i * stepMm;
      const pct = (mm / displayHeightMm) * 100;
      const label =
        config.unit === 'in'
          ? `${(i * 0.5).toFixed(i % 2 === 0 ? 0 : 1)}`
          : config.unit === 'cm'
            ? `${i}`
            : `${Math.round(mm)}`;
      ticks.push({ posPct: pct, label, major: i % 2 === 0 });
    }
    return ticks;
  }, [displayHeightMm, config.unit]);

  const gridStepPx = Math.max(12, Math.round(10 * config.dpmm * activeScale));
  const listIndices = useMemo(
    () => Array.from({ length: totalLabels }, (_, idx) => idx),
    [totalLabels]
  );

  return (
    <section
      aria-label="Visualização da etiqueta"
      className="flex flex-col h-full min-w-0 bg-[#E9EDF2] dark:bg-[#090D13]"
    >
      {/* Preview Secondary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800">
        {/* Left: Quiet inline metadata */}
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
          <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap">
            {displayWidthDots} × {displayHeightDots} px
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            {dpmmToDpi(config.dpmm)} dpi
          </span>
          <span aria-hidden="true" className="hidden 2xl:inline">
            ·
          </span>
          <span className="hidden 2xl:inline font-mono tabular-nums whitespace-nowrap">
            {Math.round(displayWidthMm)} × {Math.round(displayHeightMm)} mm
          </span>
        </div>

        {/* Center/Right: Multi-label view mode, pager, inspector/margin/grid/ruler tools & export */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {totalLabels > 1 && (
            <div className="inline-flex items-center gap-2 mr-1 pr-2 border-r border-slate-200 dark:border-slate-700">
              {/* Single vs All List Segmented Switch */}
              <div
                role="group"
                aria-label="Modo de exibição de múltiplas etiquetas"
                className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md"
              >
                <button
                  type="button"
                  onClick={() => onChangeViewMode('single')}
                  title="Visualizar uma etiqueta por vez"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    config.viewMode === 'single'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Square className="w-3 h-3" />
                  <span>Uma</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeViewMode('list')}
                  title="Visualizar lista com todas as etiquetas juntas"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    config.viewMode === 'list'
                      ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Rows3 className="w-3 h-3" />
                  <span>Todas ({totalLabels})</span>
                </button>
              </div>

              {/* Single-page prev/next pager */}
              {!isListMode && (
                <div className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeLabelIndex(Math.max(0, config.labelIndex - 1))}
                    disabled={config.labelIndex <= 0}
                    aria-label="Etiqueta anterior"
                    className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 px-1 whitespace-nowrap">
                    {config.labelIndex + 1} / {totalLabels}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeLabelIndex(Math.min(totalLabels - 1, config.labelIndex + 1))
                    }
                    disabled={config.labelIndex >= totalLabels - 1}
                    aria-label="Próxima etiqueta"
                    className="p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Auto-size chip when ^PW / ^LL differs from current preview dimensions */}
          {suggestedSize && (
            <button
              type="button"
              onClick={onApplySuggestedSize}
              title="Ajustar largura e altura da prévia automaticamente conforme ^PW e ^LL no ZPL"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono tabular-nums font-medium text-blue-800 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Ajustar {suggestedSize.widthDots}×{suggestedSize.heightDots}
            </button>
          )}

          {/* Visual Inspector Toggle + attached Só linha / Editar sub-toggle (single view) */}
          {!isListMode && (
            <div className="inline-flex items-center">
              <button
                type="button"
                onClick={onToggleInspector}
                aria-pressed={inspectorEnabled}
                title="Inspetor visual: clique em um elemento para ver sua linha no ZPL"
                className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  inspectorEnabled
                    ? 'bg-blue-700 text-white rounded-l-md'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Inspetor</span>
              </button>
              {inspectorEnabled && (
                <button
                  type="button"
                  onClick={onToggleInspectorEdit}
                  aria-pressed={inspectorEditEnabled}
                  title={
                    inspectorEditEnabled
                      ? 'Modo editar ativo: arraste, redimensione pelas alças ou use ↑↓←→. Clique para voltar a só inspecionar a linha.'
                      : 'Modo só linha ativo: clique apenas mostra a linha no código. Clique para liberar edição no canvas.'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium border-l transition-colors whitespace-nowrap shrink-0 rounded-r-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    inspectorEditEnabled
                      ? 'bg-emerald-700 text-white border-emerald-800 hover:bg-emerald-800'
                      : 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50'
                  }`}
                >
                  <Move className="w-3 h-3" />
                  <span>{inspectorEditEnabled ? 'Editar' : 'Só linha'}</span>
                </button>
              )}
            </div>
          )}

          {/* Before / After Visual Comparator Toggle (single view) */}
          {!isListMode && (
            <button
              type="button"
              onClick={handleToggleCompare}
              disabled={!hasZplContent && !compareSnapshotUrl}
              aria-pressed={Boolean(compareSnapshotUrl)}
              title="Comparador visual Antes × Depois: salva a versão atual como referência para comparar alterações"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-40 ${
                compareSnapshotUrl
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Comparar</span>
            </button>
          )}

          {/* Safe Margin Toggle + 2mm / 3mm quick switcher */}
          <div className="inline-flex items-center">
            <button
              type="button"
              onClick={onToggleSafeMargin}
              aria-pressed={showSafeMargin}
              title={`Mostrar ou ocultar guia de margem segura de corte (${safeMarginMm} mm)`}
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                showSafeMargin
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 rounded-l-md'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md'
              }`}
            >
              <Scan className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Margem</span>
            </button>
            {showSafeMargin && (
              <button
                type="button"
                onClick={() => onChangeSafeMarginMm(safeMarginMm === 2 ? 3 : 2)}
                title="Alternar margem segura entre 2 mm e 3 mm"
                className="px-1.5 py-1.5 text-[11px] font-mono tabular-nums font-medium bg-amber-100/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border-l border-amber-300/80 dark:border-amber-800/80 hover:bg-amber-200/70 dark:hover:bg-amber-900/50 rounded-r-md transition-colors whitespace-nowrap shrink-0"
              >
                {safeMarginMm}mm
              </button>
            )}
          </div>

          {/* Ruler toggle (single view) */}
          {!isListMode && (
            <button
              type="button"
              onClick={() => setShowRulers((v) => !v)}
              title="Mostrar ou ocultar régua"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                showRulers
                  ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Ruler className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Régua</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            title="Mostrar ou ocultar grade de 10 mm"
            className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              showGrid
                ? 'bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Grade</span>
          </button>

          {/* Zoom Controls */}
          <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden mx-0.5">
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="Diminuir zoom"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFit}
              title="Ajustar à tela"
              className="px-2 py-1 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border-x border-slate-200 dark:border-slate-700 whitespace-nowrap"
            >
              {zoomMode === 'fit'
                ? `${Math.round(activeScale * 100)}%`
                : `${Math.round(activeScale * 100)}%`}
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="Aumentar zoom"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Copy Image, PDF, Print */}
          {!isListMode && (
            <button
              type="button"
              onClick={handleCopyImageClick}
              disabled={!hasZplContent}
              title="Copiar imagem da etiqueta para a área de transferência"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {copiedImg ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span className="hidden 2xl:inline">{copiedImg ? 'Copiada' : 'Copiar'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onDownloadPdf}
            disabled={!hasZplContent}
            title={
              totalLabels > 1
                ? `Baixar todas as ${totalLabels} etiquetas em um único PDF`
                : 'Baixar etiqueta em PDF em tamanho real'
            }
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={onPrintLabel}
            disabled={!hasZplContent}
            title={
              isListMode
                ? `Imprimir todas as ${totalLabels} etiquetas`
                : 'Imprimir etiqueta atual'
            }
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Imprimir</span>
          </button>
        </div>
      </div>

      {/* Before / After Comparison Strip */}
      {!isListMode && compareSnapshotUrl && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-emerald-50/80 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900/60 text-xs">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="font-semibold text-emerald-900 dark:text-emerald-200 whitespace-nowrap">
              Antes × Depois
            </span>
            <div className="inline-flex items-center p-0.5 bg-white/80 dark:bg-[#0D1117] border border-emerald-200 dark:border-emerald-800 rounded">
              <button
                type="button"
                onClick={() => setCompareMode('curtain')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  compareMode === 'curtain'
                    ? 'bg-emerald-700 text-white'
                    : 'text-emerald-900 dark:text-emerald-200'
                }`}
              >
                Cortina
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('diff')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                  compareMode === 'diff'
                    ? 'bg-emerald-700 text-white'
                    : 'text-emerald-900 dark:text-emerald-200'
                }`}
              >
                Diferença
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('side')}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  compareMode === 'side'
                    ? 'bg-emerald-700 text-white'
                    : 'text-emerald-900 dark:text-emerald-200'
                }`}
              >
                Lado a lado
              </button>
            </div>
            {compareMode === 'curtain' && (
              <label className="inline-flex items-center gap-2 text-[11px] font-mono tabular-nums text-emerald-900 dark:text-emerald-200">
                <span>Divisão {compareSplitPct}%</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={compareSplitPct}
                  onChange={(e) => setCompareSplitPct(Number(e.target.value))}
                  className="w-28 accent-emerald-700"
                />
              </label>
            )}
            <span className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90 whitespace-nowrap">
              {diffResult === null
                ? 'Calculando diferenças...'
                : diffResult.changedPixels === 0
                  ? 'Sem diferenças ainda — edite o ZPL ou mova um campo'
                  : compareMode === 'diff'
                    ? `Alterado (${diffResult.changedPct}%) · vermelho = antes · verde = depois`
                    : compareMode === 'side'
                      ? `Alterado (${diffResult.changedPct}%) · lado a lado`
                      : `Alterado (${diffResult.changedPct}%) · esquerda = antes · direita = depois`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRefreshSnapshot}
              title="Salva a etiqueta atual como nova referência 'Antes'"
              className="px-2 py-1 text-[11px] font-medium text-emerald-900 dark:text-emerald-200 hover:bg-emerald-200/60 dark:hover:bg-emerald-900/50 rounded whitespace-nowrap"
            >
              Usar atual como "Antes"
            </button>
            <button
              type="button"
              onClick={() => {
                setCompareSnapshotUrl(null);
                setDiffResult(null);
              }}
              aria-label="Fechar comparador"
              className="p-1 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200/60 dark:hover:bg-emerald-900/50 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Drafting Stage */}
      <div
        ref={stageRef}
        className={`workbench-mat studio-scroll relative flex-1 overflow-auto flex justify-center p-6 sm:p-8 ${
          isListMode ? 'items-start' : 'items-center'
        }`}
      >
        {/* Keep single canvas mounted when in list or side-by-side mode so PNG export/ref stays valid */}
        {(isListMode || isSideBySide) && <canvas ref={canvasRef} className="hidden" />}

        {!hasZplContent ? (
          <div className="max-w-sm text-center p-8 bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm my-auto">
            <Maximize2 className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-500 mb-3" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Nenhuma etiqueta para exibir
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Cole seu código ZPL no editor à esquerda, arraste um arquivo .zpl ou carregue um modelo pronto para começar.
            </p>
            <button
              type="button"
              onClick={onLoadDefaultTemplate}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              Carregar exemplo de envio
            </button>
          </div>
        ) : errorMessage && config.engine === 'labelary' ? (
          <div className="max-w-md p-6 bg-white dark:bg-[#161B22] border border-red-200 dark:border-red-900/50 rounded-xl shadow-sm space-y-3 my-auto">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Erro ao renderizar pela API Labelary
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {errorMessage}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onSwitchToLocal}
                className="px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
              >
                Usar Motor Local
              </button>
              <button
                type="button"
                onClick={onRetryLabelary}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tentar novamente
              </button>
            </div>
          </div>
        ) : isListMode ? (
          /* Multi-Label Vertical List View */
          <div className="flex flex-col items-center gap-8 pb-8 select-none">
            {listIndices.map((idx) => {
              const pageSrc = allPages[idx] ?? null;
              return (
                <div key={idx} className="flex flex-col items-start gap-2">
                  {/* Quiet unboxed per-label header */}
                  <div
                    className="flex items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400"
                    style={{ width: `${renderedPxW}px` }}
                  >
                    <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                      Etiqueta {idx + 1} de {totalLabels}
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onChangeLabelIndex(idx);
                          onChangeViewMode('single');
                        }}
                        className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline underline-offset-4 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                      >
                        Abrir individual
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadPagePng(idx)}
                        disabled={!pageSrc}
                        title={`Baixar etiqueta ${idx + 1} em PNG`}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                      >
                        <Download className="w-3 h-3" />
                        <span>PNG</span>
                      </button>
                    </div>
                  </div>

                  {/* Thermal paper item */}
                  <div
                    onMouseMove={(e) => handleMouseMoveLabel(e, idx + 1)}
                    onMouseLeave={() => setHoverCoords(null)}
                    onClick={handleClickLabel}
                    title="Clique em qualquer ponto da etiqueta para copiar ^FOx,y"
                    className="relative bg-white rounded-[4px] overflow-hidden label-paper-shadow cursor-crosshair"
                    style={{
                      width: `${renderedPxW}px`,
                      height: `${renderedPxH}px`,
                    }}
                  >
                    <PageSurface
                      src={pageSrc}
                      rotation={config.rotation}
                      applyRotation={config.engine === 'local'}
                      alt={`Etiqueta ${idx + 1} de ${totalLabels}`}
                    />

                    {showGrid && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, rgba(37, 99, 235, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(37, 99, 235, 0.22) 1px, transparent 1px)',
                          backgroundSize: `${gridStepPx}px ${gridStepPx}px`,
                        }}
                      />
                    )}

                    {showSafeMargin && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute border border-dashed border-red-500/80"
                        style={{
                          inset: `${safeMarginPx}px`,
                        }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : isSideBySide && compareSnapshotUrl ? (
          /* Side-by-Side Before × After Comparison View */
          <div className="flex flex-col sm:flex-row items-center sm:items-start justify-center gap-6 my-auto select-none">
            <div className="flex flex-col items-start gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Antes
              </span>
              <div
                className="relative bg-white rounded-[4px] overflow-hidden label-paper-shadow"
                style={{ width: `${renderedPxW}px`, height: `${renderedPxH}px` }}
              >
                <img
                  src={compareSnapshotUrl}
                  alt="Versão anterior da etiqueta"
                  className="block w-full h-full object-contain bg-white"
                />
                {showGrid && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(37, 99, 235, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(37, 99, 235, 0.22) 1px, transparent 1px)',
                      backgroundSize: `${gridStepPx}px ${gridStepPx}px`,
                    }}
                  />
                )}
                {showSafeMargin && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute border border-dashed border-red-500/80"
                    style={{ inset: `${safeMarginPx}px` }}
                  />
                )}
              </div>
            </div>

            <div className="flex flex-col items-start gap-2">
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                Depois (atual)
              </span>
              <div
                className="relative bg-white rounded-[4px] overflow-hidden label-paper-shadow"
                style={{ width: `${renderedPxW}px`, height: `${renderedPxH}px` }}
              >
                {currentRenderUrl ? (
                  <img
                    src={currentRenderUrl}
                    alt="Versão atual da etiqueta"
                    className="block w-full h-full object-contain bg-white"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-white text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
                  </div>
                )}
                {showGrid && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(37, 99, 235, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(37, 99, 235, 0.22) 1px, transparent 1px)',
                      backgroundSize: `${gridStepPx}px ${gridStepPx}px`,
                    }}
                  />
                )}
                {showSafeMargin && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute border border-dashed border-red-500/80"
                    style={{ inset: `${safeMarginPx}px` }}
                  />
                )}
                {isLoading && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/80 backdrop-blur-[1px] z-30">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Single Label Inspection View */
          <div className="relative inline-flex flex-col items-start select-none my-auto">
            {/* Top Ruler */}
            {showRulers && (
              <div
                className="relative h-5 mb-1 ml-6 border-b border-slate-400/50 dark:border-slate-600/60 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                style={{ width: `${renderedPxW}px` }}
              >
                {horizontalTicks.map((t, idx) => (
                  <div
                    key={idx}
                    className="absolute bottom-0 flex flex-col items-start"
                    style={{ left: `${t.posPct}%` }}
                  >
                    {t.major && (
                      <span className="pl-1 leading-none mb-0.5">{t.label}</span>
                    )}
                    <span
                      className={`block w-px bg-slate-400/70 dark:bg-slate-500/70 ${
                        t.major ? 'h-2.5' : 'h-1.5'
                      }`}
                    />
                  </div>
                ))}
                <span className="absolute right-0 -top-0.5 text-[9px] text-slate-400 dark:text-slate-500">
                  {config.unit}
                </span>
              </div>
            )}

            <div className="flex items-start">
              {/* Left Ruler */}
              {showRulers && (
                <div
                  className="relative w-5 mr-1 border-r border-slate-400/50 dark:border-slate-600/60 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                  style={{ height: `${renderedPxH}px` }}
                >
                  {verticalTicks.map((t, idx) => (
                    <div
                      key={idx}
                      className="absolute right-0 flex items-center"
                      style={{ top: `${t.posPct}%` }}
                    >
                      {t.major && (
                        <span className="pr-1 leading-none -mt-1.5">{t.label}</span>
                      )}
                      <span
                        className={`block h-px bg-slate-400/70 dark:bg-slate-500/70 ${
                          t.major ? 'w-2.5' : 'w-1.5'
                        }`}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Thermal Paper Label Container */}
              <div
                ref={paperRef}
                tabIndex={-1}
                onPointerDown={handlePointerDownLabel}
                onDragStart={(e) => e.preventDefault()}
                onMouseMove={(e) => handleMouseMoveLabel(e)}
                onMouseLeave={() => {
                  setHoverCoords(null);
                  if (!dragState) setHoveredFieldId(null);
                }}
                onClick={handleClickLabel}
                title={
                  inspectorEnabled
                    ? inspectorEditEnabled
                      ? 'Arraste para mover, puxe as alças para redimensionar ou use ↑↓←→ (Ctrl+Z desfaz)'
                      : 'Modo só linha: clique em um campo para ver onde está no ZPL'
                    : 'Clique em qualquer ponto da etiqueta para copiar ^FOx,y'
                }
                className={`relative bg-white rounded-[4px] label-paper-shadow outline-none select-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  inspectorEnabled
                    ? inspectorEditEnabled
                      ? dragState?.mode === 'move'
                        ? 'cursor-grabbing touch-none'
                        : 'cursor-move touch-none'
                      : 'cursor-pointer'
                    : 'cursor-crosshair'
                }`}
                style={{
                  width: `${renderedPxW}px`,
                  height: `${renderedPxH}px`,
                }}
              >
                {/* Local Engine Canvas (kept mounted so ref stays stable) */}
                <canvas
                  ref={canvasRef}
                  className={`pointer-events-none block w-full h-full rounded-[4px] ${
                    config.engine === 'local' ? 'opacity-100' : 'hidden'
                  }`}
                />

                {/* Labelary API Image */}
                {config.engine === 'labelary' && labelaryImageUrl && (
                  <img
                    src={labelaryImageUrl}
                    alt="Etiqueta renderizada pela API Labelary"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    className="pointer-events-none select-none block w-full h-full rounded-[4px] object-contain bg-white"
                  />
                )}

                {/* Alignment Grid Overlay */}
                {showGrid && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      backgroundImage:
                        'linear-gradient(to right, rgba(37, 99, 235, 0.22) 1px, transparent 1px), linear-gradient(to bottom, rgba(37, 99, 235, 0.22) 1px, transparent 1px)',
                      backgroundSize: `${gridStepPx}px ${gridStepPx}px`,
                    }}
                  />
                )}

                {/* Safe Margin Guide Overlay */}
                {showSafeMargin && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute border border-dashed border-red-500/85 bg-transparent"
                    style={{
                      inset: `${safeMarginPx}px`,
                    }}
                  >
                    <span className="absolute top-0.5 right-1 px-1 py-0.5 bg-white/85 text-[9px] font-mono tabular-nums font-semibold text-red-600 rounded">
                      margem {safeMarginMm} mm
                    </span>
                  </div>
                )}

                {/* Before / After Snapshot Overlay */}
                {!isListMode && compareSnapshotUrl && (
                  compareMode === 'curtain' ? (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
                      style={{
                        clipPath: `inset(0 ${100 - compareSplitPct}% 0 0)`,
                      }}
                    >
                      <img
                        src={compareSnapshotUrl}
                        alt=""
                        className="block w-full h-full object-contain bg-white"
                      />
                    </div>
                  ) : diffResult ? (
                    <img
                      src={diffResult.url}
                      alt=""
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-10 block w-full h-full object-contain bg-white"
                    />
                  ) : null
                )}

                {!isListMode && compareSnapshotUrl && compareMode === 'curtain' && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 z-20 w-[2px] bg-emerald-600 shadow-sm"
                    style={{ left: `${compareSplitPct}%` }}
                  >
                    <span className="absolute top-1.5 -translate-x-full -ml-1 px-1 py-0.5 bg-emerald-700 text-white text-[9px] font-semibold rounded">
                      Antes
                    </span>
                    <span className="absolute top-1.5 ml-1 px-1 py-0.5 bg-slate-800 text-white text-[9px] font-semibold rounded">
                      Depois
                    </span>
                  </div>
                )}

                {/* Bidirectional Cursor Highlight + Visual Inspector Overlays & Interactive Resize Handles */}
                {overlayFields.map(({ field, box, isHollowFrame }) => {
                  const isSelected =
                    inspectorEnabled &&
                    selectedRef !== null &&
                    selectedRef.line === field.sourceLine &&
                    selectedRef.x === field.x &&
                    selectedRef.y === field.y;
                  const isActiveFromEditor =
                    highlightedLine !== null &&
                    highlightedLine >= field.sourceLine &&
                    highlightedLine <= field.endLine;
                  const isHovered = inspectorEnabled && hoveredFieldId === field.id;
                  const isDraggingThis =
                    dragState !== null &&
                    dragState.field.sourceLine === field.sourceLine &&
                    dragState.field.x === field.x &&
                    dragState.field.y === field.y;

                  if (!inspectorEnabled && !isActiveFromEditor) return null;
                  // Keep hollow outer frames unobtrusive until hovered, selected, or active in editor
                  if (isHollowFrame && !isHovered && !isSelected && !isActiveFromEditor) return null;

                  const totalRot = (config.rotation + (printOrientation === 'I' ? 180 : 0)) % 360;
                  const canResize =
                    inspectorEditEnabled && isSelected && totalRot === 0 && field.kind !== 'graphic';
                  const isProportionalOnly = Boolean(
                    field.graphicCircle ||
                      (field.kind === 'barcode' &&
                        field.barcode &&
                        (field.barcode.type === 'qrcode' ||
                          field.barcode.type === 'datamatrix' ||
                          field.barcode.type === 'aztec'))
                  );

                  let liveBox = box;
                  if (isDraggingThis && dragState) {
                    if (dragState.mode === 'move') {
                      liveBox = {
                        ...box,
                        x: Math.max(0, box.x + dragState.curScreenDx),
                        y: Math.max(0, box.y + dragState.curScreenDy),
                      };
                    } else if (totalRot === 0) {
                      liveBox = computeResizedGeometry(
                        dragState.mode,
                        dragState.field,
                        dragState.labelDx,
                        dragState.labelDy
                      ).nextBox;
                    }
                  }

                  const leftPct = (liveBox.x / Math.max(1, displayWidthDots)) * 100;
                  const topPct = (liveBox.y / Math.max(1, displayHeightDots)) * 100;
                  const widthPct = Math.max(0.8, (liveBox.width / Math.max(1, displayWidthDots)) * 100);
                  const heightPct = Math.max(0.8, (liveBox.height / Math.max(1, displayHeightDots)) * 100);
                  const tagInsideTop = topPct < 6;

                  const handles: { id: TransformHandle; className: string; cursor: string }[] = isProportionalOnly
                    ? [
                        { id: 'nw', className: '-left-1.5 -top-1.5', cursor: 'nwse-resize' },
                        { id: 'ne', className: '-right-1.5 -top-1.5', cursor: 'nesw-resize' },
                        { id: 'se', className: '-right-1.5 -bottom-1.5', cursor: 'nwse-resize' },
                        { id: 'sw', className: '-left-1.5 -bottom-1.5', cursor: 'nesw-resize' },
                      ]
                    : [
                        { id: 'nw', className: '-left-1.5 -top-1.5', cursor: 'nwse-resize' },
                        { id: 'n', className: 'left-1/2 -translate-x-1/2 -top-1.5', cursor: 'ns-resize' },
                        { id: 'ne', className: '-right-1.5 -top-1.5', cursor: 'nesw-resize' },
                        { id: 'e', className: '-right-1.5 top-1/2 -translate-y-1/2', cursor: 'ew-resize' },
                        { id: 'se', className: '-right-1.5 -bottom-1.5', cursor: 'nwse-resize' },
                        { id: 's', className: 'left-1/2 -translate-x-1/2 -bottom-1.5', cursor: 'ns-resize' },
                        { id: 'sw', className: '-left-1.5 -bottom-1.5', cursor: 'nesw-resize' },
                        { id: 'w', className: '-left-1.5 top-1/2 -translate-y-1/2', cursor: 'ew-resize' },
                      ];

                  const liveOriginX =
                    isDraggingThis && dragState && (dragState.mode === 'move' || dragState.mode.includes('w'))
                      ? Math.max(0, Math.round(field.x + dragState.labelDx))
                      : field.x;
                  const liveOriginY =
                    isDraggingThis && dragState && (dragState.mode === 'move' || dragState.mode.includes('n'))
                      ? Math.max(0, Math.round(field.y + dragState.labelDy))
                      : field.y;

                  return (
                    <div
                      key={field.id}
                      aria-hidden="true"
                      className={`pointer-events-none absolute ${
                        isDraggingThis ? 'transition-none' : 'transition-colors'
                      } ${
                        isSelected
                          ? isDraggingThis
                            ? 'border-2 border-dashed border-emerald-600 bg-emerald-500/15 z-30'
                            : isHollowFrame
                              ? 'border-2 border-emerald-600 bg-transparent z-20'
                              : 'border-2 border-emerald-600 bg-emerald-500/12 z-20'
                          : isHovered
                            ? isHollowFrame
                              ? 'border-2 border-blue-600 bg-transparent z-20'
                              : 'border-[1.5px] border-blue-600 bg-blue-600/15 z-20'
                            : isActiveFromEditor
                              ? isHollowFrame
                                ? 'border-2 border-blue-600/85 bg-transparent z-10'
                                : 'border-[1.5px] border-blue-600 bg-blue-500/10 z-10'
                              : 'border border-blue-500/30 z-0'
                      }`}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                      }}
                    >
                      {(isSelected || isHovered || (isActiveFromEditor && !hoveredFieldId && !selectedRef)) && (
                        <span
                          className={`pointer-events-none absolute px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-medium text-white rounded shadow-sm whitespace-nowrap ${
                            leftPct > 50 ? 'right-0' : 'left-0'
                          } ${isSelected ? 'bg-emerald-700' : 'bg-blue-700'} ${
                            tagInsideTop ? 'top-0.5' : '-top-5'
                          }`}
                        >
                          L{field.sourceLine} · {field.isTypeset ? '^FT' : '^FO'}
                          {liveOriginX},{liveOriginY}
                          {isDraggingThis && dragState?.mode !== 'move'
                            ? ` · ${Math.round(liveBox.width)}×${Math.round(liveBox.height)}`
                            : isSelected && inspectorEditEnabled && !isDraggingThis
                              ? ' · ↑↓←→'
                              : ''}
                        </span>
                      )}

                      {canResize &&
                        handles.map((h) => (
                          <div
                            key={h.id}
                            onPointerDown={(e) => handleStartResize(e, field, h.id)}
                            className={`pointer-events-auto touch-none absolute w-2.5 h-2.5 bg-white border-[1.5px] border-emerald-700 rounded-[2px] shadow-xs hover:bg-emerald-100 ${h.className}`}
                            style={{ cursor: h.cursor }}
                          />
                        ))}
                    </div>
                  );
                })}

                {/* Loading overlay for Labelary API or first WASM boot */}
                {isLoading && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/80 backdrop-blur-[1px] z-30">
                    <Loader2 className="w-6 h-6 animate-spin text-blue-700" />
                    <span className="text-xs font-medium text-slate-700">
                      {config.engine === 'labelary'
                        ? 'Renderizando via API Labelary...'
                        : 'Carregando motor Zebrash...'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Quiet Coordinate / Inspector Readout Footer */}
      <div className="flex items-center justify-between gap-4 px-4 py-1.5 bg-white dark:bg-[#161B22] border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="font-mono tabular-nums truncate">
          {nudgeToast ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">{nudgeToast}</span>
          ) : copiedCoords ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Coordenada copiada: {copiedCoords}
            </span>
          ) : hoveredFieldObj ? (
            <span className="text-blue-700 dark:text-blue-400 font-medium">
              Inspetor · Linha {hoveredFieldObj.field.sourceLine} ·{' '}
              {getFieldKindLabel(hoveredFieldObj.field.kind)} · ^FO{hoveredFieldObj.field.x},
              {hoveredFieldObj.field.y}
              {inspectorEditEnabled
                ? ' (arraste, redimensione ou clique para ↑↓←→)'
                : ' (clique para destacar a linha no código)'}
            </span>
          ) : selectedRef && inspectorEnabled ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Selecionado: L{selectedRef.line} · {selectedRef.isTypeset ? '^FT' : '^FO'}
              {selectedRef.x},{selectedRef.y}
              {inspectorEditEnabled
                ? ' · arraste, alças, ↑↓←→ (Shift = 10) ou Delete · Ctrl+Z desfaz'
                : ' · modo só linha'}
            </span>
          ) : hoverCoords ? (
            <span>
              {hoverCoords.labelNum ? `Etiqueta ${hoverCoords.labelNum} · ` : ''}
              Cursor: ^FO{hoverCoords.xDots},{hoverCoords.yDots} · {hoverCoords.xMm} ×{' '}
              {hoverCoords.yMm} mm{inspectorEnabled ? '' : ' (clique para copiar)'}
            </span>
          ) : inspectorEnabled ? (
            <span>
              {inspectorEditEnabled
                ? 'Inspetor (Editar): arraste campos, puxe as alças ou use ↑↓←→ (Ctrl+Z desfaz)'
                : 'Inspetor (Só linha): clique em um campo para ver sua linha no ZPL sem alterar nada'}
            </span>
          ) : (
            <span>
              Passe o cursor para inspecionar ^FO · Mova o cursor no editor para destacar o campo na etiqueta
            </span>
          )}
        </div>
        <div className="whitespace-nowrap shrink-0">
          {config.engine === 'local' ? 'Motor Local (Zebrash)' : 'API Labelary'}
        </div>
      </div>
    </section>
  );
}
