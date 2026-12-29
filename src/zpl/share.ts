import { deflate, inflate } from 'pako';
import type { Dpmm, SavedDraft, Unit } from './types';

export interface SharePayload {
  v: 1;
  zpl: string;
  width: number;
  height: number;
  unit: Unit;
  dpmm: Dpmm;
  velocityJson?: string;
  velocityEnabled?: boolean;
  variableValues?: Record<string, string>;
}

const HASH_PREFIX = '#s=';
const MAX_DECOMPRESSED_BYTES = 512_000;
const VALID_UNITS = new Set<Unit>(['mm', 'in', 'cm']);
const VALID_DPMMS = new Set<Dpmm>([6, 8, 12, 24]);

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function buildShareUrl(payload: Omit<SharePayload, 'v'>): string {
  const clean: SharePayload = {
    v: 1,
    zpl: payload.zpl,
    width: payload.width,
    height: payload.height,
    unit: payload.unit,
    dpmm: payload.dpmm,
    ...(payload.velocityJson?.trim() ? { velocityJson: payload.velocityJson } : {}),
    ...(payload.velocityEnabled !== undefined ? { velocityEnabled: payload.velocityEnabled } : {}),
    ...(payload.variableValues && Object.keys(payload.variableValues).length > 0
      ? { variableValues: payload.variableValues }
      : {}),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(clean));
  const compressed = deflate(jsonBytes, { level: 9 });
  const encoded = bytesToBase64Url(compressed);
  const base = `${window.location.origin}${window.location.pathname}${window.location.search}`;
  return `${base}${HASH_PREFIX}${encoded}`;
}

export function readSharePayloadFromHash(hash: string): SharePayload | null {
  if (!hash || !hash.startsWith(HASH_PREFIX)) return null;
  const raw = hash.slice(HASH_PREFIX.length).trim();
  if (!raw || raw.length > 400_000) return null;

  try {
    const compressed = base64UrlToBytes(raw);
    const decompressed = inflate(compressed);
    if (decompressed.byteLength > MAX_DECOMPRESSED_BYTES) return null;

    const text = new TextDecoder().decode(decompressed);
    const parsed = JSON.parse(text) as Partial<SharePayload>;
    if (!parsed || typeof parsed.zpl !== 'string') return null;

    const unit: Unit = parsed.unit && VALID_UNITS.has(parsed.unit) ? parsed.unit : 'mm';
    const dpmm: Dpmm = parsed.dpmm && VALID_DPMMS.has(parsed.dpmm) ? parsed.dpmm : 8;
    const width =
      typeof parsed.width === 'number' && Number.isFinite(parsed.width) && parsed.width > 0
        ? Math.min(380, parsed.width)
        : 100;
    const height =
      typeof parsed.height === 'number' && Number.isFinite(parsed.height) && parsed.height > 0
        ? Math.min(380, parsed.height)
        : 150;

    return {
      v: 1,
      zpl: parsed.zpl,
      width,
      height,
      unit,
      dpmm,
      velocityJson: typeof parsed.velocityJson === 'string' ? parsed.velocityJson : undefined,
      velocityEnabled:
        typeof parsed.velocityEnabled === 'boolean' ? parsed.velocityEnabled : undefined,
      variableValues:
        parsed.variableValues &&
        typeof parsed.variableValues === 'object' &&
        !Array.isArray(parsed.variableValues)
          ? (parsed.variableValues as Record<string, string>)
          : undefined,
    };
  } catch {
    return null;
  }
}

export function serializeDraftsBackup(drafts: SavedDraft[]): string {
  return JSON.stringify(
    {
      app: 'ZPL Studio',
      version: 1,
      exportedAt: new Date().toISOString(),
      drafts,
    },
    null,
    2
  );
}

export function parseDraftsBackup(raw: string): SavedDraft[] {
  const parsed = JSON.parse(raw) as unknown;
  const arr = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { drafts?: unknown }).drafts)
      ? (parsed as { drafts: unknown[] }).drafts
      : null;

  if (!arr) {
    throw new Error('Formato inválido. Selecione um arquivo de backup exportado pelo ZPL Studio.');
  }

  const valid: SavedDraft[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<SavedDraft>;
    if (typeof rec.name !== 'string' || typeof rec.zpl !== 'string') continue;

    const unit: Unit = rec.unit && VALID_UNITS.has(rec.unit) ? rec.unit : 'mm';
    const dpmm: Dpmm = rec.dpmm && VALID_DPMMS.has(rec.dpmm) ? rec.dpmm : 8;
    const width =
      typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
        ? rec.width
        : 100;
    const height =
      typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
        ? rec.height
        : 150;

    valid.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id
          : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: rec.name.trim().slice(0, 120) || 'Rascunho importado',
      updatedAt:
        typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
          ? rec.updatedAt
          : Date.now(),
      zpl: rec.zpl,
      width,
      height,
      unit,
      dpmm,
      ...(typeof rec.velocityJson === 'string' ? { velocityJson: rec.velocityJson } : {}),
      ...(typeof rec.velocityEnabled === 'boolean' ? { velocityEnabled: rec.velocityEnabled } : {}),
      ...(rec.variableValues &&
      typeof rec.variableValues === 'object' &&
      !Array.isArray(rec.variableValues)
        ? { variableValues: rec.variableValues }
        : {}),
    });
  }

  if (valid.length === 0) {
    throw new Error('Nenhum rascunho válido encontrado no arquivo.');
  }

  return valid;
}
