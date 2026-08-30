# dsh-desktop

English | [中文](README.zh.md)

Electron desktop shell for the DeepSeek Harness Web GUI. The shell supervises
the repository's supported `dsh web` profile: it spawns the dsh CLI with
`web --no-open --port 0`, waits for the authenticated loopback URL line, and
hosts that URL in a native window. It composes no harness application of its
own, so the repository's application-launch rule (every supported Node
application starts at the `dsh` CLI with a named profile) stays intact.

## Requirements

- Node `^22.19 || >=24` and pnpm, per the repository root.
- A built checkout: `pnpm install && pnpm run build`.

## Run

```sh
pnpm desktop
```

The first launch builds the shell (`tsc`) and starts Electron. Closing the
window stops the supervised `dsh web` process; a second launch focuses the
existing window instead of starting a second server.

## Build the installer

```sh
pnpm --filter @deepseek-ai/dsh-desktop run dist
```

The command builds the shell, bundles the repository's single-file dsh
executable (`scripts/build-exe-for-python-sdk.ts` produces
`dist-exe/deepseek-harness-sdk-runtime-win-x64.exe` and its ripgrep sidecar),
and runs electron-builder to produce an NSIS installer under the configured
output directory. Packaged launches spawn the bundled executable instead of
the checkout CLI.

## How it works

The main process resolves the dsh CLI entry (`apps/cli/lib/bin.js`, falling
back to the tsx source launch), spawns `dsh web --no-open --port 0`, parses
the printed `dsh web: http://127.0.0.1:<port>/?token=...` readiness line, and
loads that authenticated URL in a `BrowserWindow` (context isolation on, Node
integration off, sandbox on). External links open in the default browser;
navigations away from the server origin are blocked. Closing the window
terminates the supervised process (SIGTERM then SIGKILL on POSIX, immediate
termination on Windows).

## Current limits

- The shell is a browser-engine wrapper around the local HTTP server, not the
  `file://` plus IPC carrier the architecture anticipates for Electron.
- The installer is unsigned and Windows-x64 only; code signing and other
  platforms are future work.
