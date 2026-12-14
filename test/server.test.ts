import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OtpService } from '../src/otp.js';
import { buildServer } from '../src/server.js';
import { NotOnWhatsAppError, type MessageSender } from '../src/sender.js';

const opts = { ttlSeconds: 300, length: 6, maxAttempts: 5, resendCooldownSeconds: 60, maxPerHour: 5 };

function setup(senderOverride?: Partial<MessageSender>) {
  const sent: { phone: string; text: string }[] = [];
  const sender: MessageSender = {
    isReady: () => true,
    sendText: async (phone, text) => void sent.push({ phone, text }),
    ...senderOverride,
  };
  const app = buildServer({ apiKey: 'k', appName: 'Test', otp: new OtpService('s', opts), sender });
  return { app, sent };
}

const h = { 'x-api-key': 'k' };

test('rechaza sin API key', async () => {
  const { app } = setup();
  const r = await app.inject({ method: 'POST', url: '/otp/send', payload: { phone: '5512345678' } });
  assert.equal(r.statusCode, 401);
});

test('flujo completo enviar y verificar', async () => {
  const { app, sent } = setup();
  const s = await app.inject({ method: 'POST', url: '/otp/send', headers: h, payload: { phone: '55 1234 5678' } });
  assert.equal(s.statusCode, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].phone, '525512345678');
  const code = sent[0].text.match(/\*(\d{6})\*/)![1];
  const bad = await app.inject({ method: 'POST', url: '/otp/verify', headers: h, payload: { phone: '5512345678', code: code === '000000' ? '111111' : '000000' } });
  assert.equal(bad.statusCode, 400);
  const ok = await app.inject({ method: 'POST', url: '/otp/verify', headers: h, payload: { phone: '+52 1 55 1234 5678', code } });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().verified, true);
});

test('número sin WhatsApp devuelve 422 y no bloquea reenvío', async () => {
  let fail = true;
  const { app } = setup({ sendText: async (p) => { if (fail) throw new NotOnWhatsAppError(p); } });
  const r = await app.inject({ method: 'POST', url: '/otp/send', headers: h, payload: { phone: '5512345678' } });
  assert.equal(r.statusCode, 422);
  fail = false;
  const r2 = await app.inject({ method: 'POST', url: '/otp/send', headers: h, payload: { phone: '5512345678' } });
  assert.equal(r2.statusCode, 200);
});

test('503 si WhatsApp no está conectado', async () => {
  const { app } = setup({ isReady: () => false });
  const r = await app.inject({ method: 'POST', url: '/otp/send', headers: h, payload: { phone: '5512345678' } });
  assert.equal(r.statusCode, 503);
});

test('400 con número inválido', async () => {
  const { app } = setup();
  const r = await app.inject({ method: 'POST', url: '/otp/send', headers: h, payload: { phone: '+1 555 123 4567' } });
  assert.equal(r.statusCode, 400);
});

test('/qr pide la clave y la acepta por ?key=', async () => {
  const { app } = setup({ isReady: () => false, currentQr: () => 'qr-de-prueba' });
  const noKey = await app.inject({ method: 'GET', url: '/qr' });
  assert.equal(noKey.statusCode, 401);
  const r = await app.inject({ method: 'GET', url: '/qr?key=k' });
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /<svg/);
});

test('/qr indica conectado cuando ya está vinculado', async () => {
  const { app } = setup();
  const r = await app.inject({ method: 'GET', url: '/qr', headers: h });
  assert.match(r.body, /conectado/);
});

test('?key= no sirve fuera de /qr', async () => {
  const { app } = setup();
  const r = await app.inject({ method: 'POST', url: '/otp/send?key=k', payload: { phone: '5512345678' } });
  assert.equal(r.statusCode, 401);
});
