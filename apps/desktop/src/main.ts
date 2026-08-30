/**
 * Electron desktop shell for the dsh Web GUI.
 *
 * The shell is a supervisor around the repository's supported `dsh web`
 * profile: it spawns the dsh CLI (the only Node application launcher this
 * repository allows), waits for the authenticated loopback URL line that the
 * profile prints once its Loader tree settles, and hosts that URL in a native
 * window. It composes no harness application of its own.
 * @module @deepseek-ai/dsh-desktop/main
 */

import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  shell,
  type MenuItemConstructorOptions,
} from 'electron'

const APP_NAME = 'DeepSeek Harness'
const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const DSH_READY_LINE = /dsh web: (https?:\/\/\S+)/u
const SERVER_START_TIMEOUT_MS = 90_000
const WINDOW_WIDTH = 1280
const WINDOW_HEIGHT = 840
/** The bundled single-file dsh executable that packaged installs ship beside the app. */
const PACKAGED_DSH_EXE = 'deepseek-harness-sdk-runtime-win-x64.exe'

let dshProcess: ChildProcessByStdio<null, Readable, Readable> | undefined
let mainWindow: BrowserWindow | undefined
let currentUrl = ''
let quitting = false

/** The Node executable pnpm recorded for this invocation, else the PATH lookup. */
function resolveNode(): string {
  const recorded = process.env.npm_node_execpath
  return recorded !== undefined && recorded !== '' && existsSync(recorded) ? recorded : 'node'
}

/**
 * The dsh runtime for this launch: the bundled single-file executable in
 * packaged installs, otherwise the checkout CLI entry (built bin, then the
 * source entry under the source-launch contract `node --import tsx/esm`).
 * @returns the executable and its prefix arguments, or undefined when no runtime exists.
 */
function resolveDshLaunch(): { command: string; prefixArgs: readonly string[] } | undefined {
  if (app.isPackaged) {
    const bundled = join(process.resourcesPath, 'dsh', PACKAGED_DSH_EXE)
    if (existsSync(bundled)) return { command: bundled, prefixArgs: [] }
  }
  const built = join(REPO_ROOT, 'apps/cli/lib/bin.js')
  if (existsSync(built)) return { command: resolveNode(), prefixArgs: [built] }
  const source = join(REPO_ROOT, 'apps/cli/src/bin.ts')
  if (existsSync(source)) return { command: resolveNode(), prefixArgs: ['--import', 'tsx/esm', source] }
  return undefined
}

/**
 * Spawn `dsh web` and resolve the authenticated loopback URL from its
 * readiness line. The promise rejects if the server exits before readiness or
 * misses the deadline; a later unexpected exit surfaces through a dialog.
 * @returns the authenticated web URL.
 */
function startDshWeb(): Promise<URL> {
  return new Promise((resolvePromise, rejectPromise) => {
    const launch = resolveDshLaunch()
    if (launch === undefined) {
      rejectPromise(new Error(
        `no dsh runtime found: ${app.isPackaged ? 'bundled runtime missing' : `CLI entry not found under ${REPO_ROOT}; run pnpm run build first`}`,
      ))
      return
    }
    const cwd = app.isPackaged ? app.getPath('userData') : REPO_ROOT
    const child = spawn(
      launch.command,
      [...launch.prefixArgs, 'web', '--no-open', '--port', '0'],
      { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    )
    dshProcess = child
    let settled = false
    let stderr = ''
    const timeout = setTimeout(() => {
      if (settled) return
      settled = true
      rejectPromise(new Error(`dsh web did not print its URL within ${SERVER_START_TIMEOUT_MS / 1000}s\n${stderr}`))
    }, SERVER_START_TIMEOUT_MS)
    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return
      const url = DSH_READY_LINE.exec(chunk.toString())?.[1]
      if (url === undefined) return
      settled = true
      clearTimeout(timeout)
      try {
        resolvePromise(new URL(url))
      } catch {
        rejectPromise(new Error(`dsh web printed an unparsable URL: ${url}`))
      }
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('error', (error: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      rejectPromise(error)
    })
    child.on('exit', (code, signal) => {
      if (!settled) {
        settled = true
        clearTimeout(timeout)
        rejectPromise(new Error(`dsh web exited before readiness (code ${String(code)}, signal ${String(signal)})\n${stderr}`))
        return
      }
      if (quitting) return
      dialog.showErrorBox(APP_NAME, `dsh web exited unexpectedly (code ${String(code)}, signal ${String(signal)}).`)
      app.quit()
    })
  })
}

/** Stop the supervised dsh web process; Windows terminates, POSIX SIGTERM then SIGKILL. */
async function stopDshWeb(): Promise<void> {
  const child = dshProcess
  dshProcess = undefined
  if (child === undefined || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    child.kill()
    return
  }
  child.kill('SIGTERM')
  await new Promise<void>((resolveStopped) => {
    const force = setTimeout(() => child.kill('SIGKILL'), 5_000)
    child.once('exit', () => {
      clearTimeout(force)
      resolveStopped()
    })
    if (child.exitCode !== null || child.signalCode !== null) resolveStopped()
  })
}

/** Create the native window hosting the authenticated web GUI. */
function createWindow(url: URL): void {
  currentUrl = url.toString()
  const origin = url.origin
  mainWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    minWidth: 940,
    minHeight: 620,
    show: false,
    title: APP_NAME,
    backgroundColor: '#0b0b10',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    void shell.openExternal(target)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(origin)) event.preventDefault()
  })
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })
  mainWindow.on('closed', () => {
    mainWindow = undefined
  })
  void mainWindow.loadURL(currentUrl)
}

/** Minimal native menu: browser handoff, reload/devtools, zoom, quit. */
function installMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open in Browser',
          click: () => {
            if (currentUrl !== '') void shell.openExternal(currentUrl)
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload', label: 'Reload' },
        { role: 'toggleDevTools', label: 'Toggle Developer Tools' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Actual Size' },
        { role: 'zoomIn', label: 'Zoom In' },
        { role: 'zoomOut', label: 'Zoom Out' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize', label: 'Minimize' },
        { role: 'close', label: 'Close Window' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

async function launch(): Promise<void> {
  installMenu()
  let url: URL
  try {
    url = await startDshWeb()
  } catch (error) {
    dialog.showErrorBox(APP_NAME, error instanceof Error ? error.message : String(error))
    app.quit()
    return
  }
  createWindow(url)
}

app.setName(APP_NAME)
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow === undefined) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })
  app.on('window-all-closed', () => {
    app.quit()
  })
  app.on('before-quit', () => {
    quitting = true
    void stopDshWeb()
  })
  void app.whenReady().then(launch)
}
