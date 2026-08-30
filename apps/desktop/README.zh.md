# dsh-desktop

[English](README.md) | 中文

DeepSeek Harness Web GUI 的 Electron 桌面壳。壳负责监管仓库受支持的 `dsh web`
profile:它启动带 `web --no-open --port 0` 的 dsh CLI,等待带认证的 loopback URL
行,然后在原生窗口中承载该 URL。壳本身不组合任何 harness 应用,因此仓库的应用启动
规则(每个受支持的 Node 应用都从带具名 profile 的 `dsh` CLI 启动)保持不变。

## 要求

- 按仓库根目录要求,Node `^22.19 || >=24` 与 pnpm。
- 已构建的检出:`pnpm install && pnpm run build`。

## 运行

```sh
pnpm desktop
```

首次启动会构建壳(`tsc`)并启动 Electron。关闭窗口会停止被监管的 `dsh web`
进程;第二次启动会聚焦已有窗口,而不是再启动一个服务。

## 构建安装包

```sh
pnpm --filter @deepseek-ai/dsh-desktop run dist
```

该命令会构建桌面壳、打包仓库的单文件 dsh 可执行文件
(`scripts/build-exe-for-python-sdk.ts` 产出
`dist-exe/deepseek-harness-sdk-runtime-win-x64.exe` 及其 ripgrep 伴生文件),
并由 electron-builder 生成 NSIS 安装程序到配置的输出目录。打包后的启动会使用内置的
可执行文件,而不是检出目录中的 CLI。

## 工作原理

主进程解析 dsh CLI 入口(`apps/cli/lib/bin.js`,回退到 tsx 源码启动),启动
`dsh web --no-open --port 0`,解析打印出的 `dsh web: http://127.0.0.1:<port>/?token=...`
就绪行,然后在 `BrowserWindow` 中加载该带认证的 URL(启用 context isolation,
关闭 Node integration,启用 sandbox)。外部链接在默认浏览器中打开;离开服务
origin 的导航会被阻止。关闭窗口会终止被监管的进程(POSIX 上先 SIGTERM 后
SIGKILL,Windows 上立即终止)。

## 当前限制

- 壳是本地 HTTP 服务外的浏览器引擎包装,而非架构为 Electron 预留的 `file://`
  加 IPC 载体。
- 安装程序未签名,且仅支持 Windows x64;代码签名与其他平台属于后续工作。
