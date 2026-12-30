import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookmarkPlus,
  Check,
  Download,
  ImagePlus,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Shield,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { convertImageToZpl, type ImageToZplResult } from '../zpl/imageToZpl';
import { parseDraftsBackup, serializeDraftsBackup } from '../zpl/share';
import type { AdminUserRecord } from '../zpl/catalogService';
import type { ZplReferenceItem } from '../zpl/templates';
import type { Dpmm, LabelConfig, SavedDraft, Unit, ZplTemplate } from '../zpl/types';
import { AdminAccessPanel, ReferenceForm, TemplateForm } from './CatalogAdminForms';

export type DrawerMode = 'templates' | 'image' | 'reference' | 'drafts' | null;

interface DrawerModalProps {
  mode: DrawerMode;
  onClose: () => void;
  currentZpl: string;
  currentConfig: LabelConfig;
  templates: ZplTemplate[];
  archivedTemplates: ZplTemplate[];
  references: ZplReferenceItem[];
  archivedReferences: ZplReferenceItem[];
  catalogLoading: boolean;
  onRefreshCatalog: () => Promise<void>;
  // Auth / Admin state
  authUser: User | null;
  authReady: boolean;
  authLoading: boolean;
  isAdmin: boolean;
  admins: AdminUserRecord[];
  onSignInAdmin: () => Promise<void>;
  onSignOutAdmin: () => Promise<void>;
  onAddAdmin: (uid: string, label: string) => Promise<void>;
  onRemoveAdmin: (uid: string) => Promise<void>;
  // Catalog CRUD
  onSaveTemplate: (data: {
    id?: string;
    name: string;
    category: string;
    description: string;
    width: number;
    height: number;
    unit: Unit;
    dpmm: Dpmm;
    zpl: string;
  }) => Promise<void>;
  onRemoveTemplate: (tpl: ZplTemplate) => Promise<void>;
  onRestoreTemplate: (id: string) => Promise<void>;
  onSaveReference: (data: {
    id?: string;
    command: string;
    title: string;
    syntax: string;
    description: string;
    snippet: string;
  }) => Promise<void>;
  onRemoveReference: (item: ZplReferenceItem) => Promise<void>;
  onRestoreReference: (id: string) => Promise<void>;
  // Existing actions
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
  currentZpl,
  currentConfig,
  templates,
  archivedTemplates,
  references,
  archivedReferences,
  catalogLoading,
  onRefreshCatalog,
  authUser,
  authReady,
  authLoading,
  isAdmin,
  admins,
  onSignInAdmin,
  onSignOutAdmin,
  onAddAdmin,
  onRemoveAdmin,
  onSaveTemplate,
  onRemoveTemplate,
  onRestoreTemplate,
  onSaveReference,
  onRemoveReference,
  onRestoreReference,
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
  const [searchTpl, setSearchTpl] = useState('');
  const [draftName, setDraftName] = useState('');
  const [templateCategory, setTemplateCategory] = useState<string>('Todos');
  const [backupFeedback, setBackupFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [sharedDraftId, setSharedDraftId] = useState<string | null>(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [catalogFeedback, setCatalogFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [savingCatalog, setSavingCatalog] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ZplTemplate | 'new' | null>(null);
  const [editingReference, setEditingReference] = useState<ZplReferenceItem | 'new' | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const templateCategories = ['Todos', ...Array.from(new Set(templates.map((t) => t.category)))];
  const filteredTemplates = templates.filter((t) => {
    const matchCat = templateCategory === 'Todos' || t.category === templateCategory;
    if (!matchCat) return false;
    const q = searchTpl.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.description.toLowerCase().includes(q)
    );
  });

  const flashCatalog = (kind: 'ok' | 'err', text: string) => {
    setCatalogFeedback({ kind, text });
    window.setTimeout(() => {
      setCatalogFeedback((curr) => (curr?.text === text ? null : curr));
    }, 3000);
  };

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

  const filteredRef = references.filter((item) => {
    const q = searchRef.trim().toLowerCase();
    if (!q) return true;
    return (
      item.command.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.syntax.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q)
    );
  });

  const handleSaveTemplateSubmit = async (data: Parameters<DrawerModalProps['onSaveTemplate']>[0]) => {
    setSavingCatalog(true);
    try {
      await onSaveTemplate(data);
      setEditingTemplate(null);
      flashCatalog('ok', 'Modelo salvo e compartilhado com o time.');
    } catch (err) {
      flashCatalog('err', err instanceof Error ? err.message : 'Erro ao salvar modelo.');
      throw err;
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleConfirmDeleteTemplate = async (tpl: ZplTemplate) => {
    setSavingCatalog(true);
    try {
      await onRemoveTemplate(tpl);
      setPendingDeleteId(null);
      flashCatalog(
        'ok',
        tpl.source === 'cloud'
          ? 'Modelo removido do catálogo.'
          : 'Modelo padrão ocultado para o time.'
      );
    } catch (err) {
      flashCatalog('err', err instanceof Error ? err.message : 'Erro ao remover modelo.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleSaveReferenceSubmit = async (data: Parameters<DrawerModalProps['onSaveReference']>[0]) => {
    setSavingCatalog(true);
    try {
      await onSaveReference(data);
      setEditingReference(null);
      flashCatalog('ok', 'Referência salva e compartilhada com o time.');
    } catch (err) {
      flashCatalog('err', err instanceof Error ? err.message : 'Erro ao salvar referência.');
      throw err;
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleConfirmDeleteReference = async (item: ZplReferenceItem) => {
    setSavingCatalog(true);
    try {
      await onRemoveReference(item);
      setPendingDeleteId(null);
      flashCatalog(
        'ok',
        item.source === 'cloud'
          ? 'Referência removida do catálogo.'
          : 'Referência padrão ocultada para o time.'
      );
    } catch (err) {
      flashCatalog('err', err instanceof Error ? err.message : 'Erro ao remover referência.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handlePromoteDraft = async (draft: SavedDraft) => {
    setSavingCatalog(true);
    try {
      await onSaveTemplate({
        name: draft.name,
        category: 'Time',
        description: `Promovido dos rascunhos em ${new Date().toLocaleDateString('pt-BR')}.`,
        width: draft.width,
        height: draft.height,
        unit: draft.unit,
        dpmm: draft.dpmm,
        zpl: draft.zpl,
      });
      setBackupFeedback({
        kind: 'ok',
        text: `"${draft.name}" publicado em Modelos do time.`,
      });
      setTimeout(() => setBackupFeedback(null), 3000);
    } catch (err) {
      setBackupFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao publicar modelo.',
      });
    } finally {
      setSavingCatalog(false);
    }
  };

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
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {titles[mode]}
          </h2>
          <div className="flex items-center gap-1.5 shrink-0">
            {(mode === 'templates' || mode === 'reference' || mode === 'drafts') && (
              <>
                {(mode === 'templates' || mode === 'reference') && (
                  <button
                    type="button"
                    onClick={() => void onRefreshCatalog()}
                    disabled={catalogLoading}
                    title="Atualizar catálogo da nuvem"
                    aria-label="Atualizar catálogo da nuvem"
                    className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                  >
                    <RefreshCw className={`w-4 h-4 ${catalogLoading ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAdminPanel((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    isAdmin
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : showAdminPanel
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  {isAdmin ? 'Admin ativo' : 'Admin'}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel"
              className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-6">
          {(mode === 'templates' || mode === 'reference' || mode === 'drafts') && showAdminPanel && (
            <div className="mb-4">
              <AdminAccessPanel
                user={authUser}
                authReady={authReady}
                isAdmin={isAdmin}
                authLoading={authLoading}
                admins={admins}
                onSignIn={onSignInAdmin}
                onSignOut={onSignOutAdmin}
                onAddAdmin={onAddAdmin}
                onRemoveAdmin={onRemoveAdmin}
              />
            </div>
          )}

          {(mode === 'templates' || mode === 'reference') && catalogFeedback && (
            <div
              className={`mb-4 px-3 py-2 text-xs rounded-md border ${
                catalogFeedback.kind === 'err'
                  ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {catalogFeedback.text}
            </div>
          )}

          {mode === 'templates' && (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Selecione um modelo compartilhado pelo time para carregar o ZPL e ajustar o tamanho da etiqueta.
                </p>
                {isAdmin && editingTemplate === null && (
                  <button
                    type="button"
                    onClick={() => setEditingTemplate('new')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Novo modelo
                  </button>
                )}
              </div>

              {isAdmin && editingTemplate !== null && (
                <TemplateForm
                  initial={editingTemplate === 'new' ? null : editingTemplate}
                  currentZpl={currentZpl}
                  currentConfig={currentConfig}
                  categories={templateCategories}
                  saving={savingCatalog}
                  onCancel={() => setEditingTemplate(null)}
                  onSubmit={handleSaveTemplateSubmit}
                />
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTpl}
                  onChange={(e) => setSearchTpl(e.target.value)}
                  placeholder="Filtrar modelo (ex: GS1, picking, LPN)..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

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
                {filteredTemplates.map((tpl) => {
                  const confirming = pendingDeleteId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className="p-4 bg-white dark:bg-[#161B22] hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-blue-700 dark:text-blue-400">
                              {tpl.category}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {tpl.width} × {tpl.height} {tpl.unit}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{tpl.dpmm} dpmm</span>
                            {(tpl.source === 'cloud' || tpl.source === 'override') && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                  {tpl.source === 'override' ? 'Time (editado)' : 'Time'}
                                </span>
                              </>
                            )}
                          </div>
                          <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {tpl.name}
                          </h3>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                            {tpl.description}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectTemplate(tpl);
                              onClose();
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                          >
                            Carregar
                          </button>
                          {isAdmin && (
                            <div className="flex items-center gap-1">
                              {confirming ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={savingCatalog}
                                    onClick={() => void handleConfirmDeleteTemplate(tpl)}
                                    className="px-2 py-0.5 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteId(null)}
                                    className="px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                  >
                                    Não
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setEditingTemplate(tpl)}
                                    aria-label={`Editar modelo ${tpl.name}`}
                                    className="p-1 text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 rounded transition-colors"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteId(tpl.id)}
                                    aria-label={`Excluir modelo ${tpl.name}`}
                                    className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {filteredTemplates.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Nenhum modelo encontrado para os filtros atuais.
                  </div>
                )}
              </div>

              {isAdmin && archivedTemplates.length > 0 && (
                <details className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <summary className="text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                    Modelos padrão ocultados ({archivedTemplates.length})
                  </summary>
                  <div className="mt-2 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {archivedTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#0D1117]"
                      >
                        <span className="text-xs text-slate-700 dark:text-slate-300 truncate">
                          {tpl.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onRestoreTemplate(tpl.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              )}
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
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchRef}
                    onChange={(e) => setSearchRef(e.target.value)}
                    placeholder="Filtrar comando (ex: ^BC, QR, caixa, fonte)..."
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0D1117] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                {isAdmin && editingReference === null && (
                  <button
                    type="button"
                    onClick={() => setEditingReference('new')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nova
                  </button>
                )}
              </div>

              {isAdmin && editingReference !== null && (
                <ReferenceForm
                  initial={editingReference === 'new' ? null : editingReference}
                  saving={savingCatalog}
                  onCancel={() => setEditingReference(null)}
                  onSubmit={handleSaveReferenceSubmit}
                />
              )}

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {filteredRef.map((item) => {
                  const confirming = pendingDeleteId === item.id;
                  return (
                    <div key={item.id} className="p-4 space-y-1.5">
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
                          {(item.source === 'cloud' || item.source === 'override') && (
                            <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                              {item.source === 'override' ? 'Time' : 'Novo'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onInsertSnippet(item.snippet);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                          >
                            <Plus className="w-3 h-3" />
                            Inserir
                          </button>
                          {isAdmin &&
                            (confirming ? (
                              <>
                                <button
                                  type="button"
                                  disabled={savingCatalog}
                                  onClick={() => void handleConfirmDeleteReference(item)}
                                  className="px-2 py-1 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded"
                                >
                                  Excluir
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteId(null)}
                                  className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                                >
                                  Não
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setEditingReference(item)}
                                  aria-label={`Editar referência ${item.command}`}
                                  className="p-1 text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 rounded transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteId(item.id)}
                                  aria-label={`Excluir referência ${item.command}`}
                                  className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ))}
                        </div>
                      </div>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {item.syntax}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  );
                })}
                {filteredRef.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Nenhum comando encontrado para "{searchRef}".
                  </div>
                )}
              </div>

              {isAdmin && archivedReferences.length > 0 && (
                <details className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <summary className="text-xs font-medium text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                    Referências padrão ocultadas ({archivedReferences.length})
                  </summary>
                  <div className="mt-2 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                    {archivedReferences.map((item) => (
                      <div
                        key={item.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#0D1117]"
                      >
                        <span className="text-xs text-slate-700 dark:text-slate-300 truncate">
                          <code className="font-mono text-blue-700 dark:text-blue-400 mr-1.5">
                            {item.command}
                          </code>
                          {item.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onRestoreReference(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restaurar
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              )}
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
                            {isAdmin && (
                              <button
                                type="button"
                                disabled={savingCatalog}
                                onClick={() => void handlePromoteDraft(d)}
                                title="Publicar este rascunho em Modelos para todo o time"
                                aria-label={`Publicar rascunho ${d.name} em Modelos`}
                                className="p-1.5 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-md transition-colors disabled:opacity-40"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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
