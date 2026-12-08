import { readFileSync, existsSync } from 'node:fs';

// Carga simple de .env sin dependencias (solo si existe).
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

function num(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${name} debe ser numérico`);
  return n;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}`);
  return v;
}

export function loadConfig() {
  return {
    port: num('PORT', 3000),
    apiKey: required('API_KEY'),
    otpSecret: required('OTP_SECRET'),
    appName: process.env.APP_NAME || 'MiApp',
    authDir: process.env.AUTH_DIR || './auth',
    otp: {
      ttlSeconds: num('OTP_TTL_SECONDS', 300),
      length: num('OTP_LENGTH', 6),
      maxAttempts: num('OTP_MAX_ATTEMPTS', 5),
      resendCooldownSeconds: num('OTP_RESEND_COOLDOWN_SECONDS', 60),
      maxPerHour: num('OTP_MAX_PER_HOUR', 5),
    },
    sendMinDelayMs: num('SEND_MIN_DELAY_MS', 1500),
    sendMaxDelayMs: num('SEND_MAX_DELAY_MS', 4000),
  };
}

export type Config = ReturnType<typeof loadConfig>;
