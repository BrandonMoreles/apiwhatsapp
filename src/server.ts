import Fastify, { type FastifyInstance } from 'fastify';
import QRCode from 'qrcode';
import { timingSafeEqual } from 'node:crypto';
import type { OtpService } from './otp.js';
import { normalizeMxPhone } from './phone.js';
import { NotOnWhatsAppError, type MessageSender } from './sender.js';

export interface ServerDeps {
  apiKey: string;
  appName: string;
  otp: OtpService;
  sender: MessageSender;
  logger?: boolean | object;
}

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function buildMessage(appName: string, code: string, minutes: number) {
  return `Tu código de verificación de ${appName} es: *${code}*\n\nVence en ${minutes} minutos. No lo compartas con nadie.`;
}

export function buildServer(deps: ServerDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false });

  app.get('/health', async () => ({ ok: true, whatsapp: deps.sender.isReady() ? 'connected' : 'disconnected' }));

  app.addHook('onRequest', async (req, reply) => {
    if (req.url === '/health') return;
    // /qr se abre desde el navegador, así que acepta la clave también como ?key=
    const queryKey = req.routeOptions.url === '/qr' ? (req.query as { key?: unknown }).key : undefined;
    const key = req.headers['x-api-key'] ?? queryKey;
    if (typeof key !== 'string' || !safeEqual(key, deps.apiKey)) {
      return reply.code(401).send({ ok: false, error: 'unauthorized' });
    }
  });

  // Página para vincular WhatsApp desde el navegador (útil cuando corre como servicio sin terminal).
  app.get('/qr', async (_req, reply) => {
    reply.header('cache-control', 'no-store').type('text/html; charset=utf-8');
    const page = (body: string, refresh: boolean) =>
      `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      (refresh ? '<meta http-equiv="refresh" content="10">' : '') +
      `<title>Vincular WhatsApp</title><style>body{font-family:system-ui,sans-serif;max-width:420px;margin:40px auto;padding:0 16px;text-align:center}svg{width:100%;max-width:320px}</style></head><body>${body}</body></html>`;
    if (deps.sender.isReady()) return page('<h1>✅ WhatsApp conectado</h1><p>Ya puedes enviar códigos.</p>', false);
    const qr = deps.sender.currentQr?.();
    if (!qr) return page('<h1>Esperando QR…</h1><p>WhatsApp todavía no entrega un código. Esta página se recarga sola.</p>', true);
    const svg = await QRCode.toString(qr, { type: 'svg', margin: 2 });
    return page(
      `<h1>Vincular WhatsApp</h1>${svg}<p>En el teléfono del número que enviará los códigos: WhatsApp &gt; <b>Dispositivos vinculados</b> &gt; <b>Vincular dispositivo</b>, y escanea. El QR cambia cada ~20 s; la página se recarga sola.</p>`,
      true,
    );
  });

  const phoneSchema = { type: 'string', minLength: 8, maxLength: 20 } as const;

  app.post<{ Body: { phone: string } }>(
    '/otp/send',
    { schema: { body: { type: 'object', required: ['phone'], properties: { phone: phoneSchema } } } },
    async (req, reply) => {
      const phone = normalizeMxPhone(req.body.phone);
      if (!phone) return reply.code(400).send({ ok: false, error: 'invalid_phone' });
      if (!deps.sender.isReady()) return reply.code(503).send({ ok: false, error: 'whatsapp_not_connected' });

      const issued = deps.otp.issue(phone);
      if (!issued.ok) {
        reply.header('retry-after', String(issued.retryAfterSeconds));
        return reply.code(429).send({ ok: false, error: issued.reason, retryAfterSeconds: issued.retryAfterSeconds });
      }

      try {
        const text = buildMessage(deps.appName, issued.code, Math.round(issued.expiresInSeconds / 60));
        await deps.sender.sendText(phone, text);
      } catch (err) {
        deps.otp.revoke(phone);
        if (err instanceof NotOnWhatsAppError) {
          return reply.code(422).send({ ok: false, error: 'not_on_whatsapp' });
        }
        req.log.error(err, 'Fallo al enviar por WhatsApp');
        return reply.code(502).send({ ok: false, error: 'send_failed' });
      }
      return { ok: true, phone, expiresInSeconds: issued.expiresInSeconds };
    },
  );

  app.post<{ Body: { phone: string; code: string } }>(
    '/otp/verify',
    {
      schema: {
        body: {
          type: 'object',
          required: ['phone', 'code'],
          properties: { phone: phoneSchema, code: { type: 'string', minLength: 4, maxLength: 10 } },
        },
      },
    },
    async (req, reply) => {
      const phone = normalizeMxPhone(req.body.phone);
      if (!phone) return reply.code(400).send({ ok: false, error: 'invalid_phone' });
      const result = deps.otp.verify(phone, req.body.code);
      if (result.ok) return { ok: true, verified: true };
      return reply.code(400).send({ ok: false, verified: false, error: result.reason, attemptsLeft: result.attemptsLeft });
    },
  );

  return app;
}
