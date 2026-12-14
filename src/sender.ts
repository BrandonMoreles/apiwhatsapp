/** Interfaz del canal de envío: permite cambiar Baileys por la API oficial sin tocar el resto. */
export interface MessageSender {
  isReady(): boolean;
  /** phone en formato 52XXXXXXXXXX. Lanza NotOnWhatsAppError si el número no tiene WhatsApp. */
  sendText(phone: string, text: string): Promise<void>;
  /** QR pendiente de escanear (texto crudo), si el canal lo usa. */
  currentQr?(): string | undefined;
}

export class NotOnWhatsAppError extends Error {
  constructor(phone: string) {
    super(`El número ${phone} no tiene WhatsApp`);
  }
}

/** Ejecuta tareas una por una con una pausa aleatoria entre ellas. */
export class ThrottledQueue {
  private chain: Promise<unknown> = Promise.resolve();
  constructor(private minDelayMs: number, private maxDelayMs: number) {}

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.chain.then(task);
    this.chain = result.catch(() => undefined).then(() => {
      const ms = this.minDelayMs + Math.random() * Math.max(0, this.maxDelayMs - this.minDelayMs);
      return new Promise((r) => setTimeout(r, ms));
    });
    return result;
  }
}
