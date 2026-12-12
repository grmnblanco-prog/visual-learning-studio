# Visual Learning Studio en escritorio (100 % local)

## Qué incluye

- **App Electron** que abre la misma interfaz sin depender de un navegador externo.
- **SQLite** en `~/.visual-learning-studio/studio.sqlite` cuando corres en escritorio (o con `STORAGE_BACKEND=sqlite`).
- **IndexedDB** sigue disponible si abres la app en el navegador (`npm run dev`).
- Migración automática: si SQLite está vacío y había proyectos en IndexedDB, se copian al archivo SQLite la primera vez.
- Instalador Windows (NSIS + portable) vía `npm run desktop:dist`.

## Arranque rápido (desarrollo)

```bash
npm install
npm run desktop
```

La ventana usa el puerto **3911** por defecto. Los datos quedan en:

`C:\Users\<tu-usuario>\.visual-learning-studio\studio.sqlite`

## Empaquetar para Windows

```bash
npm install
npm run desktop:dist
```

Salida en `release/win-unpacked/Visual Learning Studio.exe` (carpeta lista para copiar o crear acceso directo).

Portable en un solo `.exe` (más lento de generar):

```bash
npm run desktop:dist:portable
```

La primera compilación descarga Electron y puede tardar varios minutos.

## Solo servidor + SQLite (sin Electron)

```bash
# Windows PowerShell
$env:STORAGE_BACKEND='sqlite'; npm run dev
```

Luego abre http://localhost:3000

## Modo de IA

En la barra superior: **Nube (Gemini)** o **Local (Ollama)**.

Variables útiles en `.env` (ver `.env.example`):

- `AI_PROVIDER`, `LOCAL_TEXT_URL`, `LOCAL_TEXT_MODEL`, `LOCAL_VISION_MODEL`
- `LOCAL_TTS_URL`, `LOCAL_IMAGE_URL`
- `STORAGE_BACKEND=sqlite`
- `VLS_DATA_DIR` (carpeta alternativa para el `.sqlite`)

### Local multimodal / YouTube

- **Imágenes**: usa un modelo con visión (`LOCAL_VISION_MODEL`, p. ej. `llava`).
- **PDF**: se extrae texto embebido; si es escaneado sin texto, convierte páginas a PNG o usa Nube.
- **YouTube**: en modo local se recuperan subtítulos públicos (timedtext); si el video no tiene captions, pega la transcripción.

## Límites de archivo

Hasta **50 MB** por archivo (cliente y API).

## Respaldo

Sigue funcionando **Exportar / Importar .vls.json** desde el panel. Con SQLite el archivo vive fuera del perfil del navegador, así que también puedes copiar `studio.sqlite` entre PCs.
