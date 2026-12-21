import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_DPMM = new Set([6, 8, 12, 24]);
const ALLOWED_ROTATIONS = new Set([0, 90, 180, 270]);
const ALLOWED_FORMATS = new Set(['png', 'pdf']);
const LABELARY_BASE_ORIGIN = 'https://api.labelary.com';
const MAX_ZPL_LENGTH = 512 * 1024; // 512 KB

interface RenderLabelaryBody {
  zpl?: unknown;
  dpmm?: unknown;
  widthIn?: unknown;
  heightIn?: unknown;
  index?: unknown;
  rotation?: unknown;
  format?: unknown;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '1mb' }));

  app.post('/api/render-labelary', async (req, res) => {
    try {
      const body = (req.body ?? {}) as RenderLabelaryBody;

      if (typeof body.zpl !== 'string' || body.zpl.trim().length === 0) {
        res.status(400).json({ error: 'Código ZPL ausente ou vazio.' });
        return;
      }

      if (body.zpl.length > MAX_ZPL_LENGTH) {
        res.status(413).json({ error: 'O código ZPL excede o limite máximo de 512 KB.' });
        return;
      }

      const dpmm = Number(body.dpmm);
      if (!Number.isInteger(dpmm) || !ALLOWED_DPMM.has(dpmm)) {
        res.status(400).json({ error: 'Densidade inválida. Use 6, 8, 12 ou 24 dpmm.' });
        return;
      }

      const widthIn = Number(body.widthIn);
      const heightIn = Number(body.heightIn);
      if (
        !Number.isFinite(widthIn) ||
        !Number.isFinite(heightIn) ||
        widthIn < 0.25 ||
        widthIn > 15 ||
        heightIn < 0.25 ||
        heightIn > 15
      ) {
        res.status(400).json({
          error: 'Dimensões inválidas. A largura e a altura devem ficar entre 0,25 e 15 polegadas.',
        });
        return;
      }

      const index = body.index === undefined ? 0 : Number(body.index);
      if (!Number.isInteger(index) || index < 0 || index > 99) {
        res.status(400).json({ error: 'Índice de etiqueta inválido (deve ser entre 0 e 99).' });
        return;
      }

      const rotation = body.rotation === undefined ? 0 : Number(body.rotation);
      if (!Number.isInteger(rotation) || !ALLOWED_ROTATIONS.has(rotation)) {
        res.status(400).json({ error: 'Rotação inválida. Use 0, 90, 180 ou 270 graus.' });
        return;
      }

      const format = typeof body.format === 'string' ? body.format.toLowerCase() : 'png';
      if (!ALLOWED_FORMATS.has(format)) {
        res.status(400).json({ error: 'Formato inválido. Use png ou pdf.' });
        return;
      }

      const safeWidth = widthIn.toFixed(3);
      const safeHeight = heightIn.toFixed(3);
      const upstreamUrl =
        format === 'pdf'
          ? `${LABELARY_BASE_ORIGIN}/v1/printers/${dpmm}dpmm/labels/${safeWidth}x${safeHeight}/`
          : `${LABELARY_BASE_ORIGIN}/v1/printers/${dpmm}dpmm/labels/${safeWidth}x${safeHeight}/${index}/`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);

      let upstreamRes: Response;
      try {
        upstreamRes = await fetch(upstreamUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: format === 'pdf' ? 'application/pdf' : 'image/png',
            'X-Rotation': String(rotation),
            'X-Linter': 'On',
          },
          body: body.zpl,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }

      if (!upstreamRes.ok) {
        if (upstreamRes.status === 429) {
          res.status(429).json({
            error:
              'Limite de requisições da API Labelary atingido. Alterne para o Motor Local para renderização instantânea e ilimitada.',
          });
          return;
        }
        const upstreamErrorText = await upstreamRes.text().catch(() => '');
        res.status(upstreamRes.status).json({
          error:
            upstreamErrorText.slice(0, 300) ||
            `A API Labelary retornou erro HTTP ${upstreamRes.status}.`,
        });
        return;
      }

      const totalCountHeader = upstreamRes.headers.get('X-Total-Count');
      const warningsHeader = upstreamRes.headers.get('X-Warnings');
      const buffer = Buffer.from(await upstreamRes.arrayBuffer());

      res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'image/png');
      res.setHeader('Cache-Control', 'no-store');
      if (totalCountHeader && /^\d+$/.test(totalCountHeader)) {
        res.setHeader('X-Total-Count', totalCountHeader);
      }
      if (warningsHeader) {
        res.setHeader('X-Warnings', warningsHeader.slice(0, 2000));
      }

      res.status(200).send(buffer);
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      res.status(isAbort ? 504 : 502).json({
        error: isAbort
          ? 'Tempo limite esgotado ao conectar com a API Labelary. Use o Motor Local para renderização offline.'
          : 'Não foi possível conectar à API Labelary. Você pode continuar usando o Motor Local instantâneo.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZPL Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
