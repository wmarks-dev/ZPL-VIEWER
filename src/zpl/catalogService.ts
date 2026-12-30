import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  OperationType,
  db,
  handleFirestoreError,
} from '../firebase';
import {
  ZPL_REFERENCE_ITEMS,
  ZPL_TEMPLATES,
  type ZplReferenceItem,
} from './templates';
import type { Dpmm, Unit, ZplTemplate } from './types';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const CATALOG_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const MAX_CATALOG_ID_LEN = 80;
export const MAX_UID_LEN = 128;
export const MAX_TEMPLATE_NAME = 120;
export const MAX_TEMPLATE_CATEGORY = 40;
export const MAX_TEMPLATE_DESCRIPTION = 400;
export const MAX_TEMPLATE_ZPL = 120000;
export const MAX_REF_COMMAND = 40;
export const MAX_REF_TITLE = 120;
export const MAX_REF_SYNTAX = 200;
export const MAX_REF_DESCRIPTION = 600;
export const MAX_REF_SNIPPET = 10000;
export const MAX_ADMIN_LABEL = 80;

const VALID_UNITS: Unit[] = ['mm', 'in', 'cm'];
const VALID_DPMMS: Dpmm[] = [6, 8, 12, 24];

const BUILTIN_TEMPLATE_IDS = new Set(ZPL_TEMPLATES.map((t) => t.id));
const BUILTIN_REFERENCE_IDS = new Set(ZPL_REFERENCE_ITEMS.map((r) => r.id));

export interface CloudTemplateRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  width: number;
  height: number;
  unit: Unit;
  dpmm: Dpmm;
  zpl: string;
  archived: boolean;
  updatedByUid: string;
}

export interface CloudReferenceRecord {
  id: string;
  command: string;
  title: string;
  syntax: string;
  description: string;
  snippet: string;
  archived: boolean;
  updatedByUid: string;
}

export interface AdminUserRecord {
  uid: string;
  label: string;
  addedByUid: string;
}

export function slugifyCatalogId(raw: string, prefix: string): string {
  const base = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 52);
  const stamp = Date.now().toString(36).slice(-5);
  const candidate = base ? `${prefix}-${base}-${stamp}` : `${prefix}-${stamp}`;
  return candidate.slice(0, MAX_CATALOG_ID_LEN);
}

