export interface ImageToZplOptions {
  targetWidthDots: number;
  threshold: number; // 0-255
  dither: boolean;
  invert: boolean;
  posX: number;
  posY: number;
}

export interface ImageToZplResult {
  zplSnippet: string;
  widthDots: number;
  heightDots: number;
  previewDataUrl: string;
  totalBytes: number;
}

function compressZplHexRow(hexRow: string): string {
  // Trim trailing zeros with ',' or trailing Fs with '!'
  if (/^0+$/.test(hexRow)) return ',';
  if (/^F+$/.test(hexRow)) return '!';

  let trimmed = hexRow;
  let suffix = '';
  const zeroMatch = trimmed.match(/0+$/);
  if (zeroMatch && zeroMatch[0].length >= 4) {
    trimmed = trimmed.slice(0, -zeroMatch[0].length);
    suffix = ',';
  }

  let out = '';
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    let run = 1;
    while (i + run < trimmed.length && trimmed[i + run] === ch && run < 400) {
      run++;
    }

    if (run >= 3) {
      let rem = run;
      while (rem >= 20) {
        const chunk = Math.min(400, Math.floor(rem / 20) * 20);
        const code = String.fromCharCode('g'.charCodeAt(0) + chunk / 20 - 1);
        out += code;
        rem -= chunk;
      }
      if (rem >= 1) {
        const code = String.fromCharCode('G'.charCodeAt(0) + rem - 1);
        out += code;
      }
      out += ch;
    } else {
      out += ch.repeat(run);
    }
    i += run;
  }

  return out + suffix;
}

export async function convertImageToZpl(
  file: File,
  options: ImageToZplOptions
): Promise<ImageToZplResult> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagem inválido ou corrompido.'));
    el.src = dataUrl;
  });

  const aspect = img.height / Math.max(1, img.width);
  const rawWidth = Math.max(16, Math.min(1200, Math.round(options.targetWidthDots)));
  const bytesPerRow = Math.ceil(rawWidth / 8);
  const widthDots = bytesPerRow * 8;
  const heightDots = Math.max(8, Math.round(rawWidth * aspect));

  const canvas = document.createElement('canvas');
  canvas.width = widthDots;
  canvas.height = heightDots;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  // Fill white background so transparent PNGs convert cleanly
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthDots, heightDots);
  ctx.drawImage(img, 0, 0, rawWidth, heightDots);

  const imageData = ctx.getImageData(0, 0, widthDots, heightDots);
  const data = imageData.data;

  // Convert to grayscale float array
  const gray = new Float32Array(widthDots * heightDots);
  for (let i = 0; i < widthDots * heightDots; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[i] = options.invert ? 255 - lum : lum;
  }

  const mono = new Uint8Array(widthDots * heightDots);
  const threshold = options.threshold;

  for (let y = 0; y < heightDots; y++) {
    for (let x = 0; x < widthDots; x++) {
      const idx = y * widthDots + x;
      const oldVal = gray[idx];
      const isBlack = oldVal < threshold;
      const newVal = isBlack ? 0 : 255;
      mono[idx] = isBlack ? 1 : 0;

      if (options.dither) {
        const err = oldVal - newVal;
        if (x + 1 < widthDots) gray[idx + 1] += (err * 7) / 16;
        if (y + 1 < heightDots) {
          if (x > 0) gray[idx + widthDots - 1] += (err * 3) / 16;
          gray[idx + widthDots] += (err * 5) / 16;
          if (x + 1 < widthDots) gray[idx + widthDots + 1] += (err * 1) / 16;
        }
      }

      // Write monochrome preview back to canvas
      const px = idx * 4;
      const c = isBlack ? 0 : 255;
      data[px] = c;
      data[px + 1] = c;
      data[px + 2] = c;
      data[px + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const previewDataUrl = canvas.toDataURL('image/png');

  const totalBytes = bytesPerRow * heightDots;
  const rows: string[] = [];
  let prevRawHex = '';

  for (let y = 0; y < heightDots; y++) {
    let rawHex = '';
    for (let bx = 0; bx < bytesPerRow; bx++) {
      let byteVal = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        if (mono[y * widthDots + x] === 1) {
          byteVal |= 0x80 >> bit;
        }
      }
      rawHex += byteVal.toString(16).toUpperCase().padStart(2, '0');
    }

    if (y > 0 && rawHex === prevRawHex) {
      rows.push(':');
    } else {
      rows.push(compressZplHexRow(rawHex));
    }
    prevRawHex = rawHex;
  }

  const compressedBody = rows.join('');
  const zplSnippet = `^FO${Math.max(0, Math.round(options.posX))},${Math.max(
    0,
    Math.round(options.posY)
  )}^GFA,${totalBytes},${totalBytes},${bytesPerRow},${compressedBody}^FS`;

  return {
    zplSnippet,
    widthDots,
    heightDots,
    previewDataUrl,
    totalBytes,
  };
}
