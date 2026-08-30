# Agent Note: Electron desktop shell for the Web GUI

Status: implemented

English | [中文](2026-08-30-desktop-electron-shell.zh.md)

## Problem

`dsh web` serves the Web GUI in the default browser. A Codex-style desktop
experience — a standalone native window, single instance, and app-owned
lifecycle — needs a desktop carrier, and this repository has no desktop shell
code. The architecture reserves Electron as the future GUI carrier
([web-server layering](../architecture/2026-07-24-web-config-tree-boot-and-transport-layering.md)),
but the `file://` plus IPC bridge it describes is a large transport project
and was not built.

## Decision

`apps/desktop` is an Electron shell that supervises the repository's supported
`dsh web` profile: it spawns the dsh CLI with `web --no-open --port 0`, waits
for the authenticated loopback URL line, and hosts that URL in a native
BrowserWindow. The shell composes no harness application of its own, so the
application-launch rule (every supported Node application starts at the `dsh`
CLI with a named profile) stays intact. Closing the window stops the
supervised process; a second launch focuses the existing window.

Packaged installs ship the repository's single-file dsh executable
(`scripts/build-exe-for-python-sdk.ts` output plus the ripgrep sidecar) as an
Electron extra resource, and the shell spawns that executable in packaged
mode. electron-builder produces an NSIS installer for Windows x64. Packaging
surfaced two workspace peers missing from the Python runtime closure manifest
(`dsh-session-title-llm` and `dsh-util-workspace-path`), which are now listed
in `python/sdk-runtime/package.json`.

## Packaged client bundles

The packaged web profile initially served an empty client boot graph
(`__DSH_BOOT__` with no entries), so the browser threw
`client-modules: HTML did not preload @deepseek-ai/dsh-client-modules/client.js`.
Packaged module fallbacks are real ESM proxies under
`$DSH_HOME/profiles/node_modules`; their manifests mirrored only
`dsh.moduleFallback.targets`, while the client-modules scan reads `dsh.client`
and the bytes behind `exports["./client"]`. The proxy now mirrors the source
package's `dsh.client` declaration and copies the real client bundle to
`client.js`, mapping `exports["./client"]` to it. The freshness check treats a
proxy without the copied bundle as stale, so existing homes heal on the next
launch.

## Packaged preset discovery

The packaged web profile showed "Could not load agent presets" because preset
discovery read preset roots with `readdir(dir, { withFileTypes: true })` and
pkg's virtual filesystem returns no working `Dirent` for bundled paths
(`child.isDirectory is not a function`). `scanRoot` now lists plain names and
tests each entry with `lstat`, which answers the same directory question
without a Dirent. Duplicating a built-in preset additionally failed because
`fs.cp` cannot read bundled sources; the copy walk now uses the patched
`readdir`/`stat`/`readFile`/`writeFile` primitives, preserving `dereference`
semantics for a source that ships no symlinks.

## Alternatives considered

- **In-process IPC carrier (`file://` plus IPC bridge).** The architecture
  document describes this as the eventual Electron transport. It removes the
  local HTTP server and requires a new host/client transport pair, token
  handling, and boot composition; it is a follow-up, not this shell.
- **Tauri or another non-Electron shell.** Adds a Rust toolchain and still
  needs the same server supervision or transport work; Electron matches the
  architecture's stated carrier and leaves the Web UI unchanged.

## Consequences

The shell reuses the shipped Web application, its token authentication, and
its server lifecycle unchanged, at the cost of a local HTTP loopback server
per instance and a browser-engine wrapper rather than the native carrier the
architecture anticipates. Shipping the single-file runtime makes the installer
self-contained at ~150 MB; the `file://` IPC carrier remains future work, and
the installer is unsigned and Windows-x64 only.
