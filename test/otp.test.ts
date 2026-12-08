import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OtpService } from '../src/otp.js';

const opts = { ttlSeconds: 300, length: 6, maxAttempts: 3, resendCooldownSeconds: 60, maxPerHour: 3 };
const P = '525512345678';

function make() {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (s: number) => (t += s * 1000) };
  return { svc: new OtpService('secret', opts, clock.now), clock };
}

test('emite y verifica un código una sola vez', () => {
  const { svc } = make();
  const r = svc.issue(P);
  assert.ok(r.ok);
  assert.match(r.code, /^\d{6}$/);
  assert.deepEqual(svc.verify(P, r.code), { ok: true });
  assert.equal(svc.verify(P, r.code).ok, false);
});

test('código incorrecto descuenta intentos y bloquea', () => {
  const { svc } = make();
  const r = svc.issue(P);
  assert.ok(r.ok);
  const wrong = r.code === '000000' ? '111111' : '000000';
  assert.deepEqual(svc.verify(P, wrong), { ok: false, reason: 'invalid', attemptsLeft: 2 });
  assert.deepEqual(svc.verify(P, wrong), { ok: false, reason: 'invalid', attemptsLeft: 1 });
  assert.deepEqual(svc.verify(P, wrong), { ok: false, reason: 'too_many_attempts' });
  assert.deepEqual(svc.verify(P, r.code), { ok: false, reason: 'not_found' });
});

test('el código expira', () => {
  const { svc, clock } = make();
  const r = svc.issue(P);
  assert.ok(r.ok);
  clock.advance(301);
  assert.deepEqual(svc.verify(P, r.code), { ok: false, reason: 'expired' });
});

test('respeta cooldown y límite por hora', () => {
  const { svc, clock } = make();
  assert.ok(svc.issue(P).ok);
  const cd = svc.issue(P);
  assert.equal(cd.ok, false);
  assert.equal(!cd.ok && cd.reason, 'cooldown');
  clock.advance(61);
  assert.ok(svc.issue(P).ok);
  clock.advance(61);
  assert.ok(svc.issue(P).ok);
  clock.advance(61);
  const rl = svc.issue(P);
  assert.equal(!rl.ok && rl.reason, 'rate_limited');
  clock.advance(3600);
  assert.ok(svc.issue(P).ok);
});

test('revoke anula el código y no cuenta para el límite', () => {
  const { svc } = make();
  const r = svc.issue(P);
  assert.ok(r.ok);
  svc.revoke(P);
  assert.deepEqual(svc.verify(P, r.code), { ok: false, reason: 'not_found' });
  assert.ok(svc.issue(P).ok);
});
