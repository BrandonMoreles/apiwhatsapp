import pino from 'pino';
import { loadConfig } from './config.js';
import { OtpService } from './otp.js';
import { buildServer } from './server.js';
import { BaileysSender } from './whatsapp.js';

const config = loadConfig();
const logger = pino({ level: process.env.LOG_LEVEL || 'info' });

const sender = new BaileysSender(config.authDir, logger, { min: config.sendMinDelayMs, max: config.sendMaxDelayMs });
const otp = new OtpService(config.otpSecret, config.otp);
const app = buildServer({ apiKey: config.apiKey, appName: config.appName, otp, sender, logger: { level: 'info' } });

await sender.start();
await app.listen({ port: config.port, host: '0.0.0.0' });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await app.close();
    await sender.stop();
    process.exit(0);
  });
}
