import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, Tray, Menu, globalShortcut, nativeImage, shell } from 'electron';
import { createToolboxServer } from '../server/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

let mainWindow = null;
let tray = null;
let toolboxServer = null;
let serverUrl = 'http://127.0.0.1:3000';
let isQuitting = false;

function createTrayIcon() {
  // 16x16 neon cyan/pink SVG data URL for zero-asset-dependency tray icon
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="8" fill="#0f1524"/>
    <circle cx="16" cy="16" r="10" fill="none" stroke="#4cc9f0" stroke-width="3"/>
    <circle cx="16" cy="16" r="4" fill="#ff3b6b"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#090d16',
    title: "Killaura's TikTok Studio Toolbox",
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadURL(`${serverUrl}/dashboard`);

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip("Killaura's TikTok Studio Toolbox");
  const menu = Menu.buildFromTemplate([
    {
      label: 'Show Dashboard',
      click: () => {
        if (!mainWindow) createWindow();
        mainWindow.show();
        mainWindow.focus();
      }
    },
    {
      label: 'Open Overlay URLs',
      click: () => shell.openExternal(`${serverUrl}/editor/overlays.html`)
    },
    { type: 'separator' },
    {
      label: 'EMERGENCY KILL SWITCH (F12)',
      click: () => toolboxServer?.ctx?.gameActionsModule?.triggerKillSwitch('tray-menu')
    },
    { type: 'separator' },
    {
      label: 'Quit Toolbox',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  toolboxServer = await createToolboxServer({ rootDir: ROOT_DIR });
  const { host, port } = await toolboxServer.start();
  serverUrl = `http://${host}:${port}`;

  createWindow();
  createTray();

  const shortcut = toolboxServer.ctx.configService.get().gameChaos?.killSwitchShortcut || 'F12';
  globalShortcut.register(shortcut, () => {
    toolboxServer?.ctx?.gameActionsModule?.triggerKillSwitch(`global-shortcut-${shortcut}`);
  });
});

app.on('will-quit', async () => {
  globalShortcut.unregisterAll();
  if (toolboxServer) {
    await toolboxServer.stop();
    toolboxServer = null;
  }
});