function clampNum(val: number, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeTemplateInput(input: {
  id: string;
  name: string;
  category: string;
  description: string;
  width: number;
  height: number;
  unit: Unit;
  dpmm: Dpmm;
  zpl: string;
  archived?: boolean;
}) {
  const id = input.id.trim();
  if (!id || id.length > MAX_CATALOG_ID_LEN || !CATALOG_ID_REGEX.test(id)) {
    throw new Error('Identificador inválido para o modelo.');
  }
  const name = input.name.trim().slice(0, MAX_TEMPLATE_NAME);
  if (!name) throw new Error('Informe o nome do modelo.');
  const category = (input.category.trim() || 'Geral').slice(0, MAX_TEMPLATE_CATEGORY);
  const description = input.description.trim().slice(0, MAX_TEMPLATE_DESCRIPTION);
  const width = clampNum(input.width, 1, 2000, 100);
  const height = clampNum(input.height, 1, 2000, 150);
  const unit: Unit = VALID_UNITS.includes(input.unit) ? input.unit : 'mm';
  const dpmm: Dpmm = VALID_DPMMS.includes(input.dpmm) ? input.dpmm : 8;
  const zpl = input.zpl.slice(0, MAX_TEMPLATE_ZPL);
  return {
    id,
    name,
    category,
    description,
    width,
    height,
    unit,
    dpmm,
    zpl,
    archived: Boolean(input.archived),
  };
}

function sanitizeReferenceInput(input: {
  id: string;
  command: string;
  title: string;
  syntax: string;
  description: string;
  snippet: string;
  archived?: boolean;
}) {
  const id = input.id.trim();
  if (!id || id.length > MAX_CATALOG_ID_LEN || !CATALOG_ID_REGEX.test(id)) {
    throw new Error('Identificador inválido para a referência.');
  }
  const command = input.command.trim().slice(0, MAX_REF_COMMAND);
  if (!command) throw new Error('Informe o comando ZPL (ex: ^BC).');
  const title = input.title.trim().slice(0, MAX_REF_TITLE);
  if (!title) throw new Error('Informe o título da referência.');
  const syntax = input.syntax.trim().slice(0, MAX_REF_SYNTAX);
  const description = input.description.trim().slice(0, MAX_REF_DESCRIPTION);
  const snippet = input.snippet.slice(0, MAX_REF_SNIPPET);
  return {
    id,
    command,
    title,
    syntax,
    description,
    snippet,
    archived: Boolean(input.archived),
  };
}

export async function checkUserIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email && user.email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (err) {
    // Non-admin cannot read admins list, but own UID doc get is allowed
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchCloudTemplates(): Promise<CloudTemplateRecord[]> {
  const path = 'templates';
  try {
    const q = query(
      collection(db, path),
      where('archived', 'in', [false, true]),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        name: String(data.name ?? ''),
        category: String(data.category ?? 'Geral'),
        description: String(data.description ?? ''),
        width: Number(data.width ?? 100),
        height: Number(data.height ?? 150),
        unit: VALID_UNITS.includes(data.unit) ? (data.unit as Unit) : 'mm',
        dpmm: VALID_DPMMS.includes(data.dpmm) ? (data.dpmm as Dpmm) : 8,
        zpl: String(data.zpl ?? ''),
        archived: Boolean(data.archived),
        updatedByUid: String(data.updatedByUid ?? ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchCloudReferences(): Promise<CloudReferenceRecord[]> {
  const path = 'references';
  try {
    const q = query(
      collection(db, path),
      where('archived', 'in', [false, true]),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id ?? d.id),
        command: String(data.command ?? ''),
        title: String(data.title ?? ''),
        syntax: String(data.syntax ?? ''),
        description: String(data.description ?? ''),
        snippet: String(data.snippet ?? ''),
        archived: Boolean(data.archived),
        updatedByUid: String(data.updatedByUid ?? ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export function mergeTemplates(
  builtins: ZplTemplate[],
  cloud: CloudTemplateRecord[]
): { active: ZplTemplate[]; archived: ZplTemplate[] } {
  const cloudMap = new Map(cloud.map((c) => [c.id, c]));
  const active: ZplTemplate[] = [];
  const archived: ZplTemplate[] = [];

  for (const b of builtins) {
    const override = cloudMap.get(b.id);
    if (!override) {
      active.push({ ...b, source: 'builtin', archived: false });
      continue;
    }
    const merged: ZplTemplate = {
      id: override.id,
      name: override.name,
      category: override.category,
      description: override.description,
      width: override.width,
      height: override.height,
      unit: override.unit,
      dpmm: override.dpmm,
      zpl: override.zpl,
      source: 'override',
      archived: override.archived,
    };
    if (override.archived) archived.push(merged);
    else active.push(merged);
    cloudMap.delete(b.id);
  }

  for (const c of cloudMap.values()) {
    const item: ZplTemplate = {
      id: c.id,
      name: c.name,
      category: c.category,
      description: c.description,
      width: c.width,
      height: c.height,
      unit: c.unit,
      dpmm: c.dpmm,
      zpl: c.zpl,
      source: 'cloud',
      archived: c.archived,
    };
    if (c.archived) archived.push(item);
    else active.push(item);
  }

  return { active, archived };
}

export function mergeReferences(
  builtins: ZplReferenceItem[],
  cloud: CloudReferenceRecord[]
): { active: ZplReferenceItem[]; archived: ZplReferenceItem[] } {
  const cloudMap = new Map(cloud.map((c) => [c.id, c]));
  const active: ZplReferenceItem[] = [];
  const archived: ZplReferenceItem[] = [];

  for (const b of builtins) {
    const override = cloudMap.get(b.id);
    if (!override) {
      active.push({ ...b, source: 'builtin', archived: false });
      continue;
    }
    const merged: ZplReferenceItem = {
      id: override.id,
      command: override.command,
      title: override.title,
      syntax: override.syntax,
      description: override.description,
      snippet: override.snippet,
      source: 'override',
      archived: override.archived,
    };
    if (override.archived) archived.push(merged);
    else active.push(merged);
    cloudMap.delete(b.id);
  }

  for (const c of cloudMap.values()) {
    const item: ZplReferenceItem = {
      id: c.id,
      command: c.command,
      title: c.title,
      syntax: c.syntax,
      description: c.description,
      snippet: c.snippet,
      source: 'cloud',
      archived: c.archived,
    };
    if (c.archived) archived.push(item);
    else active.push(item);
  }

  return { active, archived };
}

export async function saveCloudTemplate(
  input: {
    id?: string;
    name: string;
    category: string;
    description: string;
    width: number;
    height: number;
    unit: Unit;
    dpmm: Dpmm;
    zpl: string;
    archived?: boolean;
  },
  uid: string
): Promise<string> {
  const finalId = input.id?.trim() || slugifyCatalogId(input.name, 'tpl');
  const clean = sanitizeTemplateInput({ ...input, id: finalId });
  const ref = doc(db, 'templates', clean.id);
  const path = `templates/${clean.id}`;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        name: clean.name,
        category: clean.category,
        description: clean.description,
        width: clean.width,
        height: clean.height,
        unit: clean.unit,
        dpmm: clean.dpmm,
        zpl: clean.zpl,
        archived: clean.archived,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...clean,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return clean.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeCloudTemplate(item: ZplTemplate, uid: string): Promise<void> {
  const ref = doc(db, 'templates', item.id);
  const path = `templates/${item.id}`;
  try {
    if (BUILTIN_TEMPLATE_IDS.has(item.id)) {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          archived: true,
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        const clean = sanitizeTemplateInput({ ...item, archived: true });
        await setDoc(ref, {
          ...clean,
          updatedByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await deleteDoc(ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function restoreCloudTemplate(id: string): Promise<void> {
  const ref = doc(db, 'templates', id);
  const path = `templates/${id}`;
  try {
    if (BUILTIN_TEMPLATE_IDS.has(id)) {
      await deleteDoc(ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCloudReference(
  input: {
    id?: string;
    command: string;
    title: string;
    syntax: string;
    description: string;
    snippet: string;
    archived?: boolean;
  },
  uid: string
): Promise<string> {
  const finalId = input.id?.trim() || slugifyCatalogId(input.command || input.title, 'ref');
  const clean = sanitizeReferenceInput({ ...input, id: finalId });
  const ref = doc(db, 'references', clean.id);
  const path = `references/${clean.id}`;
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        command: clean.command,
        title: clean.title,
        syntax: clean.syntax,
        description: clean.description,
        snippet: clean.snippet,
        archived: clean.archived,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...clean,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return clean.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeCloudReference(
  item: ZplReferenceItem,
  uid: string
): Promise<void> {
  const ref = doc(db, 'references', item.id);
  const path = `references/${item.id}`;
  try {
    if (BUILTIN_REFERENCE_IDS.has(item.id)) {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          archived: true,
          updatedByUid: uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        const clean = sanitizeReferenceInput({ ...item, archived: true });
        await setDoc(ref, {
          ...clean,
          updatedByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await deleteDoc(ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function restoreCloudReference(id: string): Promise<void> {
  const ref = doc(db, 'references', id);
  const path = `references/${id}`;
  try {
    if (BUILTIN_REFERENCE_IDS.has(id)) {
      await deleteDoc(ref);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchAdminsList(): Promise<AdminUserRecord[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        label: String(data.label ?? 'Admin'),
        addedByUid: String(data.addedByUid ?? ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addDelegatedAdmin(
  targetUid: string,
  label: string,
  addedByUid: string
): Promise<void> {
  const uid = targetUid.trim();
  if (!uid || uid.length > MAX_UID_LEN || !CATALOG_ID_REGEX.test(uid)) {
    throw new Error('UID inválido. Use apenas letras, números, hífen ou sublinhado.');
  }
  const cleanLabel = label.trim().slice(0, MAX_ADMIN_LABEL);
  if (!cleanLabel) throw new Error('Informe um nome/identificação para o administrador.');
  const path = `admins/${uid}`;
  try {
    await setDoc(doc(db, 'admins', uid), {
      uid,
      label: cleanLabel,
      addedByUid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeDelegatedAdmin(targetUid: string): Promise<void> {
  const path = `admins/${targetUid}`;
  try {
    await deleteDoc(doc(db, 'admins', targetUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function isBuiltinTemplate(id: string): boolean {
  return BUILTIN_TEMPLATE_IDS.has(id);
}

export function isBuiltinReference(id: string): boolean {
  return BUILTIN_REFERENCE_IDS.has(id);
}
