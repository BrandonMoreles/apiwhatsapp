import makeWASocket, { DisconnectReason, useMultiFileAuthState, type WASocket } from 'baileys';
import qrcode from 'qrcode-terminal';
import type { Logger } from 'pino';
import { NotOnWhatsAppError, ThrottledQueue, type MessageSender } from './sender.js';

/**
 * Conexión a WhatsApp con Baileys (librería NO oficial).
 * La primera vez imprime un QR en la terminal: escanéalo desde
 * WhatsApp > Dispositivos vinculados con el número que enviará los códigos.
 */
export class BaileysSender implements MessageSender {
  private sock?: WASocket;
  private ready = false;
  private queue: ThrottledQueue;
  private stopped = false;
  private qr?: string;

  constructor(
    private authDir: string,
    private logger: Logger,
    delays: { min: number; max: number },
  ) {
    this.queue = new ThrottledQueue(delays.min, delays.max);
  }

  isReady() {
    return this.ready;
  }

  currentQr() {
    return this.ready ? undefined : this.qr;
  }

  async start(): Promise<void> {
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    const sock = makeWASocket({
      auth: state,
      logger: this.logger.child({ module: 'baileys' }, { level: 'warn' }) as any,
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', (u) => {
      if (u.qr) {
        this.qr = u.qr;
        this.logger.info('Escanea este QR con WhatsApp > Dispositivos vinculados');
        qrcode.generate(u.qr, { small: true });
      }
      if (u.connection === 'open') {
        this.ready = true;
        this.qr = undefined;
        this.logger.info('WhatsApp conectado');
      }
      if (u.connection === 'close') {
        this.ready = false;
        const code = (u.lastDisconnect?.error as any)?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) {
          this.logger.error(
            `Sesión cerrada desde el teléfono. Borra la carpeta ${this.authDir} y reinicia para escanear un QR nuevo.`,
          );
          return;
        }
        if (this.stopped) return;
        this.logger.warn({ code }, 'Conexión cerrada, reintentando en 3 s');
        setTimeout(() => this.start().catch((e) => this.logger.error(e, 'Error al reconectar')), 3000);
      }
    });
  }

  async stop() {
    this.stopped = true;
    this.sock?.end(undefined);
  }

  sendText(phone: string, text: string): Promise<void> {
    return this.queue.run(async () => {
      if (!this.sock || !this.ready) throw new Error('WhatsApp no está conectado');
      // onWhatsApp resuelve el JID real (en México algunos números usan el prefijo 521).
      const [found] = (await this.sock.onWhatsApp(phone)) ?? [];
      if (!found?.exists) throw new NotOnWhatsAppError(phone);
      await this.sock.sendMessage(found.jid, { text });
    });
  }
}
