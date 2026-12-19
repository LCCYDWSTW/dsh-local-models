# dsh-local-models

在 DeepSeek Harness 里搜索、下载、运行并对话本地 GGUF 模型——直接使用原生的模型选择器。

[English](README.md) · [架构说明](docs/ARCHITECTURE.md) · [开发指南](docs/DEVELOPMENT.md) · [参与贡献](CONTRIBUTING.md) · [安全策略](SECURITY.md) · [更新日志](CHANGELOG.md)

[![CI](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml/badge.svg)](https://github.com/LCCYDWSTW/dsh-local-models/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **独立社区插件。** 与 DeepSeek、Hugging Face、ModelScope、llama.cpp 项目及任何模型发布方均无隶属、背书或支持关系。详见[非官方声明与许可](#非官方声明与许可)。

## 这是什么

`dsh-local-models` 为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）增加一个 **设置 → 本地模型** 页面，并注册一个名为 `local-models` 的原生 DSH LLM Provider。在这个页面里，你可以搜索内置的锁定精选、Hugging Face 或 ModelScope，选择量化版本并断点续传下载、校验；也可以导入本机已有的 `.gguf` 文件；下载完成后，在插件托管的 llama.cpp `llama-server` 运行时上启动或关闭模型。自 **1.2.0** 起还支持**本地视觉 GGUF 模型**：带配套视觉投影文件（`mmproj`）的模型可以在普通 DSH 对话里接收图片附件，并在这台电脑上完成识图。**1.2.1** 新增只下载的**附加下载套件**任务，用于社区 Qwen4-35B-A3B Strata 8GB 方案——它出现在下载任务列表里，但不是模型（见[附加下载套件](#附加下载套件)）。**1.2.2** 修正在线大小与显存提示：在线大小是整仓合计，标为 **仓库合计 / Repo total**，不再当成单文件显存警示；Qwen4 Engram 行改用 **全量载入 / Full load** 口径（见[最小显存/内存估算](#最小显存内存估算)）。同时新增 `hfEndpoint` 设置，便于使用 Hugging Face 镜像。**1.3.0** 新增自定义模型整理（分类、显示名称、选择器可见性与默认思考档位）、**Qwen4 思考档位选择器**、仅 Qwen4 的**低内存运行时预设**，以及要求至少 32K 上下文的**标准模式保护**。**1.3.1** 增加 Qwen3.5 的两态 **关 / 开** 思考开关（通过 `chat_template_kwargs.enable_thinking`），与 Qwen4 的四档并存，并把 Qwen3.5 的思考预算上限设为 512 token。

已安装的模型通过 DSH 自己的 LLM 注册表暴露，因此会自动出现在输入框下方的原生模型选择器以及 `/model` 菜单里——没有另一套聊天窗口。对话与图片附件只会发送给本机的运行时：使用本地模型不需要云端 API Key，插件也不收集任何遥测数据。

插件是一个 DSH **bundle**：Host 端注册 LLM 适配器和设置页 API，浏览器端只注册一个设置分区。模型权重、视觉投影文件、llama.cpp 运行时以及可选的附加套件文件都不会放在本仓库或 npm 包里，只会在需要时下载。

## 功能特性

- **设置页**——「模型库 / 已安装 / 添加模型」三个标签页，实时显示引擎和硬件状态、下载任务进度，支持中英文界面，并适配浅色/深色主题。已安装页顶部保留进行中的下载任务；已完成记录折叠进可展开的摘要，移除记录不会删除模型文件。
- **模型整理（1.3.0）**——用户自定义的分类（不预置任何分类）按显示顺序保存在 `models.json` 中。已安装页按分类标题分组，并提供内联的**管理分类**（创建/改名/删除；删除只解除模型归属，不删除模型或文件）。每张卡片有一键**分类 chip** 和直接可见的**在模型选择器中显示**复选框；**整理** 中可编辑显示名称（1–80 字符）以及 Qwen4 的默认思考档位。原生选择器会省略 `showInSelector: false` 的模型，按保存的分类顺序排序（未分类最后，再按 store 顺序），并用 DSH 原生中性徽标显示分类。分类改名会移动其中模型；分类名 1–32 字符，`未分类` / `uncategorized` / `ungrouped` 为保留名。隐藏的模型仍保持安装，已有会话仍可解析。详见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)。
- **内置精选目录**——10 个锁定 GGUF 模型，覆盖文字与视觉：Qwen、DeepSeek、Llama、Gemma、Mistral、Phi、gpt-oss，外加两个来自 `ggml-org` 的视觉模型（`Qwen2.5-VL-3B-Instruct`、`SmolVLM-256M-Instruct`）。其中 3 个在推荐量化下小于 1 GB；两个视觉条目的推荐大小已计入配套 `mmproj`。每个精选文件都锁定到具体提交、字节大小与 SHA-256；每个精选条目同时锁定 Hugging Face 与 ModelScope 两个来源（两边文件集合、大小与哈希必须一致），主来源失败时会自动切换备用来源。
- **在线搜索**——搜索 Hugging Face / ModelScope 公开仓库（支持文字与视觉：接受 `image-text-to-text` / `visual-question-answering` 流水线的 GGUF 仓库），查看仓库中的 GGUF 文件，按量化分组（包括多分片；视觉量化会列出并计入自动配对的 `mmproj`），用紧凑的「发布者」下拉筛选当前结果，下载前即可查看许可证信息。结果与详情会显示**发布者**（仓库所有者）、**原厂官方 / 第三方社区**徽标，以及与原厂不同时的原厂提示；下方附有简短来源图例。详见[如何看原厂、官方与第三方/社区上传](#如何看原厂官方与第三方社区上传)。「视觉 / Vision」徽标仅表示带配套视觉投影，与来源无关。
- **来源标识（1.2.0）**——每个目录结果都会区分：模型原厂（`modelVendor`）、仓库发布者（`publisher`，即 owner/上传账号）与发布者类型（`publisherKind`）：只有发布者是该原厂已知官方账号时才标 `official`，其余一律 `community`（第三方量化、团队/实验室、个人及未识别品牌）。「发布者」下拉对所有来源都按仓库 owner 过滤。这些是插件内置识别规则，不是平台认证，也不是质量评级。
- **大小范围与显存提示（1.2.0，1.2.2 修正）**——估算只使用「模型范围」的大小：精选结果卡/详情用推荐量化的大小（含配对 `mmproj`），每个量化行用该变体自身的大小。在线搜索/详情的大小是仓库所有量化与文件的合计（`sizeScope: 'repo'`），显示为 **仓库合计 / Repo total** 并带说明 tooltip，绝不会据此显示超限警示。Qwen4 Engram / 超稀疏 MoE 行标为 **全量载入 / Full load**（信息性提示，不是最低显存警示）。详见[最小显存/内存估算](#最小显存内存估算)。
- **附加下载套件（1.2.1）**——只下载的预设可以像模型一样出现在同一个任务列表里，但不会成为模型。目前唯一的预设是 **Qwen4-35B-A3B Strata 8GB 套件**：6 个锁定文件（35,580,272,742 字节，约 33.14 GiB）——Unsloth `UD-IQ4_XS` 两分片、`MTP` `Q8_0` draft 头、`mmproj-F16`，以及 Strata Windows CUDA 13 引擎归档与安装包——下载到 `<dataDir>/qwen4-8gb-strata/`。启动时若预设目录已存在，会一次性接入为任务；已完成文件跳过，未完成文件用 HTTP Range 续传，所有文件都按锁定的字节大小 + SHA-256 校验（不要求 `GGUF` magic）。套件文件不会被移动到 `models/`，也不会出现在模型选择器里。详见[附加下载套件](#附加下载套件)。
- **安全、可续传的下载**——重启后仍保留任务；HTTP `Range` 断点续传（校验 `206`，若源站返回 `200` 则只重新下载该文件）；暂停/继续/取消/重试/移除；模型文件校验大小、SHA-256 与 `GGUF` 文件头；手动跟随重定向并只对同源请求携带鉴权；另支持可选 SHA-256 的直链下载。视觉量化是多文件下载：主模型与配对的 `mmproj` 会一起下载、校验并安装。模型下载之间一次只跑一个；附加下载套件使用单独的一条传输通道，只按精确大小 + SHA-256 校验。
- **托管 llama.cpp 运行时**——一键安装锁定的官方 llama.cpp **b13146**（Windows x64、Linux x64、macOS arm64/x64）：资源地址、字节大小与 SHA-256 均来自固定清单，校验通过后才解压；zip/tar.gz 安全解压，暂存目录原子替换，无需管理员权限。也可以使用已有的 `llama-server`（自动探测或手动配置）；b12823 用于 1.2.x 的加载/对话，b13146 用于 1.3.0 的 Qwen4 与 Qwen3.5 实测以及 1.3.1 的 Qwen3.5 思考实测。Qwen4 需要支持 Qwen4 的构建。
- **Router 生命周期**——单个惰性启动的 `llama-server` router 为全部已安装模型服务；支持启动/关闭模型、模型变更后重载预设、首次对话按需加载、轮询状态，以及确定性地归还显存（连同完整子进程树一起回收）。
- **原生 LLM 适配器**——流式文本、推理内容、工具调用/结果与 token 用量；即使发生错误或取消，也保证以恰好一个 `finish` 结束。
- **本地视觉 GGUF**——带配套 `mmproj` 视觉投影的 GGUF 模型可以像文字模型一样下载或导入。此时适配器声明 `inputModalities: ['text', 'image']`；DSH 把图片附件交给插件，插件通过本机附件服务生成请求图（最长边 ≤ 1280 px、总像素 ≤ 1280×1280、硬上限 4 MiB / 目标 3 MiB），再以 `image_url` data URL 发给回环地址的 llama-server。图片不会上传到云端。只有带配套投影文件的模型才开放图片输入；纯文字模型保持原有行为，仍把图片投影为占位文本。
- **轻聊与标准模式**——「轻聊」只发送精简人设和纯文本对话，不发送工具定义，适合小模型；「标准」发送 DSH 的完整系统提示、工具定义与工具调用记录，适合能力较强的模型执行 Agent 任务。自 **1.3.0** 起，标准模式要求至少 **32K** 上下文：8K/4K 模型的 **标准** 按钮会被禁用并显示 `标准模式需 ≥32K 上下文`；API 用 `STANDARD_MODE_CONTEXT_TOO_SMALL` 拒绝 `setMode: 'standard'`；旧的上下文不足的 `standard` 记录会在加载时回退为 `light`。超长提示在 HTTP 与 SSE 错误路径都会得到可操作的中文提示。
- **思考档位与低内存预设（1.3.0；Qwen3.5 于 1.3.1 加入）**——Qwen4 模型会显示 DSH 原生思考选择器，提供四档（**关 / 低 / 中 / 高** → `reasoning_effort` `none` / `low` / `high` / `xhigh`；模板拒绝原始 `medium`，所以 **中** 映射为 `high`）。Qwen3.5 模型显示两态 **关 / 开** 开关，通过显式的 `chat_template_kwargs.enable_thinking`（`false` / `true`）发送，默认关——因为 b13146 的模板/服务端默认是开；两个家族都可为每个模型保存默认档位。Qwen3-VL 及其他未验证家族不会得到假的选项。生成的预设对 Qwen4 使用 `reasoning-budget = -1`，对 Qwen3.5 使用 `512`（在默认 1024 token 回复中给答案留出空间），其余为 `0`。Qwen4 还会得到仅 Qwen4 的低内存放置策略（`mmap`、惰性加载、嵌入表覆盖到 CPU、`n-cpu-moe = 41`、`fit`、q8_0 KV 缓存、`parallel = 1`）；作者用 b13146 在 8 GB 显存 / 15.2 GB 内存的笔记本上加载了 Qwen4-35B-A3B UD-IQ2_XXS。Qwen4 需要支持 Qwen4 的运行时（b13146；b12823 会报 `unknown pre-tokenizer type: 'qwen4'`）和用户自行安装的模型。详见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)。
- **本机文件按路径导入**——只登记已有 `.gguf` 的绝对路径，不复制、不移动文件。视觉模型还可填写配套 `mmproj` GGUF 的绝对路径；删除模型只移除登记记录，原文件不受影响。
- **压缩兼容（有前提）**——当当前 profile 中存在顶层、活跃且 DSH 配置编辑器可寻址的 `compaction-basic` 行时，插件会 best-effort 地为自己 Provider 维护 `compaction-basic` 的逐模型策略。DSH Desktop 0.3.0-rc.3 把压缩嵌在 agent preset 里，配置编辑器无法寻址，因此插件会安全跳过；此时把已有的大对话切换到小上下文本地模型仍可能报 `MODEL_SWITCH_COMPACTION_FAILED`——**请为本地模型新开一个会话**。详见[压缩兼容](#压缩兼容)。
- **隐私优先**——推理（包括提示词与请求图片）只绑定回环地址，每次 router 启动都使用新的随机 API Key；设置页 API 走 DSH 自带的同源鉴权路由；无遥测；Token 不会随重定向发送。

## 环境要求与已验证范围

- **DeepSeek Harness 0.3.0-rc.3**——`engines.dsh: ^0.3.0-rc.3`。其他 DSH 版本可能可用，但未经验证。
- **Node.js ≥ 22.19** 为包声明的运行要求；CI 与已验证的构建使用 **Node 24**。
- 受运行时安装器支持的 64 位平台（见下表），或自行准备兼容的 `llama-server`。
- 通过命令行安装插件时需要 **pnpm**（DSH Desktop / Web 的「插件」页使用 DSH 自带的包管理器）。
- 支持 **GGUF 文字模型**与**带配套 `mmproj` 投影文件的视觉 GGUF 模型**（前提是 llama.cpp 支持该架构）。1.3.1 不包含音频/视频输入、图片编辑或生成、训练或微调。
- **附加下载套件（1.2.1）** 只负责下载；目前唯一的预设包含 Strata Windows CUDA 13 套件文件，但插件不安装、不运行 Strata，也不会通过 `llama-server` 加载套件文件。（另外，1.3.0 可以通过普通运行时运行用户自行安装的 Qwen4 GGUF，如 UD-IQ2_XXS——见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)。）详见[附加下载套件](#附加下载套件)。

**已在真实应用中验证**

- **Windows 11 x64 + NVIDIA GeForce RTX 4060 Laptop GPU（8 GB 显存）**、DSH Desktop 0.3.0-rc.3，通过真实插件 API 验证：插件从本机绝对目录安装并启用；「本地模型」设置分区成功实时注册；精选目录完整显示 10 个条目；真实 ModelScope 搜索成功；本机 Qwen3-1.7B GGUF 按路径导入，并在托管的 `llama-server` router（b12823）上完成启动 → 对话 → 关闭；精选 Qwen2.5-0.5B-Instruct（491 MB）经 ModelScope 回退下载成功，并通过大小、SHA-256 与 GGUF 校验；暂停/继续与模式切换可用；删除外部导入后原文件保留，重新导入成功。锁定的 b13146 运行时安装成功并通过 `--version` 校验；**b12823**（`$DSH_HOME/tools/llama-b12823`）用于 1.2.x 的实际加载/对话。1.3.0–1.3.1 中，**b13146**（`<dataDir>/runtime/llama-b13146`）用于下文 Qwen4 与 Qwen3.5 的实测。
- **真实视觉推理（仅 SmolVLM）**——在同一台 Windows 11 + RTX 4060 8 GB 机器上，**b12823** 通过真实的 runtime 预设（`mmproj = …`）与 `POST /v1/chat/completions` 加载了 `SmolVLM-256M-Instruct-Q8_0.gguf` 与 `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf`。对一张红底、写有 **42** 的图片，模型回答 **“42”**、背景回答 **“Red”**；纯文本对话也正常。加载后约占用 **393 MiB** 显存（Windows 任务管理器口径），卸载后回到约 **10 MiB**。**Qwen2.5-VL-3B-Instruct 本轮没有做真机识图验证**——只在两个源上锁定了元数据与文件，格式相同。
- **附加下载套件接入（仅下载）**——在同一台 Windows 11 x64 机器上，已存在的 `<dataDir>/qwen4-8gb-strata/` 目录在插件重载时被接入为任务 `bundle-qwen4-strata-8gb`；日志显示 `已接入附加下载任务：Qwen4-35B-A3B · Strata 8GB 套件（6 个文件）`。套件任务与一个 Qwen4 Q4_K_M 模型下载同时进行（一条模型通道 + 一条套件通道）。检查时 6 个文件中已完成 2 个——引擎归档与安装包，二者 SHA-256 均与锁定值一致——MTP 文件已通过 HTTP Range 续传并持续增长。这只验证了下载/校验任务：套件没有被运行，也没有从套件安装任何模型。
- **Qwen4 实测与思考档位检查（1.3.0）**——在同一台 Windows 11 + RTX 4060 8 GB 机器上（15.2 GB 内存、Vulkan），**b13146** 使用新的低内存预设，在 4096 token 上下文里加载 **Qwen4-35B-A3B UD-IQ2_XXS**（两分片，排除 `mmproj` / 纯文字）并成功回复。直接加载约 **33 秒**、显存约 **4.1 GiB**；短冷请求含加载约 **48 秒**，第二次短请求热态 **1.1 秒**。同一运行时/模型的思考检查：`none` 不产生推理，`low` 与 `high` 产生推理，直接发送 `medium` 返回 **HTTP 400**（模板接受 `low` / `high` / `xhigh`），因此 **中** 映射为 `high`。**Qwen3-VL** 的模板报告 `supports_reasoning_effort=false`，切换 `enable_thinking` 也不产生推理，因此不提供思考档位。这些是本机实测，不是对每台 8 GB 机器的保证；30 GB 的 UD-IQ4_XS 套件在这里无法运行。
- **Qwen3.5 实测（1.3.0）**——用 b13146、8K 上下文并带 `mmproj`，`Qwen3.5-9B`、`Qwen3.5-4B`（unsloth Q4_K_M）以及 `Huihui-Qwen3.5-9B-abliterated`、`Huihui-Qwen3.5-4B-abliterated`（mradermacher Q4_K_M）都成功加载并回复 **“在”**；加载时间约 46 秒 / 10 秒 / 39 秒 / 9 秒。它们通过插件在本机安装，**没有随包内置**。这只是轻聊实测；标准模式与思考档位在 1.3.0 没有为它们验证（思考档位于 1.3.1 加入并实测，见下文）。
- **Qwen3.5 思考实测（1.3.1）**——在 **Qwen3.5-4B 官方版** 上，用 b13146、**4096-token 测试上下文**并带 `mmproj`，思考预算 512、`max_tokens` 1024：`enable_thinking: true` 配合提示“用一句话解释为什么天空是蓝色的。”，9.5 秒完成，`finish_reason = stop`，产生 1,816 字符的 `reasoning_content` 与完整的 43 字符最终答案；`enable_thinking: false` 约 0.8 秒给出简短直接回答，不产生推理。没有预算上限时，无限思考耗尽了默认 1024 token 回复（`finish_reason = length`、约 3,467 字符 `reasoning_content`、content 为空）。本机安装的四个 Qwen3.5 GGUF 模板（`Qwen3.5-9B`、`Qwen3.5-4B` unsloth；`Huihui-Qwen3.5-9B-abliterated`、`Huihui-Qwen3.5-4B-abliterated` mradermacher）都已检查：全部包含 `enable_thinking`，均不包含 `reasoning_effort` / `supports_reasoning_effort`。开/关的实机思考测试只在 **Qwen3.5-4B 官方版** 上做过；其余三个由模板检查与同家族推断覆盖。Qwen3.5 仍未随包内置（上文 1.3.0 的四模型轻聊实测仍是 8K 上下文测试）。
- **真实搜索结果上的来源分类**——对反馈中的 `Qwen4-35B-A3B` 案例做了真实搜索复核：来自 `unsloth`、`ggml-org`、`strata-engine`、`liu19750505`、`ISTA-DASLab`、`ukisai` 的仓库都识别为 `modelVendor: Qwen` 且 `publisherKind: community`；只有 `Qwen/...` owner 才会是 `official`。同理 `unsloth/gemma-3-1b-it-GGUF` → Google/community，`google/gemma…` → official，`ggml-org/SmolVLM…` → Hugging Face/community，`HuggingFaceTB/SmolVLM…` → official。精选 10 条中只有两个 `Qwen/...` 条目是 `official`，其余 8 条为 `community`。
- 自动化测试默认离线运行，使用本机回环 mock 服务器（另有需要真实 GGUF 与 `llama-server` 的可选集成测试）。在该 Windows 机器上，测试套件共 **186 项**（1.3.0 的 184 项 + 1.3.1 新增 2 项）。最近一次本地运行没有设置测试 GGUF 环境，结果为 **184 项通过 + 2 项跳过，0 项失败**——两个跳过项都是可选的真实 runtime 集成测试（`tests/runtime.test.ts`、`tests/vision.test.ts`）。不声称 186/186 全部跑通。1.3.0 的 5 个测试位于 `tests/adapter-raw.test.ts`（分类排序、隐藏模型省略、徽标、Qwen4 思考选项）、`tests/history.test.ts`（`reasoning_effort` 映射）、`tests/runtime-unit.test.ts`（Qwen4 预设）与 `tests/store.test.ts`（分类/元数据持久化；32K 标准模式回退）。1.3.1 新增 `tests/adapter-raw.test.ts` 共 33 项（Qwen3.5 的关/开选项与已保存的开默认值）与 `tests/history.test.ts` 共 15 项（Qwen3.5 `enable_thinking` 映射、默认显式 `false`），并扩展了 `tests/runtime-unit.test.ts`（17 项）的预设测试以覆盖 Qwen3.5 的 `reasoning-budget = 512`（测试数不变）。`tests/catalog-parse.test.ts`（19）、`tests/client.test.mjs`（28）、`tests/downloads.test.ts`（18）、`tests/store.test.ts`（5）与 `tests/provenance.test.ts`（7）没有变化。真实视觉验证仍是上文所述 1.2.1 的 SmolVLM 运行。
- 设置页 UI 有客户端逻辑与文案测试覆盖；本版本不声称做过逐屏、逐像素的视觉验收，包括没有目视检查输入框里的思考选择器。

**未做端到端验证的部分**

- **macOS 与 Linux** 没有在对应系统的真机上跑完整应用流程。它们的运行时安装流程有单元测试覆盖，并验证过真实 macOS 归档的解压，但没有在对应系统上完成完整的应用/对话验证。
- 除清单内资源之外的其他 GPU 后端（例如 CUDA 构建）以及 Ollama、LM Studio、node-llama-cpp 等其他运行时没有接入。你可以把 `runtime.executable` 指向其他支持 router API 的 `llama-server` 构建。
- **附加的 Qwen4 Strata 套件在 1.3.1 中仍没有实际运行。** 插件只负责接入、下载与校验；没有做 Strata 安装或基准复现，其引擎/安装包也没有运行。另外，Qwen4-35B-A3B **UD-IQ2_XXS**——用户自行安装的两分片 GGUF，排除投影文件后为纯文字——已通过插件用 b13146 加载并回复（见上文）。套件里 30 GB 的 UD-IQ4_XS 在本机无法运行。上游基准使用的硬件（8 GB 显存 + 32 GB 内存 + NVMe + Strata 0.1.74）不是对本仓库测试机器或 15 GB 内存机器的性能声明。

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

> **1.3.1 通过 GitHub Release 分发，不在 npm 上。** 发布工作流会把插件打包并作为 GitHub Release 附件上传，不需要 npm token。当前无法仅凭包名从 npm 源安装。

安装入口就是 DSH 自己的 **插件** 页面（DSH 0.3.0-rc.3：侧边栏 → **插件** → **添加插件**；英文界面：**Plugins** → **Add plugin**）。对话框会先读取你填入的包说明，再用 pnpm 安装，因此插件会成为 DSH profile 的依赖，而不是手工拷贝进去的文件夹。

### 方式 A——GitHub Release 归档包（推荐）

1. 打开 [Releases](https://github.com/LCCYDWSTW/dsh-local-models/releases) 页面，下载本次发布的附件：
   - `dsh-local-models-1.3.1.tgz`——由 `npm pack` 生成的安装包（已包含构建好的 Host 与浏览器端文件）；
   - `SHA256SUMS.txt`——归档包的 SHA-256 校验值。
   可选校验：Linux/macOS 运行 `sha256sum -c SHA256SUMS.txt`；PowerShell 运行 `Get-FileHash .\dsh-local-models-1.3.1.tgz -Algorithm SHA256` 后核对。
   安装请使用 Release `.tgz`。GitHub 自动生成的「Source code」压缩包只是仓库快照，并不是 CI 为本次发布构建并验证的产物。
2. 在 DSH 中打开侧边栏的 **插件** 页面，点击 **添加插件**。
3. 在「包名或地址」中填入下载文件的**绝对路径**，例如 `C:\Users\you\Downloads\dsh-local-models-1.3.1.tgz` 或 `/home/you/Downloads/dsh-local-models-1.3.1.tgz`，然后点击 **安装**。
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
dsh plugin --profile web add "C:\Users\you\Downloads\dsh-local-models-1.3.1.tgz"
# 或已构建的源码目录：
dsh plugin --profile web add "C:\dev\dsh-local-models"
```

请使用你实际启动的 profile 名（直接执行 `dsh web` 时就是 `web`）。**DSH Desktop 用户请使用应用内的「插件」页面**：桌面端 profile 由应用自己管理。通过命令行安装时，要求 `pnpm` 在 `PATH` 中；Web/Desktop 的插件管理器会提供自己的包管理器。

### 安装方式的实际核实情况

- 在 DSH 0.3.0-rc.3（Desktop）中，插件以 **本机绝对目录** 的方式安装并启用在 desktop profile 中，记录为 `link:` 依赖。
- 0.3.0-rc.3 插件管理器的「添加插件」对话框接受包名、Git 地址、tarball 与绝对本地路径；其 spec 解析器（接受本地 `.tgz` 路径、tarball URL 和 Git URL）在编写本指南时已核对。
- **直接从 Git URL 安装没有在 1.3.1 上实际验证过。** 由于 1.3.1 不在 npm 上，也无法通过 npm 源安装。为了使用最稳妥的路径，请用方式 A 的本地 `.tgz` 路径或方式 B 的本地目录。

### 验证与更新

- 「插件」页面应显示 `dsh-local-models` 1.3.1 已启用，`local-models` 行正在运行。
- 更新方式：在「插件」页面卸载后，安装新版本的 Release `.tgz`（或重新添加构建后的目录）。模型、下载任务与运行时都在插件包之外，重装不会丢失。
- 卸载方式：在「插件」页面移除插件即可。数据目录**不会**自动删除——如果要连权重与运行时一起清理，请参考[数据目录](#数据目录)。

## 首次使用

1. 打开 **设置 → 本地模型**。页面顶部会显示检测到的硬件、引擎状态与数据目录。
2. **准备推理引擎。** 如果没有找到 `llama-server`，页面横幅会提供 **安装运行时**：它会从 GitHub Releases 下载适用于当前平台的锁定 llama.cpp **b13146** 资源，校验字节大小与 SHA-256 后安全解压到 `<dataDir>/runtime/llama-b13146/`，随后自动识别——不需要管理员权限，也不需要重启 DSH。如果当前网络无法访问 GitHub Releases，可以自行安装 llama.cpp（b12823 用于 1.2.x 的加载/对话；锁定的 b13146 用于 1.3.0–1.3.1 的 Qwen4 与 Qwen3.5 实测），再设置 `runtime.executable` 或 `DSH_LLAMA_SERVER`，然后点击 **重新检测**。
3. **选择模型。** 在 **模型库** 中选择 **精选**（离线、锁定）、**Hugging Face** 或 **ModelScope**；按发布者筛选（结果中有多个发布者时出现紧凑的下拉框），打开结果查看许可证，选择量化版本（推荐项会标注），然后点击 **下载**。支持视觉的仓库与模型会带小「**视觉**」徽标；视觉量化行会注明包含配套视觉投影文件，并显示合计大小。
4. **等待下载完成。** 任务会出现在 **已安装** 标签页。模型下载同时只进行一个；附加下载套件有独立通道（见[附加下载套件](#附加下载套件)）。可以暂停、继续、取消、重试或移除。任务状态会持久化；DSH 重启后，被中断的任务会恢复为「已暂停」，可继续下载。每个文件都通过大小、SHA-256（已知时）与 `GGUF` 文件头校验后，模型任务才会完成——包括主模型，以及视觉量化自动配对的 `mmproj`。附加下载套件只按精确字节大小与锁定的 SHA-256 校验，不会被安装为模型。随后已完成记录会折叠进可展开的摘要；移除记录不会删除模型文件。
5. **加载模型。** 在「已安装」卡片上点击 **启动** 可预加载；也可以直接去模型选择器里选中它——首次请求会按需加载。点击 **关闭** 会卸载模型并释放显存。默认同时只保留一个已加载模型（`maxLoadedModels`）。
6. **开始对话。** 在输入框下方的模型选择器或 `/model` 菜单中选择该模型。它位于 `providerName` 指定的分组下（默认「本地模型」；想要英文分组名可在配置中改成 `Local models` 等）。
7. **选择对话模式。** 每个模型可在「已安装」卡片上切换 **轻聊** / **标准**。轻聊只发送精简人设和纯文本的用户/助手消息，不发送工具；标准发送 DSH 的完整指令、当前工具定义，并映射工具调用与结果。默认是轻聊，对上下文较小或能力较弱的模型更稳妥。**标准模式要求模型至少有 32K 上下文**；8K/4K 模型的按钮会被禁用并显示 `标准模式需 ≥32K 上下文`。
8. **整理模型并调整思考档位（1.3.0；Qwen3.5 于 1.3.1 加入）。** 在「已安装」页使用 **管理分类** 创建/改名/删除分类（删除分类只会解除模型归属，不删除任何东西）。每张卡片有一键分类 chip 和 **在模型选择器中显示** 复选框；**整理** 中可编辑显示名称，以及 Qwen4 与 Qwen3.5 的默认思考档位。Qwen4 模型会在输入框的模型选择器中提供原生思考档位选择（**关 / 低 / 中 / 高**），Qwen3.5 模型提供 **关 / 开**。详见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)。
9. **添加其他模型。** **添加模型** 页可以导入本机已有的 `.gguf` 文件（只登记路径，不复制也不删除）；通过 `http(s)` 直链下载（可附自己的 SHA-256）；或输入 Hugging Face / ModelScope 的仓库 ID，查看其中的 GGUF 文件后选择量化版本。导入本机视觉模型时，还要在可选的「视觉投影文件（mmproj）路径」一栏填入投影文件的绝对 `.gguf` 路径。直链一次只下载一个文件，无法附带 `mmproj`；视觉模型请使用仓库下载或本机导入。
10. **视觉（图片输入）。** 在输入框的模型选择器里选择视觉模型（它声明接受 `['text', 'image']`），然后照常附加图片。插件会通过 DSH 的附件服务读取附件，生成请求图（最长边 ≤ 1280 px、总像素 ≤ 1280×1280、硬上限 4 MiB / 目标 3 MiB），再以 `image_url` data URL 发给回环地址的 llama-server。图片不会离开这台电脑。纯文字模型不会有这个能力，图片仍显示为占位文本。视觉模型必须有配套且兼容的 `mmproj`；缺少投影文件时会以明确的加载/不支持内容错误失败，而不是猜测处理。

> **提示：** 模型下载可能有好几个 GB，磁盘空间不足时无法完成。`models/`、未完成的 `partial/` 以及安装的运行时都位于页面显示的数据目录下；可以在配置里把 `dataDir` 换到其他磁盘。

## 模型整理与 Qwen4 思考档位（1.3.0）

*（Qwen3.5 的 关 / 开 思考开关于 1.3.1 加入；本节其余内容来自 1.3.0。）*

### 模型整理

整理信息是保存在 `models.json` 中的本地元数据；**不会预置任何分类**（新文件的 `categories` 为 `[]`）。在「已安装」页使用 **管理分类** 创建、改名或删除分类，然后在每张卡片上给模型指定分类。

- **持久化** — `models.json` 顶层保存按显示顺序排列的 `categories: string[]`；每个模型可以有 `category?: string`、`showInSelector?: boolean` 与 `reasoningDefault?: 'off' | 'low' | 'medium' | 'high'`。没有这些字段的旧文件继续有效，加载时 `categories` 为 `[]`，默认在选择器中显示、思考为关。
- **规则** — 分类名去除首尾空白后为 1–32 个字符；`未分类`、`uncategorized`、`ungrouped` 为保留名称；重名（不区分大小写）会被拒绝。分类改名会移动其中所有模型；删除分类只会把模型移回「未分类」，模型与文件都保留。显示名称去除首尾空白后为 1–80 个字符，且不能包含控制字符。
- **已安装页** — 卡片按分类标题分组，未分类排在最后。每张卡片有一键**分类 chip**（不再使用下拉框）和直接可见的**在模型选择器中显示**复选框；**整理** 中提供显示名称编辑，以及 Qwen4 与 Qwen3.5 的默认思考档位。
- **原生模型选择器** — `showInSelector: false` 的模型会被省略；其余按保存的分类顺序排列（未分类最后，再按 store 顺序），并在模型名旁显示 DSH 原生的中性分类徽标。隐藏的模型仍保持安装，`resolveModel` 仍能为已有会话解析它们。
- **下载记录** — 进行中的任务保留在顶部；已完成记录折叠进可展开的「已完成 N 条下载记录」摘要。移除记录绝不会删除模型文件。

### 思考档位（Qwen4 与 Qwen3.5）

两个已验证的家族会通过 `LlmResolvedModelInfo.reasoning` 暴露 DSH 原生思考选择器；其他模型（包括 Qwen3-VL）没有。默认值取自模型保存的 `reasoningDefault`，旧条目为 `off`。

**Qwen4——四档。** Qwen4 模型显示 **关 / 低 / 中 / 高**（`off` / `low` / `medium` / `high`）。DSH 在每次请求时带上选择的档位，`reasoningRequestFields()` 加上 OpenAI 兼容的 `reasoning_effort` 字段：

| DSH 档位 | 发给 llama-server 的 `reasoning_effort` |
| --- | --- |
| 关 / Off | `none` |
| 低 / Low | `low` |
| 中 / Medium | `high` |
| 高 / High | `xhigh` |

Qwen4 的 chat template 接受 `low` / `high` / `xhigh`（以及 `none`），但会以 HTTP 400 拒绝 `medium`，所以 **中** 映射为 `high`；不会再有选项触发该错误。生成的预设为 Qwen4 使用 `reasoning-budget = -1`，因此思考由每次请求控制，而不是全局开关。已用 b13146 + Qwen4 UD-IQ2_XXS 验证：`none` 不产生推理，`low`/`high` 产生推理，直接发送 `medium` 返回 HTTP 400。

**Qwen3.5——两态：关 / 开（1.3.1 加入）。** `reasoningLevelsFor()` 返回 `['off', 'high']`，`reasoningEffortName()` 把它们标为 **关 / 开**。Qwen3.5 的 chat template 不支持 `reasoning_effort`（`supports_reasoning_effort=false`），只接受布尔开关，所以 `reasoningRequestFields()` 对开 / `high` 发送 `chat_template_kwargs: { enable_thinking: true }`，对关 / `off`、旧默认值以及 Qwen3.5 不提供的档位发送**显式** `enable_thinking: false`（b13146 的模板/服务端默认是开）。生成的预设为 Qwen3.5 使用 `reasoning-budget = 512`，让思考在默认 1024 token 回复里给答案留出空间。已在 **Qwen3.5-4B 官方版** 上用 b13146、配对 `mmproj` 和 **4096-token 测试上下文**、预算 512 实测：开启思考（提示“用一句话解释为什么天空是蓝色的。”）在 9.5 秒内产生 1,816 字符 `reasoning_content` 与 43 字符完整最终答案（`finish_reason = stop`）；关闭思考约 0.8 秒给出简短直接回答，不产生推理。

生成的预设对其他模型使用 `reasoning-budget = 0`，因此没有思考预算。**Qwen3-VL 不提供思考档位**：它当前的模板报告 `supports_reasoning_effort=false`，切换 `enable_thinking` 也没有产生推理，所以不提供假的选项；如果某个构建仍输出 reasoning 块，适配器仍会解析。

### Qwen4 低内存预设

对 `isQwen4Model()` 识别为 Qwen4 的模型（名称/家族包含 `qwen4`），`buildModelsPreset()` 会在该模型 section 中追加一组低内存放置策略：`load-mode = mmap`、`lazy-mode = on`、`override-tensor = per_layer_token_embd=CPU`、`n-gpu-layers = 99`、`n-cpu-moe = 41`、`moe-cache-mib = 2048`、`fit = on`、`fit-target = 512`、`cache-type-k = q8_0`、`cache-type-v = q8_0`、`parallel = 1`。其他模型保持默认放置。这只是运行时策略；插件不会下载 Qwen4，也不会为它选择运行时。

- **运行时要求** — `llama-server` 构建必须支持 Qwen4。b13146 可以；b12823 会报 `unknown pre-tokenizer type: 'qwen4'`。如果探测选中了较旧的构建，请把 `runtime.executable` 指向支持 Qwen4 的构建（例如已安装的 b13146）。
- **作者本机实测（不是普遍保证）** — Windows 11 x64、RTX 4060 Laptop 8 GB 显存、15.2 GB 内存、Vulkan、b13146、**Qwen4-35B-A3B UD-IQ2_XXS**（两分片，排除 `mmproj` → 纯文字）、**4096 token 上下文**（本机设置，不是插件默认值）：加载并成功回复；直接加载约 **33 秒**、显存约 **4.1 GiB**；短冷请求含加载约 **48 秒**，第二次短请求热态 **1.1 秒**。不同 GPU、内存或运行时表现可能完全不同——这不代表 Qwen4 能在每台 8 GB 机器上运行。
- **未运行** — 30 GB 的 **UD-IQ4_XS** / Strata 8GB 套件在这里无法运行。附加的 Strata 预设没有改动，仍是只下载；Qwen4 UD-IQ2_XXS 是另外自行安装的模型（见[附加下载套件](#附加下载套件)）。

## 附加下载套件

**附加下载套件**是插件在模型库旁边下载并校验、但不安装为本地模型的一组预设上游文件。目前唯一的预设是 **Qwen4-35B-A3B Strata 8GB 套件**（`qwen4-strata-8gb`），即社区 wiseaser 8 GB 显存路线的原始输入集。它是**下载套件**，不是模型运行时，也不是 Strata 安装器。

**下载内容。** 6 个锁定文件，合计 **35,580,272,742 字节**（约 33.14 GiB / 35.58 GB），全部位于 `<dataDir>/qwen4-8gb-strata/` 下：

| `qwen4-8gb-strata/` 下的路径 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `engine/strata-engine-0.1.84-windows-x86_64-cuda-cuda13.tar.gz` | 532,961,619 | `17ad9e29bb3670d3708f717fd2371aa0da441836ab61e0a35051c57bda917740` |
| `engine/Strata-0.2.34-windows-x64-setup.exe` | 104,681,235 | `fed079fb50131d6e96654a50648bc5dc18c7d3dd854b5df823032df44901466b` |
| `models/MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf` | 2,006,805,984 | `09ee7bbed8eb6e8108c4d5eadbfb34f24e899a74ebae65a6675e7b0d660d7cf6` |
| `models/mmproj-F16.gguf` | 899,283,200 | `3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6` |
| `models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf` | 11,520,258,240 | `419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4` |
| `models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf` | 20,516,282,464 | `9ac1d6d207656af457571f7acd06896f0af1a71c40cd14ea1c99d2c1d2bd1832` |

来源：MTP 头、`mmproj` 与第 2 分片来自 `hf-mirror.com` 的 `unsloth/Qwen4-35B-A3B-GGUF`；第 1 分片来自 ModelScope（同一仓库）；引擎归档与安装包来自 GitHub `Niko1221/Strata` 的 `v0.2.34` release。预设 URL 是固定的，`HF_ENDPOINT` / `MODELSCOPE_ENDPOINT` 不会改写它们。任务列表中的来源标签为 `Hugging Face`，量化为 `UD-IQ4_XS`，vendor 为 `Strata 8GB`。插件不会解压引擎归档；另行解压出的 `engine/strata-engine-0.1.84-cuda13/` 目录不属于这 6 个锁定文件。

- **如何出现。** 启动时，如果 `<dataDir>/qwen4-8gb-strata/` 已存在（例如之前手工/外部脚本下载过），且 `qwen4-strata-8gb` 还没有记录在 `<dataDir>/downloads/bundles.json`（`{ version: 1, adopted: [...] }`）中，插件会登记一个普通排队任务 `bundle-qwen4-strata-8gb`，并在 `downloads.json` 中持久化 `bundle` 计划。目标路径上已有的文件会被视为部分或完整：完整文件跳过，部分文件用 HTTP Range 续传，然后全部 6 个文件核对锁定的字节大小与 SHA-256。全新安装且没有该目录时不会多出任务；任务列表里也没有单独的「添加套件」按钮。标记保证取消或移除后不会再次接入。
- **任务列表中。** 该行显示 `Qwen4-35B-A3B · Strata 8GB 套件`、meta `Hugging Face · UD-IQ4_XS · Strata 8GB`、进度、速度/ETA 与 `文件 x/6`，并沿用普通的暂停/继续/取消/重试/移除操作。完成后显示 `已完成` 并提供 `移除记录`，已下载文件保留。
- **调度。** 普通模型下载之间仍一次只跑一个。套件有独立通道，因此一个套件传输可以与一个模型下载同时进行（最多 2 个并发传输）。暂停会保留套件目录中已有的字节，继续时用 HTTP Range 续传；DSH 重启后被中断的套件任务会恢复为「已暂停」。`waitForIdle` 同时覆盖两条通道。
- **取消与移除。** 取消只删除未完成的套件文件，已完成的文件（以及另行解压的引擎）保留。移除（仅在完成或失败后可用）保留全部已下载文件。要释放磁盘空间，请自行删除 `<dataDir>/qwen4-8gb-strata/`。
- **不是模型。** 套件文件直接流式写入套件目录，不会移动到 `models/`，也永远不会进入 `models.json`、`local-models` provider 或模型选择器；不会触发 `onModelsChanged`。校验要求精确大小 + SHA-256，但不要求 `GGUF` magic（套件包含 `.tar.gz` 与 `.exe`）。
- **它不是什么。** 插件不会解压引擎、运行安装包、转换或准备 GGUF trunk/pack、启动 Strata，也不会通过 `llama-server` 加载套件文件；这些仍需由 Strata 自己准备和使用。社区基准使用 **8 GB 显存 + 32 GB 内存 + NVMe + Strata 0.1.74**；本次锁定的是同一发布线中较新的 engine 0.1.84 与 installer 0.2.34。本仓库/插件不声称该套件能在 15 GB 内存机器上运行。（1.3.0 中 Qwen4 UD-IQ2_XXS 的实测使用的是另外自行安装的模型，不是这个套件——见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)。）引擎归档与安装包是第三方上游二进制文件；本项目不会执行或为其背书。

## 如何选择量化版本

量化版本是在模型质量与内存/磁盘占用之间做取舍。页面会把一个变体标为 **推荐**，并显示每个变体的大小；推荐变体按固定的偏好顺序选出，顺序从 `Q4_K_M` 开始，然后是 `UD-Q4_K_XL`、`Q4_K_S`、`UD-Q4_K_M`、`Q5_K_M` 等。对于视觉模型，显示的变体大小已包含自动配对的 `mmproj`。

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
- **视觉投影文件（`mmproj`）** 会自动与量化配对：每个变体只选一个投影文件，优先与主模型同 quant 的，其次按 `Q8_0` → `F16` → `BF16` → 其他已知 quant 的顺序选择。选中的投影文件会写入该变体说明并计入大小；目录只会自动选择一个（界面不提供手动更换投影文件的入口）。对于模型库/仓库下载，MTP 头、`dflash` 等非投影辅助文件仍会被跳过；附加的 Qwen4 Strata 套件是单独的预设，会显式包含一个锁定的 MTP 头。
- **显存/内存的经验估算**是 `文件大小 + KV 缓存 + 计算缓冲区 + 运行开销`，而不只是文件大小。KV 缓存随 `contextWindow` 与模型的层数/注意力头数增长；下载模型使用配置里的 `contextWindow`（默认 8192）。如果加载失败或机器开始换页，请换更小的模型/量化版本，或在下载前调低 `contextWindow`。模型库还会自动显示下界提示——见下文「最小显存/内存估算」。
- 在已验证的 8 GB 显存 RTX 4060 Laptop 上，端到端测试模型是 Qwen3-1.7B Q4_K_M。不要假设 8B 模型的 Q4 版本一定能放进 8 GB 显存：单文件就约 5 GB，还没算 KV 缓存与运行开销。

### 最小显存/内存估算

自 1.2.0 起，模型库会显示一个**下界**内存估算；自 1.2.2 起，大小带有明确的范围，只有可加载的量化变体会与本机比较：

- **只有「模型范围」的大小参与估算。** 精选结果卡与详情使用推荐量化的大小（含配对 `mmproj`）；量化列表每一行使用该变体自身的大小（全部分片 + 配对的 `mmproj`）。在线模型请以量化行为准。
- `estimate = sizeBytes + max(sizeBytes × 0.15, 768 MiB)`——变体文件字节数加上至少为 15% 或 768 MiB 的 KV 缓存/计算余量（取较大者）。机器内存目标优先使用独立显存（`hardware.vramBytes > 0`），否则使用系统总内存（`totalMemoryBytes`）。`tooLarge` 表示估算值严格大于该目标。
- **在线搜索/详情的大小是整仓合计，不是单文件大小。** Hugging Face（`gguf.totalFileSize`）与 ModelScope（`file_size`）报告的是仓库所有量化与文件的合计（`sizeScope: 'repo'`）。因此结果卡与详情 chip 标为 **仓库合计 / Repo total**，tooltip 说明这是整仓合计、不是单个量化；插件不会据此计算超限警示，也不会把它代入公式：932.9 GB 是仓库合计（不是“932.9 GB 文件”），报告中出现的 1 TB 警示（以及另一张卡上的 315.8 GB）都不是显存要求——仓库合计没有这样的最低显存。
- **显示位置：** 精选结果卡只在推荐量化的估算超出本机时显示警示 chip（「最小显存约 X」/「最小内存约 X」）；精选详情头在可计算时显示 chip，超限时追加警示说明。量化列表每一行显示自己的 chip：普通行用「最小显存约 X」/「最小内存约 X」，超限时用警示样式。在线结果卡/详情不显示显存 chip，请打开仓库详情查看量化行。添加模型的仓库详情/量化列表使用同一套显示。
- **Qwen4 Engram 例外——全量载入，不是最低显存。** 名称/repoId/family 同时匹配 `qwen4` 与 `a3b`/`35b`/`engram` 的超稀疏 MoE 模型（如 `Qwen4-35B-A3B`、`huihui-ai/Qwen4-35B-A3B-abliterated`），在支持的引擎里可以把专家与嵌入表分层卸载到内存/SSD。对这类模型，量化行的 chip 是信息性的 **全量载入约 X 显存/内存** / **Full load ~X VRAM/RAM**（没有警示图标，也不使用警示样式）；详情会显示 `catalog.fit.offloadHint`：全量载入数不代表最低显存。自 1.3.0 起，生成的预设会为 Qwen4 模型追加仅 Qwen4 的低内存放置策略（`n-cpu-moe`、嵌入表覆盖到 CPU、惰性 mmap 加载——见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)）；其他模型保持默认放置，chip 本身仍不保证加载成功。Qwen4 的逐量化数字只来自详情列表——例如 Q4_K_M 行约 31.2 GiB，对应约 35.9 GiB 的全量载入 chip。这不代表 30 GB 的 UD-IQ4_XS 套件或每个 35B 变体都能在 15 GB 内存机器上运行（UD-IQ2_XXS 的本机实测见上文）。
- **这是提示，不是实测。** 它只按文件大小推导，因此可能高估或低估：没有考虑配置的上下文窗口、KV 缓存、图像 token、GPU offload/后端、驱动与其他进程。真实占用可能更高，请把它当作最小值。它不会禁用任何功能，也不改变下载/运行流程；硬件信息或大小未知时不显示。
- 在已验证的 8 GB 显存机器上：2.77 GB 的 `Qwen2.5-VL-3B-Instruct`（含投影）估算约 3.3 GB；`SmolVLM-256M-Instruct` 约 1 GB。在线 `Qwen4-35B-A3B` 结果显示仓库合计——例如报告中 ModelScope 结果的 **仓库合计 / Repo total 932.9 GB**——不会触发警示；它的逐量化数字只来自详情行。

### 内置精选目录

快照生成于 2026-12-18（生成文件记录了精确时间戳）。下表中的大小是锁定文件字节数之和，按十进制 GB 计；视觉条目的推荐大小已包含自动配对的 `mmproj`。下载页面也会显示每个变体的大小。每个模型都在两个锁定来源上可用。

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
| Qwen2.5-VL-3B-Instruct | 3B | Apache-2.0 | Q4_K_M + mmproj Q8_0 | 2.77 GB（1,840.5 + 805.6 MiB） |
| SmolVLM-256M-Instruct | 256M | Apache-2.0 | Q8_0 + mmproj Q8_0 | 0.28 GB（≈266 MiB：166.9 + 99 MiB） |

推荐量化下小于 1 GB 的三个条目是 Qwen2.5-0.5B-Instruct、Gemma 3 1B IT 与 SmolVLM-256M-Instruct。最后两行是视觉条目（都来自 `ggml-org`，两个来源均已锁定）；投影文件 `mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf` 与 `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf` 已计入对应大小。真机识图目前只验证了 SmolVLM-256M（见[环境要求与已验证范围](#环境要求与已验证范围)）；Qwen2.5-VL-3B 已锁定元数据与文件，但尚未做真机识图验证。10 条中只有两条 `Qwen/...` 来自模型原厂官方账号，其余 8 条是第三方转换，详见[如何看原厂、官方与第三方/社区上传](#如何看原厂官方与第三方社区上传)。精选列表可离线搜索；它由 `npm run build:curated` 重新生成并锁定（见[开发指南](docs/DEVELOPMENT.md)）。许可证标识来自上游仓库元数据；下载前请务必查看模型页面给出的许可链接。

## 模型来源、许可与校验

### 模型从哪里来

| 来源 | 说明 | 备注 |
| --- | --- | --- |
| **精选** | 内置在插件里的 10 个模型锁定元数据（8 个文字 + 2 个视觉；提交、文件列表、大小、SHA-256、许可证）。 | 浏览不需要网络。下载使用同时锁定的 Hugging Face 与 ModelScope 来源，并自动回退。默认优先 Hugging Face；设置 `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` 可改为优先 ModelScope。 |
| **Hugging Face** | 通过 Hugging Face Hub API 实时搜索公开模型、读取仓库详情。 | GGUF 仓库、公开仓库。接受文字与视觉任务（`text-generation`、`image-text-to-text`、`visual-question-answering`）。可在插件 config 中设置 `hfEndpoint`（它为空时使用 `HF_ENDPOINT`）指向兼容镜像，例如 `https://hf-mirror.com`；config 优先于环境变量。本次发布测试的网络下直连 huggingface.co 不稳定，ModelScope 可正常使用。 |
| **ModelScope** | 通过 ModelScope API 实时搜索公开模型、读取仓库详情。 | 仅公开仓库；接受文字与视觉任务。`MODELSCOPE_ENDPOINT` 覆盖默认的 `https://www.modelscope.cn`。当前网络下可用。 |
| **直接链接** | 粘贴 `.gguf` 文件的 `http(s)` 直链。 | 可选 SHA-256；插件始终校验 `GGUF` 文件头，并在服务器给出长度时核对接收到的字节数。绝不会给用户提供的 URL 加 `Authorization`。**只支持单文件**，不能附带 `mmproj`；视觉模型请使用仓库下载或本机导入。 |
| **本机导入** | 已有 `.gguf` 文件的绝对路径，以及可选的配套 `mmproj` GGUF 绝对路径（`mmprojPath`）。 | 只登记路径。两个文件都会校验扩展名、`GGUF` 文件头与大小；主模型文件名不能含 projector，投影文件名需包含 `mmproj` 或 `projector`。已被其他模型使用的投影文件或已导入的主模型会报冲突（不会静默升级旧记录）。不会复制或移动。 |

来源选择器下方附有简短说明：**精选**是内置、已校验、可离线浏览的目录；**Hugging Face** / **ModelScope** 实时搜索公开仓库，这里的**发布者**是上传仓库的作者或组织，不一定是模型原厂。「**发布者**」下拉只列出当前来源、当前结果中的发布者（默认选项为「**全部发布者**」），对所有来源都按仓库 owner（`repoId` 的 owner 段）过滤。未筛选的新搜索会替换旧列表，而不是把旧查询里的名字不断累积；切换来源会同时清空发布者筛选和候选列表。只有一个发布者且未启用筛选时，下拉框会隐藏。wire 字段仍叫 `vendor`（兼容）；新的 `publisher` / `modelVendor` / `publisherKind` 字段与「原厂官方 / 第三方社区」徽标见[如何看原厂、官方与第三方/社区上传](#如何看原厂官方与第三方社区上传)。

打开仓库时，文件会按量化版本分组。对于在线来源，插件在锁定的提交上读取仓库文件树，并采用源站提供的 SHA-256；如果源站没有提供摘要，该变体会注明除大小与 `GGUF` 文件头外无法校验完整性。

视觉仓库会根据上游任务/流水线元数据与 GGUF 证据识别；对应模型带「视觉 / Vision」徽标与 `inputModalities: ['text', 'image']`。每个量化会自动配对恰好一个 `mmproj` 投影文件（优先与主模型同 quant 的投影，其次按 `Q8_0`、`F16`、`BF16`、其他已知 quant 的顺序），以 `role: 'mmproj'` 加入该变体文件并计入变体和模型大小。只有带配对投影文件的变体才开放图片输入；单独的 `mmproj` 不能当作语言模型加载。

**1.3.1 不支持下载受限（gated）或私有仓库。** 如果仓库要求先接受许可或登录，页面会给出模型页面链接。请自行接受条款并下载文件，然后用 **添加模型 → 导入本机文件** 登记。

### 许可

- **插件代码**采用 MIT 许可——见 [LICENSE](LICENSE)。
- **模型权重**不包含在本仓库或安装包中。每个模型受其自身许可证与使用条款约束（内置精选包括 Apache-2.0、MIT、Llama 3.1 社区许可与 Gemma 使用条款）。下载模型不会获得超出其许可证的权利；请先阅读页面上显示的许可链接。
- **附加套件文件**同样不包含在本仓库或安装包中。Qwen4 Strata 8GB 套件下载的是原始上游文件（列出的 hf-mirror/ModelScope URL 上的 Unsloth Qwen4 输入，以及 GitHub release 上的 Strata 引擎归档/安装包）。每个文件仍受其自身上游许可证与条款约束；插件的下载与 SHA-256 校验不授予任何权利，也不构成背书。
- **llama.cpp** 采用 MIT 许可，由插件按需从 `ggml-org/llama.cpp` 官方 GitHub Releases 下载，不随包分发二进制。第三方声明见 [NOTICE](NOTICE)。
- **fflate**（zip/tar.gz 解析）采用 MIT 许可，是插件唯一的运行时依赖。
- 模型名与服务名仅用于标识，相关商标归各自所有者。

### 完整性校验

- 精选下载锁定到具体提交、每个文件的字节数与 SHA-256。
- 在线仓库下载在源站提供时使用逐文件 SHA-256；大小与 GGUF magic 始终校验。
- 附加下载套件按预设锁定的字节大小与 SHA-256 校验；这里故意不要求 `GGUF` magic，因为套件同时包含 `.tar.gz` 引擎归档与 `.exe` 安装包。插件只校验这些文件，绝不执行或安装它们。
- 运行时安装器在解压任何内容之前，先按固定清单核对归档包的大小与 SHA-256；重定向只允许 GitHub 相关主机；归档中若出现绝对路径、`..`、盘符或越界的符号链接/硬链接都会被拒绝。
- 模型下载先写入 `partial/<taskId>/<n>.part`；只有全部文件通过校验并移动到 `models/<modelId>/` 后，模型才会出现在已安装列表中。套件文件则直接流式写入 `<dataDir>/qwen4-8gb-strata/` 下的目标路径；它们在原地校验，不会被移动到 `models/`，也不会加入 `models.json`。

## 如何看原厂、官方与第三方/社区上传

模型名相同，不代表结果来自模型的原厂：仓库由各种账号上传。自 1.2.0 起，模型库按三个维度对每条结果分类，并在目录、详情和已安装模型卡上显示结果：

| 术语 | 字段 | 含义 |
| --- | --- | --- |
| **模型原厂**（原厂） | `modelVendor` | 制作该模型的品牌/家族，例如 `Qwen`、`DeepSeek`、`Google`。只在能按内置规则识别时显示，对未知品牌不做猜测。 |
| **发布者** | `publisher` | 拥有/上传仓库的账号——`repoId` 的 owner 段。「发布者」下拉对所有来源按此过滤。 |
| **原厂官方** | `publisherKind: 'official'` | 发布者是该模型原厂已知的官方账号（例如 Qwen 模型的 `Qwen`、Gemma 的 `Google`）。 |
| **第三方/社区** | `publisherKind: 'community'` | 其余所有情况：第三方量化、转换组织、实验室、个人上传，以及规则未识别的原厂。 |

**`Qwen4-35B-A3B` 搜索示例。** 真实搜索该关键词时，结果来自 `unsloth`、`ggml-org`、`strata-engine`、`liu19750505`、`ISTA-DASLab`、`ukisai` 等账号，而不是 `Qwen`。这些结果都显示 `modelVendor: Qwen` 与**第三方**徽标：它们是 Qwen 家族模型，但由第三方团队、转换组织、实验室或个人上传。只有 `Qwen/...`（或 `qwenlm`）拥有的仓库才标**原厂官方**。`ggml-org` 是 llama.cpp 项目的组织，不是 Qwen 官方账号；`unsloth` 是第三方团队；其余是个人或实验室。同样的规则下：`unsloth/gemma-3-1b-it-GGUF` → Google/第三方，`google/gemma…` → Google/官方，`ggml-org/SmolVLM-256M-Instruct-GGUF` → Hugging Face/第三方，`HuggingFaceTB/SmolVLM…` → Hugging Face/官方。

**为什么同一个模型有这么多发布者。** 原厂通常只发布全精度权重（例如 safetensors）；实际可用的 GGUF 量化常由 `ggml-org` 这样的转换项目、`unsloth` / `bartowski` 等量化团队、实验室或个人制作。来源标识不是质量排名——维护良好的第三方量化可能正是本地运行某个模型的最佳方式，而熟悉的发布者名称也不等于经过安全审查。

**精选列表**的 10 条中只有两条标为「原厂官方」：`Qwen/Qwen3-8B-GGUF` 与 `Qwen/Qwen2.5-0.5B-Instruct-GGUF`。其余 8 条为「第三方/社区」：`ggml-org` 的两个视觉条目（`Qwen2.5-VL-3B-Instruct`、`SmolVLM-256M-Instruct`）、`unsloth` 的四个条目（`DeepSeek-R1-Distill-Qwen-7B`、`Phi-4-mini-instruct`、`Gemma 3 1B IT`、`gpt-oss-20b`）以及 `bartowski` 的两个条目（`Llama 3.1 8B Instruct`、`Mistral 7B Instruct v0.3`）。

在界面与 API 中：

- 「**发布者**」下拉保持紧凑的 select，并对所有来源按仓库 owner（`Qwen`、`unsloth`、`ggml-org`、`bartowski`…）过滤。自由文本搜索仍按品牌/模型名匹配，所以搜索 `Qwen` 会找到任意发布者的 Qwen 家族模型。wire 请求字段仍叫 `vendor`（兼容）；新 UI 与文档使用 `publisher` 与 `modelVendor`。
- 结果卡与详情依次显示发布者 chip、**原厂官方** 或 **第三方/社区** 徽标；当原厂与发布者不同时，再显示「原厂：X」小 chip。筛选下方与详情里都有简短来源图例。**「视觉 / Vision」徽标只表示带配对 `mmproj`，与来源无关。**
- **已安装模型卡**同样显示来源：Host 在读取时按模型记录的 `source`/`repoId` 派生（精选条目用 vendor 作为原厂提示），**不会写回 `models.json`**；本机导入与直链下载没有仓库来源，因此不显示来源徽标。旧的已装模型在刷新/重载后即可获得派生标识。
- 识别基于**内置规则集**，不是平台认证、背书或质量评级。注册表目前覆盖 Qwen（`qwen`、`qwenlm`）、DeepSeek（`deepseek-ai`、`deepseek`）、Meta（`meta-llama`）、Google（`google`、`google-deepmind`）、Mistral（`mistralai`）、Microsoft（`microsoft`）、OpenAI（`openai`）、Hugging Face（`huggingfacetb`、`huggingface`）、OpenGVLab、OpenBMB、NVIDIA、IBM、Moonshot AI、Zhipu 与 AllenAI，并对误伤做了保护（例如 `ollama`、`TinyLlama` 不会被当作 Meta）。新的或不知名的原厂可能识别不到：在线结果此时不填 `modelVendor`，发布者归 `community`；精选里未知品牌保留提供的品牌名，但仍为 `community`。**`community` 不代表恶意或质量差，`official` 也不是安全认证。** 请自行核对仓库、许可与校验值。

## 配置

插件默认值随 [`cordis.patch.yml`](cordis.patch.yml) 以 `id: local-models` 的行提供。可以在 profile 自己的 `cordis.patch.yml`（例如 `<DSH_HOME>/profiles/web/cordis.patch.yml`，或 Desktop profile 的补丁文件）里增加同 id 的后续行来覆盖任意字段：

```yaml
- id: local-models
  config:
    provider: local-models
    providerName: Local models
    dataDir: ''
    hfEndpoint: ''
    contextWindow: 8192
    maxTokens: 1024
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
| `hfEndpoint` | `''` | 用于在线搜索、详情与下载 URL 的 Hugging Face origin（例如 `https://hf-mirror.com`）。空值先使用环境变量 `HF_ENDPOINT`，再回退到 `https://huggingface.co`；config 优先于环境变量。 |
| `contextWindow` | `8192` | 新下载模型的默认上下文窗口（512–1,048,576）。也是生成 `models.ini` 与压缩策略时使用的值。导入模型时，如果读取到 GGUF 头里的原生上下文长度，会取较小值。 |
| `maxTokens` | `1024` | 新安装模型的默认最大回复长度（1–131,072）；同时参与压缩策略计算。 |
| `defaultMode` | `light` | 新安装模型的默认对话模式（`light` 或 `standard`）；`standard` 只对 ≥32K 上下文的模型生效（更小的模型会归一化为 `light`）。已有模型保留自己的 `mode`，可在 UI 中切换。 |
| `maxLoadedModels` | `1` | router 最多同时保留多少个已加载模型（1–8，传给 `--models-max`）。 |
| `lightSystemPrompt` | 一段简短的中文助手提示 | 轻聊模式使用的系统提示。 |
| `runtime.executable` | `''` | `llama-server` 的绝对路径（可以是文件、包含它的目录，或 `bin/llama-server`）。留空自动探测。 |
| `runtime.extraArgs` | `[]` | 追加到 router 进程命令行的额外参数；请使用你的 `llama-server` 构建所支持的参数。 |
| `runtime.startupTimeoutSeconds` | `120` | 等待 router 健康以及等待模型加载完成的秒数（10–600）。 |
| `runtime.memoryMarginMiB` | `512` | router 每个设备应保留的空闲显存（`--models-memory-margin`，0–65536）。 |

`contextWindow`、`maxTokens` 与 `defaultMode` 在下载或导入模型时生效。已有条目保留 `models.json` 中记录的值；之后修改配置只影响新安装的模型。自 1.3.0 起设置页提供逐模型的**模式**（标准仅限 ≥32K 模型）、显示名称、分类与选择器可见性，自 1.3.1 起还提供 Qwen4 与 Qwen3.5 的默认思考档位；如需不同的上下文/回复上限，仍请在下载前把配置设为目标值。

### 运行时探测顺序

当 `runtime.executable` 为空时，插件会按下面的顺序对候选 `llama-server` 执行 `--version` 探测，并采用第一个能运行的：

1. `runtime.executable`（也可以填目录；会展开为 `llama-server.exe` / `llama-server` 以及 `bin/…`）；
2. 环境变量 `DSH_LLAMA_SERVER`；
3. `$DSH_HOME/tools/llama-*/llama-server(.exe)`（数值 build 较新的优先——DSH 自带的工具装在这里）；
4. 本插件安装到 `<dataDir>/runtime` 下的运行时；
5. `PATH` 上的 `llama-server`。

被选中的可执行文件必须支持插件依赖的 llama-server **router API**：`--models-preset`、`/health`、`GET /models`、`POST /models/load`、`POST /models/unload?wait=1`。b12823 用于 1.2.x 的加载/对话；1.3.0 中 b13146 加载并回复了 Qwen4 UD-IQ2_XXS 与 Qwen3.5 实测模型，1.3.1 又用于 Qwen3.5 思考实测。Qwen4 需要支持 Qwen4 的构建——b12823 会报 `unknown pre-tokenizer type: 'qwen4'`——如遇旧构建请用 `runtime.executable` 指向较新的版本。

### 环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `DSH_HOME` | `~/.dsh` | DSH 主目录。默认数据目录为 `$DSH_HOME/local-models`；也会搜索其中的 `tools/llama-*` 运行时。没有单独的 `DSH_LOCAL_MODELS_HOME` 变量；自定义位置请用 `config.dataDir`。 |
| `DSH_LOCAL_MODELS_PREFER_SOURCE` | 未设置（优先 Hugging Face） | 设为 `modelscope` 时，精选下载优先尝试 ModelScope；其他值保持 Hugging Face 优先。 |
| `DSH_LLAMA_SERVER` | 未设置 | `llama-server` 可执行文件路径；在探测顺序中位于 `runtime.executable` 之后。 |
| `HF_ENDPOINT` | `https://huggingface.co` | 当 `config.hfEndpoint` 为空时，作为与 Hugging Face 兼容的 origin，用于搜索、详情与下载 URL（例如 `https://hf-mirror.com`）。 |
| `MODELSCOPE_ENDPOINT` | `https://www.modelscope.cn` | ModelScope origin 覆盖项。 |
| `HF_TOKEN` | 未设置 | 可选的 Hugging Face Token（公开 API 限流时使用）。只会发送给配置的 Hugging Face origin，不会随重定向或其他主机发送。 |
| `MODELSCOPE_API_TOKEN` | 未设置 | 可选的 ModelScope Token；同样只发送给匹配的一方 origin。 |

没有专门用于插件数据目录或运行时路径的环境变量；请使用 `dataDir` 与 `runtime.executable`（或 `DSH_HOME` / `DSH_LLAMA_SERVER`）。即使设置了 Token，受限模型的下载仍不受支持。

## 隐私与安全

- **默认本地推理。** 本地模型的请求从 DSH Host 发往插件启动的 `127.0.0.1` 上的 `llama-server` 进程；每次启动 router 都会生成新的随机 API Key。插件不开放其他监听端口。端口动态选择，Key 不会暴露给浏览器，也不会写入日志。
- **图片同样留在本机。** 对视觉模型，图片附件通过 DSH 本机的附件服务读取、生成请求图，并只以 `image_url` data URL 发给回环地址的 `llama-server`。插件不上传或转发图片数据，也不会记录图片字节或提示词。
- **无遥测、不转发到云端。** 插件不会把提示词、对话或模型文件发送给 Hugging Face、ModelScope、DeepSeek 或任何第三方。搜索关键词与仓库 ID 只会发往你选择的目录来源（「精选」搜索完全在本地）。本插件之外的 DSH 功能行为由 DSH 自身的设置决定。
- **主动下载。** 模型权重、视觉投影文件（`mmproj`）、llama.cpp 运行时与附加套件文件都不在本仓库或安装包中。模型与运行时只在你点击相应操作后才会下载。Qwen4 Strata 套件仅当 `<dataDir>/qwen4-8gb-strata/` 目录已存在时才会自动接入；全新安装且没有该目录时不会下载任何内容。
- **校验与安全解压。** 精选文件按锁定的字节大小与 SHA-256 校验；附加套件文件按锁定的字节大小与 SHA-256 校验；运行时归档在解压前按固定清单校验；档案中出现绝对路径、`..`、盘符或越界链接都会被拒绝。重定向手动跟随并使用主机白名单，`Authorization` 只在同源请求中携带。
- **不执行仓库代码。** 从模型仓库只会下载 `.gguf` 数据文件。附加的 Qwen4 Strata 套件还会从 GitHub `Niko1221/Strata` release 下载锁定的 Windows 引擎归档与安装包到套件目录；插件只存储并校验它们，绝不将其解压、执行、安装或加载。model card、README、可执行文件等其他仓库内容永远不会被执行。
- **受控的设置 API。** 管理 API 注册在 DSH 自带的、需要鉴权的同源 Web 路由 `/dsh-local-models/api` 上；插件不新增任何未鉴权监听。
- **本地导入归你所有。** 导入文件按绝对路径引用，绝不复制。对本地导入点「删除」只会移除登记记录；只有插件托管在 `models/<id>/` 下的文件才会被删除。
- **Token 只发给一方。** `HF_TOKEN` / `MODELSCOPE_API_TOKEN` 只附加到发往对应配置 origin 的请求；重定向到其他主机时会丢弃。
- **模型文件是不可信输入。** 恶意 GGUF（无论是主模型还是 `mmproj` 投影文件）都可能利用 llama.cpp 的解析漏洞；两类文件都会传给 llama-server。请优先使用精选来源，保持锁定运行时的更新，并只加载你信任的发布者的模型。套件里的 GGUF 文件只被下载和校验，不会被本插件加载；套件中的引擎归档与安装包是不执行的第三方二进制文件，SHA-256 锁定只能证明字节与上游一致。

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
- **平台覆盖。** 只有 Windows 11 x64 + NVIDIA RTX 4060 8 GB 做过端到端验证。macOS/Linux 的运行时安装器有单元测试，并验证过真实 macOS 归档解压，但没有对应系统的真实端到端会话。一键安装只覆盖 Windows x64、Linux x64 与 macOS arm64/x64；其他目标需要 `runtime.executable`。只提供锁定的 Vulkan/CPU（以及 macOS 启用 Metal）构建，运行时安装器不包含 CUDA 资源；附加的 Strata 套件包含 Windows CUDA 13 引擎/安装包，但插件不安装、不运行它。
- **视觉范围。** 图片输入只适用于 llama.cpp 支持的 GGUF 视觉模型，并且必须配有兼容的 `mmproj`；插件不会预先验证架构兼容性，缺失或不匹配的投影文件会导致加载失败（会给出诊断信息）。不支持视频/音频输入、图片编辑/生成、训练或微调、第三方运行时。每个变体只自动选择一个投影文件，界面不提供手动更换。`mmproj` 不能单独当作语言模型加载。
- **视觉内存与上下文。** 视觉请求必须把图像 token 与对话一起放进上下文窗口；显存/内存随主模型 + 投影文件 + 上下文增长。已验证的 SmolVLM-256M 组合约为 393 MiB 显存，但这并非通用上限。
- **视觉验证只覆盖部分模型。** 真实识图仅在 b12823 上用 `SmolVLM-256M-Instruct-Q8_0.gguf` + `mmproj-SmolVLM-256M-Instruct-Q8_0.gguf` 验证过。`Qwen2.5-VL-3B-Instruct` 已在两个源上以相同格式锁定，但本轮没有做真机识图验证。视觉模型的工具调用/标准模式表现取决于模型模板与 llama.cpp。
- **来源标识基于规则，不是认证。** 「原厂官方 / 第三方社区」徽标和原厂 chip 来自插件内置的厂商与官方账号注册表，以及名称/repoId 模式。新的或未知的原厂识别不到（`modelVendor` 留空、发布者为 `community`）；「原厂官方」也只表示“该 owner 在我们针对该品牌的名单里”，不是质量、安全或许可审查。`community` 不代表恶意或质量差。旧的 `vendor` 字段在 wire 上仍被接受（精选：品牌提示；在线：上传者），但它不是可靠来源字段。
- **显存提示只是下界，并且只有「模型范围」的大小参与。** `sizeBytes + max(sizeBytes × 0.15, 768 MiB)` 使用精选推荐量化或单个量化行的文件大小（含配对 `mmproj`），只与报告到的显存或总内存比较。在线仓库合计（`sizeScope: 'repo'`）标为 **仓库合计**，绝不触发警示；Qwen4 Engram 行显示信息性的 **全量载入** chip，不代表最低显存要求。它没有考虑配置的上下文窗口、KV 缓存、图像 token、GPU offload/后端、驱动与其他进程，实际占用可能更高，“放得下”不是保证，也从不会阻止下载或启动。自 1.3.0 起 Qwen4 模型会得到仅 Qwen4 的低内存放置策略（见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)）；其他模型保持默认放置。
- **仅公开仓库。** 1.3.1 无法下载受限（gated）或私有模型；请自行下载后导入文件。
- **没有逐模型的上下文编辑器。** `contextWindow` / `maxTokens` 在安装或导入时按配置固定（导入时若读取到原生 GGUF 上下文会取较小值）。自 1.3.0 起 UI 中每个模型可以修改模式、显示名称、分类与选择器可见性，Qwen4 与 Qwen3.5 还可修改默认思考档位（1.3.1）；上下文/回复上限仍需要重新安装，或在 DSH 停止时编辑 `models.json`。
- **标准模式要求 ≥32K 上下文。** 真实的 DSH 标准模式请求约 24,188 token（完整提示 + 工具）在 8K 上下文的 Qwen3-VL 上会以 `CONTEXT_WINDOW_EXCEEDED` 失败，因此低于 32,768 token 的模型不能使用标准模式：按钮被禁用并显示 `标准模式需 ≥32K 上下文`，API 返回 `STANDARD_MODE_CONTEXT_TOO_SMALL`，旧的上下文不足的 `standard` 记录会回退为 `light`，`defaultMode: standard` 对它们也会归一化为 `light`。超长提示仍会得到可操作的中文提示（上下文窗口、新开会话/缩短内容、标准模式需 32K）。
- **思考档位只覆盖 Qwen4 与 Qwen3.5。** Qwen4 提供四档（关 / 低 / 中 / 高）；Qwen3.5 提供两态 关 / 开 开关（`chat_template_kwargs.enable_thinking`，关闭时显式发送 false，`reasoning-budget = 512`）。Qwen3-VL 的模板报告 `supports_reasoning_effort=false`，因此故意不提供选项；其他模型也没有选择器。Qwen4 的 **中** 映射为模板的 `high`，因为原始 `medium` 返回 HTTP 400。如果某个构建仍输出 reasoning 块，适配器仍会解析。
- **Qwen3.5 思考验证有限。** 本机安装的四个 Qwen3.5 GGUF 模板（unsloth 9B/4B，mradermacher Huihui 9B/4B-abliterated）都已检查，全部包含 `enable_thinking`；开/关的实机思考只在 **Qwen3.5-4B 官方版**（b13146、4096-token 测试上下文）上验证。开关只有两态，没有低/中/高档；思考会增加延迟（实测开启请求 9.5 秒）。
- **Qwen4 低内存预设仅针对 Qwen4，也不是普遍保证。** 它按名称/家族（`qwen4`）应用，并在作者的 RTX 4060 Laptop 8 GB / 15.2 GB 内存机器上以 4096 上下文、Qwen4-35B-A3B UD-IQ2_XXS 验证；其他硬件或模型可能表现不同。运行时必须支持 Qwen4（b13146；b12823 等旧构建会报 `unknown pre-tokenizer type: 'qwen4'`）。插件不会自动下载 Qwen4，也不会为它自动选择运行时。30 GB 的 UD-IQ4_XS 套件与附加的 Strata 预设没有运行。
- **Qwen3.5 本地模型由用户自行安装，不随包内置。** 1.3.0 的轻聊实测——Qwen3.5-9B/4B（unsloth）与 Huihui-Qwen3.5-9B/4B-abliterated（mradermacher）在 8K 上下文下都回复了「在」——保持不变。1.3.1 增加的是对 Qwen3.5-4B 官方版的思考实测；其余三个模型没有验证标准模式与思考。
- **工具调用取决于模型。** 标准模式会发送 DSH 工具，但小模型可能忽略或误用；轻聊模式从不发送工具。
- **下载器限制。** 模型下载之间一次只跑一个任务；一个附加套件可与一个模型下载同时进行，因此最多 2 个并发传输。断点续传取决于源站是否支持 HTTP Range；大模型需要 `dataDir` 有足够空间；测试网络下 HF 直连不稳定而 ModelScope 可用（精选下载会自动回退；套件预设 URL 固定）。直链一次只下载一个文件，不能附带 `mmproj`；视觉模型请使用仓库下载或本机导入。
- **附加下载套件限制。** Qwen4 Strata 8GB 是唯一的套件预设；只有当它的目录在启动时已存在才会接入，没有单独的「添加套件」按钮，也永远不会成为模型。插件不解压、不安装、不运行 Strata，也不加载套件文件；它不会转换/准备 GGUF trunk/pack。1.3.0 的 UD-IQ2_XXS Qwen4 实测使用的是另外自行安装的模型，不是这个套件。8 GB 显存 / 32 GB 内存 / NVMe / Strata 0.1.74 是上游的基准条件，不是对 15 GB 内存机器的声明。Qwen4 的显存 chip 是全量载入数字，不是最低显存要求，也不代表该套件能在这台机器上运行。引擎/安装包是不执行的第三方二进制文件。详见[附加下载套件](#附加下载套件)。
- **无自动更新 / 未发布到 npm。** 1.3.1 以 GitHub Release 归档包分发、本地安装；更新需重新安装。本版本未对设置页与输入框思考选择器做逐像素的视觉验收（前者有逻辑与文案测试，选择器没有目视检查）。
- **运行时锁定版本。** 托管运行时固定为 llama.cpp b13146，不保证兼容未来的 router API 变更；自定义构建请使用 `runtime.executable`。

## 数据目录

除非设置了 `dataDir`，所有内容都存放在 `$DSH_HOME/local-models`（通常是 `~/.dsh/local-models`）。这个目录在插件包之外，因此重装或升级插件不会删除模型与下载任务。

```text
<DSH_HOME>/local-models/
├─ models.json                  # 已安装模型登记表 + 分类顺序：{ version, models, categories }
├─ models/<modelId>/<files>     # 插件托管的下载模型；每个模型一个目录
├─ downloads/downloads.json     # 持久化的下载队列与任务状态
├─ downloads/bundles.json       # 一次性套件接入标记 { version: 1, adopted: [...] }
├─ partial/<taskId>/<n>.part    # 模型任务的可续传临时文件；成功/取消后移除
├─ qwen4-8gb-strata/            # 可选的附加下载套件（只下载；永远不会成为模型）
│  ├─ engine/…                  # Strata Windows CUDA 13 引擎归档 + 安装包（不解压）
│  └─ models/…                  # UD-IQ4_XS 分片、MTP Q8_0 头与 mmproj-F16
├─ runtime/llama-b13146/        # 安装的锁定 llama.cpp 运行时 + .dsh-runtime.json 标记
├─ runtime/models.ini           # 生成的 llama-server 预设（变更时重建，释放时移除）
├─ logs/plugin.log              # 插件启动与生命周期诊断
├─ logs/runtime.log             # llama-server router 的 stdout/stderr（约 4 MiB 轮转）
└─ logs/…                       # 其他按需创建的日志
```

- 托管下载的模型放在 `models/<modelId>/`；主文件、分片与配对的 `mmproj` 都记录在 `models.json` 中（带 `role` 与 `inputModalities`）。视觉模型的 `sizeBytes` 为全部文件之和。
- 从本机路径导入的模型留在你放置的位置，只记录绝对路径，不复制字节；点「删除」**不会**删除原文件。
- `downloads/downloads.json` 位于 `downloads/` 子目录中，不在数据目录根部。重启后，进行中的任务会变为**已暂停**；点击「继续」会根据 `.part` 文件用 HTTP Range 接着下载。
- 附加套件文件位于 `<dataDir>/qwen4-8gb-strata/`，在 `models/` 之外，也不会记录到 `models.json`。仅当该目录在启动时已存在，任务才会一次性接入；标记文件是 `downloads/bundles.json`。完成、取消与移除都会保留已下载文件（取消只删除未完成文件）。要释放空间请自行删除该目录；插件从不解压引擎归档，也不运行安装包。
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
不支持。1.3.1 只驱动 llama.cpp 的 `llama-server`（由插件安装，或你自行指定），并使用它的 router API。不支持进程内推理或其他运行时。附加的 Strata 套件只被下载，不会通过本插件运行。

**哪些 llama-server 构建可用？**
任何支持 `--models-preset` 以及 `/models/load`、`/models/unload` router 端点的构建。b12823 用于 1.2.x 的真实加载/对话；1.3.0 中 b13146 加载并回复了 Qwen4 UD-IQ2_XXS 与 Qwen3.5 实测模型，1.3.1 又用于 Qwen3.5 思考实测。Qwen4 需要支持 Qwen4 的构建——b12823 会报 `unknown pre-tokenizer type: 'qwen4'`。缺少 router API 的旧版本可能被探测到，但无法用于启动模型。

**把本地模型切换进来时报 `MODEL_SWITCH_COMPACTION_FAILED` 怎么办？**
DSH 的 `compaction-basic` 默认保留 65536 token 的 headroom，小上下文本地模型放不下。只有当 profile 中存在顶层、活跃且 DSH 配置编辑器可寻址的 `compaction-basic` 行时，插件才能写入有效的逐模型策略；DSH Desktop 0.3.0-rc.3 把压缩嵌在 agent preset 里，因此那里会安全跳过自动策略桥。**请用本地模型新开会话**（或按[压缩兼容](#压缩兼容)手动添加 `modelPolicies`）。

**模型文件在哪？卸载插件会删掉它们吗？**
全部在 `$DSH_HOME/local-models`（或 `dataDir`）下；导入的模型留在原位置，可选的附加套件位于 `<dataDir>/qwen4-8gb-strata/`。卸载插件不会删除该数据目录。

**Hugging Face 搜索或下载失败怎么办？**
本次发布测试的网络下直连 huggingface.co 不稳定，而 ModelScope 可用。请把来源切换为 **ModelScope**，或在 `local-models` config 中设置 `hfEndpoint: https://hf-mirror.com`（`hfEndpoint` 为空时也可设置 `HF_ENDPOINT`）后重启 DSH；该 origin 会用于 Hugging Face 的搜索、详情与下载 URL。精选模型在主来源失败时会自动尝试另一个锁定来源；设置 `DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` 可让 ModelScope 优先。

**可以使用视觉模型（mmproj）或图片输入吗？**
可以，前提是 llama.cpp 支持的 GGUF 视觉模型并配有兼容的 `mmproj` 投影文件——例如精选的 `SmolVLM-256M-Instruct` 或 `Qwen2.5-VL-3B-Instruct`（目前真实识图验证只覆盖 SmolVLM）。用仓库下载（插件会自动配对投影文件），或在 **添加模型 → 导入本机文件** 中同时填写主模型路径与视觉投影文件路径；直链下载只支持单文件，不能附带投影文件。模型会声明 `inputModalities: ['text', 'image']`，并可在 DSH 中接收图片附件。不支持视频/音频输入、图片生成或编辑、训练。缺失或不匹配的投影文件会以明确的诊断信息加载失败。

**升级后需要重新下载已有模型吗？**
不需要。已有模型及其元数据继续有效；没有配对 `mmproj` 的模型仍然是纯文字模型（`inputModalities` 缺省为 `['text']`）。想要图片输入，请从模型库下载视觉量化，或带上投影文件在本机导入。升级到 1.3.1 不会新增或删除任何模型：已有的 Qwen3.5 模型会自动获得 关 / 开 选择器，默认关；`showInSelector` 默认为显示，`reasoningDefault` 默认为关，分类从空开始（不预置任何分类）。之前保存为 `standard` 的小上下文模型会在加载时回退为 `light`；已存在的 `qwen4-8gb-strata/` 目录仍会作为单独的下载任务一次性接入。

**`Qwen4-35B-A3B · Strata 8GB 套件` 任务是什么？会安装模型或运行 Qwen4 吗？**
它是附加下载套件任务，不是模型。如果启动时 `<dataDir>/qwen4-8gb-strata/` 已存在，插件会一次性接入它，把社区 wiseaser 8 GB 路线的 6 个锁定文件（35,580,272,742 字节）下载并校验到该目录。它不会进入 `models.json` 或模型选择器；插件也不会解压 Strata 引擎、运行安装包、转换 GGUF trunk/pack，或通过 `llama-server` 加载套件文件。基准使用 8 GB 显存 + 32 GB 内存 + NVMe + Strata 0.1.74；本插件不声称该套件能在 15 GB 内存机器上运行。（另外自行安装的 Qwen4 UD-IQ2_XXS GGUF 已通过 1.3.0 的普通运行时路径运行，并不是来自这个套件——见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)。）详见[附加下载套件](#附加下载套件)。

**为什么同一个模型有这么多发布者？哪些才是官方？**
模型原厂通常只发布全精度权重，实际运行的 GGUF 常由第三方团队、转换组织、实验室或个人转换。因此模型库区分**发布者**（仓库 owner）与**模型原厂**，只有 owner 是该原厂已知官方账号时才标**原厂官方**，其余一律**第三方/社区**。`Qwen4-35B-A3B` 的搜索结果来自 `unsloth`、`ggml-org` 或个人账号，原厂是 Qwen 但徽标是第三方——只有 `Qwen/...` 才是官方。精选条目中只有 `Qwen/Qwen3-8B-GGUF` 与 `Qwen/Qwen2.5-0.5B-Instruct-GGUF` 为官方。该徽标基于规则，不是质量或安全认证；详见[如何看原厂、官方与第三方/社区上传](#如何看原厂官方与第三方社区上传)。

**为什么卡片上写「仓库合计 / Repo total」？**
在线搜索与详情报告的是仓库里所有 GGUF 文件加在一起的大小，而不是某一个可加载量化的大小。自 1.2.2 起，这个数字标为 **仓库合计 / Repo total** 并带说明 tooltip，不会与你的显存比较——所以 ModelScope 上的 932.9 GB 仓库合计不会产生 1 TB 或 999 GB 的显存警示，另一张卡上的 315.8 GB 也不是最低显存要求。请打开仓库详情查看逐量化行；要比较是否放得下，请看那些行的数字。

**「最小显存约 X」/「最小内存约 X」是什么意思？可靠吗？**
这是按一个可加载变体的文件大小算出的下界估算：`文件大小 + max(文件大小 × 15%, 768 MiB)`，即权重加缓存/计算余量；检测到独立显存时与显存比较，否则与系统总内存比较。精选结果卡只在推荐量化的估算超出本机时警示；精选详情头和每个量化行都会显示 chip，某个量化行自己的 chip 才是该量化的依据。在线结果卡/详情只显示仓库合计，不显示显存 chip。它不是实测值：上下文窗口、KV 缓存、图像 token、GPU 层数与驱动都会让真实占用更高，所以估算“放得下”不是保证。该提示不会禁用或改变任何下载/运行操作。

**Qwen4 行上的「全量载入约 X」是什么意思？**
对 Qwen4 超稀疏 MoE / Engram 模型（`Qwen4-35B-A3B` 及其变体），chip 使用同一套大小加余量计算，但标为**全量载入**估算，而不是最低显存要求。支持的引擎可以把专家与嵌入表分层卸载到内存/SSD（社区基准为 8 GB 显存 + 32 GB 内存 + NVMe + Strata 0.1.74），因此整模型不必一次性放进显存。自 1.3.0 起，插件生成的预设会应用仅 Qwen4 的低内存放置策略（`n-cpu-moe`、嵌入表覆盖到 CPU、惰性 mmap 加载）——见[模型整理与 Qwen4 思考档位](#模型整理与-qwen4-思考档位130)——已在作者的一台 8 GB 显存 / 15.2 GB 内存笔记本上以 4096 上下文验证 UD-IQ2_XXS。约 31.2 GiB 的 Q4_K_M 行仍显示约 35.9 GiB 全量载入，而不是“最小显存”；30 GB 的 UD-IQ4_XS 套件与其他 35B 变体没有在这里运行，也不代表任何 35B 变体都能在 15 GB 内存机器上运行。逐量化数字只来自详情行，不来自搜索卡。

**为什么受限（gated）模型不能下载？**
1.3.1 只支持下载公开仓库。请在模型页面接受许可并自行下载文件，再用 **添加模型 → 导入本机文件** 导入 `.gguf`。

**可以修改已安装模型的上下文窗口吗？**
上下文窗口在安装模型时写入（下载使用 `config.contextWindow`，默认 8192；导入时若读取到 GGUF 头中的原生上下文，则取较小值）。请在下载前修改配置，或在 DSH 停止时直接修改 `models.json` 中记录的值。UI 提供逐模型的**模式**（标准仅限 ≥32K 模型）、显示名称、分类、选择器可见性，以及 Qwen4 与 Qwen3.5 的默认思考档位；1.3.1 没有逐模型的上下文编辑器。

**怎么给模型分类？**
在「已安装」页打开 **管理分类** 创建/改名/删除分类（删除分类只会解除模型归属）。用每张卡片上的一键分类 chip 指定分类；**整理** 中可编辑显示名称以及 Qwen4 与 Qwen3.5 的默认思考档位。分类由用户创建——不预置任何分类——按显示顺序保存在 `models.json` 中。原生选择器按该顺序排序，并把分类显示为徽标；取消勾选 **在模型选择器中显示** 即可只在该选择器里隐藏模型，不会卸载它。

**为什么「标准」按钮是灰的？**
标准模式会发送 DSH 的完整提示与工具定义——一次真实请求在还没有任何对话时就有约 24,188 token——因此要求 ≥32K 上下文。8K/4K 模型的按钮被禁用并显示 `标准模式需 ≥32K 上下文`，API 用 `STANDARD_MODE_CONTEXT_TOO_SMALL` 拒绝 `setMode: 'standard'`，旧的上下文不足的 `standard` 记录会回退为 `light`。这些模型请用 **轻聊**，或安装 ≥32K 上下文的模型。

**怎么打开思考或修改档位？**
Qwen4 模型会显示 DSH 原生的思考选择器：**关 / 低 / 中 / 高**；服务端映射为 `reasoning_effort` `none` / `low` / `high` / `xhigh`（模板拒绝 `medium`，所以 **中** → `high`）。Qwen3.5 模型显示两态 **关 / 开** 开关，通过 `chat_template_kwargs.enable_thinking` 发送（关闭时显式 false，因为 b13146 的模板/服务端默认是开）；思考预算上限为 512 token，以便给答案留出空间。卡片的 **整理** 面板设置每个模型的默认档位（Qwen3.5 为关/开）。其他模型（包括 Qwen3-VL）没有思考档位。Qwen4 还需要支持 Qwen4 的运行时，例如 b13146。

**刚下载的模型为什么在模型选择器里看不到？**
已安装模型会通过 DSH 的 `llm/models-updated` 事件通知刷新，选择器应自动更新。如果看起来没有刷新，请重新打开选择器或重启 DSH。同时确认「插件」页面中该 bundle 已启用、`local-models` 行正在运行。自 1.3.0 起还要检查卡片上的 **在模型选择器中显示** 复选框——被隐藏的模型仍保持安装，只是不出现在选择器里。附加下载套件不是模型，永远不会出现在选择器里——只有完成下载或导入的模型才会。

**模型会一直占着显存吗？**
不会。router 是按需启动的，`maxLoadedModels` 默认是 1；点击「关闭」会卸载模型并释放显存。插件释放时会清理 router 进程，停止/重启 DSH 也会回收整棵进程树。

**在哪里反馈问题或提功能建议？**
请使用本仓库的 [Issue 模板](https://github.com/LCCYDWSTW/dsh-local-models/issues/new/choose)。安全问题请通过 GitHub Security Advisories 私下报告；见 [SECURITY.md](SECURITY.md)。

## 非官方声明与许可

`dsh-local-models` 是独立的社区项目，与 DeepSeek、Hugging Face、ModelScope、llama.cpp 项目、Unsloth、wiseaser、Strata 项目及任何模型发布方均**无隶属、背书或支持关系**。模型家族与服务名称仅用于标识。

- 插件源码采用 **MIT 许可**——见 [LICENSE](LICENSE)。
- 本仓库与安装包**不包含任何模型权重**。权重、llama.cpp 运行时以及可选的附加套件文件均从原始来源按其自身许可证与条款下载；见 [NOTICE](NOTICE) 以及每个模型显示的许可链接。
- llama.cpp 采用 MIT 许可；`fflate` 采用 MIT 许可。依赖的完整声明见 [NOTICE](NOTICE)。

使用本项目时，请自行遵守所下载模型的许可证、使用条款，以及获取模型所使用服务的条款。
