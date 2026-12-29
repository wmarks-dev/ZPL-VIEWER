import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Download,
  ImagePlus,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { convertImageToZpl, type ImageToZplResult } from '../zpl/imageToZpl';
import { parseDraftsBackup, serializeDraftsBackup } from '../zpl/share';
import { ZPL_REFERENCE_ITEMS, ZPL_TEMPLATES } from '../zpl/templates';
import type { SavedDraft, ZplTemplate } from '../zpl/types';

export type DrawerMode = 'templates' | 'image' | 'reference' | 'drafts' | null;

interface DrawerModalProps {
  mode: DrawerMode;
  onClose: () => void;
  onSelectTemplate: (template: ZplTemplate) => void;
  onInsertSnippet: (snippet: string) => void;
  drafts: SavedDraft[];
  onSaveDraft: (name: string) => void;
  onLoadDraft: (draft: SavedDraft) => void;
  onDeleteDraft: (id: string) => void;
  onImportDrafts: (imported: SavedDraft[]) => void;
  onShareDraft: (draft: SavedDraft) => Promise<boolean>;
}

export function DrawerModal({
  mode,
  onClose,
  onSelectTemplate,
  onInsertSnippet,
  drafts,
  onSaveDraft,
  onLoadDraft,
  onDeleteDraft,
  onImportDrafts,
  onShareDraft,
}: DrawerModalProps) {
  const [searchRef, setSearchRef] = useState('');
  const [draftName, setDraftName] = useState('');
  const [templateCategory, setTemplateCategory] = useState<string>('Todos');
  const [backupFeedback, setBackupFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [sharedDraftId, setSharedDraftId] = useState<string | null>(null);

  const templateCategories = ['Todos', ...Array.from(new Set(ZPL_TEMPLATES.map((t) => t.category)))];
  const filteredTemplates =
    templateCategory === 'Todos'
      ? ZPL_TEMPLATES
      : ZPL_TEMPLATES.filter((t) => t.category === templateCategory);

  // Image-to-ZPL state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [targetWidthDots, setTargetWidthDots] = useState(240);
  const [threshold, setThreshold] = useState(140);
  const [dither, setDither] = useState(true);
  const [invert, setInvert] = useState(false);
  const [posX, setPosX] = useState(40);
  const [posY, setPosY] = useState(40);
  const [imgResult, setImgResult] = useState<ImageToZplResult | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedFile) {
      setImgResult(null);
      return;
    }
    let cancelled = false;
    setImgError(null);
    convertImageToZpl(selectedFile, {
      targetWidthDots,
      threshold,
      dither,
      invert,
      posX,
      posY,
    })
      .then((res) => {
        if (!cancelled) setImgResult(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setImgError(err instanceof Error ? err.message : 'Erro ao converter imagem.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFile, targetWidthDots, threshold, dither, invert, posX, posY]);

  useEffect(() => {
    if (!mode) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mode, onClose]);

  if (!mode) return null;

  const titles: Record<Exclude<DrawerMode, null>, string> = {
    templates: 'Modelos prontos de etiquetas',
    image: 'Converter imagem em código ZPL',
    reference: 'Referência rápida de comandos ZPL',
    drafts: 'Rascunhos salvos neste navegador',
  };

  const filteredRef = ZPL_REFERENCE_ITEMS.filter((item) => {
    const q = searchRef.trim().toLowerCase();
    if (!q) return true;
    return (
      item.command.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q)
    );
  });

  const handleDraftSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim();
    if (!cleaned) return;
    onSaveDraft(cleaned);
    setDraftName('');
    setBackupFeedback({ kind: 'ok', text: 'Rascunho salvo com ZPL, JSON e variáveis atuais.' });
    setTimeout(() => setBackupFeedback(null), 2600);
  };

  const handleExportBackup = () => {
    if (drafts.length === 0) return;
    const json = serializeDraftsBackup(drafts);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    a.download = `zpl-studio-rascunhos-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupFeedback({ kind: 'ok', text: `Backup exportado com ${drafts.length} rascunhos.` });
    setTimeout(() => setBackupFeedback(null), 2600);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setBackupFeedback({ kind: 'err', text: 'Arquivo muito grande (limite de 5 MB).' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseDraftsBackup(String(reader.result ?? ''));
        onImportDrafts(imported);
        setBackupFeedback({
          kind: 'ok',
          text: `${imported.length} ${imported.length === 1 ? 'rascunho importado' : 'rascunhos importados'} com sucesso.`,
        });
        setTimeout(() => setBackupFeedback(null), 3000);
      } catch (err) {
        setBackupFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Erro ao ler backup JSON.',
        });
      }
    };
    reader.readAsText(file);
  };

  const handleShareDraftClick = async (draft: SavedDraft) => {
    const ok = await onShareDraft(draft);
    if (ok) {
      setSharedDraftId(draft.id);
      setTimeout(() => setSharedDraftId((curr) => (curr === draft.id ? null : curr)), 1800);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titles[mode]}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex flex-col w-full max-w-lg h-full bg-white dark:bg-[#161B22] border-l border-slate-200 dark:border-slate-800 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {titles[mode]}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-6">
          {mode === 'templates' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Selecione um modelo para carregar o código ZPL e ajustar automaticamente o tamanho da etiqueta.
              </p>

              {/* Category Filter Bar */}
              <div
                role="tablist"
                aria-label="Filtrar modelos por categoria"
                className="flex flex-wrap items-center gap-1.5"
              >
                {templateCategories.map((cat) => {
                  const active = templateCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTemplateCategory(cat)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        active
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                          : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {filteredTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-4 bg-white dark:bg-[#161B22] hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <span className="font-medium text-blue-700 dark:text-blue-400">
                            {tpl.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {tpl.width} × {tpl.height} {tpl.unit}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{tpl.dpmm} dpmm</span>
                        </div>
                        <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {tpl.name}
                        </h3>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {tpl.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTemplate(tpl);
                          onClose();
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        Carregar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mode === 'image' && (
            <div className="space-y-5">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Envie um logotipo ou ícone (PNG, JPG ou SVG) para gerar um bloco monocromático{' '}
                <code className="font-mono text-xs text-slate-800 dark:text-slate-200">^GFA</code>{' '}
                otimizado e inseri-lo diretamente na sua etiqueta.
              </p>

              <label className="flex flex-col items-center justify-center gap-2 p-6 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg cursor-pointer hover:border-blue-600 dark:hover:border-blue-500 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                <ImagePlus className="w-6 h-6 text-slate-500 dark:text-slate-400" />
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {selectedFile ? selectedFile.name : 'Escolher imagem do computador'}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG, WebP ou SVG (recomendado fundo claro)
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setSelectedFile(f);
                  }}
                />
              </label>

              {imgError && (
                <p className="text-xs text-red-600 dark:text-red-400">{imgError}</p>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Largura (dots)
                  </label>
                  <input
                    type="number"
                    min={32}
                    max={800}
                    step={8}
                    value={targetWidthDots}
                    onChange={(e) => setTargetWidthDots(Math.max(32, Math.min(800, Number(e.target.value) || 200)))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Limiar preto/branco ({threshold})
                  </label>
                  <input
                    type="range"
                    min={30}
                    max={235}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    className="w-full mt-2 accent-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Posição X (^FO)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={posX}
                    onChange={(e) => setPosX(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Posição Y (^FO)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={posY}
                    onChange={(e) => setPosY(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="flex items-center gap-6">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dither}
                    onChange={(e) => setDither(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Pontilhamento (Floyd-Steinberg)
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invert}
                    onChange={(e) => setInvert(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Inverter cores
                </label>
              </div>

              {imgResult && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Prévia térmica (1-bit)</span>
                    <span className="font-mono tabular-nums">
                      {imgResult.widthDots} × {imgResult.heightDots} dots · {imgResult.totalBytes} bytes
                    </span>
                  </div>
                  <div className="flex items-center justify-center p-4 bg-slate-100 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-800 rounded-lg">
                    <img
                      src={imgResult.previewDataUrl}
                      alt="Prévia monocromática da imagem para ZPL"
                      className="max-h-48 max-w-full object-contain bg-white border border-slate-300"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onInsertSnippet(imgResult.zplSnippet);
                      onClose();
                    }}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    Inserir comando ^GFA no código ZPL
                  </button>
                </div>
              )}
            </div>
          )}

          {mode === 'reference' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchRef}
                  onChange={(e) => setSearchRef(e.target.value)}
                  placeholder="Filtrar comando (ex: ^BC, QR, caixa, fonte)..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {filteredRef.map((item) => (
                  <div key={item.command} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <code className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                          {item.command}
                        </code>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onInsertSnippet(item.snippet);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <Plus className="w-3 h-3" />
                        Inserir
                      </button>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {item.syntax}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                ))}
                {filteredRef.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Nenhum comando encontrado para "{searchRef}".
                  </div>
                )}
              </div>
            </div>
          )}

          {mode === 'drafts' && (
            <div className="space-y-5">
              <form onSubmit={handleDraftSubmit} className="space-y-2.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Salvar etiqueta atual (ZPL + JSON + variáveis) como rascunho local
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Ex: Etiqueta LPN Manhattan Active"
                    className="flex-1 px-3 py-2 text-sm bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={!draftName.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <BookmarkPlus className="w-4 h-4" />
                    Salvar
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Backup dos rascunhos
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    disabled={drafts.length === 0}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Exportar JSON
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    Importar JSON
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={handleImportBackup}
                    />
                  </label>
                </div>
              </div>

              {backupFeedback && (
                <p
                  className={`text-xs ${
                    backupFeedback.kind === 'err'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {backupFeedback.text}
                </p>
              )}

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                  Etiquetas salvas ({drafts.length})
                </h3>
                {drafts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                    Nenhum rascunho salvo ainda. Use o campo acima para guardar versões frequentes da sua etiqueta.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {drafts.map((d) => {
                      const hasJson = Boolean(d.velocityJson && d.velocityJson.trim().length > 0);
                      const varCount = d.variableValues ? Object.keys(d.variableValues).length : 0;
                      return (
                        <div
                          key={d.id}
                          className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {d.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              {d.width} × {d.height} {d.unit} · {d.dpmm} dpmm
                              {hasJson ? ' · JSON' : ''}
                              {varCount > 0 ? ` · ${varCount} var.` : ''} ·{' '}
                              {new Date(d.updatedAt).toLocaleDateString('pt-BR')}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onLoadDraft(d);
                                onClose();
                              }}
                              className="px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors whitespace-nowrap"
                            >
                              Abrir
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShareDraftClick(d)}
                              title="Copiar link compartilhável deste rascunho"
                              aria-label={`Copiar link do rascunho ${d.name}`}
                              className="p-1.5 text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 rounded-md transition-colors"
                            >
                              {sharedDraftId === d.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Link2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteDraft(d.id)}
                              aria-label={`Excluir rascunho ${d.name}`}
                              className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
