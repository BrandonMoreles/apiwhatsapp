# apiwhatsapp

API sencilla para **enviar códigos de verificación por WhatsApp** a números de México y validarlos.
Hecha en **Node.js + TypeScript** (Fastify) y usa **Baileys**, una librería **no oficial** que se conecta como un "dispositivo vinculado" de WhatsApp.

> ⚠️ **Riesgo de bloqueo.** Baileys no está autorizado por WhatsApp. Usa un **número secundario** (nunca tu número personal o del negocio principal). Enviar mensajes a números que nunca te han escrito es justo lo que WhatsApp detecta como spam, así que el número puede ser bloqueado sin aviso. El código aísla el envío en `src/sender.ts` para poder cambiar a la API oficial de Meta (plantillas de autenticación) sin reescribir lo demás.

## Requisitos

- Node.js 20 o superior
- Un teléfono con WhatsApp y un número dedicado para enviar los códigos

## Instalación

```bash
npm install
cp .env.example .env   # edita API_KEY y OTP_SECRET con valores largos y aleatorios
npm run build
npm start
```

La primera vez aparecerá un **código QR en la terminal**. En el teléfono abre WhatsApp > **Dispositivos vinculados** > **Vincular dispositivo** y escanéalo. La sesión se guarda en la carpeta `auth/` (no la subas a git ni la compartas). Si cierras la sesión desde el teléfono, borra `auth/` y reinicia para escanear de nuevo.

Para desarrollo: `npm run dev`. Pruebas: `npm test`.

## Uso de la API

Todas las rutas (menos `/health`) requieren el header `x-api-key` con el valor de `API_KEY`.

### Enviar código

```bash
curl -X POST http://localhost:3000/otp/send \
  -H "x-api-key: TU_API_KEY" -H "content-type: application/json" \
  -d '{"phone":"55 1234 5678"}'
```

Respuesta `200`: `{"ok":true,"phone":"525512345678","expiresInSeconds":300}`

El número acepta 10 dígitos, `+52`, `+521`, `044`, con o sin espacios.

### Verificar código

```bash
curl -X POST http://localhost:3000/otp/verify \
  -H "x-api-key: TU_API_KEY" -H "content-type: application/json" \
  -d '{"phone":"5512345678","code":"123456"}'
```

Respuesta `200`: `{"ok":true,"verified":true}`

### Errores

| HTTP | `error` | Significado |
|------|---------|-------------|
| 400 | `invalid_phone` | El número no es mexicano válido |
| 400 | `invalid` / `expired` / `not_found` / `too_many_attempts` | Código incorrecto, vencido, inexistente o demasiados intentos |
| 401 | `unauthorized` | Falta o es incorrecta la `x-api-key` |
| 422 | `not_on_whatsapp` | Ese número no tiene WhatsApp |
| 429 | `cooldown` / `rate_limited` | Espera `retryAfterSeconds` antes de pedir otro código |
| 502 | `send_failed` | WhatsApp rechazó o falló el envío |
| 503 | `whatsapp_not_connected` | Falta escanear el QR o se perdió la conexión |

`GET /health` devuelve `{"ok":true,"whatsapp":"connected"}` cuando está listo.

## Seguridad y límites (configurables en `.env`)

- Código de 6 dígitos, vence en 5 minutos, máximo 5 intentos.
- 60 s mínimo entre reenvíos y máximo 5 códigos por número por hora.
- Los códigos se guardan como HMAC en memoria, nunca en texto plano. Si reinicias el proceso, los códigos pendientes dejan de valer.
- Pausa aleatoria de 1.5 a 4 s entre mensajes para parecer menos automatizado.
- Llama a esta API **desde tu backend**, nunca desde el navegador o la app móvil (expondrías la API key).

## Vincular WhatsApp desde el navegador

Si la API corre como servicio (sin terminal a la vista), abre `http://TU_SERVIDOR:3000/qr?key=TU_API_KEY` en el navegador y escanea el QR desde el teléfono (WhatsApp > Dispositivos vinculados > Vincular dispositivo). La página se recarga sola y muestra "WhatsApp conectado" cuando termina. También puedes mandar la clave en el header `x-api-key`.

## Despliegue

Necesita un proceso que corra siempre y una carpeta persistente para la sesión de WhatsApp. Corre **una sola instancia**: WhatsApp solo permite una conexión por sesión vinculada.

### Con Node (así se despliega con JarDock)

- Instalar y compilar: `npm ci && npm run build`
- Arrancar: `npm start` (corre `node dist/index.js`)
- Puerto: `3000` (variable `PORT`)
- `.env` en la carpeta de la app, a partir de `.env.example`, con `API_KEY` y `OTP_SECRET` largos y aleatorios. Para generarlos: `openssl rand -hex 32`
- Pon `AUTH_DIR` en una ruta **fuera** de la carpeta que se redespliega (p. ej. `AUTH_DIR=/home/joel/apiwhatsapp-data/auth`) para no tener que escanear el QR después de cada despliegue.

### Con Docker (opcional)

```bash
cp .env.example .env
docker compose up -d --build
```

La sesión se guarda en `./data/auth`.
