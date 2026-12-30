import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  LogIn,
  LogOut,
  Save,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  MAX_ADMIN_LABEL,
  MAX_REF_COMMAND,
  MAX_REF_DESCRIPTION,
  MAX_REF_SNIPPET,
  MAX_REF_SYNTAX,
  MAX_REF_TITLE,
  MAX_TEMPLATE_CATEGORY,
  MAX_TEMPLATE_DESCRIPTION,
  MAX_TEMPLATE_NAME,
  MAX_TEMPLATE_ZPL,
  type AdminUserRecord,
} from '../zpl/catalogService';
import type { ZplReferenceItem } from '../zpl/templates';
import type { Dpmm, LabelConfig, Unit, ZplTemplate } from '../zpl/types';

interface TemplateFormProps {
  initial?: ZplTemplate | null;
  currentZpl: string;
  currentConfig: LabelConfig;
  categories: string[];
  saving: boolean;
  onCancel: () => void;
  onSubmit: (data: {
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
}

export function TemplateForm({
  initial,
  currentZpl,
  currentConfig,
  categories,
  saving,
  onCancel,
  onSubmit,
}: TemplateFormProps) {
  const [name, setName] = useState(initial?.name ?? '');
  const [category, setCategory] = useState(initial?.category ?? 'WMS');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [width, setWidth] = useState<number>(initial?.width ?? currentConfig.width);
  const [height, setHeight] = useState<number>(initial?.height ?? currentConfig.height);
  const [unit, setUnit] = useState<Unit>(initial?.unit ?? currentConfig.unit);
  const [dpmm, setDpmm] = useState<Dpmm>(initial?.dpmm ?? currentConfig.dpmm);
  const [zpl, setZpl] = useState(initial?.zpl ?? currentZpl);
  const [error, setError] = useState<string | null>(null);

  const handleCaptureCurrent = () => {
    setZpl(currentZpl);
    setWidth(currentConfig.width);
    setHeight(currentConfig.height);
    setUnit(currentConfig.unit);
    setDpmm(currentConfig.dpmm);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Informe o nome do modelo.');
      return;
    }
    if (!category.trim()) {
      setError('Informe a categoria.');
      return;
    }
    try {
      await onSubmit({
        id: initial?.id,
        name: name.trim(),
        category: category.trim(),
        description: description.trim(),
        width: Number(width) || 100,
        height: Number(height) || 150,
        unit,
        dpmm,
        zpl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar modelo.');
    }
  };

  const presetCats = Array.from(
    new Set(['WMS', 'Transporte', 'Varejo', 'Logística', 'Saúde', ...categories.filter((c) => c !== 'Todos')])
  );

  return (
    <form
      onSubmit={handleSubmit}
      className="p-4 space-y-3 bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {initial ? 'Editar modelo compartilhado' : 'Novo modelo compartilhado'}
        </h3>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancelar edição"
          className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Nome do modelo
          </label>
          <input
            type="text"
            required
            maxLength={MAX_TEMPLATE_NAME}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: WMS · Expedição Matriz"
            className="w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Categoria
          </label>
          <input
            type="text"
            required
            list="tpl-category-suggestions"
            maxLength={MAX_TEMPLATE_CATEGORY}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="WMS"
            className="w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <datalist id="tpl-category-suggestions">
            {presetCats.map((cat) => (
              <option key={cat} value={cat} />
            ))}
          </datalist>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Densidade
          </label>
          <select
            value={dpmm}
            onChange={(e) => setDpmm(Number(e.target.value) as Dpmm)}
            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value={6}>6 dpmm (152 dpi)</option>
            <option value={8}>8 dpmm (203 dpi)</option>
            <option value={12}>12 dpmm (300 dpi)</option>
            <option value={24}>24 dpmm (600 dpi)</option>
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:col-span-2">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Largura
            </label>
            <input
              type="number"
              min={1}
              max={2000}
              step="any"
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Altura
            </label>
            <input
              type="number"
              min={1}
              max={2000}
              step="any"
              value={height}
              onChange={(e) => setHeight(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Unidade
            </label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as Unit)}
              className="w-full px-2.5 py-2 text-xs bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="in">in</option>
            </select>
          </div>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Descrição curta
          </label>
          <input
            type="text"
            maxLength={MAX_TEMPLATE_DESCRIPTION}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Quando o time deve usar este modelo"
            className="w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="sm:col-span-2">
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Código ZPL
            </label>
            <button
              type="button"
              onClick={handleCaptureCurrent}
              className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              Capturar etiqueta atual
            </button>
          </div>
          <textarea
            rows={7}
            maxLength={MAX_TEMPLATE_ZPL}
            value={zpl}
            onChange={(e) => setZpl(e.target.value)}
            className="studio-scroll w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
          />
        </div>
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md transition-colors"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Salvando...' : 'Salvar na nuvem'}
        </button>
      </div>
    </form>
  );
}

interface ReferenceFormProps {
  initial?: ZplReferenceItem | null;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (data: {
    id?: string;
    command: string;
    title: string;
    syntax: string;
    description: string;
    snippet: string;
  }) => Promise<void>;
}

export function ReferenceForm({
  initial,
  saving,
  onCancel,
  onSubmit,
}: ReferenceFormProps) {
  const [command, setCommand] = useState(initial?.command ?? '');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [syntax, setSyntax] = useState(initial?.syntax ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [snippet, setSnippet] = useState(initial?.snippet ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!command.trim() || !title.trim()) {
      setError('Informe o comando ZPL e o título.');
      return;
    }
    try {
      await onSubmit({
        id: initial?.id,
        command: command.trim(),
        title: title.trim(),
        syntax: syntax.trim(),
        description: description.trim(),
        snippet,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar referência.');
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="p-4 space-y-3 bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {initial ? 'Editar referência ZPL' : 'Nova referência ZPL'}
        </h3>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancelar edição"
          className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Comando
          </label>
          <input
            type="text"
            required
            maxLength={MAX_REF_COMMAND}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="^B7"
            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Título
          </label>
          <input
            type="text"
            required
            maxLength={MAX_REF_TITLE}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="PDF417 (2D Empilhado)"
            className="w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Sintaxe
          </label>
          <input
            type="text"
            maxLength={MAX_REF_SYNTAX}
            value={syntax}
            onChange={(e) => setSyntax(e.target.value)}
            placeholder="^B7o,h,security,cols,rows,truncate"
            className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Descrição
          </label>
          <textarea
            rows={2}
            maxLength={MAX_REF_DESCRIPTION}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Explicação prática de uso para o time"
            className="w-full px-3 py-2 text-xs bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Trecho ZPL (Inserir)
          </label>
          <textarea
            rows={4}
            maxLength={MAX_REF_SNIPPET}
            value={snippet}
            onChange={(e) => setSnippet(e.target.value)}
            placeholder="^FO40,40^B7N,6,5,,8,N^FDExemplo^FS"
            className="studio-scroll w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#161B22] border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
          />
        </div>
      </div>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md transition-colors"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Salvando...' : 'Salvar na nuvem'}
        </button>
      </div>
    </form>
  );
}

interface AdminAccessPanelProps {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  authLoading: boolean;
  admins: AdminUserRecord[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onAddAdmin: (uid: string, label: string) => Promise<void>;
  onRemoveAdmin: (uid: string) => Promise<void>;
  onClose?: () => void;
}

export function AdminAccessPanel({
  user,
  authReady,
  isAdmin,
  authLoading,
  admins,
  onSignIn,
  onSignOut,
  onAddAdmin,
  onRemoveAdmin,
}: AdminAccessPanelProps) {
  const [newUid, setNewUid] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    if (!newUid.trim() || !newLabel.trim()) {
      setAdminError('Informe o ID do usuário e uma identificação.');
      return;
    }
    setSubmitting(true);
    try {
      await onAddAdmin(newUid.trim(), newLabel.trim());
      setNewUid('');
      setNewLabel('');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Erro ao adicionar administrador.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!authReady) {
    return (
      <div className="p-3 text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg">
        Verificando sessão...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="p-3.5 bg-slate-50 dark:bg-[#0D1117] border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Shield className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Manutenção do catálogo do time
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Acesso de leitura liberado para todos. Entre com sua conta Google de administrador para editar modelos e referências.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={authLoading}
          onClick={() => void onSignIn()}
          className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <LogIn className="w-3.5 h-3.5" />
          {authLoading ? 'Entrando...' : 'Entrar Admin'}
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="p-3.5 bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 rounded-lg space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-amber-900 dark:text-amber-300">
              Conta em modo leitura ({user.email})
            </div>
            <p className="text-[11px] text-amber-800/80 dark:text-amber-200/80 mt-0.5">
              Esta conta não possui permissão de administrador. Compartilhe o ID abaixo com o administrador para liberar a manutenção.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3 h-3" />
            Sair
          </button>
        </div>
        <div className="flex items-center gap-2">
          <code className="flex-1 px-2.5 py-1 text-[11px] font-mono bg-white dark:bg-[#0D1117] border border-amber-200 dark:border-amber-900/60 rounded truncate">
            {user.uid}
          </code>
          <button
            type="button"
            onClick={() => void handleCopyUid()}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-amber-900 dark:text-amber-200 bg-white dark:bg-[#0D1117] border border-amber-200 dark:border-amber-900/60 rounded hover:bg-amber-100/60 dark:hover:bg-amber-950/50 whitespace-nowrap"
          >
            {copiedUid ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copiedUid ? 'Copiado' : 'Copiar ID'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/60 rounded-lg space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-emerald-900 dark:text-emerald-300 truncate">
              Modo Admin ativo · {user.email}
            </div>
            <div className="text-[11px] text-emerald-800/80 dark:text-emerald-200/75">
              Alterações salvas ficam disponíveis imediatamente para todo o time.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void onSignOut()}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3 h-3" />
          Sair
        </button>
      </div>

      {/* Delegated admins section */}
      <details className="pt-2 border-t border-emerald-200/80 dark:border-emerald-900/50">
        <summary className="text-[11px] font-medium text-emerald-900 dark:text-emerald-300 cursor-pointer select-none">
          Gerenciar administradores delegados ({admins.length})
        </summary>
        <div className="mt-2.5 space-y-2.5">
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input
              type="text"
              value={newUid}
              onChange={(e) => setNewUid(e.target.value)}
              placeholder="ID do colega"
              className="sm:col-span-2 px-2.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1117] border border-emerald-200 dark:border-emerald-900/60 rounded focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <input
              type="text"
              maxLength={MAX_ADMIN_LABEL}
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Identificação (ex: WMS)"
              className="sm:col-span-2 px-2.5 py-1.5 text-[11px] bg-white dark:bg-[#0D1117] border border-emerald-200 dark:border-emerald-900/60 rounded focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded"
            >
              <UserPlus className="w-3 h-3" />
              Liberar
            </button>
          </form>

          {adminError && <p className="text-[11px] text-red-600 dark:text-red-400">{adminError}</p>}

          {admins.length > 0 && (
            <div className="divide-y divide-emerald-200/70 dark:divide-emerald-900/50 border border-emerald-200/70 dark:border-emerald-900/50 rounded bg-white/70 dark:bg-[#0D1117]/70">
              {admins.map((a) => (
                <div key={a.uid} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-900 dark:text-slate-100 truncate">
                      {a.label}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      {a.uid}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onRemoveAdmin(a.uid)}
                    aria-label={`Remover administrador ${a.label}`}
                    className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
