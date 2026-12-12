/**
 * Visual Learning Studio — escritorio (Electron).
 * Arranca el servidor Express+tsx y abre la ventana.
 */
const { app, BrowserWindow, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');

const PORT = Number(process.env.PORT || 3911);
const ROOT = path.resolve(__dirname, '..');

let serverProc = null;
let mainWindow = null;

function waitForHealth(port, attempts = 90) {
  return new Promise((resolve, reject) => {
    let left = attempts;
    const tick = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        if (res.statusCode === 200) resolve();
        else retry();
      });
      req.on('error', retry);
      req.setTimeout(1500, () => {
        req.destroy();
        retry();
      });
    };
    const retry = () => {
      left -= 1;
      if (left <= 0) reject(new Error('El servidor local no respondió a tiempo.'));
      else setTimeout(tick, 500);
    };
    tick();
  });
}

function resolveAppRoot() {
  if (app.isPackaged) {
    // electron-builder: unpacked app directory (asarUnpack keeps server runnable)
    const candidates = [
      path.join(process.resourcesPath, 'app.asar.unpacked'),
      path.join(process.resourcesPath, 'app'),
      ROOT,
    ];
    for (const c of candidates) {
      if (fs.existsSync(path.join(c, 'server.ts'))) return c;
    }
  }
  return ROOT;
}

function startBackend() {
  const appRoot = resolveAppRoot();
  const env = {
    ...process.env,
    PORT: String(PORT),
    VLS_DESKTOP: '1',
    STORAGE_BACKEND: process.env.STORAGE_BACKEND || 'sqlite',
    NODE_ENV: app.isPackaged ? 'production' : process.env.NODE_ENV || 'development',
  };

  const tsxCli = path.join(appRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const serverEntry = path.join(appRoot, 'server.ts');

  if (app.isPackaged && fs.existsSync(tsxCli) && fs.existsSync(serverEntry)) {
    serverProc = spawn(process.execPath, [tsxCli, serverEntry], {
      cwd: appRoot,
      env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'inherit',
    });
  } else {
    serverProc = spawn('npx', ['tsx', 'server.ts'], {
      cwd: appRoot,
      env,
      stdio: 'inherit',
      shell: true,
    });
  }

  serverProc.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[desktop] servidor salió con código ${code}`);
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 700,
    title: 'Visual Learning Studio',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${PORT}/`);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
}

async function boot() {
  startBackend();
  await waitForHealth(PORT);
  createWindow();
}

app.whenReady().then(() => {
  boot().catch((err) => {
    console.error('[desktop]', err);
    if (serverProc && !serverProc.killed) serverProc.kill();
    app.quit();
  });
});

app.on('render-process-gone', (_e, _wc, details) => {
  console.error('[desktop] renderer gone:', details.reason);
});

app.on('window-all-closed', () => {
  if (serverProc && !serverProc.killed) {
    serverProc.kill();
  }
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (serverProc && !serverProc.killed) serverProc.kill();
});
