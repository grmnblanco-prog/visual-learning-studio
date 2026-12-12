# AGENTS.md — Visual Learning Studio

Guía para agentes de IA (Cursor, Claude Code, Codex, etc.) que configuran, ejecutan o extienden esta aplicación.

## Qué es

**Visual Learning Studio** genera material educativo a partir de fuentes (PDF, imágenes, URLs, YouTube, texto):

- Motor de conocimiento y segmentación
- Carruseles, presentaciones e infografías (estilos: pizarra, cuaderno, tablero, etc.)
- Guiones / storyboards y **video animado de pizarra** (MP4 + voz TTS)
- Modo **Nube (Gemini)** o **Local (Ollama / OpenAI-compatible)** por PC
- Persistencia **IndexedDB** (navegador) o **SQLite** (escritorio / `STORAGE_BACKEND=sqlite`)

Stack: Express + Vite + React + TypeScript; Electron opcional; FFmpeg vía `ffmpeg-static`.

## Arranque rápido (agente)

```bash
# 1. Dependencias (usar --legacy-peer-deps si npm falla por peers de vite/esbuild)
npm install --legacy-peer-deps

# 2. Variables de entorno
cp .env.example .env
# Editar .env: al menos GEMINI_API_KEY para modo nube

# 3. Servidor de desarrollo (navegador)
npm run dev
# → http://localhost:3000
```

**No commitear** `.env` (está en `.gitignore`). Solo versionar `.env.example`.

### Escritorio local (SQLite)

```bash
npm run desktop
# → Electron en http://127.0.0.1:3911 , datos en ~/.visual-learning-studio/studio.sqlite
```

Solo servidor + SQLite (sin Electron):

```powershell
$env:STORAGE_BACKEND='sqlite'; npm run dev
```

Empaquetado Windows: `npm run desktop:dist` → `release/win-unpacked/Visual Learning Studio.exe`  
(Ver `DESKTOP.md`.)

## Configuración de IA

| Variable | Uso |
|----------|-----|
| `GEMINI_API_KEY` | Obligatoria en modo **cloud** |
| `AI_PROVIDER` | `cloud` (default) o `local` |
| `LOCAL_TEXT_URL` | Base Ollama/LM Studio (default `http://127.0.0.1:11434`) |
| `LOCAL_TEXT_MODEL` | Modelo de chat (ej. `llama3.2`) |
| `LOCAL_VISION_MODEL` | Modelo con visión (ej. `llava`); si vacío, usa `LOCAL_TEXT_MODEL` |
| `LOCAL_TTS_URL` | TTS OpenAI-compatible (opcional; ej. Kokoro) |
| `LOCAL_IMAGE_URL` / `IDEOGRAM_OSS_*` | Generación de imágenes local (opcional) |
| `STORAGE_BACKEND` | `sqlite` o vacío (IndexedDB en cliente) |
| `VLS_DATA_DIR` | Carpeta del `.sqlite` |
| `PORT` | `3000` en `dev`; `3911` en Electron |

El usuario también cambia el modo en la **barra superior** (header `X-VLS-AI-Mode`).

### Límites y modos locales

- Archivos hasta **50 MB** (cliente + `express.json`).
- **Imágenes** en local: requieren modelo con visión.
- **PDF** en local: texto embebido; escaneados → PNG o modo nube.
- **YouTube** en local: subtítulos públicos; si no hay captions, pedir transcripción pegada o modo nube.

## Mapa del código (dónde tocar)

| Área | Rutas |
|------|--------|
| Servidor API / Vite | `server.ts` |
| Modo cloud/local | `server/aiMode.ts`, `src/services/ai/aiModePreference.ts`, `src/components/TopBar.tsx` |
| SQLite | `server/sqliteStore.ts`, `server/storageRoutes.ts` |
| Cliente storage | `src/services/storage/*` (`activeStorage.ts` facade) |
| Video pizarra | `server/whiteboardVideo.ts`, `src/.../WhiteboardVideoStudio.tsx` |
| Ingesta archivos/URL | `src/services/ingestion/`, `server/youtubeTranscript.ts`, `server/localPdfText.ts` |
| Electron | `desktop/main.cjs`, scripts `desktop*` en `package.json` |

Typecheck: `npm run lint` (`tsc --noEmit`).

## Flujos típicos que un agente puede automatizar

1. **Configurar entorno**: copiar `.env.example` → `.env`, pedir/inyectar `GEMINI_API_KEY`, `npm install --legacy-peer-deps`, `npm run dev`, verificar `GET /api/health` y `GET /api/ai/status`.
2. **Proyecto desde URL o PDF**: UI → nuevo proyecto / Fuentes; o llamar APIs `/api/ai/ingest-url`, `/api/ai/analyze-media` con el header de modo AI.
3. **Storyboard → MP4**: pestaña Guiones/Storyboards → Video animado; jobs en rutas whiteboard (FFmpeg requerido; viene con `ffmpeg-static`).
4. **Cambiar a local**: UI o `AI_PROVIDER=local` + Ollama en marcha; opcional `LOCAL_VISION_MODEL` / `LOCAL_TTS_URL`.
5. **Persistencia durable**: `STORAGE_BACKEND=sqlite` o `npm run desktop`; export/import `.vls.json` desde la UI.

## Convenciones para cambios

- Preferir cambios mínimos y alineados al estilo existente (TypeScript, Express handlers, React funcional).
- En Windows, **no** crear archivos que solo difieran en mayúsculas (`storageRepository.ts` vs `StorageRepository.ts`); usar nombres distintos (`activeStorage.ts`).
- No borrar `.env.example` ni documentar secretos reales.
- Tras cambios de storage/AI/server: `npx tsc --noEmit`.
- Commits solo si el usuario lo pide; no hacer `git push --force` a `main`/`master`.

## Comprobaciones de humo

```bash
curl -s http://127.0.0.1:3000/api/health
curl -s http://127.0.0.1:3000/api/storage/status
# Con SQLite esperado: "backend":"sqlite"
```

## Documentación relacionada

- `DESKTOP.md` — Electron, SQLite, empaquetado Windows
- `.env.example` — todas las variables comentadas
- `Ejemplo Storyboard/` — material de referencia de storyboard (si está en el repo)
