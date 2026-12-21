import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileUp,
  Info,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { ZplWarning } from '../zpl/types';

interface ZplEditorProps {
  value: string;
  onChange: (next: string) => void;
  onFormat: () => void;
  warnings: ZplWarning[];
  fieldCount: number;
  labelCount: number;
}

export function ZplEditor({
  value,
  onChange,
  onFormat,
  warnings,
  fieldCount,
  labelCount,
}: ZplEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showWarnings, setShowWarnings] = useState(false);

  const lineNumbers = useMemo(() => {
    const count = Math.max(1, value.split('\n').length);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [value]);

  const handleScroll = () => {
    if (textareaRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API fallback
      if (textareaRef.current) {
        textareaRef.current.select();
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    }
  };

  const readZplFile = (file: File) => {
    if (file.size > 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChange(reader.result);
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
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#12171E]">
        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
          <span className="font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
            Código ZPL
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            {lineNumbers.length} {lineNumbers.length === 1 ? 'linha' : 'linhas'}
          </span>
          <span aria-hidden="true" className="hidden sm:inline">
            ·
          </span>
          <span className="hidden sm:inline font-mono tabular-nums whitespace-nowrap shrink-0">
            {fieldCount} {fieldCount === 1 ? 'campo' : 'campos'}
          </span>
          {labelCount > 1 && (
            <>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <span className="hidden sm:inline font-mono tabular-nums text-blue-700 dark:text-blue-400 whitespace-nowrap shrink-0">
                {labelCount} etiquetas
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".zpl,.txt,.prn,.lbl"
            onChange={handleFileSelect}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Abrir arquivo .zpl, .txt ou .prn"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Abrir</span>
          </button>

          <button
            type="button"
            onClick={onFormat}
            title="Formatar e organizar comandos ZPL em linhas"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Formatar</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            title="Copiar código ZPL"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline">{copied ? 'Copiado' : 'Copiar'}</span>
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

      {/* Code Area with Synced Line Gutter */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="select-none overflow-hidden py-4 pl-3 pr-3 text-right font-mono text-[12px] leading-[1.65] tabular-nums text-slate-400 dark:text-slate-600 bg-slate-50/60 dark:bg-[#12171E] border-r border-slate-200/80 dark:border-slate-800/80 min-w-[3rem]"
        >
          {lineNumbers.map((num) => (
            <div key={num}>{num}</div>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onScroll={handleScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="Cole seu código ZPL aqui (ex: ^XA ^FO40,40 ^A0N,40,40 ^FDOlá Mundo^FS ^XZ) ou arraste um arquivo .zpl..."
          className="studio-scroll flex-1 w-full h-full resize-none py-4 px-4 font-mono text-[13px] leading-[1.65] text-slate-800 dark:text-slate-100 bg-transparent placeholder:text-slate-400 dark:placeholder:text-slate-600 focus:outline-none whitespace-pre overflow-auto"
        />

        {isDragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-blue-600/10 backdrop-blur-[1px]">
            <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border border-blue-600 rounded-lg text-sm font-medium text-blue-700 dark:text-blue-300 shadow-sm">
              Solte o arquivo .zpl ou .txt para importar
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Diagnostics Bar (only when warnings exist) */}
      {warnings.length > 0 && (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/20">
          <button
            type="button"
            onClick={() => setShowWarnings((prev) => !prev)}
            className="w-full flex items-center justify-between px-4 py-2 text-xs text-amber-800 dark:text-amber-300 hover:bg-amber-100/60 dark:hover:bg-amber-950/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
          >
            <span className="inline-flex items-center gap-2 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {warnings.length}{' '}
              {warnings.length === 1 ? 'aviso de validação ZPL' : 'avisos de validação ZPL'}
            </span>
            <span className="text-[11px] underline underline-offset-2">
              {showWarnings ? 'Ocultar' : 'Ver detalhes'}
            </span>
          </button>

          {showWarnings && (
            <ul className="max-h-36 overflow-y-auto studio-scroll divide-y divide-amber-200/60 dark:divide-amber-900/40 px-4 pb-2">
              {warnings.map((w, idx) => (
                <li
                  key={`${w.message}-${idx}`}
                  className="py-1.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200"
                >
                  {w.severity === 'info' ? (
                    <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <span>{w.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
