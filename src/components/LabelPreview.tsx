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
  Grid,
  Loader2,
  Maximize2,
  Printer,
  RefreshCw,
  Rows3,
  Ruler,
  Scan,
  Square,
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
  onToggleInspector: () => void;
  onInspectFieldLine: (line: number) => void;
  showSafeMargin: boolean;
  safeMarginMm: number;
  onToggleSafeMargin: () => void;
  onChangeSafeMarginMm: (mm: number) => void;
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
  onToggleInspector,
  onInspectFieldLine,
  showSafeMargin,
  safeMarginMm,
  onToggleSafeMargin,
  onChangeSafeMarginMm,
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
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [manualZoom, setManualZoom] = useState<number>(1);
  const [fitScale, setFitScale] = useState<number>(0.55);
  const [showRulers, setShowRulers] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [copiedImg, setCopiedImg] = useState<boolean>(false);
  const [copiedCoords, setCopiedCoords] = useState<string | null>(null);
  const [hoveredFieldId, setHoveredFieldId] = useState<number | null>(null);
  const [hoverCoords, setHoverCoords] = useState<{
    xDots: number;
    yDots: number;
    xMm: number;
    yMm: number;
    labelNum?: number;
  } | null>(null);

  const isListMode = config.viewMode === 'list' && totalLabels > 1;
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
      const padding = !isListMode && showRulers ? 96 : 64;
      const availW = Math.max(160, el.clientWidth - padding);
      const availH = Math.max(160, el.clientHeight - padding);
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
  }, [displayWidthDots, displayHeightDots, showRulers, isListMode]);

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

  const handleClickLabel = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (inspectorEnabled && !isListMode) {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
        const xDots = Math.round(relX * displayWidthDots);
        const yDots = Math.round(relY * displayHeightDots);
        const hit = hitTestFieldAt(xDots, yDots);
        if (hit) {
          setHoveredFieldId(hit.field.id);
          onInspectFieldLine(hit.field.sourceLine);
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

          {/* Visual Inspector Toggle (single view) */}
          {!isListMode && (
            <button
              type="button"
              onClick={onToggleInspector}
              aria-pressed={inspectorEnabled}
              title="Inspetor visual: clique em qualquer elemento da etiqueta para ir direto à linha no código ZPL"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                inspectorEnabled
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Inspetor</span>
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

      {/* Main Drafting Stage */}
      <div
        ref={stageRef}
        className={`workbench-mat studio-scroll relative flex-1 overflow-auto flex justify-center p-6 sm:p-8 ${
          isListMode ? 'items-start' : 'items-center'
        }`}
      >
        {/* Keep single canvas mounted when in list mode so PNG export/ref stays valid */}
        {isListMode && <canvas ref={canvasRef} className="hidden" />}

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
                onMouseMove={(e) => handleMouseMoveLabel(e)}
                onMouseLeave={() => {
                  setHoverCoords(null);
                  setHoveredFieldId(null);
                }}
                onClick={handleClickLabel}
                title={
                  inspectorEnabled
                    ? 'Clique em qualquer campo destacado para ir à linha correspondente no ZPL'
                    : 'Clique em qualquer ponto da etiqueta para copiar ^FOx,y'
                }
                className={`relative bg-white rounded-[4px] overflow-hidden label-paper-shadow ${
                  inspectorEnabled ? 'cursor-pointer' : 'cursor-crosshair'
                }`}
                style={{
                  width: `${renderedPxW}px`,
                  height: `${renderedPxH}px`,
                }}
              >
                {/* Local Engine Canvas (kept mounted so ref stays stable) */}
                <canvas
                  ref={canvasRef}
                  className={`block w-full h-full ${
                    config.engine === 'local' ? 'opacity-100' : 'hidden'
                  }`}
                />

                {/* Labelary API Image */}
                {config.engine === 'labelary' && labelaryImageUrl && (
                  <img
                    src={labelaryImageUrl}
                    alt="Etiqueta renderizada pela API Labelary"
                    referrerPolicy="no-referrer"
                    className="block w-full h-full object-contain bg-white"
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

                {/* Bidirectional Cursor Highlight + Visual Inspector Overlays (pure pointer-events-none; hit-testing runs geometrically on container) */}
                {overlayFields.map(({ field, box, isHollowFrame }) => {
                  const isActiveFromEditor =
                    highlightedLine !== null &&
                    highlightedLine >= field.sourceLine &&
                    highlightedLine <= field.endLine;
                  const isHovered = inspectorEnabled && hoveredFieldId === field.id;

                  if (!inspectorEnabled && !isActiveFromEditor) return null;
                  // Keep hollow outer frames unobtrusive until hovered or selected in the editor
                  if (isHollowFrame && !isHovered && !isActiveFromEditor) return null;

                  const leftPct = (box.x / Math.max(1, displayWidthDots)) * 100;
                  const topPct = (box.y / Math.max(1, displayHeightDots)) * 100;
                  const widthPct = Math.max(0.8, (box.width / Math.max(1, displayWidthDots)) * 100);
                  const heightPct = Math.max(0.8, (box.height / Math.max(1, displayHeightDots)) * 100);
                  const tagInsideTop = topPct < 6;

                  return (
                    <div
                      key={field.id}
                      aria-hidden="true"
                      className={`pointer-events-none absolute transition-colors ${
                        isHovered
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
                      {(isHovered || (isActiveFromEditor && !hoveredFieldId)) && (
                        <span
                          className={`pointer-events-none absolute left-0 px-1.5 py-0.5 text-[10px] font-mono tabular-nums font-medium text-white bg-blue-700 rounded shadow-sm whitespace-nowrap ${
                            tagInsideTop ? 'top-0.5' : '-top-5'
                          }`}
                        >
                          L{field.sourceLine} · ^FO{field.x},{field.y}
                        </span>
                      )}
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
          {copiedCoords ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Coordenada copiada: {copiedCoords}
            </span>
          ) : hoveredFieldObj ? (
            <span className="text-blue-700 dark:text-blue-400 font-medium">
              Inspetor · Linha {hoveredFieldObj.field.sourceLine} ·{' '}
              {getFieldKindLabel(hoveredFieldObj.field.kind)} · ^FO{hoveredFieldObj.field.x},
              {hoveredFieldObj.field.y} (clique para ir ao código)
            </span>
          ) : hoverCoords ? (
            <span>
              {hoverCoords.labelNum ? `Etiqueta ${hoverCoords.labelNum} · ` : ''}
              Cursor: ^FO{hoverCoords.xDots},{hoverCoords.yDots} · {hoverCoords.xMm} ×{' '}
              {hoverCoords.yMm} mm{inspectorEnabled ? '' : ' (clique para copiar)'}
            </span>
          ) : inspectorEnabled ? (
            <span>
              Modo Inspetor ativo: clique em qualquer campo da etiqueta para selecionar sua linha no ZPL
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
