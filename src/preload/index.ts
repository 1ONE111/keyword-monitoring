import { contextBridge, ipcRenderer } from 'electron'
import type { AppSnapshot, CafeApi } from '@shared/types'

const call =
  (name: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(name, ...args)

const api: CafeApi = {
  getSnapshot: call('getSnapshot') as CafeApi['getSnapshot'],
  onSnapshot(cb) {
    const listener = (_e: unknown, s: AppSnapshot) => cb(s)
    ipcRenderer.on('snapshot', listener)
    return () => ipcRenderer.removeListener('snapshot', listener)
  },
  saveSettings: call('saveSettings') as CafeApi['saveSettings'],
  resolveTarget: call('resolveTarget') as CafeApi['resolveTarget'],
  getMenus: call('getMenus') as CafeApi['getMenus'],
  checkNow: call('checkNow') as CafeApi['checkNow'],
  openLink: call('openLink') as CafeApi['openLink'],
  markRead: call('markRead') as CafeApi['markRead'],
  clearHits: call('clearHits') as CafeApi['clearHits'],
  removeHits: call('removeHits') as CafeApi['removeHits'],
  resetAll: call('resetAll') as CafeApi['resetAll'],
  copyText: call('copyText') as CafeApi['copyText'],
  openSettings: call('openSettings') as CafeApi['openSettings'],
  hideWidget: call('hideWidget') as CafeApi['hideWidget'],
  login: call('login') as CafeApi['login'],
  logout: call('logout') as CafeApi['logout'],
  openInApp: call('openInApp') as CafeApi['openInApp'],
  closeWindow: call('closeWindow') as CafeApi['closeWindow'],
}

contextBridge.exposeInMainWorld('cafe', api)
