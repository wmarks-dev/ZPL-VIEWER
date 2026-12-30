import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Braces,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FileJson,
  FileUp,
  Info,
  Layers,
  Link2,
  RotateCcw,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  buildExcelHeaderTsv,
  parseExcelToVariableRows,
} from '../zpl/excelImport';
import { inspectZplLineAtOffset } from '../zpl/commandHelp';
import { findSearchMatches, renderHighlightedZpl } from '../zpl/syntaxHighlight';
import type { WmsVariable, ZplWarning } from '../zpl/types';

export interface LineJumpRequest {
  line: number;
  seq: number;
  focus?: boolean;
}

interface ZplEditorProps {
  value: string;
  onChange: (next: string) => void;
  onFormat: () => void;
  warnings: ZplWarning[];
  fieldCount: number;
  labelCount: number;
  // WMS Variable Simulator props
  variables: WmsVariable[];
  directives: string[];
  variableValues: Record<string, string>;
  variablesEnabled: boolean;
  onChangeVariableValue: (token: string, nextVal: string) => void;
  onToggleVariablesEnabled: (enabled: boolean) => void;
  onFillSampleVariables: (mode: 'normal' | 'stress') => void;
  onClearVariables: () => void;
  onLoadVariablesTemplate: () => void;
  // Excel copy-paste & batch props
  excelRows: Record<string, string>[];
  excelRowIndex: number;
  excelBatchMode: boolean;
  onApplyExcelRows: (rows: Record<string, string>[], enableBatch: boolean) => void;
  onChangeExcelRowIndex: (index: number) => void;
  onToggleExcelBatchMode: (enabled: boolean) => void;
  onClearExcelRows: () => void;
  // Apache Velocity / Manhattan Active JSON props
  isVelocity: boolean;
  velocityJson: string;
  velocityEnabled: boolean;
  velocityJsonError: string | null;
  velocityError: string | null;
  velocityCompiledZpl: string | null;
  velocityBatchCount: number;
  onChangeVelocityJson: (next: string) => void;
  onToggleVelocityEnabled: (enabled: boolean) => void;
  onGenerateVelocityJson: (mode: 'normal' | 'stress') => void;
  onFormatVelocityJson: () => void;
  onLoadVelocityTemplate: () => void;
  // Bidirectional Inspector & Diagnostics jump props
  activeLine: number | null;
  jumpToLineRequest: LineJumpRequest | null;
  onCursorLineChange: (line: number | null) => void;
  onShareLink: () => Promise<boolean>;
}

function getLineOffsetRange(text: string, targetLine: number): { start: number; end: number } {
  const lines = text.split('\n');
  const clamped = Math.max(1, Math.min(targetLine, lines.length));
  let start = 0;
  for (let i = 0; i < clamped - 1; i++) {
    start += lines[i].length + 1;
  }
  const end = start + (lines[clamped - 1]?.length ?? 0);
  return { start, end };
}

