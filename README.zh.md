# dsh-local-models

在 DeepSeek Harness 里搜索、下载、运行并对话本地 GGUF 模型——直接使用原生的模型选择器。

[English](README.md) · [架构说明](docs/ARCHITECTURE.md) · [开发指南](docs/DEVELOPMENT.md) · [参与贡献](CONTRIBUTING.md) · [安全策略](SECURITY.md) · [更新日志](CHANGELOG.md)

[![CI](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml/badge.svg)](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **独立社区插件。** 与 DeepSeek、Hugging Face、ModelScope、llama.cpp 项目及任何模型发布方均无隶属、背书或支持关系。详见[非官方声明与许可](#非官方声明与许可)。

## 这是什么

`dsh-local-models` 为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）增加一个 **设置 → 本地模型** 页面，并注册一个名为 `local-models` 的原生 DSH LLM Provider。在这个页面里，你可以搜索内置的锁定精选、Hugging Face 或 ModelScope，选择量化版本并断点续传下载、校验；也可以导入本机已有的 `.gguf` 文件；下载完成后，在插件托管的 llama.cpp `llama-server` 运行时上启动或关闭模型。

已安装的模型通过 DSH 自己的 LLM 注册表暴露，因此会自动出现在输入框下方的原生模型选择器以及 `/model` 菜单里——没有另一套聊天窗口。对话只会发送给本机的运行时：使用本地模型不需要云端 API Key，插件也不收集任何遥测数据。

插件是一个 DSH **bundle**：Host 端注册 LLM 适配器和设置页 API，浏览器端只注册一个设置分区。模型权重和 llama.cpp 运行时都不会放在本仓库或 npm 包里，只会在你主动操作时下载。

## 功能特性

- **设置页**——「模型库 / 已安装 / 添加模型」三个标签页，实时显示引擎和硬件状态、下载任务进度，支持中英文界面，并适配浅色/深色主题。
- **内置精选目录**——8 个锁定 GGUF 模型，覆盖 Qwen、DeepSeek、Llama、Gemma、Mistral、Phi 与 gpt-oss；其中 2 个在推荐量化下小于 1 GB。每个精选文件都锁定到具体提交、字节大小与 SHA-256；每个精选条目同时锁定 Hugging Face 与 ModelScope 两个来源（两边文件集合、大小与哈希必须一致），主来源失败时会自动切换备用来源。
- **在线搜索**——搜索 Hugging Face / ModelScope 公开仓库，查看仓库中的 GGUF 文件，按量化分组（包括多分片），用紧凑的「发布者」下拉筛选当前结果，下载前即可查看许可证信息。来源选择器下方附有简短说明：**精选**是内置、已校验、可离线浏览的目录；在线结果是公开仓库，其发布者是上传仓库的作者或组织，不一定是模型原厂。
- **安全、可续传的下载**——单队列，重启后仍保留任务；HTTP `Range` 断点续传（校验 `206`，若源站返回 `200` 则只重新下载该文件）；暂停/继续/取消/重试/移除；完成后校验大小、SHA-256 与 `GGUF` 文件头；手动跟随重定向并只对同源请求携带鉴权；另支持可选 SHA-256 的直链下载。
- **托管 llama.cpp 运行时**——一键安装锁定的官方 llama.cpp **b13146**（Windows x64、Linux x64、macOS arm64/x64）：资源地址、字节大小与 SHA-256 均来自固定清单，校验通过后才解压；zip/tar.gz 安全解压，暂存目录原子替换，无需管理员权限。也可以使用已有的 `llama-server`（自动探测或手动配置）；b12823 用于实际加载/对话验证，b13146 已真实安装并通过 `--version` 验证。
- **Router 生命周期**——单个惰性启动的 `llama-server` router 为全部已安装模型服务；支持启动/关闭模型、模型变更后重载预设、首次对话按需加载、轮询状态，以及确定性地归还显存（连同完整子进程树一起回收）。
- **原生 LLM 适配器**——流式文本、推理内容、工具调用/结果与 token 用量；即使发生错误或取消，也保证以恰好一个 `finish` 结束。
- **轻聊与标准模式**——「轻聊」只发送精简人设和纯文本对话，不发送工具定义，适合小模型；「标准」发送 DSH 的完整系统提示、工具定义与工具调用记录，适合能力较强的模型执行 Agent 任务。
- **本机文件按路径导入**——只登记已有 `.gguf` 的绝对路径，不复制、不移动文件；删除模型只移除登记记录，原文件不受影响。
- **压缩兼容（有前提）**——当当前 profile 中存在顶层、活跃且 DSH 配置编辑器可寻址的 `compaction-basic` 行时，插件会 best-effort 地为自己 Provider 维护 `compaction-basic` 的逐模型策略。DSH Desktop 0.3.0-rc.3 把压缩嵌在 agent preset 里，配置编辑器无法寻址，因此插件会安全跳过；此时把已有的大对话切换到小上下文本地模型仍可能报 `MODEL_SWITCH_COMPACTION_FAILED`——**请为本地模型新开一个会话**。详见[压缩兼容](#压缩兼容)。
- **隐私优先**——推理只绑定回环地址，每次 router 启动都使用新的随机 API Key；设置页 API 走 DSH 自带的同源鉴权路由；无遥测；Token 不会随重定向发送。

## 环境要求与已验证范围

- **DeepSeek Harness 0.3.0-rc.3**——`engines.dsh: ^0.3.0-rc.3`。其他 DSH 版本可能可用，但未经验证。
- **Node.js ≥ 22.19** 为包声明的运行要求；CI 与已验证的构建使用 **Node 24**。
- 受运行时安装器支持的 64 位平台（见下表），或自行准备兼容的 `llama-server`。
- 通过命令行安装插件时需要 **pnpm**（DSH Desktop / Web 的「插件」页使用 DSH 自带的包管理器）。
- 仅支持 **GGUF 文字模型**。1.0.1 不包含视觉/图片输入、语音、训练或微调；不使用 `mmproj` 投影文件或 `--mmproj` 参数。

**已在真实应用中验证**

- **Windows 11 x64 + NVIDIA GeForce RTX 4060 Laptop GPU（8 GB 显存）**、DSH Desktop 0.3.0-rc.3，通过真实插件 API 验证：插件从本机绝对目录安装并启用；「本地模型」设置分区成功实时注册；精选目录完整显示 8 个条目；真实 ModelScope 搜索成功；本机 Qwen3-1.7B GGUF 按路径导入，并在托管的 `llama-server` router（b12823）上完成启动 → 对话 → 关闭；精选 Qwen2.5-0.5B-Instruct（491 MB）经 ModelScope 回退下载成功，并通过大小、SHA-256 与 GGUF 校验；暂停/继续与模式切换可用；删除外部导入后原文件保留，重新导入成功。锁定的 b13146 运行时安装成功并通过 `--version` 校验，但未用它跑对话。**b12823**（`$DSH_HOME/tools/llama-b12823`）用于实际加载/对话，**b13146**（`<dataDir>/runtime/llama-b13146`）已安装并通过 `--version` 验证。
- 自动化测试默认离线运行，使用本机回环 mock 服务器（另有一个需要真实 GGUF 与 `llama-server` 的可选集成测试）。在该 Windows 机器上，设置 `DSH_LOCAL_MODELS_TEST_GGUF` 指向测试 GGUF 后，完整的 `npm test` 共 **122/122 项**全部通过，其中包括真实的加载 → 对话 → 卸载闭环；未设置该变量时集成测试会跳过，因此没有测试 GGUF 的 CI 为 **121 项通过 + 1 项跳过**。
- 设置页 UI 有客户端逻辑与文案测试覆盖；本版本不声称做过逐屏、逐像素的视觉验收。

**未做端到端验证的部分**

- **macOS 与 Linux** 没有在对应系统的真机上跑完整应用流程。它们的运行时安装流程有单元测试覆盖，并验证过真实 macOS 归档的解压，但没有在对应系统上完成完整的应用/对话验证。
- 除清单内资源之外的其他 GPU 后端（例如 CUDA 构建）以及 Ollama、LM Studio、node-llama-cpp 等其他运行时没有接入。你可以把 `runtime.executable` 指向其他支持 router API 的 `llama-server` 构建。

**DSH Desktop 0.3.0-rc.3 的压缩限制**

- 自动 `compaction-basic` 策略桥只在 `compaction-basic` 是顶层、活跃且可被 DSH 配置编辑器寻址的 profile 行时有效。默认 Desktop 组合把它嵌在 agent preset 里，无法这样编辑，因此插件会安全跳过。此时把已有云端会话切换到小上下文本地模型可能报 `MODEL_SWITCH_COMPACTION_FAILED`——**请用本地模型新开会话**。详见[压缩兼容](#压缩兼容)与[已知限制](#已知限制)。

### 自动安装的运行时资源

| 主机 | 首选资源 | 备用资源 |
| --- | --- | --- |
| Windows x64 | `llama-b13146-bin-win-vulkan-x64.zip`（Vulkan） | `llama-b13146-bin-win-cpu-x64.zip`（CPU） |
| Linux x64 | `llama-b13146-bin-ubuntu-vulkan-x64.tar.gz`（Vulkan） | `llama-b13146-bin-ubuntu-x64.tar.gz`（CPU） |
| macOS arm64 | `llama-b13146-bin-macos-arm64.tar.gz`（启用 Metal 的 macOS 构建） | — |
| macOS x64 | `llama-b13146-bin-macos-x64.tar.gz`（启用 Metal 的 macOS 构建） | — |

`auto` 策略优先尝试 Vulkan 资源；若 Vulkan 资源安装失败，则回退到 CPU 资源。其他平台/架构组合不在「一键安装」覆盖范围内，请改为设置 `runtime.executable`。完整清单（含大小与 SHA-256）见 [`src/host/runtime-manifest.ts`](src/host/runtime-manifest.ts)。

## 安装

> **1.0.1 通过 GitHub Release 分发，不在 npm 上。** 发布工作流会把插件打包并作为 GitHub Release 附件上传，不需要 npm token。当前无法仅凭包名从 npm 源安装。

安装入口就是 DSH 自己的 **插件** 页面（DSH 0.3.0-rc.3：侧边栏 → **插件** → **添加插件**；英文界面：**Plugins** → **Add plugin**）。对话框会先读取你填入的包说明，再用 pnpm 安装，因此插件会成为 DSH profile 的依赖，而不是手工拷贝进去的文件夹。

### 方式 A——GitHub Release 归档包（推荐）

1. 打开 [Releases](https://github.com/LCCYDWSTW/dsh-local-models/releases) 页面，下载本次发布的附件：
   - `dsh-local-models-1.0.1.tgz`——由 `npm pack` 生成的安装包（已包含构建好的 Host 与浏览器端文件）；
   - `SHA256SUMS.txt`——归档包的 SHA-256 校验值。
   可选校验：Linux/macOS 运行 `sha256sum -c SHA256SUMS.txt`；PowerShell 运行 `Get-FileHash .\dsh-local-models-1.0.1.tgz -Algorithm SHA256` 后核对。
   安装请使用 Release `.tgz`。GitHub 自动生成的「Source code」压缩包只是仓库快照，并不是 CI 为本次发布构建并验证的产物。
2. 在 DSH 中打开侧边栏的 **插件** 页面，点击 **添加插件**。
3. 在「包名或地址」中填入下载文件的**绝对路径**，例如 `C:\Users\you\Downloads\dsh-local-models-1.0.1.tgz` 或 `/home/you/Downloads/dsh-local-models-1.0.1.tgz`，然后点击 **安装**。
4. DSH 会检查并安装插件（连同唯一运行时依赖 `fflate`），完成后提供 **立即启用**。启用该 bundle；只有对话框提示时才需要重启 DSH。
5. 打开 **设置 → 本地模型**，确认页面已出现。

### 方式 B——本地插件目录

这也是参与开发时的安装方式。在源码检出目录中执行：

```bash
git clone https://github.com/LCCYDWSTW/dsh-local-models.git
cd dsh-local-models
npm ci
npm run build
```

然后在 **插件 → 添加插件** 中填入该目录的绝对路径，例如 `C:\dev\dsh-local-models`。DSH 会把它记录为 `link:` 依赖。仓库有意跟踪构建产物 `lib/`，因此全新 clone 在构建前也可以直接链接；修改源码后，重新运行 `npm run build` 并重启 DSH 即可。解压后的 Release 归档已经构建完毕，也可以用同样的方式添加。

### 方式 C——`dsh web` profile 的命令行安装

0.3.0-rc.3 的 CLI 会把 profile 名之后的参数原样交给 pnpm：

```powershell
dsh plugin --profile web add "C:\Users\you\Downloads\dsh-local-models-1.0.1.tgz"
# 或已构建的源码目录：
dsh plugin --profile web add "C:\dev\dsh-local-models"
```

请使用你实际启动的 profile 名（直接执行 `dsh web` 时就是 `web`）。**DSH Desktop 用户请使用应用内的「插件」页面**：桌面端 profile 由应用自己管理。通过命令行安装时，要求 `pnpm` 在 `PATH` 中；Web/Desktop 的插件管理器会提供自己的包管理器。

### 安装方式的实际核实情况

- 在 DSH 0.3.0-rc.3（Desktop）中，插件以 **本机绝对目录** 的方式安装并启用在 desktop profile 中，记录为 `link:` 依赖。
- 0.3.0-rc.3 插件管理器的「添加插件」对话框接受包名、Git 地址、tarball 与绝对本地路径；其 spec 解析器（接受本地 `.tgz` 路径、tarball URL 和 Git URL）在编写本指南时已核对。
- **直接从 Git URL 安装没有在 1.0.1 上实际验证过。** 由于 1.0.1 不在 npm 上，也无法通过 npm 源安装。为了使用最稳妥的路径，请用方式 A 的本地 `.tgz` 路径或方式 B 的本地目录。

### 验证与更新

- 「插件」页面应显示 `dsh-local-models` 1.0.1 已启用，`local-models` 行正在运行。
- 更新方式：在「插件」页面卸载后，安装新版本的 Release `.tgz`（或重新添加构建后的目录）。模型、下载任务与运行时都在插件包之外，重装不会丢失。
- 卸载方式：在「插件」页面移除插件即可。数据目录**不会**自动删除——如果要连权重与运行时一起清理，请参考[数据目录](#数据目录)。

## 首次使用

1. 打开 **设置 → 本地模型**。页面顶部会显示检测到的硬件、引擎状态与数据目录。
2. **准备推理引擎。** 如果没有找到 `llama-server`，页面横幅会提供 **安装运行时**：它会从 GitHub Releases 下载适用于当前平台的锁定 llama.cpp **b13146** 资源，校验字节大小与 SHA-256 后安全解压到 `<dataDir>/runtime/llama-b13146/`，随后自动识别——不需要管理员权限，也不需要重启 DSH。如果当前网络无法访问 GitHub Releases，可以自行安装 llama.cpp（b12823 用于实际加载/对话验证；b13146 已安装并通过 `--version` 验证），再设置 `runtime.executable` 或 `DSH_LLAMA_SERVER`，然后点击 **重新检测**。
3. **选择模型。** 在 **模型库** 中选择 **精选**（离线、锁定）、**Hugging Face** 或 **ModelScope**；按发布者筛选（结果中有多个发布者时出现紧凑的下拉框），打开结果查看许可证，选择量化版本（推荐项会标注），然后点击 **下载**。
4. **等待下载完成。** 任务会出现在 **已安装** 标签页。下载同时只进行一个；可以暂停、继续、取消、重试或移除。任务状态会持久化；DSH 重启后，被中断的任务会恢复为「已暂停」，可继续下载。只有大小、SHA-256（已知时）与 `GGUF` 文件头全部校验通过，任务才会完成。
5. **加载模型。** 在「已安装」卡片上点击 **启动** 可预加载；也可以直接去模型选择器里选中它——首次请求会按需加载。点击 **关闭** 会卸载模型并释放显存。默认同时只保留一个已加载模型（`maxLoadedModels`）。
6. **开始对话。** 在输入框下方的模型选择器或 `/model` 菜单中选择该模型。它位于 `providerName` 指定的分组下（默认「本地模型」；想要英文分组名可在配置中改成 `Local models` 等）。
7. **选择对话模式。** 每个模型可在「已安装」卡片上切换 **轻聊** / **标准**。轻聊只发送精简人设和纯文本的用户/助手消息，不发送工具；标准发送 DSH 的完整指令、当前工具定义，并映射工具调用与结果。默认是轻聊，对上下文较小或能力较弱的模型更稳妥。
8. **添加其他模型。** **添加模型** 页可以导入本机已有的 `.gguf` 文件（只登记路径，不复制也不删除）；通过 `http(s)` 直链下载（可附自己的 SHA-256）；或输入 Hugging Face / ModelScope 的仓库 ID，查看其中的 GGUF 文件后选择量化版本。

> **提示：** 模型下载可能有好几个 GB，磁盘空间不足时无法完成。`models/`、未完成的 `partial/` 以及安装的运行时都位于页面显示的数据目录下；可以在配置里把 `dataDir` 换到其他磁盘。

## 如何选择量化版本

量化版本是在模型质量与内存/磁盘占用之间做取舍。页面会把一个变体标为 **推荐**，并显示每个变体的大小；推荐变体按固定的偏好顺序选出，顺序从 `Q4_K_M` 开始，然后是 `UD-Q4_K_XL`、`Q4_K_S`、`UD-Q4_K_M`、`Q5_K_M` 等。

| 变体 | 预期表现 | 适用场景 |
| --- | --- | --- |
| **Q4_K_M** | 本地对话常用的甜点：约为 16 位大小四分之一，质量不错。 | 默认首选；没有特别理由就从它开始。 |
| **Q5_K_M**、**Q6_K** | 质量保留明显好于 Q4，但文件更大、速度更慢。 | 显存/内存有余量，希望质量更好。 |
| **Q8_0** | 相对 16 位几乎无损，但大小约为 Q4 的两倍。 | 内存充足；用于与原模型对比。 |
| **Q3_K_M**、**IQ4_XS** | 更小更快，但质量有可见损失。 | 内存预算紧张。较新的 `llama.cpp` 对 IQ 变体支持更好。 |
| **Q2_K**、**IQ2_***、**IQ1_*** 及其他 2–3 bit 变体 | 文件最小，质量损失最大；小模型可能语无伦次或陷入重复。 | 硬件非常受限时的下策。 |
| **F16**、**BF16**、**F32** | 全精度权重，本地使用通常不现实。 | 仅用于评测。 |
| **UD-*** 及其他发布方自定义标签 | 发布方的动态或自定义量化；大小与质量因模型而异。 | 结合标注的大小与说明判断，按普通变体处理。 |

插件还会应用这些规则：

- **多分片模型**（`…-00001-of-0000N.gguf` 等）会合并成一个变体；**所有分片都会下载**并计入显示的大小，预设指向第一个分片。
- **辅助文件**（例如 `mmproj` 投影文件、MTP 头）会被跳过；1.0.1 不使用视觉投影文件。
- **显存/内存的经验估算**是 `文件大小 + KV 缓存 + 计算缓冲区 + 运行开销`，而不只是文件大小。KV 缓存随 `contextWindow` 与模型的层数/注意力头数增长；1.0.1 的下载模型使用配置里的 `contextWindow`（默认 8192）。如果加载失败或机器开始换页，请换更小的模型/量化版本，或在下载前调低 `contextWindow`。
- 在已验证的 8 GB 显存 RTX 4060 Laptop 上，端到端测试模型是 Qwen3-1.7B Q4_K_M。不要假设 8B 模型的 Q4 版本一定能放进 8 GB 显存：单文件就约 5 GB，还没算 KV 缓存与运行开销。

### 内置精选目录

快照生成于 2026-12-17（生成文件记录了精确时间戳）。下表中的大小是锁定文件字节数之和，按十进制 GB 计；下载页面也会显示每个变体的大小。每个模型都在两个锁定来源上可用。

| 模型 | 参数量 | 许可证 | 推荐量化 | 文件大小 |
| --- | --- | --- | --- | --- |
| Qwen3-8B | 8B | Apache-2.0 | Q4_K_M | 5.03 GB |
| Qwen2.5-0.5B-Instruct | 0.5B | Apache-2.0 | Q4_K_M | 0.49 GB |
| DeepSeek-R1-Distill-Qwen-7B | 7B | Apache-2.0 | Q4_K_M | 4.68 GB |
| Llama 3.1 8B Instruct | 8B | Llama 3.1 社区许可 | Q4_K_M | 4.92 GB |
| Gemma 3 1B IT | 1B | Gemma 使用条款 | Q4_K_M | 0.81 GB |
| Mistral 7B Instruct v0.3 | 7B | Apache-2.0 | Q4_K_M | 4.37 GB |
| Phi-4-mini-instruct | 3.8B | MIT | Q4_K_M | 2.49 GB |
| gpt-oss-20b | 20B (MoE) | Apache-2.0 | Q4_K_M | 11.62 GB |

推荐量化下小于 1 GB 的两个条目是 Qwen2.5-0.5B-Instruct 与 Gemma 3 1B IT。精选列表可离线搜索；它由 `npm run build:curated` 重新生成并锁定（见[开发指南](docs/DEVELOPMENT.md)）。许可证标识来自上游仓库元数据；下载前请务必查看模型页面给出的许可链接。

## 模型来源、许可与校验

### 模型从哪里来

| 来源 | 说明 | 备注 |
| --- | --- | --- |
| **精选** | 内置在插件里的 8 个模型锁定元数据（提交、文件列表、大小、SHA-256、许可证）。 | 浏览不需要网络。下载使用同时锁定的 Hugging Face 与 ModelScope 来源，并自动回退。默认优先 Hugging Face；设置 `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` 可改为优先 ModelScope。 |
| **Hugging Face** | 通过 Hugging Face Hub API 实时搜索公开模型、读取仓库详情。 | 仅 GGUF 仓库、仅公开仓库。可用 `HF_ENDPOINT` 指向兼容镜像（例如 `https://hf-mirror.com`）。当前网络下直连 huggingface.co 不稳定，ModelScope 可正常使用。 |
| **ModelScope** | 通过 ModelScope API 实时搜索公开模型、读取仓库详情。 | 仅公开仓库；`MODELSCOPE_ENDPOINT` 覆盖默认的 `https://www.modelscope.cn`。当前网络下可用。 |
| **直接链接** | 粘贴 `.gguf` 文件的 `http(s)` 直链。 | 可选 SHA-256；插件始终校验 `GGUF` 文件头，并在服务器给出长度时核对接收到的字节数。绝不会给用户提供的 URL 加 `Authorization`。 |
| **本机导入** | 已有 `.gguf` 文件的绝对路径。 | 只登记路径。会校验扩展名、`GGUF` 文件头、大小，并拒绝 `mmproj` 命名的文件；不会复制或移动。 |

来源选择器下方附有简短说明：**精选**是内置、已校验、可离线浏览的目录；**Hugging Face** / **ModelScope** 实时搜索公开仓库，这里的**发布者**是上传仓库的作者或组织，不一定是模型原厂。「**发布者**」下拉只列出当前来源、当前结果中的发布者（默认选项为「**全部发布者**」）。未筛选的新搜索会替换旧列表，而不是把旧查询里的名字不断累积；切换来源会同时清空发布者筛选和候选列表。只有一个发布者且未启用筛选时，下拉框会隐藏。该界面筛选项使用的仍是搜索 API 里已有的 `vendor` 字段。

打开仓库时，文件会按量化版本分组。对于在线来源，插件在锁定的提交上读取仓库文件树，并采用源站提供的 SHA-256；如果源站没有提供摘要，该变体会注明除大小与 `GGUF` 文件头外无法校验完整性。

**1.0.1 不支持下载受限（gated）或私有仓库。** 如果仓库要求先接受许可或登录，页面会给出模型页面链接。请自行接受条款并下载文件，然后用 **添加模型 → 导入本机文件** 登记。

### 许可

- **插件代码**采用 MIT 许可——见 [LICENSE](LICENSE)。
- **模型权重**不包含在本仓库或安装包中。每个模型受其自身许可证与使用条款约束（内置精选包括 Apache-2.0、MIT、Llama 3.1 社区许可与 Gemma 使用条款）。下载模型不会获得超出其许可证的权利；请先阅读页面上显示的许可链接。
- **llama.cpp** 采用 MIT 许可，由插件按需从 `ggml-org/llama.cpp` 官方 GitHub Releases 下载，不随包分发二进制。第三方声明见 [NOTICE](NOTICE)。
- **fflate**（zip/tar.gz 解析）采用 MIT 许可，是插件唯一的运行时依赖。
- 模型名与服务名仅用于标识，相关商标归各自所有者。

### 完整性校验

- 精选下载锁定到具体提交、每个文件的字节数与 SHA-256。
- 在线仓库下载在源站提供时使用逐文件 SHA-256；大小与 GGUF magic 始终校验。
- 运行时安装器在解压任何内容之前，先按固定清单核对归档包的大小与 SHA-256；重定向只允许 GitHub 相关主机；归档中若出现绝对路径、`..`、盘符或越界的符号链接/硬链接都会被拒绝。
- 下载先写入 `partial/<taskId>/<n>.part`；只有全部文件通过校验并移动到 `models/<modelId>/` 后，模型才会出现在已安装列表中。

## 配置

插件默认值随 [`cordis.patch.yml`](cordis.patch.yml) 以 `id: local-models` 的行提供。可以在 profile 自己的 `cordis.patch.yml`（例如 `<DSH_HOME>/profiles/web/cordis.patch.yml`，或 Desktop profile 的补丁文件）里增加同 id 的后续行来覆盖任意字段：

```yaml
- id: local-models
  config:
    provider: local-models
    providerName: Local models
    dataDir: ''
    contextWindow: 16384
    maxTokens: 2048
    defaultMode: light
    maxLoadedModels: 1
    lightSystemPrompt: 'You are a helpful assistant. Answer concisely and accurately. Do not use tools or special markup.'
    runtime:
      executable: ''
      extraArgs: []
      startupTimeoutSeconds: 120
      memoryMarginMiB: 512
```

| 配置项 | 默认值 | 含义 |
| --- | --- | --- |
| `provider` | `local-models` | 记录在会话中、并注册到 DSH LLM 注册表的 Provider 路由名。**使用过本地模型后不要修改**——已有会话会引用旧路由。 |
| `providerName` | `本地模型` | 原生模型选择器与 `/model` 菜单里的分组名称。 |
| `dataDir` | `''` | 已安装模型、下载任务与运行时的数据目录。空值表示 `$DSH_HOME/local-models`。建议填绝对路径。 |
| `contextWindow` | `8192` | 新下载模型的默认上下文窗口（512–1,048,576）。也是生成 `models.ini` 与压缩策略时使用的值。导入模型时，如果读取到 GGUF 头里的原生上下文长度，会取较小值。 |
| `maxTokens` | `1024` | 新安装模型的默认最大回复长度（1–131,072）；同时参与压缩策略计算。 |
| `defaultMode` | `light` | 新安装模型的默认对话模式（`light` 或 `standard`）。已有模型保留自己的 `mode`，可在 UI 中切换。 |
| `maxLoadedModels` | `1` | router 最多同时保留多少个已加载模型（1–8，传给 `--models-max`）。 |
| `lightSystemPrompt` | 一段简短的中文助手提示 | 轻聊模式使用的系统提示。 |
| `runtime.executable` | `''` | `llama-server` 的绝对路径（可以是文件、包含它的目录，或 `bin/llama-server`）。留空自动探测。 |
| `runtime.extraArgs` | `[]` | 追加到 router 进程命令行的额外参数；请使用你的 `llama-server` 构建所支持的参数。 |
| `runtime.startupTimeoutSeconds` | `120` | 等待 router 健康以及等待模型加载完成的秒数（10–600）。 |
| `runtime.memoryMarginMiB` | `512` | router 每个设备应保留的空闲显存（`--models-memory-margin`，0–65536）。 |

`contextWindow`、`maxTokens` 与 `defaultMode` 在下载或导入模型时生效。已有条目保留 `models.json` 中记录的值；之后修改配置只影响新安装的模型。1.0.1 的设置页只提供逐模型的**模式**切换；如需不同的上下文/回复上限，请在下载前把配置设为目标值。

### 运行时探测顺序

当 `runtime.executable` 为空时，插件会按下面的顺序对候选 `llama-server` 执行 `--version` 探测，并采用第一个能运行的：

1. `runtime.executable`（也可以填目录；会展开为 `llama-server.exe` / `llama-server` 以及 `bin/…`）；
2. 环境变量 `DSH_LLAMA_SERVER`；
3. `$DSH_HOME/tools/llama-*/llama-server(.exe)`（数值 build 较新的优先——DSH 自带的工具装在这里）；
4. 本插件安装到 `<dataDir>/runtime` 下的运行时；
5. `PATH` 上的 `llama-server`。

被选中的可执行文件必须支持插件依赖的 llama-server **router API**：`--models-preset`、`/health`、`GET /models`、`POST /models/load`、`POST /models/unload?wait=1`。b12823 已实测加载/对话；b13146 已安装并通过 `--version` 验证。

### 环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `DSH_HOME` | `~/.dsh` | DSH 主目录。默认数据目录为 `$DSH_HOME/local-models`；也会搜索其中的 `tools/llama-*` 运行时。没有单独的 `DSH_LOCAL_MODELS_HOME` 变量；自定义位置请用 `config.dataDir`。 |
| `DSH_LOCAL_MODELS_PREFER_SOURCE` | 未设置（优先 Hugging Face） | 设为 `modelscope` 时，精选下载优先尝试 ModelScope；其他值保持 Hugging Face 优先。 |
| `DSH_LLAMA_SERVER` | 未设置 | `llama-server` 可执行文件路径；在探测顺序中位于 `runtime.executable` 之后。 |
| `HF_ENDPOINT` | `https://huggingface.co` | 与 Hugging Face 兼容的 origin，用于搜索、详情与下载 URL（例如 `https://hf-mirror.com`）。 |
| `MODELSCOPE_ENDPOINT` | `https://www.modelscope.cn` | ModelScope origin 覆盖项。 |
| `HF_TOKEN` | 未设置 | 可选的 Hugging Face Token（公开 API 限流时使用）。只会发送给配置的 Hugging Face origin，不会随重定向或其他主机发送。 |
| `MODELSCOPE_API_TOKEN` | 未设置 | 可选的 ModelScope Token；同样只发送给匹配的一方 origin。 |

没有专门用于插件数据目录或运行时路径的环境变量；请使用 `dataDir` 与 `runtime.executable`（或 `DSH_HOME` / `DSH_LLAMA_SERVER`）。即使设置了 Token，受限模型的下载仍不受支持。

## 隐私与安全

- **默认本地推理。** 本地模型的请求从 DSH Host 发往插件启动的 `127.0.0.1` 上的 `llama-server` 进程；每次启动 router 都会生成新的随机 API Key。插件不开放其他监听端口。端口动态选择，Key 不会暴露给浏览器，也不会写入日志。
- **无遥测、不转发到云端。** 插件不会把提示词、对话或模型文件发送给 Hugging Face、ModelScope、DeepSeek 或任何第三方。搜索关键词与仓库 ID 只会发往你选择的目录来源（「精选」搜索完全在本地）。本插件之外的 DSH 功能行为由 DSH 自身的设置决定。
- **主动下载。** 只有在你点击相应操作后才会下载模型权重和 llama.cpp 运行时。本仓库与安装包都不包含权重或 llama.cpp 二进制。
- **校验与安全解压。** 精选文件按锁定的字节大小与 SHA-256 校验；运行时归档在解压前按固定清单校验；档案中出现绝对路径、`..`、盘符或越界链接都会被拒绝。重定向手动跟随并使用主机白名单，`Authorization` 只在同源请求中携带。
- **不执行仓库代码。** 从模型仓库只会下载 `.gguf` 数据文件；model card、README、可执行文件等其他仓库内容永远不会被执行。
- **受控的设置 API。** 管理 API 注册在 DSH 自带的、需要鉴权的同源 Web 路由 `/dsh-local-models/api` 上；插件不新增任何未鉴权监听。
- **本地导入归你所有。** 导入文件按绝对路径引用，绝不复制。对本地导入点「删除」只会移除登记记录；只有插件托管在 `models/<id>/` 下的文件才会被删除。
- **Token 只发给一方。** `HF_TOKEN` / `MODELSCOPE_API_TOKEN` 只附加到发往对应配置 origin 的请求；重定向到其他主机时会丢弃。
- **模型文件是不可信输入。** 恶意 GGUF 可能利用 llama.cpp 的解析漏洞。请优先使用精选来源，保持锁定运行时的更新，并只加载你信任的发布者的模型。

如需报告安全漏洞，请阅读 [SECURITY.md](SECURITY.md)，通过 GitHub Security Advisories 私下报告——请不要公开提交可能影响其他用户的漏洞 Issue。

## 压缩兼容

DSH 的 `compaction-basic` 插件默认保留很大的 `headroomTokens`（65536），这是按云端模型设计的。对于上下文只有 8K 的本地模型，这个预算会变成负数，因此在**把已有会话切换到小上下文本地模型**时，请求还没到达本插件的适配器，就可能先出现 `MODEL_SWITCH_COMPACTION_FAILED`。

### 插件能做什么

当 DSH 的可选服务 `configEditor` 存在，**并且**当前 profile 中存在一个可直接寻址、活跃、顶层的 `compaction-basic` 行（即该条目有活跃的 fiber）时，插件会 best-effort 地尝试让它自己 Provider（`local-models`）的 `modelPolicies` 与已安装模型保持同步：

- `headroomTokens` = `min(2048, max(64, floor((contextWindow − maxTokens) × 0.2)))`
- `maxTokens` = `max(64, min(maxTokens, 1024, floor(contextWindow / 8)))`
- `thresholdRatio` = `0.8`，`retainRatio` = `0.16`，`provider` = 配置的 Provider，`model` = 已安装模型的 id
- 若某个模型的 `contextWindow − maxTokens` 小于 512，则跳过它——这种情况下无法构造有效的压缩预算

只会替换本插件 Provider 的条目；其他 Provider 的策略以及 `compaction-basic` 的其他所有配置都会保留。

尝试的触发时机是：已安装模型集合发生变化之后（成功运行会记录一个本地签名；失败的话下一次触发会重试），以及设置页的状态轮询（`GET /state`，通过 `onStateRead`）。插件有意不在自身启动事务中发出写入：DSH 的 ConfigEditor 会拒绝从 loader/HMR 事务内部排队的编辑，因此第一次安全的尝试来自普通的 HTTP 请求上下文。遇到“entry no longer available / no longer active”或嵌套 HMR 之类的瞬时错误时会做几次退避重试；最终仍失败时只记录警告日志，绝不阻塞模型相关操作。

### 在 DSH Desktop 0.3.0-rc.3 上的实际含义

在默认的 DSH Desktop 组合中，`compaction-basic` **并不是顶层 profile 行**。它嵌在每个 agent preset（`preset-standard`、`preset-ptc`、`preset-cordis` 等）的插件列表里，位于一个 `compaction` 分组中。DSH 的 ConfigEditor 只能寻址顶层 profile 行；这些嵌套条目没有活跃 fiber，插件无法编辑它们。插件会检测到这一点（`entry.fiber === undefined`），保持 preset 不变并静默返回——这在 DSH Desktop 0.3.0-rc.3 上是正常、预期的情况。**请不要期待自动策略在这些环境中生效。**

**变通办法：** 用本地模型**新开一个会话**。`MODEL_SWITCH_COMPACTION_FAILED` 发生在把已有（通常很大的）对话重新切换到上下文窗口很小的模型时；用本地模型新开的会话没有需要压缩的大段历史。如果某个会话切换已经失败，它之前的请求头不会被破坏；请改用本地模型的新会话。

### 高级用户的手动策略（可选）

如果你希望 DSH Desktop 上切换已有会话时也能压缩，可以在你使用的 agent preset 里，为 `compaction-basic` 插件手工添加对应的 `modelPolicies` 条目（在 Desktop profile 的补丁层中修改，例如 `preset-standard` → `plugins` → `compaction` 分组 → `compaction-basic` 条目；这是高级 profile 编辑，请先备份）。对于一个 `contextWindow = 8192`、`maxTokens = 1024` 的已安装模型，上面的公式给出 `headroomTokens = 1433`、`maxTokens = 1024`：

```yaml
# 示例：加在你所用 preset 内的 compaction-basic 条目下。
config:
  modelPolicies:
    - provider: local-models
      model: qwen3-1-7b        # 已安装模型的 id（见 models.json）
      thresholdRatio: 0.8
      headroomTokens: 1433
      retainRatio: 0.16
      maxTokens: 1024
```

`modelPolicies` 覆盖项是按 `(provider, model)` 精确匹配的路由；其余策略字段请按示例保留，同一条策略不要同时设置 `retainRatio` 与 `retainTokens`。这是 DSH `compaction-basic` 自身的配置，与本插件自己的配置无关；字段语义以 DSH `compaction-basic` 的文档为准。插件实现见 [`src/host/compaction.ts`](src/host/compaction.ts)。

## 已知限制

- **仅支持 DSH 0.3.0-rc.3。** 插件依赖该版本的 `llm`、`webServer`、`configEditor` 与客户端 slot API；其他 DSH 版本未经验证。
- **已有会话上的压缩。** 默认 DSH Desktop 组合（preset 内嵌 `compaction-basic`）会跳过自动策略桥；把已有的大对话切换到小上下文本地模型可能报 `MODEL_SWITCH_COMPACTION_FAILED`。请用本地模型新开会话，或按[压缩兼容](#压缩兼容)中的说明手动添加策略。
- **平台覆盖。** 只有 Windows 11 x64 + NVIDIA RTX 4060 8 GB 做过端到端验证。macOS/Linux 的运行时安装器有单元测试，并验证过真实 macOS 归档解压，但没有对应系统的真实端到端会话。一键安装只覆盖 Windows x64、Linux x64 与 macOS arm64/x64；其他目标需要 `runtime.executable`。只提供锁定的 Vulkan/CPU（以及 macOS 启用 Metal）构建，不包含 CUDA 资源。
- **仅文字。** 只支持 GGUF 文字模型：不支持图片/视觉/语音输入，不支持训练或微调；模型库会跳过 `mmproj` 投影文件，本地导入也会拒绝它。`inputModalities` 为 `['text']`。
- **仅公开仓库。** 1.0.1 无法下载受限（gated）或私有模型；请自行下载后导入文件。
- **没有逐模型的上下文编辑器。** `contextWindow` / `maxTokens` 在安装或导入时按配置固定（导入时若读取到原生 GGUF 上下文会取较小值）。UI 中每个模型只能切换对话模式。
- **不启用模型侧思考。** 生成的预设为每个 router 模型设置 `reasoning-budget = 0`，推理模型不会获得思考预算；如果某个构建仍然输出 reasoning 块，适配器仍会解析。
- **工具调用取决于模型。** 标准模式会发送 DSH 工具，但小模型可能忽略或误用；轻聊模式从不发送工具。
- **下载器限制。** 同时只下载一个任务；断点续传取决于源站是否支持 HTTP Range；大模型需要 `dataDir` 有足够空间；测试网络下 HF 直连不稳定而 ModelScope 可用（精选下载会自动回退）。
- **无自动更新 / 未发布到 npm。** 1.0.1 以 GitHub Release 归档包分发、本地安装；更新需重新安装。本版本未对设置页做逐像素的视觉验收（逻辑与文案测试覆盖）。
- **运行时锁定版本。** 托管运行时固定为 llama.cpp b13146，不保证兼容未来的 router API 变更；自定义构建请使用 `runtime.executable`。

## 数据目录

除非设置了 `dataDir`，所有内容都存放在 `$DSH_HOME/local-models`（通常是 `~/.dsh/local-models`）。这个目录在插件包之外，因此重装或升级插件不会删除模型与下载任务。

```text
<DSH_HOME>/local-models/
├─ models.json                  # 已安装模型登记表（来源、许可、文件路径、上下文、模式等）
├─ models/<modelId>/<files>     # 插件托管的下载模型；每个模型一个目录
├─ downloads/downloads.json     # 持久化的下载队列与任务状态
├─ partial/<taskId>/<n>.part    # 可续传的临时文件；成功/取消后移除
├─ runtime/llama-b13146/        # 安装的锁定 llama.cpp 运行时 + .dsh-runtime.json 标记
├─ runtime/models.ini           # 生成的 llama-server 预设（变更时重建，释放时移除）
├─ logs/plugin.log              # 插件启动与生命周期诊断
├─ logs/runtime.log             # llama-server router 的 stdout/stderr（约 4 MiB 轮转）
└─ logs/…                       # 其他按需创建的日志
```

- 托管下载的模型放在 `models/<modelId>/`；主文件与分片都记录在 `models.json` 中。
- 从本机路径导入的模型留在你放置的位置，只记录绝对路径，不复制字节；点「删除」**不会**删除原文件。
- `downloads/downloads.json` 位于 `downloads/` 子目录中，不在数据目录根部。重启后，进行中的任务会变为**已暂停**；点击「继续」会根据 `.part` 文件用 HTTP Range 接着下载。
- 在 DSH 中移除插件不会删除数据目录。要彻底清理，请先卸载插件，再手动删除数据目录（会删除所有已下载模型与运行时）。

Host 内部的模块划分、流程与 API 见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 开发与测试

```bash
npm ci
npm run build     # 清理、tsc（Host）、tsdown（浏览器客户端）
npm test          # 构建 + 通过 node:test 与 tsx 运行全部测试
npm run verify    # 包与发布前自检
```

- `npm test` 通过 `node --import tsx --test` 运行 `tests/` 下的 TypeScript 与 JavaScript 测试；不需要外网或 GPU。测试使用回环 mock HTTP 服务器与临时目录。运行时集成测试仅在 `DSH_LOCAL_MODELS_TEST_GGUF`（或 `DSH_TEST_GGUF`）指向真实 GGUF 且能找到可用 `llama-server` 时运行。
- `npm run typecheck` 只检查 Host 类型、不产出文件；`npm run test:unit` 不重新构建，直接跑测试。
- CI（`.github/workflows/ci.yml`）在 Ubuntu 与 Windows 上使用 **Node 24**：`npm ci` → `npm run build` → `npm test` → `npm run verify`。
- 不包含在 `npm test` 中的手动/联网检查：`npx tsx scripts/smoke-catalog.mjs`（真实目录搜索与可选小模型下载）、`node scripts/verify-runtime-manifest.mjs --live`（清单与 GitHub Releases 对账）、`node scripts/build-curated.mjs`（重新生成精选数据）。
- 构建布局、测试地图、发布步骤以及如何刷新精选/运行时锁定版本：见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)；贡献规则见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 常见问题

**这是 DeepSeek 官方插件吗？**
不是。这是一个独立社区插件；见[非官方声明与许可](#非官方声明与许可)。

**需要 API Key 或联网吗？**
本地模型不需要 API Key。下载模型和（如果本机没有）llama.cpp 运行时需要联网；之后对话完全在本机进行。只有使用 Hugging Face / ModelScope 在线来源搜索时才需要网络。

**支持 Ollama、LM Studio 或 node-llama-cpp 吗？**
不支持。1.0.1 只驱动 llama.cpp 的 `llama-server`（由插件安装，或你自行指定），并使用它的 router API。不支持进程内推理或其他运行时。

**哪些 llama-server 构建可用？**
任何支持 `--models-preset` 以及 `/models/load`、`/models/unload` router 端点的构建。b12823 已用于真实加载/对话；b13146 已安装并通过 `--version` 验证。缺少 router API 的旧版本可能被探测到，但无法用于启动模型。

**把本地模型切换进来时报 `MODEL_SWITCH_COMPACTION_FAILED` 怎么办？**
DSH 的 `compaction-basic` 默认保留 65536 token 的 headroom，小上下文本地模型放不下。只有当 profile 中存在顶层、活跃且 DSH 配置编辑器可寻址的 `compaction-basic` 行时，插件才能写入有效的逐模型策略；DSH Desktop 0.3.0-rc.3 把压缩嵌在 agent preset 里，因此那里会安全跳过自动策略桥。**请用本地模型新开会话**（或按[压缩兼容](#压缩兼容)手动添加 `modelPolicies`）。

**模型文件在哪？卸载插件会删掉它们吗？**
全部在 `$DSH_HOME/local-models`（或 `dataDir`）下；导入的模型留在原位置。卸载插件不会删除该数据目录。

**Hugging Face 搜索或下载失败怎么办？**
本次发布测试的网络下直连 huggingface.co 不稳定，而 ModelScope 可用。请把来源切换为 **ModelScope**，或设置 `HF_ENDPOINT` 指向兼容镜像后重启 DSH。精选模型在主来源失败时会自动尝试另一个锁定来源；设置 `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` 可让 ModelScope 优先。

**可以使用视觉模型（mmproj）或图片输入吗？**
不可以。1.0.1 只支持文字：`inputModalities: ['text']`，不支持图片输入；模型库会跳过 `mmproj` 文件，本地导入也会拒绝 `mmproj` 文件。语音与训练同样不包含在内。

**为什么受限（gated）模型不能下载？**
1.0.1 只支持下载公开仓库。请在模型页面接受许可并自行下载文件，再用 **添加模型 → 导入本机文件** 导入 `.gguf`。

**可以修改已安装模型的上下文窗口吗？**
上下文窗口在安装模型时写入（下载使用 `config.contextWindow`，默认 8192；导入时若读取到 GGUF 头中的原生上下文，则取较小值）。请在下载前修改配置，或在 DSH 停止时直接修改 `models.json` 中记录的值。UI 提供逐模型的**模式**切换；1.0.1 没有逐模型的上下文编辑器。

**刚下载的模型为什么在模型选择器里看不到？**
已安装模型会通过 DSH 的 `llm/models-updated` 事件通知刷新，选择器应自动更新。如果看起来没有刷新，请重新打开选择器或重启 DSH。同时确认「插件」页面中该 bundle 已启用、`local-models` 行正在运行。

**模型会一直占着显存吗？**
不会。router 是按需启动的，`maxLoadedModels` 默认是 1；点击「关闭」会卸载模型并释放显存。插件释放时会清理 router 进程，停止/重启 DSH 也会回收整棵进程树。

**在哪里反馈问题或提功能建议？**
请使用本仓库的 [Issue 模板](https://github.com/LCCYDWSTW/dsh-local-models/issues/new/choose)。安全问题请通过 GitHub Security Advisories 私下报告；见 [SECURITY.md](SECURITY.md)。

## 非官方声明与许可

`dsh-local-models` 是独立的社区项目，与 DeepSeek、Hugging Face、ModelScope、llama.cpp 项目及任何模型发布方均**无隶属、背书或支持关系**。模型家族与服务名称仅用于标识。

- 插件源码采用 **MIT 许可**——见 [LICENSE](LICENSE)。
- 本仓库与安装包**不包含任何模型权重**。权重与 llama.cpp 运行时均从原始来源按其自身许可证与条款下载；见 [NOTICE](NOTICE) 以及每个模型显示的许可链接。
- llama.cpp 采用 MIT 许可；`fflate` 采用 MIT 许可。依赖的完整声明见 [NOTICE](NOTICE)。

使用本项目时，请自行遵守所下载模型的许可证、使用条款，以及获取模型所使用服务的条款。
