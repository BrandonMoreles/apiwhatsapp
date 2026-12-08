import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export interface OtpOptions {
  ttlSeconds: number;
  length: number;
  maxAttempts: number;
  resendCooldownSeconds: number;
  maxPerHour: number;
}

interface Entry {
  hash: Buffer;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

export type IssueResult =
  | { ok: true; code: string; expiresInSeconds: number }
  | { ok: false; reason: 'cooldown' | 'rate_limited'; retryAfterSeconds: number };

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'expired' | 'invalid' | 'too_many_attempts'; attemptsLeft?: number };

/**
 * Genera y valida códigos de un solo uso. Los códigos se guardan como HMAC,
 * nunca en texto plano. Almacenamiento en memoria: si reinicias el proceso,
 * los códigos pendientes dejan de ser válidos (vigencia corta, es aceptable).
 */
export class OtpService {
  private entries = new Map<string, Entry>();
  private history = new Map<string, number[]>();

  constructor(
    private secret: string,
    private opts: OtpOptions,
    private now: () => number = Date.now,
  ) {}

  private hash(phone: string, code: string): Buffer {
    return createHmac('sha256', this.secret).update(`${phone}:${code}`).digest();
  }

  issue(phone: string): IssueResult {
    const now = this.now();
    this.prune(now);

    const prev = this.entries.get(phone);
    const cooldownMs = this.opts.resendCooldownSeconds * 1000;
    if (prev && now - prev.sentAt < cooldownMs) {
      return { ok: false, reason: 'cooldown', retryAfterSeconds: Math.ceil((prev.sentAt + cooldownMs - now) / 1000) };
    }

    const hourAgo = now - 3600_000;
    const sends = (this.history.get(phone) ?? []).filter((t) => t > hourAgo);
    if (sends.length >= this.opts.maxPerHour) {
      return { ok: false, reason: 'rate_limited', retryAfterSeconds: Math.ceil((sends[0] + 3600_000 - now) / 1000) };
    }

    const code = randomInt(0, 10 ** this.opts.length).toString().padStart(this.opts.length, '0');
    this.entries.set(phone, {
      hash: this.hash(phone, code),
      expiresAt: now + this.opts.ttlSeconds * 1000,
      attempts: 0,
      sentAt: now,
    });
    sends.push(now);
    this.history.set(phone, sends);
    return { ok: true, code, expiresInSeconds: this.opts.ttlSeconds };
  }

  /** Revierte el último código emitido (p. ej. si el envío por WhatsApp falló). */
  revoke(phone: string): void {
    this.entries.delete(phone);
    const sends = this.history.get(phone);
    if (sends?.length) sends.pop();
  }

  verify(phone: string, code: string): VerifyResult {
    const now = this.now();
    const entry = this.entries.get(phone);
    if (!entry) return { ok: false, reason: 'not_found' };
    if (now > entry.expiresAt) {
      this.entries.delete(phone);
      return { ok: false, reason: 'expired' };
    }
    if (entry.attempts >= this.opts.maxAttempts) {
      this.entries.delete(phone);
      return { ok: false, reason: 'too_many_attempts' };
    }
    entry.attempts++;
    const candidate = this.hash(phone, String(code ?? '').trim());
    if (timingSafeEqual(candidate, entry.hash)) {
      this.entries.delete(phone);
      return { ok: true };
    }
    const attemptsLeft = this.opts.maxAttempts - entry.attempts;
    if (attemptsLeft <= 0) {
      this.entries.delete(phone);
      return { ok: false, reason: 'too_many_attempts' };
    }
    return { ok: false, reason: 'invalid', attemptsLeft };
  }

  private prune(now: number) {
    for (const [k, e] of this.entries) if (now > e.expiresAt) this.entries.delete(k);
    const hourAgo = now - 3600_000;
    for (const [k, ts] of this.history) {
      const kept = ts.filter((t) => t > hourAgo);
      if (kept.length) this.history.set(k, kept);
      else this.history.delete(k);
    }
  }
}