function getLineFromOffset(text: string, offset: number): number {
  let line = 1;
  const limit = Math.min(offset, text.length);
  for (let i = 0; i < limit; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

export function ZplEditor({
  value,
  onChange,
  onFormat,
  warnings,
  fieldCount,
  labelCount,
  variables,
  directives,
  variableValues,
  variablesEnabled,
  onChangeVariableValue,
  onToggleVariablesEnabled,
  onFillSampleVariables,
  onClearVariables,
  onLoadVariablesTemplate,
  excelRows,
  excelRowIndex,
  excelBatchMode,
  onApplyExcelRows,
  onChangeExcelRowIndex,
  onToggleExcelBatchMode,
  onClearExcelRows,
  isVelocity,
  velocityJson,
  velocityEnabled,
  velocityJsonError,
  velocityError,
  velocityCompiledZpl,
  velocityBatchCount,
  onChangeVelocityJson,
  onToggleVelocityEnabled,
  onGenerateVelocityJson,
  onFormatVelocityJson,
  onLoadVelocityTemplate,
  activeLine,
  jumpToLineRequest,
  onCursorLineChange,
  onShareLink,
}: ZplEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterInnerRef = useRef<HTMLDivElement | null>(null);
  const highlightInnerRef = useRef<HTMLPreElement | null>(null);
  const activeLineInnerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [sharedLink, setSharedLink] = useState(false);
  const [copiedCompiledZpl, setCopiedCompiledZpl] = useState(false);
  const [showCompiledZpl, setShowCompiledZpl] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showWarnings, setShowWarnings] = useState(false);
  const [editorTab, setEditorTab] = useState<'code' | 'variables' | 'json'>('code');
  const [showExcelPaste, setShowExcelPaste] = useState(false);
  const [excelRawText, setExcelRawText] = useState('');
  const [copiedExcelHeader, setCopiedExcelHeader] = useState(false);
  const [excelToast, setExcelToast] = useState<string | null>(null);

  // Inline Find & Replace state
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Contextual ZPL command & parameter help state
  const [cursorOffset, setCursorOffset] = useState<number | null>(null);
  const [showCommandHelp, setShowCommandHelp] = useState<boolean>(true);
  const [commandHelpExpanded, setCommandHelpExpanded] = useState<boolean>(false);
  const [selectedCmdIndex, setSelectedCmdIndex] = useState<number | null>(null);

  const lineInspection = useMemo(
    () => (cursorOffset !== null ? inspectZplLineAtOffset(value, cursorOffset) : null),
    [value, cursorOffset]
  );

  const activeInspectedCmd = useMemo(() => {
    if (!lineInspection) return null;
    const idx =
      selectedCmdIndex !== null && selectedCmdIndex < lineInspection.commands.length
        ? selectedCmdIndex
        : lineInspection.activeIndex;
    return lineInspection.commands[idx] ?? lineInspection.commands[0] ?? null;
  }, [lineInspection, selectedCmdIndex]);

  const searchMatches = useMemo(
    () => (showSearch && searchQuery ? findSearchMatches(value, searchQuery, caseSensitive) : []),
    [showSearch, searchQuery, value, caseSensitive]
  );

  // Clamp activeMatchIdx whenever matches change
  useEffect(() => {
    if (searchMatches.length === 0) {
      setActiveMatchIdx(0);
    } else if (activeMatchIdx >= searchMatches.length) {
      setActiveMatchIdx(0);
    }
  }, [searchMatches.length, activeMatchIdx]);

  // Syntax highlighting enabled cleanly up to 60 KB so giant ^GFA logos stay fast
  const highlightEnabled = value.length <= 60_000;
  const normalizedHighlightSource = useMemo(() => value.replace(/\r\n?/g, '\n'), [value]);
  const highlightedContent = useMemo(
    () =>
      highlightEnabled
        ? renderHighlightedZpl(normalizedHighlightSource, searchMatches, activeMatchIdx)
        : null,
    [highlightEnabled, normalizedHighlightSource, searchMatches, activeMatchIdx]
  );

  const excelPreview = useMemo(() => {
    if (!excelRawText.trim()) return null;
    return parseExcelToVariableRows(excelRawText, variables);
  }, [excelRawText, variables]);

  const handleCopyExcelHeader = async () => {
    const tsv = buildExcelHeaderTsv(variables);
    if (!tsv) return;
    try {
      await navigator.clipboard.writeText(tsv);
      setCopiedExcelHeader(true);
      setTimeout(() => setCopiedExcelHeader(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleConfirmExcelImport = (enableBatch: boolean) => {
    if (!excelPreview || excelPreview.rows.length === 0) return;
    onApplyExcelRows(excelPreview.rows, enableBatch);
    setExcelRawText('');
    setShowExcelPaste(false);
    setExcelToast(
      excelPreview.rows.length === 1
        ? `${excelPreview.matchedTokens.length} ${
            excelPreview.matchedTokens.length === 1 ? 'variável preenchida' : 'variáveis preenchidas'
          } via Excel`
        : enableBatch
          ? `Lote de ${Math.min(excelPreview.rows.length, 50)} etiquetas gerado a partir do Excel`
          : `${excelPreview.rows.length} linhas carregadas do Excel`
    );
    setTimeout(() => setExcelToast(null), 2800);
  };

  const handleDirectInputPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text/plain');
    if (!pasted || (!pasted.includes('\t') && !pasted.includes('\n'))) {
      return; // Normal single-cell paste
    }
    const parsed = parseExcelToVariableRows(pasted, variables);
    if (parsed.rows.length > 0 && parsed.matchedTokens.length > 0) {
      e.preventDefault();
      onApplyExcelRows(parsed.rows, parsed.rows.length > 1);
      setExcelToast(
        parsed.rows.length === 1
          ? `${parsed.matchedTokens.length} variáveis coladas do Excel`
          : `${parsed.rows.length} linhas coladas do Excel (lote ativado)`
      );
      setTimeout(() => setExcelToast(null), 2800);
    }
  };

  const lineNumbers = useMemo(() => {
    const count = Math.max(1, value.split('\n').length);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [value]);

  const warningStats = useMemo(() => {
    let errors = 0;
    let warns = 0;
    let infos = 0;
    for (const w of warnings) {
      if (w.severity === 'error') errors++;
      else if (w.severity === 'warning') warns++;
      else infos++;
    }
    return { errors, warns, infos };
  }, [warnings]);

  const filledVariableCount = useMemo(
    () => variables.filter((v) => (variableValues[v.token] ?? '').trim().length > 0).length,
    [variables, variableValues]
  );

  // Jump to and select exact ZPL line when requested from Visual Inspector or Diagnostics
  useEffect(() => {
    if (!jumpToLineRequest) return;
    setEditorTab('code');

    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const { start, end } = getLineOffsetRange(value, jumpToLineRequest.line);
      if (jumpToLineRequest.focus !== false) {
        textarea.focus();
      }
      textarea.setSelectionRange(start, end);

      // Compute exact vertical scroll position using fixed 22px integer line height
      const lineHeightPx = 22;
      const targetY = Math.max(
        0,
        (jumpToLineRequest.line - 1) * lineHeightPx - textarea.clientHeight * 0.35
      );
      textarea.scrollTop = targetY;
      syncScrollLayers();
      setCursorOffset(start);
      setSelectedCmdIndex(null);
      onCursorLineChange(jumpToLineRequest.line);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToLineRequest]);

  // Global Ctrl+F / Cmd+F opens inline Find & Replace when on code tab
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (editorTab === 'code') {
          e.preventDefault();
          setShowSearch(true);
          // Pre-fill selected text if any
          const ta = textareaRef.current;
          if (ta && ta.selectionStart !== ta.selectionEnd) {
            const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
            if (sel && !sel.includes('\n') && sel.length <= 80) {
              setSearchQuery(sel);
            }
          }
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [editorTab]);

  const scrollToMatch = (idx: number) => {
    const m = searchMatches[idx];
    const ta = textareaRef.current;
    if (!m || !ta) return;
    const line = getLineFromOffset(value, m.start);
    const lineHeightPx = 22;
    const targetY = Math.max(0, (line - 1) * lineHeightPx - ta.clientHeight * 0.35);
    ta.scrollTop = targetY;
    syncScrollLayers();
    onCursorLineChange(line);
  };

  const handleNextMatch = () => {
    if (searchMatches.length === 0) return;
    const next = (activeMatchIdx + 1) % searchMatches.length;
    setActiveMatchIdx(next);
    scrollToMatch(next);
  };

  const handlePrevMatch = () => {
    if (searchMatches.length === 0) return;
    const prev = (activeMatchIdx - 1 + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(prev);
    scrollToMatch(prev);
  };

  const handleReplaceCurrent = () => {
    const m = searchMatches[activeMatchIdx];
    if (!m) return;
    const nextText = value.slice(0, m.start) + replaceQuery + value.slice(m.end);
    onChange(nextText);
  };

  const handleReplaceAll = () => {
    if (!searchQuery || searchMatches.length === 0) return;
    let out = '';
    let cursor = 0;
    for (const m of searchMatches) {
      out += value.slice(cursor, m.start) + replaceQuery;
      cursor = m.end;
    }
    out += value.slice(cursor);
    onChange(out);
    setActiveMatchIdx(0);
  };

  const syncScrollLayers = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const st = ta.scrollTop;
    const sl = ta.scrollLeft;
    if (gutterInnerRef.current) {
      gutterInnerRef.current.style.transform = `translate3d(0, ${-st}px, 0)`;
    }
    if (highlightInnerRef.current) {
      highlightInnerRef.current.style.transform = `translate3d(${-sl}px, ${-st}px, 0)`;
    }
    if (activeLineInnerRef.current) {
      activeLineInnerRef.current.style.transform = `translate3d(0, ${-st}px, 0)`;
    }
  };

  useLayoutEffect(() => {
    syncScrollLayers();
  }, [value, activeLine, highlightEnabled, editorTab]);

  const handleScroll = () => {
    syncScrollLayers();
  };

  const syncCursorLine = (target: HTMLTextAreaElement) => {
    const offset = target.selectionStart ?? 0;
    const line = getLineFromOffset(target.value, offset);
    setCursorOffset(offset);
    setSelectedCmdIndex(null);
    onCursorLineChange(line);
  };

  const jumpToLineLocally = (line: number) => {
    setEditorTab('code');
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const { start, end } = getLineOffsetRange(value, line);
      textarea.focus();
      textarea.setSelectionRange(start, end);
      const lineHeightPx = 22;
      const targetY = Math.max(0, (line - 1) * lineHeightPx - textarea.clientHeight * 0.35);
      textarea.scrollTop = targetY;
      syncScrollLayers();
      setCursorOffset(start);
      setSelectedCmdIndex(null);
      onCursorLineChange(line);
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      if (textareaRef.current) {
        textareaRef.current.select();
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    }
  };

  const handleShareClick = async () => {
    const ok = await onShareLink();
    if (ok) {
      setSharedLink(true);
      setTimeout(() => setSharedLink(false), 2000);
    }
  };

  const handleCopyCompiledZpl = async () => {
    if (!velocityCompiledZpl) return;
    try {
      await navigator.clipboard.writeText(velocityCompiledZpl);
      setCopiedCompiledZpl(true);
      setTimeout(() => setCopiedCompiledZpl(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const readZplFile = (file: File) => {
    if (file.size > 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (file.name.toLowerCase().endsWith('.json')) {
          onChangeVelocityJson(reader.result);
          setEditorTab('json');
        } else {
          onChange(reader.result);
        }
      }
    };
    reader.readAsText(file);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) readZplFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readZplFile(file);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = value.slice(0, start) + '  ' + value.slice(end);
      onChange(updated);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const hasErrors = warningStats.errors > 0;
  const hasWarns = warningStats.warns > 0;

  return (
    <section
      aria-label="Editor de código ZPL"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`relative flex flex-col h-full bg-white dark:bg-[#161B22] border-r border-slate-200 dark:border-slate-800 transition-colors ${
        isDragging ? 'ring-2 ring-inset ring-blue-600' : ''
      }`}
    >
      {/* Editor Header Toolbar */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#12171E]">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Segmented Switcher: Código | Variáveis | JSON */}
          <div
            role="tablist"
            aria-label="Modo do painel do editor"
            className="inline-flex items-center p-0.5 bg-slate-200/80 dark:bg-slate-800 rounded-md shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={editorTab === 'code'}
              onClick={() => setEditorTab('code')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                editorTab === 'code'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>ZPL</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={editorTab === 'variables'}
              onClick={() => setEditorTab('variables')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                editorTab === 'variables'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Braces className="w-3.5 h-3.5" />
              <span>
                Variáveis{variables.length > 0 ? ` (${variables.length})` : ''}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={editorTab === 'json'}
              onClick={() => setEditorTab('json')}
              title="Payload JSON para templates Apache Velocity (Manhattan Active)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                editorTab === 'json'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                  : isVelocity
                    ? 'text-blue-700 dark:text-blue-400 hover:text-blue-900 dark:hover:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>
                JSON{velocityBatchCount > 1 && isVelocity ? ` (${velocityBatchCount})` : ''}
              </span>
            </button>
          </div>

          <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0 truncate">
            <span className="font-mono tabular-nums whitespace-nowrap">
              {lineNumbers.length}L
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums whitespace-nowrap">
              {fieldCount} {fieldCount === 1 ? 'campo' : 'campos'}
            </span>
            {labelCount > 1 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400 whitespace-nowrap">
                  {labelCount} etq.
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".zpl,.vm,.txt,.prn,.lbl,.json"
            onChange={handleFileSelect}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Abrir arquivo .zpl, .vm, .json, .txt ou .prn"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Abrir</span>
          </button>

          <button
            type="button"
            onClick={onFormat}
            disabled={isVelocity}
            title={
              isVelocity
                ? 'Formatação ZPL desativada para preservar diretivas Apache Velocity (#if/#set)'
                : 'Formatar e organizar comandos ZPL em linhas'
            }
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span className="hidden 2xl:inline">Formatar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditorTab('code');
              setShowSearch((prev) => !prev);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            title="Buscar e substituir no código (Ctrl+F)"
            aria-pressed={showSearch}
            className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              showSearch
                ? 'bg-slate-200/90 dark:bg-slate-800 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleShareClick}
            disabled={!value.trim()}
            title="Copiar link compartilhável com ZPL, JSON e dimensões"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {sharedLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Link2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden 2xl:inline">{sharedLink ? 'Link copiado' : 'Link'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            title="Copiar código ZPL original"
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span className="hidden 2xl:inline">{copied ? 'Copiado' : 'Copiar'}</span>
          </button>

          <button
            type="button"
            onClick={() => onChange('')}
            title="Limpar editor"
            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Inline Find & Replace Bar (Ctrl+F) */}
      {editorTab === 'code' && showSearch && (
        <div className="px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#12171E] space-y-1.5">
          <div className="flex items-center gap-1.5">
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) handlePrevMatch();
                  else handleNextMatch();
                } else if (e.key === 'Escape') {
                  setShowSearch(false);
                  textareaRef.current?.focus();
                }
              }}
              placeholder="Buscar no código..."
              className="flex-1 min-w-0 h-7 px-2.5 text-xs font-mono bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 min-w-[3.2rem] text-center whitespace-nowrap">
              {searchQuery
                ? searchMatches.length > 0
                  ? `${activeMatchIdx + 1}/${searchMatches.length}`
                  : '0/0'
                : '—'}
            </span>
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              aria-pressed={caseSensitive}
              title="Diferenciar maiúsculas/minúsculas"
              className={`h-7 px-2 text-[11px] font-mono font-semibold border rounded transition-colors whitespace-nowrap ${
                caseSensitive
                  ? 'bg-blue-700 text-white border-blue-700'
                  : 'bg-white dark:bg-[#0D1117] text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Aa
            </button>
            <button
              type="button"
              onClick={handlePrevMatch}
              disabled={searchMatches.length === 0}
              aria-label="Ocorrência anterior"
              className="h-7 w-7 inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 rounded"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleNextMatch}
              disabled={searchMatches.length === 0}
              aria-label="Próxima ocorrência"
              className="h-7 w-7 inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 rounded"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSearch(false);
                textareaRef.current?.focus();
              }}
              aria-label="Fechar busca"
              className="h-7 w-7 inline-flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setShowSearch(false);
                  textareaRef.current?.focus();
                }
              }}
              placeholder="Substituir por..."
              className="flex-1 min-w-0 h-7 px-2.5 text-xs font-mono bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="button"
              onClick={handleReplaceCurrent}
              disabled={searchMatches.length === 0}
              className="h-7 px-2.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 rounded whitespace-nowrap"
            >
              Subst.
            </button>
            <button
              type="button"
              onClick={handleReplaceAll}
              disabled={searchMatches.length === 0}
              className="h-7 px-2.5 text-[11px] font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-35 rounded whitespace-nowrap"
            >
              Tudo
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area: Code Editor OR WMS Variable Simulator */}
      {editorTab === 'code' ? (
        <div className="relative flex flex-1 min-h-0 overflow-hidden">
          <div
            aria-hidden="true"
            className="select-none overflow-hidden relative bg-slate-50/60 dark:bg-[#12171E] border-r border-slate-200/80 dark:border-slate-800/80 min-w-[3rem]"
          >
            <div
              ref={gutterInnerRef}
              className="py-4 pl-2 pr-2.5 text-right font-mono text-[12px] leading-[22px] tabular-nums text-slate-400 dark:text-slate-600 will-change-transform"
            >
              {lineNumbers.map((num) => (
                <div
                  key={num}
                  className={
                    activeLine === num
                      ? 'h-[22px] leading-[22px] text-blue-700 dark:text-blue-300 font-semibold bg-blue-100/85 dark:bg-blue-900/40 -ml-2 -mr-2.5 pl-2 pr-2.5 rounded-l-xs'
                      : 'h-[22px] leading-[22px]'
                  }
                >
                  {num}
                </div>
              ))}
            </div>
          </div>

          <div className="relative flex-1 min-w-0 h-full overflow-hidden">
            {/* Full-width active line highlight band (always mounted & transform-synced for zero scroll drift) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              <div
                ref={activeLineInnerRef}
                className="relative will-change-transform"
                style={{ height: `${lineNumbers.length * 22 + 32}px` }}
              >
                {activeLine !== null && (
                  <div
                    className="absolute left-0 right-0 bg-blue-100/75 dark:bg-blue-900/35 border-y border-blue-200/80 dark:border-blue-800/60"
                    style={{
                      top: `${16 + (activeLine - 1) * 22}px`,
                      height: '22px',
                    }}
                  />
                )}
              </div>
            </div>

            {highlightEnabled && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                <pre
                  ref={highlightInnerRef}
                  style={{ tabSize: 2 }}
                  className="m-0 py-4 px-4 font-mono text-[13px] leading-[22px] text-slate-800 dark:text-slate-100 whitespace-pre will-change-transform"
                >
                  {highlightedContent}
                </pre>
              </div>
            )}

            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => {
                onChange(e.target.value);
                syncCursorLine(e.target);
              }}
              onClick={(e) => syncCursorLine(e.currentTarget)}
              onKeyUp={(e) => syncCursorLine(e.currentTarget)}
              onSelect={(e) => syncCursorLine(e.currentTarget)}
              onScroll={handleScroll}
              onKeyDown={handleKeyDown}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              style={{ tabSize: 2 }}
              placeholder="Cole seu código ZPL aqui (ex: ^XA ^FO40,40 ^A0N,40,40 ^FDOlá Mundo^FS ^XZ) ou arraste um arquivo .zpl..."
              className={`studio-scroll block absolute inset-0 z-10 w-full h-full resize-none m-0 border-0 py-4 px-4 font-mono text-[13px] leading-[22px] bg-transparent placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none whitespace-pre overflow-auto ${
                highlightEnabled
                  ? 'text-transparent caret-slate-900 dark:caret-slate-100 selection:bg-blue-600/20 dark:selection:bg-blue-400/25'
                  : 'text-slate-800 dark:text-slate-100'
              }`}
            />
          </div>

          {isDragging && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-blue-600/10 backdrop-blur-[1px]">
              <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border border-blue-600 rounded-lg text-sm font-medium text-blue-700 dark:text-blue-300 shadow-sm">
                Solte o arquivo .zpl ou .txt para importar
              </div>
            </div>
          )}
        </div>
      ) : editorTab === 'variables' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-[#161B22]">
          {variables.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 max-w-sm mx-auto">
              <Braces className="w-7 h-7 text-slate-400 dark:text-slate-500 mb-3" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Nenhuma variável WMS detectada
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                O simulador identifica automaticamente variáveis dentro de{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">^FD</code> nos formatos{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">~lpn,30~</code> (JDA/Blue Yonder),{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">{'{{CAMPO}}'}</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">{'{SKU}'}</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">@LOTE@</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">%PEDIDO%</code>,{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">$CAMPO$</code> e{' '}
                <code className="font-mono text-slate-800 dark:text-slate-200">{'<<CAMPO>>'}</code>.
              </p>
              <button
                type="button"
                onClick={onLoadVariablesTemplate}
                className="mt-4 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                Carregar modelo WMS com variáveis
              </button>
            </div>
          ) : (
            <>
              {/* Simulator Controls Bar */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/50 dark:bg-[#12171E]">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={variablesEnabled}
                      onChange={(e) => onToggleVariablesEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                    />
                    Simular valores na prévia sem alterar o ZPL
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {filledVariableCount}/{variables.length} preenchidas
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowExcelPaste((v) => !v)}
                    aria-expanded={showExcelPaste}
                    title="Colar tabela ou células copiadas do Excel, Google Sheets ou consulta SQL"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap ${
                      showExcelPaste
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" />
                    Colar do Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => onFillSampleVariables('normal')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    Preencher exemplo
                  </button>
                  <button
                    type="button"
                    onClick={() => onFillSampleVariables('stress')}
                    title="Preenche nomes e endereços extensos para testar estouro de linha e sobreposição"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-950/50 rounded-md transition-colors whitespace-nowrap"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Pior caso
                  </button>
                  <button
                    type="button"
                    onClick={onClearVariables}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Restaurar
                  </button>
                </div>

                {excelToast && (
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    {excelToast}
                  </p>
                )}
              </div>

              {/* Inline Excel / Planilha Paste Panel */}
              {showExcelPaste && (
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-emerald-50/40 dark:bg-emerald-950/15 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Colar dados do Excel / Planilha
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyExcelHeader}
                        title="Copia os nomes das variáveis separados por TAB para colar na linha 1 do Excel"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline underline-offset-2 whitespace-nowrap"
                      >
                        {copiedExcelHeader ? (
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedExcelHeader ? 'Cabeçalho copiado' : 'Copiar cabeçalho p/ Excel'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowExcelPaste(false)}
                        aria-label="Fechar importação do Excel"
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <textarea
                    value={excelRawText}
                    onChange={(e) => setExcelRawText(e.target.value)}
                    rows={4}
                    autoFocus
                    placeholder={`Cole células copiadas do Excel (Ctrl+V):\n• Tabela com cabeçalho na 1ª linha (${variables
                      .slice(0, 3)
                      .map((v) => v.key)
                      .join('  ')})\n• 2 colunas (nome do campo + valor)\n• Ou só os valores na ordem da lista (1 ou várias linhas)`}
                    className="studio-scroll w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
                  />

                  {excelPreview && excelPreview.rows.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-medium text-emerald-700 dark:text-emerald-400">
                          {excelPreview.mode === 'header-table'
                            ? 'Tabela com cabeçalho'
                            : excelPreview.mode === 'key-value'
                              ? 'Par campo / valor'
                              : 'Mapeamento por ordem'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {excelPreview.matchedTokens.length}{' '}
                          {excelPreview.matchedTokens.length === 1
                            ? 'variável reconhecida'
                            : 'variáveis reconhecidas'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {excelPreview.rowCount}{' '}
                          {excelPreview.rowCount === 1 ? 'linha' : 'linhas'}
                        </span>
                        {excelPreview.unmatchedHeaders.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-500 dark:text-slate-400">
                              Ignoradas: {excelPreview.unmatchedHeaders.slice(0, 3).join(', ')}
                              {excelPreview.unmatchedHeaders.length > 3 ? '…' : ''}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleConfirmExcelImport(false)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap"
                        >
                          {excelPreview.rowCount > 1
                            ? 'Aplicar (navegar linha a linha)'
                            : 'Aplicar valores'}
                        </button>
                        {excelPreview.rowCount > 1 && (
                          <button
                            type="button"
                            onClick={() => handleConfirmExcelImport(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            Gerar lote ({Math.min(excelPreview.rowCount, 50)} etiquetas)
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Multi-Row Excel Navigator & Batch Toggle */}
              {excelRows.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-blue-50/70 dark:bg-blue-950/25 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-blue-900 dark:text-blue-200">
                      Planilha:
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeExcelRowIndex(Math.max(0, excelRowIndex - 1))}
                      disabled={excelRowIndex <= 0}
                      aria-label="Linha anterior da planilha"
                      className="p-0.5 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-35 rounded"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="font-mono tabular-nums text-blue-900 dark:text-blue-200">
                      Linha {excelRowIndex + 1} / {excelRows.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeExcelRowIndex(Math.min(excelRows.length - 1, excelRowIndex + 1))
                      }
                      disabled={excelRowIndex >= excelRows.length - 1}
                      aria-label="Próxima linha da planilha"
                      className="p-0.5 text-blue-800 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-35 rounded"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-blue-900 dark:text-blue-200 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={excelBatchMode}
                        onChange={(e) => onToggleExcelBatchMode(e.target.checked)}
                        className="rounded border-blue-400 text-blue-700 focus:ring-blue-600"
                      />
                      Gerar lote ({Math.min(excelRows.length, 50)} etq.)
                    </label>
                    <button
                      type="button"
                      onClick={onClearExcelRows}
                      title="Sair do modo planilha"
                      className="p-1 text-blue-700/70 dark:text-blue-300/70 hover:text-red-600 dark:hover:text-red-400 rounded"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* JDA / WMS Header Directives notice */}
              {directives.length > 0 && (
                <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0D1117] text-[11px] text-slate-600 dark:text-slate-400">
                  Diretiva WMS ignorada na prévia (mantida no código):{' '}
                  <code className="font-mono text-slate-800 dark:text-slate-200">
                    {directives.join(', ')}
                  </code>
                </div>
              )}

              {/* Variables Input List */}
              <div className="flex-1 overflow-y-auto studio-scroll divide-y divide-slate-200/80 dark:divide-slate-800">
                {variables.map((v) => {
                  const currentVal = variableValues[v.token] ?? '';
                  const overMax =
                    v.maxLength !== undefined && currentVal.length > v.maxLength;
                  return (
                    <div key={v.token} className="px-4 py-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <code className="font-mono font-medium text-blue-700 dark:text-blue-400 truncate">
                          {v.token}
                        </code>
                        <span
                          className={`font-mono tabular-nums text-[11px] shrink-0 ${
                            overMax
                              ? 'text-amber-700 dark:text-amber-400 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {v.occurrences}× ·{' '}
                          {v.maxLength !== undefined
                            ? `${currentVal.length}/${v.maxLength} car.`
                            : `${currentVal.length} car.`}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={currentVal}
                        onChange={(e) => onChangeVariableValue(v.token, e.target.value)}
                        onPaste={handleDirectInputPaste}
                        placeholder={`Valor para ${v.key} (ou cole células do Excel)...`}
                        className={`w-full px-3 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1117] text-slate-900 dark:text-slate-100 border rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                          overMax
                            ? 'border-amber-400 dark:border-amber-700'
                            : 'border-slate-300 dark:border-slate-700'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-[#161B22]">
          {/* Velocity JSON Controls Bar */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/50 dark:bg-[#12171E]">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={velocityEnabled}
                  onChange={(e) => onToggleVelocityEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                Avaliar Apache Velocity com este JSON
              </label>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {!isVelocity
                  ? 'Sem diretivas Velocity'
                  : velocityBatchCount > 1
                    ? `Lote: ${velocityBatchCount} etq.`
                    : velocityEnabled
                      ? 'Motor Velocity ativo'
                      : 'Pausado'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onGenerateVelocityJson('normal')}
                title="Lê os campos payload.* do template atual e gera um JSON de exemplo pronto"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                Gerar do template
              </button>
              <button
                type="button"
                onClick={() => onGenerateVelocityJson('stress')}
                title="Gera JSON com descrição >30 caracteres, multi_sku e mixed para testar todos os #if"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-950/50 rounded-md transition-colors whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Pior caso
              </button>
              <button
                type="button"
                onClick={onFormatVelocityJson}
                disabled={!velocityJson.trim()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Formatar JSON
              </button>
              {isVelocity && velocityCompiledZpl && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowCompiledZpl((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors whitespace-nowrap ${
                      showCompiledZpl
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {showCompiledZpl ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    Ver ZPL gerado
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCompiledZpl}
                    title="Copiar o ZPL final já avaliado pelo Velocity"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    {copiedCompiledZpl ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCompiledZpl ? 'ZPL copiado' : 'Copiar ZPL'}
                  </button>
                </>
              )}
            </div>

            {!isVelocity && (
              <div className="flex items-center justify-between gap-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Cole um template Apache Velocity (Manhattan Active) na aba ZPL ou teste o modelo pronto.
                </span>
                <button
                  type="button"
                  onClick={onLoadVelocityTemplate}
                  className="font-medium text-blue-700 dark:text-blue-400 hover:underline underline-offset-2 whitespace-nowrap shrink-0"
                >
                  Carregar modelo Manhattan
                </button>
              </div>
            )}
          </div>

          {/* Inline JSON or Velocity Syntax Error */}
          {(velocityJsonError || velocityError) && (
            <div className="px-4 py-2 border-b border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 flex items-start gap-2 text-xs text-red-800 dark:text-red-300">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span className="font-mono break-words">
                {velocityJsonError ?? velocityError}
              </span>
            </div>
          )}

          {/* Optional Compiled ZPL Read-Only Drawer */}
          {showCompiledZpl && isVelocity && velocityCompiledZpl && (
            <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D1117]">
              <div className="flex items-center justify-between px-4 py-1.5 border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                <span>ZPL gerado pelo Apache Velocity (enviado para a prévia / Labelary)</span>
                <button
                  type="button"
                  onClick={() => setShowCompiledZpl(false)}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Fechar
                </button>
              </div>
              <pre className="studio-scroll max-h-44 overflow-auto px-4 py-2.5 font-mono text-[11px] leading-[1.55] text-slate-700 dark:text-slate-300 whitespace-pre">
                {velocityCompiledZpl}
              </pre>
            </div>
          )}

          {/* JSON Payload Editor */}
          <textarea
            value={velocityJson}
            onChange={(e) => onChangeVelocityJson(e.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            placeholder={`Cole aqui o JSON do Manhattan Active, por exemplo:\n{\n  "Engine": "Velocity",\n  "Version": "24.2",\n  "DeviceType": "ZEBRA",\n  "payload": {\n    "LpnId": "LPN0000849201",\n    "ItemId": "SKU-40291",\n    "ItemDescription": "CAIXA SENSOR OPTICO INDUSTRIAL XR-420 24V",\n    "LpnQuantity": 48\n  }\n}`}
            className="studio-scroll flex-1 w-full h-full resize-none p-4 font-mono text-[12.5px] leading-[1.6] text-slate-800 dark:text-slate-100 bg-transparent placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none whitespace-pre overflow-auto"
          />

          {/* Compact Manhattan Active Hint Footer */}
          <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#12171E] text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Aceita envelope <code className="font-mono text-slate-700 dark:text-slate-300">{'{"payload":{...}}'}</code>, payload direto ou array <code className="font-mono text-slate-700 dark:text-slate-300">[{'{...}'}]</code> para lote.{' '}
            <code className="font-mono text-slate-700 dark:text-slate-300">DocumentTranslator.getI18NValue</code> é resolvido automaticamente (opcional: adicione <code className="font-mono text-slate-700 dark:text-slate-300">"i18n"</code> no JSON).
          </div>
        </div>
      )}

      {/* Contextual ZPL Command & Parameter Reference Bar */}
      {editorTab === 'code' && lineInspection && activeInspectedCmd && (
        showCommandHelp ? (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#12171E] text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <BookOpen className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0" />
                {lineInspection.commands.length > 1 ? (
                  <div className="flex items-center gap-1 flex-wrap" role="tablist" aria-label="Comandos desta linha">
                    {lineInspection.commands.map((cmd, idx) => {
                      const active =
                        (selectedCmdIndex !== null ? selectedCmdIndex : lineInspection.activeIndex) === idx;
                      return (
                        <button
                          key={`${cmd.code}-${cmd.start}`}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setSelectedCmdIndex(idx)}
                          className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-blue-700 text-white'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {cmd.code}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <code className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                    {activeInspectedCmd.doc.code}
                  </code>
                )}

                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>

                <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                  {activeInspectedCmd.doc.signature}
                </span>

                {!commandHelpExpanded && activeInspectedCmd.activeParamIndex >= 0 && (
                  (() => {
                    const p = activeInspectedCmd.params[activeInspectedCmd.activeParamIndex];
                    if (!p) return null;
                    return (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-medium truncate max-w-[240px]">
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="font-mono">{p.name}</span>
                        {p.value !== null && (
                          <span className="font-mono opacity-80">={p.value}</span>
                        )}
                      </span>
                    );
                  })()
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setCommandHelpExpanded((v) => !v)}
                  className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline underline-offset-2 whitespace-nowrap"
                >
                  {commandHelpExpanded ? 'Recolher' : 'Ver parâmetros'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCommandHelp(false)}
                  aria-label="Ocultar ajuda de comandos"
                  title="Ocultar ajuda de comandos"
                  className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {!commandHelpExpanded && (
              <div className="px-4 pb-1.5 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {activeInspectedCmd.activeParamIndex >= 0 &&
                activeInspectedCmd.params[activeInspectedCmd.activeParamIndex]
                  ? `${activeInspectedCmd.params[activeInspectedCmd.activeParamIndex].name}: ${activeInspectedCmd.params[activeInspectedCmd.activeParamIndex].description}`
                  : activeInspectedCmd.doc.summary}
              </div>
            )}

            {commandHelpExpanded && (
              <div className="px-4 pb-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2 max-h-56 overflow-y-auto studio-scroll">
                <div>
                  <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {activeInspectedCmd.doc.signature}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    {activeInspectedCmd.doc.summary}
                  </p>
                </div>

                {activeInspectedCmd.params.length > 0 && (
                  <div>
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Parâmetros:
                    </div>
                    <ul className="space-y-1 pl-3.5 list-disc marker:text-slate-400 dark:marker:text-slate-600">
                      {activeInspectedCmd.params.map((p) => (
                        <li
                          key={p.name}
                          className={`text-[11px] leading-relaxed rounded px-1 -ml-1 ${
                            p.active
                              ? 'bg-blue-100/80 dark:bg-blue-900/35 text-slate-900 dark:text-slate-100'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <strong className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {p.name}
                          </strong>
                          {p.value !== null && (
                            <span className="ml-1.5 font-mono text-[10px] text-blue-700 dark:text-blue-400">
                              [atual: {p.value}]
                            </span>
                          )}
                          <span className="text-slate-600 dark:text-slate-400">
                            : {p.description}
                          </span>
                          {p.defaultValue && (
                            <span className="text-slate-500 dark:text-slate-500">
                              {' '}Padrão: {p.defaultValue}.
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <div>
                    Exemplo (uso comum):{' '}
                    <code className="font-mono italic text-slate-800 dark:text-slate-200">
                      {activeInspectedCmd.doc.commonExample}
                    </code>
                  </div>
                  {activeInspectedCmd.doc.fullExample && (
                    <div>
                      Exemplo (uso completo):{' '}
                      <code className="font-mono italic text-slate-800 dark:text-slate-200">
                        {activeInspectedCmd.doc.fullExample}
                      </code>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex justify-end px-4 py-1 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#12171E]">
            <button
              type="button"
              onClick={() => setShowCommandHelp(true)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
            >
              <BookOpen className="w-3 h-3" />
              Mostrar ajuda do comando ({activeInspectedCmd.doc.code})
            </button>
          </div>
        )
      )}

      {/* Active Apache Velocity Notice Strip when in Code view */}
      {editorTab === 'code' && isVelocity && (
        <div
          className={`flex items-center justify-between gap-2 px-4 py-1.5 border-t border-slate-200 dark:border-slate-800 text-xs ${
            velocityJsonError || velocityError
              ? 'bg-red-50/80 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              : 'bg-blue-50/70 dark:bg-blue-950/25 text-blue-800 dark:text-blue-300'
          }`}
        >
          <span className="truncate">
            {velocityJsonError
              ? velocityJsonError
              : velocityError
                ? `Erro Velocity: ${velocityError}`
                : velocityEnabled
                  ? velocityJson.trim()
                    ? `Apache Velocity ativo com JSON${
                        velocityBatchCount > 1 ? ` · lote de ${velocityBatchCount} etiquetas` : ''
                      }`
                    : 'Template Apache Velocity (Manhattan Active) detectado · informe um JSON para preencher os campos'
                  : 'Template Apache Velocity detectado (avaliação pausada)'}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {!velocityJson.trim() && (
              <button
                type="button"
                onClick={() => {
                  onGenerateVelocityJson('normal');
                  setEditorTab('json');
                }}
                className="font-medium underline underline-offset-2 whitespace-nowrap hover:text-blue-950 dark:hover:text-blue-200"
              >
                Gerar JSON
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditorTab('json')}
              className="font-medium underline underline-offset-2 whitespace-nowrap hover:text-blue-950 dark:hover:text-blue-200"
            >
              {velocityJson.trim() ? 'Editar JSON' : 'Abrir JSON'}
            </button>
          </div>
        </div>
      )}

      {/* Active Simulation / Detected Variables Notice Strip when in Code view */}
      {editorTab === 'code' && !isVelocity && variables.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-4 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-blue-50/70 dark:bg-blue-950/25 text-xs text-blue-800 dark:text-blue-300">
          <span className="truncate">
            {variablesEnabled && filledVariableCount > 0
              ? `Simulando ${filledVariableCount} de ${variables.length} ${
                  variables.length === 1 ? 'variável' : 'variáveis'
                } na prévia (código original preservado)`
              : `${variables.length} ${
                  variables.length === 1 ? 'variável WMS detectada' : 'variáveis WMS detectadas'
                } (${variables
                  .slice(0, 2)
                  .map((v) => v.token)
                  .join(', ')}${variables.length > 2 ? '…' : ''})`}
          </span>
          <div className="flex items-center gap-3 shrink-0">
            {filledVariableCount === 0 && (
              <button
                type="button"
                onClick={() => onFillSampleVariables('normal')}
                className="font-medium underline underline-offset-2 whitespace-nowrap hover:text-blue-950 dark:hover:text-blue-200"
              >
                Simular exemplo
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditorTab('variables')}
              className="font-medium underline underline-offset-2 whitespace-nowrap hover:text-blue-950 dark:hover:text-blue-200"
            >
              {filledVariableCount > 0 ? 'Editar valores' : 'Abrir variáveis'}
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Diagnostics Bar (clickable items jump to ZPL line) */}
      {warnings.length > 0 && (
        <div
          className={`border-t border-slate-200 dark:border-slate-800 ${
            hasErrors
              ? 'bg-red-50/75 dark:bg-red-950/25'
              : hasWarns
                ? 'bg-amber-50/75 dark:bg-amber-950/20'
                : 'bg-slate-50 dark:bg-slate-900/40'
          }`}
        >
          <button
            type="button"
            onClick={() => setShowWarnings((prev) => !prev)}
            className={`w-full flex items-center justify-between px-4 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
              hasErrors
                ? 'text-red-800 dark:text-red-300 hover:bg-red-100/60 dark:hover:bg-red-950/40'
                : hasWarns
                  ? 'text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 dark:hover:bg-amber-950/40'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
            }`}
          >
            <span className="inline-flex items-center gap-2 font-medium min-w-0 truncate">
              {hasErrors ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : hasWarns ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Info className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">
                {warningStats.errors > 0 &&
                  `${warningStats.errors} ${warningStats.errors === 1 ? 'erro' : 'erros'}`}
                {warningStats.errors > 0 && (warningStats.warns > 0 || warningStats.infos > 0)
                  ? ' · '
                  : ''}
                {warningStats.warns > 0 &&
                  `${warningStats.warns} ${warningStats.warns === 1 ? 'aviso' : 'avisos'}`}
                {warningStats.warns > 0 && warningStats.infos > 0 ? ' · ' : ''}
                {warningStats.infos > 0 &&
                  `${warningStats.infos} ${warningStats.infos === 1 ? 'alerta de margem' : 'alertas de margem'}`}
              </span>
            </span>
            <span className="text-[11px] underline underline-offset-2 whitespace-nowrap shrink-0 ml-2">
              {showWarnings ? 'Ocultar' : 'Ver detalhes'}
            </span>
          </button>

          {showWarnings && (
            <ul className="max-h-40 overflow-y-auto studio-scroll divide-y divide-slate-200/70 dark:divide-slate-800/80 px-2 pb-2">
              {warnings.map((w, idx) => {
                const Icon =
                  w.severity === 'error'
                    ? AlertCircle
                    : w.severity === 'warning'
                      ? AlertTriangle
                      : Info;
                const tone =
                  w.severity === 'error'
                    ? 'text-red-800 dark:text-red-300'
                    : w.severity === 'warning'
                      ? 'text-amber-900 dark:text-amber-200'
                      : 'text-slate-700 dark:text-slate-300';

                return (
                  <li key={`${w.message}-${idx}`}>
                    {w.line ? (
                      <button
                        type="button"
                        onClick={() => jumpToLineLocally(w.line!)}
                        title={`Ir para a linha ${w.line} no editor`}
                        className={`w-full text-left px-2 py-1.5 rounded flex items-start gap-2 text-xs hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${tone}`}
                      >
                        <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span className="flex-1">{w.message}</span>
                        <span className="font-mono text-[10px] opacity-75 whitespace-nowrap shrink-0 mt-0.5">
                          Ir L{w.line}
                        </span>
                      </button>
                    ) : (
                      <div className={`px-2 py-1.5 flex items-start gap-2 text-xs ${tone}`}>
                        <Icon className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{w.message}</span>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
