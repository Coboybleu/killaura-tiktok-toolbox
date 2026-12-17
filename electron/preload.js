import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('killauraDesktop', {
  isElectron: true,
  platform: process.platform
});
