import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { jsPDF } from 'jspdf';
import {
  Download,
  Moon,
  RefreshCw,
  RotateCw,
  Sun,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  addDelegatedAdmin,
  checkUserIsAdmin,
  fetchAdminsList,
  fetchCloudReferences,
  fetchCloudTemplates,
  mergeReferences,
  mergeTemplates,
  removeCloudReference,
  removeCloudTemplate,
  removeDelegatedAdmin,
  restoreCloudReference,
  restoreCloudTemplate,
  saveCloudReference,
  saveCloudTemplate,
  type AdminUserRecord,
  type CloudReferenceRecord,
  type CloudTemplateRecord,
} from './zpl/catalogService';
import { DrawerModal, type DrawerMode } from './components/DrawerModal';
import { LabelPreview } from './components/LabelPreview';
import { ZplEditor, type LineJumpRequest } from './components/ZplEditor';
import { formatZpl, parseZplStream } from './zpl/parser';
import { renderParsedLabel } from './zpl/renderer';
import { drawDataUrlToCanvas, renderZplWithZebrash } from './zpl/zebrashEngine';
import {
  LABEL_PRESETS,
  ZPL_REFERENCE_ITEMS,
  ZPL_TEMPLATES,
  type ZplReferenceItem,
} from './zpl/templates';
import { validateParsedLabel } from './zpl/validator';
import {
  extractWmsDirectives,
  extractWmsVariables,
  prepareBatchZplForRendering,
  prepareZplForRendering,
  suggestSampleValue,
} from './zpl/variables';
import {
  buildSampleVelocityJson,
  isVelocityTemplate,
  renderVelocityTemplate,
} from './zpl/velocityEngine';
import { nudgeFieldOriginOnLine } from './zpl/nudge';
import {
  applyFieldTransform,
  deleteFieldFromZpl,
  type FieldDeleteTarget,
  type FieldTransformPatch,
  type TransformResult,
} from './zpl/transform';
import {
  buildShareUrl,
  readSharePayloadFromHash,
  type SharePayload,
} from './zpl/share';
import {
  fromInches,
  toDots,
  toInches,
  toMm,
  type Dpmm,
  type LabelConfig,
  type Rotation,
  type SavedDraft,
  type Unit,
  type ZplTemplate,
} from './zpl/types';

const STORAGE_ZPL_KEY = 'zpl_studio_current_zpl_v1';
const STORAGE_CONFIG_KEY = 'zpl_studio_config_v1';
const STORAGE_DRAFTS_KEY = 'zpl_studio_drafts_v1';
const STORAGE_THEME_KEY = 'zpl_studio_theme_v1';
const STORAGE_VARS_KEY = 'zpl_studio_vars_v1';
const STORAGE_VELOCITY_JSON_KEY = 'zpl_studio_velocity_json_v1';

const DEFAULT_TEMPLATE =
  ZPL_TEMPLATES.find((t) => t.id === 'shipping-br') ?? ZPL_TEMPLATES[0];

const DEFAULT_CONFIG: LabelConfig = {
  dpmm: DEFAULT_TEMPLATE.dpmm,
  width: DEFAULT_TEMPLATE.width,
  height: DEFAULT_TEMPLATE.height,
  unit: DEFAULT_TEMPLATE.unit,
  rotation: 0,
  labelIndex: 0,
  engine: 'local',
  viewMode: 'single',
};

function loadInitialZpl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_ZPL_KEY);
    if (saved !== null) return saved;
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_TEMPLATE.zpl;
}

function loadInitialConfig(): LabelConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LabelConfig>;
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        labelIndex: 0,
      };
    }
  } catch {
    // Ignore malformed config
  }
  return DEFAULT_CONFIG;
}

function loadInitialDrafts(): SavedDraft[] {
  try {
    const raw = localStorage.getItem(STORAGE_DRAFTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as SavedDraft[];
    }
  } catch {
    // Ignore malformed drafts
  }
  return [];
}

function loadInitialVariableValues(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_VARS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    }
  } catch {
    // Ignore malformed values
  }
  return {};
}

function loadInitialVelocityJson(): string {
  try {
    const saved = localStorage.getItem(STORAGE_VELOCITY_JSON_KEY);
    if (saved !== null) return saved;
  } catch {
    // Ignore storage access errors
  }
  return '';
}

