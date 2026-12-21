const ALLOWED_DPMM = new Set([6, 8, 12, 24]);
const ALLOWED_ROTATIONS = new Set([0, 90, 180, 270]);
const ALLOWED_FORMATS = new Set(['png', 'pdf']);
const LABELARY_BASE_ORIGIN = 'https://api.labelary.com';
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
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

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_BODY_BYTES) {
      return jsonError('O corpo da requisição excede o limite máximo de 1 MB.', 413);
    }

    const rawText = await request.text();
    if (rawText.length > MAX_BODY_BYTES) {
      return jsonError('O corpo da requisição excede o limite máximo de 1 MB.', 413);
    }

    let body: RenderLabelaryBody;
    try {
      body = (JSON.parse(rawText) ?? {}) as RenderLabelaryBody;
    } catch {
      return jsonError('JSON inválido no corpo da requisição.', 400);
    }

    if (typeof body.zpl !== 'string' || body.zpl.trim().length === 0) {
      return jsonError('Código ZPL ausente ou vazio.', 400);
    }

    if (body.zpl.length > MAX_ZPL_LENGTH) {
      return jsonError('O código ZPL excede o limite máximo de 512 KB.', 413);
    }

    const dpmm = Number(body.dpmm);
    if (!Number.isInteger(dpmm) || !ALLOWED_DPMM.has(dpmm)) {
      return jsonError('Densidade inválida. Use 6, 8, 12 ou 24 dpmm.', 400);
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
      return jsonError(
        'Dimensões inválidas. A largura e a altura devem ficar entre 0,25 e 15 polegadas.',
        400
      );
    }

    const index = body.index === undefined ? 0 : Number(body.index);
    if (!Number.isInteger(index) || index < 0 || index > 99) {
      return jsonError('Índice de etiqueta inválido (deve ser entre 0 e 99).', 400);
    }

    const rotation = body.rotation === undefined ? 0 : Number(body.rotation);
    if (!Number.isInteger(rotation) || !ALLOWED_ROTATIONS.has(rotation)) {
      return jsonError('Rotação inválida. Use 0, 90, 180 ou 270 graus.', 400);
    }

    const format = typeof body.format === 'string' ? body.format.toLowerCase() : 'png';
    if (!ALLOWED_FORMATS.has(format)) {
      return jsonError('Formato inválido. Use png ou pdf.', 400);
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
        return jsonError(
          'Limite de requisições da API Labelary atingido. Alterne para o Motor Local para renderização instantânea e ilimitada.',
          429
        );
      }
      const upstreamErrorText = await upstreamRes.text().catch(() => '');
      return jsonError(
        upstreamErrorText.slice(0, 300) ||
          `A API Labelary retornou erro HTTP ${upstreamRes.status}.`,
        upstreamRes.status
      );
    }

    const headers = new Headers();
    headers.set('Content-Type', format === 'pdf' ? 'application/pdf' : 'image/png');
    headers.set('Cache-Control', 'no-store');

    const totalCountHeader = upstreamRes.headers.get('X-Total-Count');
    if (totalCountHeader && /^\d+$/.test(totalCountHeader)) {
      headers.set('X-Total-Count', totalCountHeader);
    }

    const warningsHeader = upstreamRes.headers.get('X-Warnings');
    if (warningsHeader) {
      headers.set('X-Warnings', warningsHeader.slice(0, 2000));
    }

    const binaryData = await upstreamRes.arrayBuffer();
    return new Response(binaryData, {
      status: 200,
      headers,
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return jsonError(
      isAbort
        ? 'Tempo limite esgotado ao conectar com a API Labelary. Use o Motor Local para renderização offline.'
        : 'Não foi possível conectar à API Labelary. Você pode continuar usando o Motor Local instantâneo.',
      isAbort ? 504 : 502
    );
  }
}

export function GET(): Response {
  return jsonError('Método não permitido. Use POST.', 405);
}
