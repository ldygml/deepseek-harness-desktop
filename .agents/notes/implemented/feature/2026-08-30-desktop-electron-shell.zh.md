# Agent Note: Web GUI 的 Electron 桌面壳

Status: implemented

[English](2026-08-30-desktop-electron-shell.md) | 中文

## 问题

`dsh web` 在默认浏览器中提供 Web GUI。要获得 Codex 风格的桌面体验——独立原生
窗口、单实例和应用自有的生命周期——需要桌面载体,而本仓库没有任何桌面壳代码。
架构文档将 Electron 预留为未来的 GUI 载体
([web-server 分层](../architecture/2026-07-24-web-config-tree-boot-and-transport-layering.zh.md)),
但它描述的 `file://` 加 IPC 桥接是庞大的传输层工程,尚未实现。

## 决策

`apps/desktop` 是一个 Electron 壳,负责监管仓库受支持的 `dsh web` profile:它启动
带 `web --no-open --port 0` 的 dsh CLI,等待带认证的 loopback URL 行,然后在原生
BrowserWindow 中承载该 URL。壳本身不组合任何 harness 应用,因此应用启动规则
(每个受支持的 Node 应用都从带具名 profile 的 `dsh` CLI 启动)保持不变。关闭窗口
会停止被监管的进程;第二次启动会聚焦已有窗口。

安装包会随附仓库的单文件 dsh 可执行文件(`scripts/build-exe-for-python-sdk.ts`
的产物及 ripgrep 伴生文件)作为 Electron extra resource,壳在打包模式下启动该
可执行文件。electron-builder 为 Windows x64 生成 NSIS 安装程序。打包过程中发现
Python 运行时闭包清单缺少两个 workspace peer(`dsh-session-title-llm` 与
`dsh-util-workspace-path`),现已在 `python/sdk-runtime/package.json` 中列出。

## 打包后的客户端 bundle

打包版 web profile 最初提供空的客户端启动图(`__DSH_BOOT__` 没有任何条目),浏览器
因此抛出 `client-modules: HTML did not preload @deepseek-ai/dsh-client-modules/client.js`。
打包版模块 fallback 是 `$DSH_HOME/profiles/node_modules` 下的真实 ESM proxy;其清单
只镜像了 `dsh.moduleFallback.targets`,而 client-modules 扫描需要读取 `dsh.client`
以及 `exports["./client"]` 背后的字节。proxy 现在镜像源包的 `dsh.client` 声明,并把
真实 client bundle 复制为 `client.js`,将 `exports["./client"]` 指向它。新鲜度检查把
缺少 bundle 副本的 proxy 视为过期,因此已有 home 会在下次启动时自动修复。

## 打包后的预设发现

打包版 web profile 会显示"无法加载预设",因为预设发现用
`readdir(dir, { withFileTypes: true })` 读取预设根目录,而 pkg 的虚拟文件系统对
打包路径不返回可用的 `Dirent`(`child.isDirectory is not a function`)。`scanRoot`
现在改为列出普通名字,并用 `lstat` 逐项判断目录,在不依赖 Dirent 的情况下得到相同的
目录答案。复制内置预设此前也会失败,因为 `fs.cp` 无法读取打包来源;复制遍历现在改用
经过修补的 `readdir`/`stat`/`readFile`/`writeFile` 原语,对不包含符号链接的源保持
`dereference` 语义。

## 备选方案

- **进程内 IPC 载体(`file://` 加 IPC 桥接)。**架构文档将其描述为最终的 Electron
  传输方式。它去掉本地 HTTP 服务,需要一对新的 host/client 传输、token 处理与启动
  组合;这是后续工作,不是本壳。
- **Tauri 或其他非 Electron 壳。**引入 Rust 工具链,仍需要同样的服务监管或传输
  工作;Electron 符合架构声明的载体,且无需改动 Web UI。

## 后果

壳原样复用已交付的 Web 应用、其 token 认证与服务生命周期,代价是每个实例一个本地
HTTP loopback 服务,以及浏览器引擎包装而非架构预期的原生载体。随附单文件运行时使
安装程序自包含,约 150 MB;`file://` IPC 载体仍属后续工作,且安装程序未签名、仅支持
Windows x64。