export default function App() {
  const [zpl, setZpl] = useState<string>(loadInitialZpl);
  const [config, setConfig] = useState<LabelConfig>(loadInitialConfig);
  const [drafts, setDrafts] = useState<SavedDraft[]>(loadInitialDrafts);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);
  const [mobileTab, setMobileTab] = useState<'editor' | 'preview'>('preview');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_THEME_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
    } catch {
      // Ignore
    }
    return false;
  });

  // WMS Variable Simulator & Excel spreadsheet batch state
  const [variableValues, setVariableValues] = useState<Record<string, string>>(
    loadInitialVariableValues
  );
  const [variablesEnabled, setVariablesEnabled] = useState<boolean>(true);
  const [excelRows, setExcelRows] = useState<Record<string, string>[]>([]);
  const [excelRowIndex, setExcelRowIndex] = useState<number>(0);
  const [excelBatchMode, setExcelBatchMode] = useState<boolean>(false);

  // Apache Velocity / Manhattan Active JSON state
  const [velocityJson, setVelocityJson] = useState<string>(loadInitialVelocityJson);
  const [velocityEnabled, setVelocityEnabled] = useState<boolean>(true);

  // Visual Inspector & Safe Margin state
  const [inspectorEnabled, setInspectorEnabled] = useState<boolean>(false);
  const [inspectorEditEnabled, setInspectorEditEnabled] = useState<boolean>(false);
  const [showSafeMargin, setShowSafeMargin] = useState<boolean>(false);
  const [safeMarginMm, setSafeMarginMm] = useState<number>(2);
  const [editorCursorLine, setEditorCursorLine] = useState<number | null>(null);
  const [jumpToLineRequest, setJumpToLineRequest] = useState<LineJumpRequest | null>(null);
  const jumpSeqRef = useRef<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderSeqRef = useRef<number>(0);
  const [zebrashPages, setZebrashPages] = useState<string[]>([]);
  const [localInitializing, setLocalInitializing] = useState<boolean>(true);
  const zplRef = useRef<string>(zpl);
  const undoStackRef = useRef<string[]>([]);
  const lastCommittedRenderRef = useRef<string | null>(null);
  const [currentRenderUrl, setCurrentRenderUrl] = useState<string | null>(null);
  const [previousSnapshotUrl, setPreviousSnapshotUrl] = useState<string | null>(null);

  // Labelary API state
  const [labelaryImageUrl, setLabelaryImageUrl] = useState<string | null>(null);
  const [labelaryPages, setLabelaryPages] = useState<(string | null)[]>([]);
  const labelaryUrlsRef = useRef<string[]>([]);
  const [labelaryTotalLabels, setLabelaryTotalLabels] = useState<number>(1);
  const [labelaryLoading, setLabelaryLoading] = useState<boolean>(false);
  const [labelaryError, setLabelaryError] = useState<string | null>(null);
  const [renderTrigger, setRenderTrigger] = useState<number>(0);

  // Firebase Auth & shared cloud catalog state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [admins, setAdmins] = useState<AdminUserRecord[]>([]);
  const [cloudTemplates, setCloudTemplates] = useState<CloudTemplateRecord[]>([]);
  const [cloudReferences, setCloudReferences] = useState<CloudReferenceRecord[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(false);

  const loadCloudCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const [tpls, refs] = await Promise.all([
        fetchCloudTemplates(),
        fetchCloudReferences(),
      ]);
      setCloudTemplates(tpls);
      setCloudReferences(refs);
    } catch {
      // Keep built-in local catalog usable offline or if quota/rules block read
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCloudCatalog();
  }, [loadCloudCatalog]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setIsAdmin(false);
        setAdmins([]);
        return;
      }
      void checkUserIsAdmin(user)
        .then(async (adminOk) => {
          setIsAdmin(adminOk);
          if (adminOk) {
            try {
              const list = await fetchAdminsList();
              setAdmins(list);
            } catch {
              setAdmins([]);
            }
          } else {
            setAdmins([]);
          }
        })
        .catch(() => {
          setIsAdmin(false);
          setAdmins([]);
        });
    });
    return () => unsub();
  }, []);

  const mergedCatalogTemplates = useMemo(
    () => mergeTemplates(ZPL_TEMPLATES, cloudTemplates),
    [cloudTemplates]
  );

  const mergedCatalogReferences = useMemo(
    () => mergeReferences(ZPL_REFERENCE_ITEMS, cloudReferences),
    [cloudReferences]
  );

  const handleSignInAdmin = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      // Popup cancelled or blocked
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSignOutAdmin = useCallback(async () => {
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out error
    }
  }, []);

  const handleAddAdmin = useCallback(
    async (uid: string, label: string) => {
      if (!authUser) throw new Error('Faça login como administrador.');
      await addDelegatedAdmin(uid, label, authUser.uid);
      const list = await fetchAdminsList();
      setAdmins(list);
    },
    [authUser]
  );

  const handleRemoveAdmin = useCallback(async (uid: string) => {
    await removeDelegatedAdmin(uid);
    const list = await fetchAdminsList();
    setAdmins(list);
  }, []);

  const handleSaveCloudTemplate = useCallback(
    async (data: {
      id?: string;
      name: string;
      category: string;
      description: string;
      width: number;
      height: number;
      unit: Unit;
      dpmm: Dpmm;
      zpl: string;
    }) => {
      if (!authUser || !isAdmin) {
        throw new Error('Permissão de administrador necessária.');
      }
      await saveCloudTemplate(data, authUser.uid);
      await loadCloudCatalog();
    },
    [authUser, isAdmin, loadCloudCatalog]
  );

  const handleRemoveCloudTemplate = useCallback(
    async (tpl: ZplTemplate) => {
      if (!authUser || !isAdmin) {
        throw new Error('Permissão de administrador necessária.');
      }
      await removeCloudTemplate(tpl, authUser.uid);
      await loadCloudCatalog();
    },
    [authUser, isAdmin, loadCloudCatalog]
  );

  const handleRestoreCloudTemplate = useCallback(
    async (id: string) => {
      if (!authUser || !isAdmin) {
        throw new Error('Permissão de administrador necessária.');
      }
      await restoreCloudTemplate(id);
      await loadCloudCatalog();
    },
    [authUser, isAdmin, loadCloudCatalog]
  );

  const handleSaveCloudReference = useCallback(
    async (data: {
      id?: string;
      command: string;
      title: string;
      syntax: string;
      description: string;
      snippet: string;
    }) => {
      if (!authUser || !isAdmin) {
        throw new Error('Permissão de administrador necessária.');
      }
      await saveCloudReference(data, authUser.uid);
      await loadCloudCatalog();
    },
    [authUser, isAdmin, loadCloudCatalog]
  );

  const handleRemoveCloudReference = useCallback(
    async (item: ZplReferenceItem) => {
      if (!authUser || !isAdmin) {
        throw new Error('Permissão de administrador necessária.');
      }
      await removeCloudReference(item, authUser.uid);
      await loadCloudCatalog();
    },
    [authUser, isAdmin, loadCloudCatalog]
  );

  const handleRestoreCloudReference = useCallback(
    async (id: string) => {
      if (!authUser || !isAdmin) {
        throw new Error('Permissão de administrador necessária.');
      }
      await restoreCloudReference(id);
      await loadCloudCatalog();
    },
    [authUser, isAdmin, loadCloudCatalog]
  );

  // Keep zplRef aligned with latest state so rapid arrow-key nudges never drop updates
  useEffect(() => {
    zplRef.current = zpl;
  }, [zpl]);

  const commitRenderedSnapshot = useCallback((nextDataUrl: string | null) => {
    if (!nextDataUrl) return;
    if (lastCommittedRenderRef.current && lastCommittedRenderRef.current !== nextDataUrl) {
      setPreviousSnapshotUrl(lastCommittedRenderRef.current);
    }
    lastCommittedRenderRef.current = nextDataUrl;
    setCurrentRenderUrl(nextDataUrl);
  }, []);

  // Hydrate full label state when opened via a compressed #s=... share link
  useEffect(() => {
    const shared = readSharePayloadFromHash(window.location.hash);
    if (!shared) return;
    setZpl(shared.zpl);
    setConfig((prev) => ({
      ...prev,
      width: shared.width,
      height: shared.height,
      unit: shared.unit,
      dpmm: shared.dpmm,
      labelIndex: 0,
      rotation: 0,
    }));
    if (shared.velocityJson !== undefined) {
      setVelocityJson(shared.velocityJson);
    }
    if (shared.velocityEnabled !== undefined) {
      setVelocityEnabled(shared.velocityEnabled);
    }
    if (shared.variableValues) {
      setVariableValues(shared.variableValues);
      setVariablesEnabled(true);
    }
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {
      // Ignore history restrictions in sandboxed contexts
    }
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(STORAGE_THEME_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore
    }
  }, [darkMode]);

  // Persist ZPL, config, drafts & variable values
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ZPL_KEY, zpl);
    } catch {
      // Ignore quota errors
    }
  }, [zpl]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore
    }
  }, [config]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DRAFTS_KEY, JSON.stringify(drafts));
    } catch {
      // Ignore
    }
  }, [drafts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VARS_KEY, JSON.stringify(variableValues));
    } catch {
      // Ignore
    }
  }, [variableValues]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_VELOCITY_JSON_KEY, velocityJson);
    } catch {
      // Ignore
    }
  }, [velocityJson]);

  // Detect and evaluate Apache Velocity templates (Manhattan Active WMS)
  const isVelocity = useMemo(() => isVelocityTemplate(zpl), [zpl]);
  const velocityResult = useMemo(() => {
    if (!isVelocity || !velocityEnabled) return null;
    return renderVelocityTemplate(zpl, velocityJson);
  }, [isVelocity, velocityEnabled, zpl, velocityJson]);

  const resolvedSourceZpl = velocityResult ? velocityResult.output : zpl;

  // Extract WMS variables & JDA directives from resolved ZPL and build ZPL-safe rendered output
  const detectedVariables = useMemo(() => extractWmsVariables(resolvedSourceZpl), [resolvedSourceZpl]);
  const detectedDirectives = useMemo(
    () => extractWmsDirectives(resolvedSourceZpl),
    [resolvedSourceZpl]
  );

  // Single-row effective ZPL preserves 1:1 line numbering with raw ZPL for Inspector & Validator
  const singleEffectiveZpl = useMemo(
    () => prepareZplForRendering(resolvedSourceZpl, variableValues, variablesEnabled),
    [resolvedSourceZpl, variableValues, variablesEnabled]
  );

  // Batch effective ZPL renders one label per pasted Excel row when batch mode is enabled
  const effectiveZpl = useMemo(() => {
    if (!isVelocity && excelBatchMode && excelRows.length > 1) {
      return prepareBatchZplForRendering(
        resolvedSourceZpl,
        variableValues,
        excelRows,
        variablesEnabled
      );
    }
    return singleEffectiveZpl;
  }, [
    isVelocity,
    resolvedSourceZpl,
    variableValues,
    variablesEnabled,
    excelBatchMode,
    excelRows,
    singleEffectiveZpl,
  ]);

  const velocityLineMap =
    velocityResult && velocityResult.lineMap.length > 0 ? velocityResult.lineMap : undefined;

  // Parse effective ZPL locally for fallback rendering & total label count
  const parsedLabels = useMemo(
    () => parseZplStream(effectiveZpl, velocityLineMap),
    [effectiveZpl, velocityLineMap]
  );
  // Parse single-row effective ZPL for exact 1:1 line mapping in Inspector & Validator
  const singleParsedLabels = useMemo(
    () =>
      !isVelocity && excelBatchMode && excelRows.length > 1
        ? parseZplStream(singleEffectiveZpl)
        : parsedLabels,
    [isVelocity, excelBatchMode, excelRows.length, singleEffectiveZpl, parsedLabels]
  );

  const widthMm = useMemo(() => toMm(config.width, config.unit), [config.width, config.unit]);
  const heightMm = useMemo(() => toMm(config.height, config.unit), [config.height, config.unit]);

  const widthDots = useMemo(
    () => toDots(config.width, config.unit, config.dpmm),
    [config.width, config.unit, config.dpmm]
  );
  const heightDots = useMemo(
    () => toDots(config.height, config.unit, config.dpmm),
    [config.height, config.unit, config.dpmm]
  );

  const totalLabels =
    config.engine === 'labelary'
      ? Math.max(1, labelaryTotalLabels)
      : Math.max(1, zebrashPages.length || parsedLabels.length);

  // Clamp labelIndex if totalLabels shrinks
  useEffect(() => {
    if (config.labelIndex >= totalLabels) {
      setConfig((prev) => ({ ...prev, labelIndex: Math.max(0, totalLabels - 1) }));
    }
  }, [totalLabels, config.labelIndex]);

  const activeParsedLabel = useMemo(() => {
    const source = singleParsedLabels;
    if (source.length === 0) return null;
    const idx = Math.min(config.labelIndex, source.length - 1);
    return source[idx] ?? null;
  }, [singleParsedLabels, config.labelIndex]);

  const fieldCount = activeParsedLabel?.fields.length ?? 0;

  // Suggest auto-resizing preview when ZPL declares ^PW / ^LL differing significantly (> 8 dots)
  const suggestedSize = useMemo(() => {
    if (!activeParsedLabel) return null;
    const pw = activeParsedLabel.printWidth;
    const ll = activeParsedLabel.labelLength;
    const validPw = typeof pw === 'number' && pw >= 40 && pw <= 4800 ? pw : null;
    const validLl = typeof ll === 'number' && ll >= 40 && ll <= 7200 ? ll : null;
    const widthDiff = validPw !== null && Math.abs(validPw - widthDots) > 8;
    const heightDiff = validLl !== null && Math.abs(validLl - heightDots) > 8;
    if (!widthDiff && !heightDiff) return null;
    return {
      widthDots: validPw ?? widthDots,
      heightDots: validLl ?? heightDots,
    };
  }, [activeParsedLabel, widthDots, heightDots]);

  // Run live WMS validation: safe margin, edge overflow, field overlap, EAN/UPC/ITF/GS1-128 checks
  const validationWarnings = useMemo(() => {
    if (!activeParsedLabel) return [];
    return validateParsedLabel(
      activeParsedLabel,
      widthDots,
      heightDots,
      config.dpmm,
      safeMarginMm
    );
  }, [activeParsedLabel, widthDots, heightDots, config.dpmm, safeMarginMm]);

  // Local engine: render via zpl-renderer-js (Zebrash WASM), with automatic canvas fallback
  useEffect(() => {
    if (config.engine !== 'local') return;
    if (!effectiveZpl.trim()) {
      setZebrashPages([]);
      setLocalInitializing(false);
      return;
    }

    const seq = ++renderSeqRef.current;
    const timer = setTimeout(async () => {
      try {
        const pages = await renderZplWithZebrash(effectiveZpl, widthMm, heightMm, config.dpmm);
        if (seq !== renderSeqRef.current) return;
        setLocalInitializing(false);

        if (pages.length > 0) {
          setZebrashPages(pages);
          const safeIdx = Math.min(config.labelIndex, pages.length - 1);
          if (canvasRef.current) {
            await drawDataUrlToCanvas(canvasRef.current, pages[safeIdx], config.rotation);
            try {
              commitRenderedSnapshot(canvasRef.current.toDataURL('image/png'));
            } catch {
              // Ignore snapshot serialization issues
            }
          }
          return;
        }
      } catch {
        if (seq !== renderSeqRef.current) return;
        setLocalInitializing(false);
      }

      // Fallback to built-in Canvas renderer if WASM fails or returns empty
      if (parsedLabels.length > 0) {
        const offscreen = document.createElement('canvas');
        const fallbackUrls = parsedLabels.map((lbl) => {
          renderParsedLabel(offscreen, lbl, widthDots, heightDots, 0);
          return offscreen.toDataURL('image/png');
        });
        setZebrashPages(fallbackUrls);
        const safeIdx = Math.min(config.labelIndex, fallbackUrls.length - 1);
        if (canvasRef.current) {
          await drawDataUrlToCanvas(canvasRef.current, fallbackUrls[safeIdx], config.rotation);
          try {
            commitRenderedSnapshot(canvasRef.current.toDataURL('image/png'));
          } catch {
            // Ignore snapshot serialization issues
          }
        }
      }
    }, 80);

    return () => {
      clearTimeout(timer);
    };
  }, [
    config.engine,
    config.dpmm,
    widthMm,
    heightMm,
    effectiveZpl,
    renderTrigger,
    parsedLabels,
    widthDots,
    heightDots,
    config.labelIndex,
    config.rotation,
    commitRenderedSnapshot,
  ]);

  // Instant redraw on rotation, page switch, or viewMode switch when Zebrash pages are already cached
  useEffect(() => {
    if (config.engine !== 'local') return;
    if (zebrashPages.length === 0 || !canvasRef.current) return;
    const safeIdx = Math.min(config.labelIndex, zebrashPages.length - 1);
    drawDataUrlToCanvas(canvasRef.current, zebrashPages[safeIdx], config.rotation)
      .then(() => {
        if (canvasRef.current) {
          try {
            commitRenderedSnapshot(canvasRef.current.toDataURL('image/png'));
          } catch {
            // Ignore snapshot serialization issues
          }
        }
      })
      .catch(() => {
        // Ignore transient image decode cancellations
      });
  }, [
    config.engine,
    config.labelIndex,
    config.rotation,
    config.viewMode,
    zebrashPages,
    commitRenderedSnapshot,
  ]);

  // Track Labelary rendered PNGs as stable data URLs for Before/After comparison
  useEffect(() => {
    if (config.engine !== 'labelary' || !labelaryImageUrl) return;
    let cancelled = false;
    fetch(labelaryImageUrl)
      .then((res) => res.blob())
      .then(
        (blob) =>
          new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
          })
      )
      .then((dataUrl) => {
        if (!cancelled && dataUrl) {
          commitRenderedSnapshot(dataUrl);
        }
      })
      .catch(() => {
        // Ignore transient fetch errors on revoked blob URLs
      });
    return () => {
      cancelled = true;
    };
  }, [config.engine, labelaryImageUrl, commitRenderedSnapshot]);

  const revokeAllLabelaryUrls = useCallback(() => {
    for (const url of labelaryUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    labelaryUrlsRef.current = [];
  }, []);

  // Labelary API render (debounced 450ms; supports single page & sequential all-pages list mode)
  useEffect(() => {
    if (config.engine !== 'labelary') return;
    if (!effectiveZpl.trim()) {
      revokeAllLabelaryUrls();
      setLabelaryImageUrl(null);
      setLabelaryPages([]);
      setLabelaryError(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLabelaryLoading(true);
      setLabelaryError(null);
      revokeAllLabelaryUrls();

      const fetchLabelaryPage = async (pageIndex: number) => {
        const res = await fetch('/api/render-labelary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zpl: effectiveZpl,
            dpmm: config.dpmm,
            widthIn: toInches(config.width, config.unit),
            heightIn: toInches(config.height, config.unit),
            index: pageIndex,
            rotation: config.rotation,
            format: 'png',
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error || `Erro HTTP ${res.status}`);
        }

        const totalHeader = res.headers.get('X-Total-Count');
        const count =
          totalHeader && /^\d+$/.test(totalHeader)
            ? Math.max(1, parseInt(totalHeader, 10))
            : Math.max(1, parsedLabels.length);
        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        labelaryUrlsRef.current.push(objectUrl);
        return { objectUrl, count };
      };

      try {
        const firstIdx = config.viewMode === 'list' ? 0 : config.labelIndex;
        const first = await fetchLabelaryPage(firstIdx);
        if (controller.signal.aborted) return;

        setLabelaryTotalLabels(first.count);
        setLabelaryImageUrl(first.objectUrl);

        const pagesBuffer: (string | null)[] = Array.from({ length: first.count }, () => null);
        pagesBuffer[firstIdx] = first.objectUrl;
        setLabelaryPages([...pagesBuffer]);
        setLabelaryLoading(false);

        if (config.viewMode === 'list' && first.count > 1) {
          const maxPages = Math.min(first.count, 25);
          for (let i = 1; i < maxPages; i++) {
            if (controller.signal.aborted) return;
            await new Promise((r) => setTimeout(r, 220));
            if (controller.signal.aborted) return;
            const nextPage = await fetchLabelaryPage(i);
            if (controller.signal.aborted) return;
            pagesBuffer[i] = nextPage.objectUrl;
            setLabelaryPages([...pagesBuffer]);
          }
        }
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setLabelaryError(
          err instanceof Error ? err.message : 'Falha ao conectar à API Labelary.'
        );
        setLabelaryLoading(false);
      }
    }, 450);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    config.engine,
    config.dpmm,
    config.width,
    config.height,
    config.unit,
    config.labelIndex,
    config.rotation,
    config.viewMode,
    effectiveZpl,
    renderTrigger,
    parsedLabels.length,
    revokeAllLabelaryUrls,
  ]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      revokeAllLabelaryUrls();
    };
  }, [revokeAllLabelaryUrls]);

  const handleUnitChange = (nextUnit: Unit) => {
    setConfig((prev) => {
      const wIn = toInches(prev.width, prev.unit);
      const hIn = toInches(prev.height, prev.unit);
      return {
        ...prev,
        unit: nextUnit,
        width: fromInches(wIn, nextUnit),
        height: fromInches(hIn, nextUnit),
      };
    });
  };

  const handlePresetChange = (presetId: string) => {
    const preset = LABEL_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setConfig((prev) => ({
      ...prev,
      width: preset.width,
      height: preset.height,
      unit: preset.unit,
      dpmm: preset.dpmm,
    }));
  };

  const handleRotate = () => {
    setConfig((prev) => ({
      ...prev,
      rotation: ((prev.rotation + 90) % 360) as Rotation,
    }));
  };

  const handleSelectTemplate = (tpl: ZplTemplate) => {
    setZpl(tpl.zpl);
    setConfig((prev) => ({
      ...prev,
      width: tpl.width,
      height: tpl.height,
      unit: tpl.unit,
      dpmm: tpl.dpmm,
      labelIndex: 0,
      rotation: 0,
    }));

    // Auto-generate sample Manhattan Active JSON when loading a Velocity template
    if (isVelocityTemplate(tpl.zpl)) {
      setVelocityEnabled(true);
      setVelocityJson(buildSampleVelocityJson(tpl.zpl, 'normal'));
      return;
    }

    // Auto-fill realistic defaults for any newly encountered variables in the template
    const vars = extractWmsVariables(tpl.zpl);
    if (vars.length > 0) {
      setVariablesEnabled(true);
      setVariableValues((prev) => {
        const next = { ...prev };
        for (const v of vars) {
          if (!next[v.token]) {
            next[v.token] = suggestSampleValue(v.key, 'normal', v.maxLength);
          }
        }
        return next;
      });
    }
  };

  const handleLoadVariablesTemplate = () => {
    const varsTpl = ZPL_TEMPLATES.find((t) => t.id === 'wms-volume-vars');
    if (varsTpl) {
      handleSelectTemplate(varsTpl);
    }
  };

  const handleLoadVelocityTemplate = () => {
    const velTpl = ZPL_TEMPLATES.find((t) => t.id === 'wms-manhattan-velocity');
    if (velTpl) {
      handleSelectTemplate(velTpl);
    }
  };

  const handleGenerateVelocityJson = (mode: 'normal' | 'stress') => {
    setVelocityEnabled(true);
    setVelocityJson(buildSampleVelocityJson(zpl, mode));
  };

  const handleFormatVelocityJson = () => {
    if (!velocityJson.trim()) return;
    try {
      const parsed = JSON.parse(velocityJson);
      setVelocityJson(JSON.stringify(parsed, null, 2));
    } catch {
      // Leave invalid JSON untouched so user can fix the highlighted syntax error
    }
  };

  const handleChangeVariableValue = (token: string, nextVal: string) => {
    // Prevent newlines in variable test values so line mapping stays 1:1 with raw ZPL
    const sanitized = nextVal.replace(/[\r\n]+/g, ' ');
    setVariableValues((prev) => ({ ...prev, [token]: sanitized }));
    // Keep current Excel row synced if user tweaks a cell manually
    if (excelRows.length > 0) {
      setExcelRows((prev) =>
        prev.map((row, idx) => (idx === excelRowIndex ? { ...row, [token]: sanitized } : row))
      );
    }
  };

  const handleFillSampleVariables = (mode: 'normal' | 'stress') => {
    setVariablesEnabled(true);
    setExcelRows([]);
    setExcelRowIndex(0);
    setExcelBatchMode(false);
    setVariableValues((prev) => {
      const next = { ...prev };
      for (const v of detectedVariables) {
        next[v.token] = suggestSampleValue(v.key, mode, v.maxLength);
      }
      return next;
    });
  };

  const handleClearVariables = () => {
    setExcelRows([]);
    setExcelRowIndex(0);
    setExcelBatchMode(false);
    setVariableValues((prev) => {
      const next = { ...prev };
      for (const v of detectedVariables) {
        delete next[v.token];
      }
      return next;
    });
  };

  const handleApplyExcelRows = (rows: Record<string, string>[], enableBatch: boolean) => {
    if (rows.length === 0) return;
    setVariablesEnabled(true);
    setExcelRows(rows);
    setExcelRowIndex(0);
    const shouldBatch = enableBatch && rows.length > 1;
    setExcelBatchMode(shouldBatch);
    setVariableValues((prev) => ({ ...prev, ...rows[0] }));
    if (shouldBatch) {
      setConfig((prev) => ({ ...prev, labelIndex: 0, viewMode: 'list' }));
    }
  };

  const handleChangeExcelRowIndex = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= excelRows.length) return;
    setExcelRowIndex(nextIdx);
    setVariableValues((prev) => ({ ...prev, ...excelRows[nextIdx] }));
    if (excelBatchMode) {
      setConfig((prev) => ({ ...prev, labelIndex: nextIdx }));
    }
  };

  const handleToggleExcelBatchMode = (enabled: boolean) => {
    setExcelBatchMode(enabled);
    setConfig((prev) => ({
      ...prev,
      labelIndex: enabled ? excelRowIndex : 0,
      viewMode: enabled && excelRows.length > 1 ? 'list' : 'single',
    }));
  };

  const handleClearExcelRows = () => {
    setExcelRows([]);
    setExcelRowIndex(0);
    setExcelBatchMode(false);
    setConfig((prev) => ({ ...prev, labelIndex: 0, viewMode: 'single' }));
  };

  const handleInspectFieldLine = (line: number) => {
    // Do not steal keyboard focus away from the label preview so ↑↓←→ nudges immediately
    setJumpToLineRequest({ line, seq: ++jumpSeqRef.current, focus: false });
    setMobileTab('editor');
  };

  const handleInsertSnippet = (snippet: string) => {
    setZpl((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) {
        return snippet.includes('^XA') ? snippet : `^XA\n${snippet}\n^XZ`;
      }
      const lastXz = prev.toUpperCase().lastIndexOf('^XZ');
      if (lastXz !== -1 && !snippet.includes('^XA')) {
        return `${prev.slice(0, lastXz).trimEnd()}\n${snippet}\n${prev.slice(lastXz)}`;
      }
      return `${prev.trimEnd()}\n${snippet}`;
    });
  };

  const handleApplySuggestedSize = () => {
    if (!suggestedSize) return;
    const convertDots = (dots: number, unit: Unit, dpmm: Dpmm): number => {
      const mm = dots / dpmm;
      if (unit === 'mm') return Math.round(mm);
      if (unit === 'cm') return Number((mm / 10).toFixed(1));
      return Number((mm / 25.4).toFixed(2));
    };
    setConfig((prev) => ({
      ...prev,
      width: convertDots(suggestedSize.widthDots, prev.unit, prev.dpmm),
      height: convertDots(suggestedSize.heightDots, prev.unit, prev.dpmm),
    }));
  };

  const pushUndoSnapshot = useCallback((snapshot: string) => {
    const stack = undoStackRef.current;
    if (stack.length > 0 && stack[stack.length - 1] === snapshot) return;
    stack.push(snapshot);
    if (stack.length > 40) stack.shift();
  }, []);

  const handleNudgeField = useCallback(
    (
      line: number,
      oldX: number,
      oldY: number,
      dx: number,
      dy: number
    ): { nextX: number; nextY: number } | null => {
      const prev = zplRef.current;
      const res = nudgeFieldOriginOnLine(prev, line, oldX, oldY, dx, dy);
      if (!res) return null;
      pushUndoSnapshot(prev);
      zplRef.current = res.updated;
      setZpl(res.updated);
      return { nextX: res.nextX, nextY: res.nextY };
    },
    [pushUndoSnapshot]
  );

  const handleTransformField = useCallback(
    (patch: FieldTransformPatch): TransformResult | null => {
      const prev = zplRef.current;
      const res = applyFieldTransform(prev, patch);
      if (!res) return null;
      pushUndoSnapshot(prev);
      zplRef.current = res.updated;
      setZpl(res.updated);
      return res;
    },
    [pushUndoSnapshot]
  );

  const handleDeleteField = useCallback(
    (target: FieldDeleteTarget): boolean => {
      const prev = zplRef.current;
      const res = deleteFieldFromZpl(prev, target);
      if (!res) return false;
      pushUndoSnapshot(prev);
      zplRef.current = res.updated;
      setZpl(res.updated);
      return true;
    },
    [pushUndoSnapshot]
  );

  const handleUndoCanvasEdit = useCallback((): boolean => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return false;
    const prev = stack.pop();
    if (prev === undefined) return false;
    zplRef.current = prev;
    setZpl(prev);
    return true;
  }, []);

  const handleSaveDraft = (name: string) => {
    const newDraft: SavedDraft = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      updatedAt: Date.now(),
      zpl,
      width: config.width,
      height: config.height,
      unit: config.unit,
      dpmm: config.dpmm,
      variableValues: { ...variableValues },
      velocityJson,
      velocityEnabled,
    };
    setDrafts((prev) => [newDraft, ...prev]);
  };

  const handleLoadDraft = (draft: SavedDraft) => {
    setZpl(draft.zpl);
    setConfig((prev) => ({
      ...prev,
      width: draft.width,
      height: draft.height,
      unit: draft.unit,
      dpmm: draft.dpmm,
      labelIndex: 0,
    }));
    if (draft.variableValues !== undefined) {
      setVariableValues(draft.variableValues);
      setVariablesEnabled(true);
    }
    if (draft.velocityJson !== undefined) {
      setVelocityJson(draft.velocityJson);
    }
    if (draft.velocityEnabled !== undefined) {
      setVelocityEnabled(draft.velocityEnabled);
    }
  };

  const handleDeleteDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleImportDrafts = (imported: SavedDraft[]) => {
    setDrafts((prev) => {
      const importedIds = new Set(imported.map((d) => d.id));
      const kept = prev.filter((d) => !importedIds.has(d.id));
      return [...imported, ...kept];
    });
  };

  const copyShareUrl = async (payload: Omit<SharePayload, 'v'>): Promise<boolean> => {
    try {
      const url = buildShareUrl(payload);
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const handleShareCurrent = () =>
    copyShareUrl({
      zpl,
      width: config.width,
      height: config.height,
      unit: config.unit,
      dpmm: config.dpmm,
      velocityJson,
      velocityEnabled,
      variableValues,
    });

  const handleShareDraft = (draft: SavedDraft) =>
    copyShareUrl({
      zpl: draft.zpl,
      width: draft.width,
      height: draft.height,
      unit: draft.unit,
      dpmm: draft.dpmm,
      velocityJson: draft.velocityJson,
      velocityEnabled: draft.velocityEnabled,
      variableValues: draft.variableValues,
    });

  const getExportPngBlob = useCallback(async (): Promise<Blob | null> => {
    if (config.engine === 'labelary' && labelaryImageUrl) {
      const res = await fetch(labelaryImageUrl);
      return await res.blob();
    }
    const canvas = canvasRef.current;
    if (!canvas) return null;
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  }, [config.engine, labelaryImageUrl]);

  const handleCaptureSnapshot = useCallback(async (): Promise<string | null> => {
    if (config.engine === 'local' && canvasRef.current) {
      try {
        return canvasRef.current.toDataURL('image/png');
      } catch {
        // Fallback to blob conversion below
      }
    }
    const blob = await getExportPngBlob();
    if (!blob) return null;
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  }, [config.engine, getExportPngBlob]);

  const getPagePngBlob = useCallback(
    async (pageIndex: number): Promise<Blob | null> => {
      if (config.engine === 'labelary') {
        const src =
          labelaryPages[pageIndex] ??
          (pageIndex === config.labelIndex ? labelaryImageUrl : null);
        if (!src) return null;
        const res = await fetch(src);
        return await res.blob();
      }
      const dataUrl = zebrashPages[pageIndex];
      if (!dataUrl) {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      }
      const offscreen = document.createElement('canvas');
      await drawDataUrlToCanvas(offscreen, dataUrl, config.rotation);
      return await new Promise<Blob | null>((resolve) => offscreen.toBlob(resolve, 'image/png'));
    },
    [
      config.engine,
      config.labelIndex,
      config.rotation,
      labelaryImageUrl,
      labelaryPages,
      zebrashPages,
    ]
  );

  const handleDownloadPagePng = async (pageIndex: number) => {
    if (!effectiveZpl.trim()) return;
    const blob = await getPagePngBlob(pageIndex);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `etiqueta-zpl-${config.width}x${config.height}${config.unit}-${pageIndex + 1}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadPng = async () => {
    await handleDownloadPagePng(config.labelIndex);
  };

  const handleCopyImage = async (): Promise<boolean> => {
    try {
      const blob = await getExportPngBlob();
      if (!blob || !navigator.clipboard || typeof ClipboardItem === 'undefined') return false;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    } catch {
      return false;
    }
  };

  const handleDownloadPdf = async () => {
    if (!effectiveZpl.trim()) return;

    if (config.engine === 'labelary') {
      try {
        const res = await fetch('/api/render-labelary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            zpl: effectiveZpl,
            dpmm: config.dpmm,
            widthIn: toInches(config.width, config.unit),
            heightIn: toInches(config.height, config.unit),
            index: config.labelIndex,
            rotation: config.rotation,
            format: 'pdf',
          }),
        });
        if (res.ok) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `etiqueta-zpl-${config.width}x${config.height}${config.unit}.pdf`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          return;
        }
      } catch {
        // Fallback to local jsPDF below
      }
    }

    const isSwapped = config.rotation === 90 || config.rotation === 270;
    const pageW = isSwapped
      ? toMm(config.height, config.unit)
      : toMm(config.width, config.unit);
    const pageH = isSwapped
      ? toMm(config.width, config.unit)
      : toMm(config.height, config.unit);

    const doc = new jsPDF({
      orientation: pageW > pageH ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [pageW, pageH],
    });

    const offscreen = document.createElement('canvas');

    if (zebrashPages.length > 0) {
      for (let idx = 0; idx < zebrashPages.length; idx++) {
        if (idx > 0) {
          doc.addPage([pageW, pageH], pageW > pageH ? 'landscape' : 'portrait');
        }
        await drawDataUrlToCanvas(offscreen, zebrashPages[idx], config.rotation);
        const dataUrl = offscreen.toDataURL('image/png');
        doc.addImage(dataUrl, 'PNG', 0, 0, pageW, pageH);
      }
    } else {
      const labelsToExport = parsedLabels.length > 0 ? parsedLabels : [];
      labelsToExport.forEach((lbl, idx) => {
        if (idx > 0) {
          doc.addPage([pageW, pageH], pageW > pageH ? 'landscape' : 'portrait');
        }
        renderParsedLabel(offscreen, lbl, widthDots, heightDots, config.rotation);
        const dataUrl = offscreen.toDataURL('image/png');
        doc.addImage(dataUrl, 'PNG', 0, 0, pageW, pageH);
      });
    }

    doc.save(`etiqueta-zpl-${config.width}x${config.height}${config.unit}.pdf`);
  };

  const handlePrintLabel = async () => {
    if (!effectiveZpl.trim()) return;

    const indicesToPrint =
      config.viewMode === 'list' && totalLabels > 1
        ? Array.from({ length: totalLabels }, (_, idx) => idx)
        : [config.labelIndex];

    const blobs: Blob[] = [];
    for (const idx of indicesToPrint) {
      const b = await getPagePngBlob(idx);
      if (b) blobs.push(b);
    }
    if (blobs.length === 0) return;

    const imgUrls = blobs.map((b) => URL.createObjectURL(b));
    const isSwapped = config.rotation === 90 || config.rotation === 270;
    const pageW = isSwapped
      ? toMm(config.height, config.unit)
      : toMm(config.width, config.unit);
    const pageH = isSwapped
      ? toMm(config.width, config.unit)
      : toMm(config.height, config.unit);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      imgUrls.forEach((u) => URL.revokeObjectURL(u));
      return;
    }

    doc.open();
    doc.write(`<!doctype html><html><head><style>
      @page { size: ${pageW}mm ${pageH}mm; margin: 0; }
      body { margin: 0; }
      img { width: ${pageW}mm; height: ${pageH}mm; object-fit: contain; display: block; page-break-after: always; }
      img:last-child { page-break-after: auto; }
    </style></head><body></body></html>`);
    doc.close();

    let loadedCount = 0;
    const triggerPrint = () => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        iframe.remove();
        imgUrls.forEach((u) => URL.revokeObjectURL(u));
      }, 1000);
    };

    imgUrls.forEach((url) => {
      const imgEl = doc.createElement('img');
      imgEl.src = url;
      const onReady = () => {
        loadedCount++;
        if (loadedCount === imgUrls.length) {
          triggerPrint();
        }
      };
      if (imgEl.complete) {
        onReady();
      } else {
        imgEl.onload = onReady;
        imgEl.onerror = onReady;
      }
      doc.body.appendChild(imgEl);
    });
  };

  const activePresetId = useMemo(() => {
    const match = LABEL_PRESETS.find(
      (p) =>
        p.width === config.width &&
        p.height === config.height &&
        p.unit === config.unit &&
        p.dpmm === config.dpmm
    );
    return match ? match.id : 'custom';
  }, [config.width, config.height, config.unit, config.dpmm]);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#F6F7F9] dark:bg-[#0D1117] text-slate-900 dark:text-slate-100">
      {/* Top Bar Contract: 3 zones, single row, clean typography */}
      <header className="flex items-center justify-between gap-8 px-5 sm:px-6 h-14 bg-white dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800 shrink-0">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => e.preventDefault()}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          ZPL Studio
        </a>

        {/* Zone 2: 4 Clean Single-Line Nav Links */}
        <nav
          aria-label="Ferramentas principais"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
        >
          <button
            type="button"
            onClick={() => setDrawerMode('templates')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            Modelos
          </button>
          <button
            type="button"
            onClick={() => setDrawerMode('image')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            Imagem para ZPL
          </button>
          <button
            type="button"
            onClick={() => setDrawerMode('reference')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            Referência ZPL
          </button>
          <button
            type="button"
            onClick={() => setDrawerMode('drafts')}
            className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
          >
            Rascunhos{drafts.length > 0 ? ` (${drafts.length})` : ''}
          </button>
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleDownloadPng}
            disabled={!zpl.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#161B22]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Baixar PNG</span>
          </button>
        </div>
      </header>

      {/* Workspace Configuration Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 sm:px-6 py-2.5 bg-[#F6F7F9] dark:bg-[#12171E] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {/* Preset Selector */}
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="preset-select"
              className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              Formato
            </label>
            <select
              id="preset-select"
              value={activePresetId}
              onChange={(e) => handlePresetChange(e.target.value)}
              className="h-8 px-2.5 text-xs font-medium bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {LABEL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {p.dimensions}
                </option>
              ))}
              {activePresetId === 'custom' && <option value="custom">Personalizado</option>}
            </select>
          </div>

          {/* Density (dpmm) */}
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="dpmm-select"
              className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              Densidade
            </label>
            <select
              id="dpmm-select"
              value={config.dpmm}
              onChange={(e) =>
                setConfig((prev) => ({ ...prev, dpmm: Number(e.target.value) as Dpmm }))
              }
              className="h-8 px-2.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value={6}>6 dpmm (152 dpi)</option>
              <option value={8}>8 dpmm (203 dpi)</option>
              <option value={12}>12 dpmm (300 dpi)</option>
              <option value={24}>24 dpmm (600 dpi)</option>
            </select>
          </div>

          {/* Width x Height + Unit */}
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="label-width"
              className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              Tamanho
            </label>
            <input
              id="label-width"
              type="number"
              min={config.unit === 'in' ? 0.5 : 10}
              max={config.unit === 'in' ? 15 : 380}
              step={config.unit === 'in' ? 0.25 : 1}
              value={config.width}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  setConfig((prev) => ({ ...prev, width: v }));
                }
              }}
              aria-label="Largura da etiqueta"
              className="w-16 h-8 px-2 text-xs font-mono tabular-nums bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <span className="text-xs text-slate-400" aria-hidden="true">
              ×
            </span>
            <input
              id="label-height"
              type="number"
              min={config.unit === 'in' ? 0.5 : 10}
              max={config.unit === 'in' ? 15 : 380}
              step={config.unit === 'in' ? 0.25 : 1}
              value={config.height}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isFinite(v) && v > 0) {
                  setConfig((prev) => ({ ...prev, height: v }));
                }
              }}
              aria-label="Altura da etiqueta"
              className="w-16 h-8 px-2 text-xs font-mono tabular-nums bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <select
              aria-label="Unidade de medida"
              value={config.unit}
              onChange={(e) => handleUnitChange(e.target.value as Unit)}
              className="h-8 px-2 text-xs font-medium bg-white dark:bg-[#0D1117] text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
              <option value="in">pol</option>
            </select>
          </div>

          {/* Rotation button */}
          <button
            type="button"
            onClick={handleRotate}
            title="Girar visualização em 90 graus"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span className="font-mono tabular-nums">{config.rotation}°</span>
          </button>
        </div>

        {/* Right Controls: Engine Segmented Switch + Redraw + Theme */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <div
            role="group"
            aria-label="Motor de renderização"
            className="inline-flex items-center p-0.5 bg-slate-200/80 dark:bg-slate-800/90 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, engine: 'local' }))}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                config.engine === 'local'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Motor Local
            </button>
            <button
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, engine: 'labelary' }))}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                config.engine === 'labelary'
                  ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              API Labelary
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRenderTrigger((n) => n + 1)}
            title="Forçar atualização da etiqueta"
            className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Redesenhar</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
            title={darkMode ? 'Modo claro' : 'Modo escuro'}
            className="inline-flex items-center justify-center w-8 h-8 bg-white dark:bg-[#0D1117] text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer Quick Links + View Switcher */}
      <div className="flex md:hidden items-center justify-between gap-2 px-4 py-2 bg-white dark:bg-[#161B22] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setMobileTab('editor')}
            className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
              mobileTab === 'editor'
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Editor ZPL
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('preview')}
            className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
              mobileTab === 'preview'
                ? 'bg-white dark:bg-[#161B22] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Etiqueta
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs font-medium text-blue-700 dark:text-blue-400">
          <button type="button" onClick={() => setDrawerMode('templates')}>
            Modelos
          </button>
          <button type="button" onClick={() => setDrawerMode('image')}>
            Imagem
          </button>
          <button type="button" onClick={() => setDrawerMode('reference')}>
            Ajuda
          </button>
        </div>
      </div>

      {/* Main Split-Pane Workbench */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(420px,45%)_1fr] overflow-hidden">
        <div
          className={`h-full min-h-0 ${
            mobileTab === 'editor' ? 'block' : 'hidden lg:block'
          }`}
        >
          <ZplEditor
            value={zpl}
            onChange={setZpl}
            onFormat={() => {
              if (!isVelocity) {
                setZpl((prev) => formatZpl(prev));
              }
            }}
            warnings={validationWarnings}
            fieldCount={fieldCount}
            labelCount={totalLabels}
            variables={detectedVariables}
            directives={detectedDirectives}
            variableValues={variableValues}
            variablesEnabled={variablesEnabled}
            onChangeVariableValue={handleChangeVariableValue}
            onToggleVariablesEnabled={setVariablesEnabled}
            onFillSampleVariables={handleFillSampleVariables}
            onClearVariables={handleClearVariables}
            onLoadVariablesTemplate={handleLoadVariablesTemplate}
            excelRows={excelRows}
            excelRowIndex={excelRowIndex}
            excelBatchMode={excelBatchMode}
            onApplyExcelRows={handleApplyExcelRows}
            onChangeExcelRowIndex={handleChangeExcelRowIndex}
            onToggleExcelBatchMode={handleToggleExcelBatchMode}
            onClearExcelRows={handleClearExcelRows}
            isVelocity={isVelocity}
            velocityJson={velocityJson}
            velocityEnabled={velocityEnabled}
            velocityJsonError={velocityResult?.jsonError ?? null}
            velocityError={velocityResult?.velocityError ?? null}
            velocityCompiledZpl={velocityResult ? velocityResult.output : null}
            velocityBatchCount={velocityResult?.batchCount ?? 1}
            onChangeVelocityJson={setVelocityJson}
            onToggleVelocityEnabled={setVelocityEnabled}
            onGenerateVelocityJson={handleGenerateVelocityJson}
            onFormatVelocityJson={handleFormatVelocityJson}
            onLoadVelocityTemplate={handleLoadVelocityTemplate}
            activeLine={editorCursorLine}
            jumpToLineRequest={jumpToLineRequest}
            onCursorLineChange={setEditorCursorLine}
            onShareLink={handleShareCurrent}
          />
        </div>

        <div
          className={`h-full min-h-0 ${
            mobileTab === 'preview' ? 'block' : 'hidden lg:block'
          }`}
        >
          <LabelPreview
            config={config}
            canvasRef={canvasRef}
            labelaryImageUrl={labelaryImageUrl}
            allPages={config.engine === 'labelary' ? labelaryPages : zebrashPages}
            isLoading={config.engine === 'labelary' ? labelaryLoading : localInitializing}
            errorMessage={labelaryError}
            totalLabels={totalLabels}
            widthDots={widthDots}
            heightDots={heightDots}
            hasZplContent={zpl.trim().length > 0}
            fields={activeParsedLabel?.fields ?? []}
            printOrientation={activeParsedLabel?.printOrientation ?? 'N'}
            highlightedLine={editorCursorLine}
            inspectorEnabled={inspectorEnabled}
            inspectorEditEnabled={inspectorEditEnabled}
            onToggleInspector={() => {
              setInspectorEditEnabled(false);
              setInspectorEnabled((v) => !v);
            }}
            onToggleInspectorEdit={() => setInspectorEditEnabled((v) => !v)}
            onInspectFieldLine={handleInspectFieldLine}
            onNudgeField={handleNudgeField}
            onTransformField={handleTransformField}
            onDeleteField={handleDeleteField}
            onUndoCanvasEdit={handleUndoCanvasEdit}
            showSafeMargin={showSafeMargin}
            safeMarginMm={safeMarginMm}
            onToggleSafeMargin={() => setShowSafeMargin((v) => !v)}
            onChangeSafeMarginMm={setSafeMarginMm}
            suggestedSize={suggestedSize}
            onApplySuggestedSize={handleApplySuggestedSize}
            onCaptureSnapshot={handleCaptureSnapshot}
            currentRenderUrl={currentRenderUrl}
            previousSnapshotUrl={previousSnapshotUrl}
            onChangeLabelIndex={(idx) =>
              setConfig((prev) => ({ ...prev, labelIndex: idx }))
            }
            onChangeViewMode={(mode) =>
              setConfig((prev) => ({ ...prev, viewMode: mode }))
            }
            onDownloadPagePng={handleDownloadPagePng}
            onDownloadPdf={handleDownloadPdf}
            onCopyImage={handleCopyImage}
            onPrintLabel={handlePrintLabel}
            onRetryLabelary={() => setRenderTrigger((n) => n + 1)}
            onSwitchToLocal={() =>
              setConfig((prev) => ({ ...prev, engine: 'local' }))
            }
            onLoadDefaultTemplate={() => handleSelectTemplate(DEFAULT_TEMPLATE)}
          />
        </div>
      </main>

      {/* Interactive Side Drawer for Templates, Image-to-ZPL, Reference & Drafts */}
      <DrawerModal
        mode={drawerMode}
        onClose={() => setDrawerMode(null)}
        currentZpl={zpl}
        currentConfig={config}
        templates={mergedCatalogTemplates.active}
        archivedTemplates={mergedCatalogTemplates.archived}
        references={mergedCatalogReferences.active}
        archivedReferences={mergedCatalogReferences.archived}
        catalogLoading={catalogLoading}
        onRefreshCatalog={loadCloudCatalog}
        authUser={authUser}
        authReady={authReady}
        authLoading={authLoading}
        isAdmin={isAdmin}
        admins={admins}
        onSignInAdmin={handleSignInAdmin}
        onSignOutAdmin={handleSignOutAdmin}
        onAddAdmin={handleAddAdmin}
        onRemoveAdmin={handleRemoveAdmin}
        onSaveTemplate={handleSaveCloudTemplate}
        onRemoveTemplate={handleRemoveCloudTemplate}
        onRestoreTemplate={handleRestoreCloudTemplate}
        onSaveReference={handleSaveCloudReference}
        onRemoveReference={handleRemoveCloudReference}
        onRestoreReference={handleRestoreCloudReference}
        onSelectTemplate={handleSelectTemplate}
        onInsertSnippet={handleInsertSnippet}
        drafts={drafts}
        onSaveDraft={handleSaveDraft}
        onLoadDraft={handleLoadDraft}
        onDeleteDraft={handleDeleteDraft}
        onImportDrafts={handleImportDrafts}
        onShareDraft={handleShareDraft}
      />
    </div>
  );
}
