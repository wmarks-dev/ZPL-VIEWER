import { init, zplToBase64MultipleAsync } from 'zpl-renderer-js/external';
import wasmUrl from 'zpl-renderer-js/wasm?url';
import type { Rotation } from './types';

let initPromise: Promise<void> | null = null;

export function ensureZebrashReady(): Promise<void> {
  if (!initPromise) {
    initPromise = init({ wasmUrl })
      .then(() => undefined)
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
}

export async function renderZplWithZebrash(
  zpl: string,
  widthMm: number,
  heightMm: number,
  dpmm: number
): Promise<string[]> {
  await ensureZebrashReady();
  const safeW = Math.max(5, Math.min(400, widthMm));
  const safeH = Math.max(5, Math.min(400, heightMm));

  const results = await zplToBase64MultipleAsync(zpl, safeW, safeH, dpmm, {
    enableInvertedLabels: true,
    grayscaleOutput: false,
  });

  return results
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .map((b64) => (b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`));
}

export function drawDataUrlToCanvas(
  canvas: HTMLCanvasElement,
  dataUrl: string,
  rotation: Rotation
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const swapped = rotation === 90 || rotation === 270;
      const finalW = swapped ? srcH : srcW;
      const finalH = swapped ? srcW : srcH;

      canvas.width = finalW;
      canvas.height = finalH;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ width: finalW, height: finalH });
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, finalW, finalH);
      ctx.save();
      ctx.imageSmoothingEnabled = false;

      if (rotation === 90) {
        ctx.translate(finalW, 0);
        ctx.rotate(Math.PI / 2);
      } else if (rotation === 180) {
        ctx.translate(finalW, finalH);
        ctx.rotate(Math.PI);
      } else if (rotation === 270) {
        ctx.translate(0, finalH);
        ctx.rotate(-Math.PI / 2);
      }

      ctx.drawImage(img, 0, 0, srcW, srcH);
      ctx.restore();
      resolve({ width: finalW, height: finalH });
    };
    img.onerror = () => reject(new Error('Falha ao decodificar imagem PNG gerada pelo motor local.'));
    img.src = dataUrl;
  });
}
