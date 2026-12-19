window.__ModuleLoader__.load({id:`dsh-local-models`,factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperties(exports,{__esModule:{value:true},[Symbol.toStringTag]:{value:`Module`}});let react=require("react");let react_jsx_runtime=require("react/jsx-runtime");const API_PREFIX=`/dsh-local-models/api`;const SETTINGS_TAB_STORAGE_KEY=`dsh-local-models:tab`;const POLL_MS=1200;const TABS=[`catalog`,`installed`,`add`];const SOURCES=[`curated`,`huggingface`,`modelscope`];function isAbortError(error){if(error===null||typeof error!==`object`)return false;const candidate=error;return candidate.name===`AbortError`||candidate.code===`ABORT_ERR`}function formatBytes(value){if(value===null||value===void 0||!Number.isFinite(value)||value<0)return`—`;if(value===0)return`0 B`;const units=[`B`,`KB`,`MB`,`GB`,`TB`];let amount=value;let unit=0;while(amount>=1024&&unit<units.length-1){amount/=1024;unit+=1}const digits=unit===0?0:1;return`${amount.toFixed(digits).replace(/\.0$/,``)} ${units[unit]}`}function formatCount(value){if(value===null||value===void 0||!Number.isFinite(value)||value<0)return``;const rounded=Math.round(value);if(rounded<1e3)return String(rounded);const units=[`k`,`m`,`b`];let amount=rounded;let unit=-1;while(amount>=1e3&&unit<units.length-1){amount/=1e3;unit+=1}return`${amount.toFixed(1).replace(/\.0$/,``)}${units[unit]}`}function formatSpeed(bytesPerSecond){if(bytesPerSecond===null||bytesPerSecond===void 0||!Number.isFinite(bytesPerSecond)||bytesPerSecond<=0)return``;return`${formatBytes(bytesPerSecond)}/s`}function formatEta(seconds){if(seconds===null||seconds===void 0||!Number.isFinite(seconds)||seconds<=0)return``;const total=Math.round(seconds);const hours=Math.floor(total/3600);const minutes=Math.floor(total%3600/60);const secs=total%60;const ss=String(secs).padStart(2,`0`);if(hours>0)return`${hours}:${String(minutes).padStart(2,`0`)}:${ss}`;return`${minutes}:${ss}`}function progressPercent(done,total){if(done===null||done===void 0||!Number.isFinite(done)||done<=0)return 0;if(total===null||total===void 0||!Number.isFinite(total)||total<=0)return 0;return Math.min(100,Math.max(0,Math.round(done/total*100)))}function normalizePercent(value){if(value===null||value===void 0||!Number.isFinite(value))return 0;const pct=value<=1?value*100:value;return Math.min(100,Math.max(0,Math.round(pct)))}function formatContext(tokens){if(tokens===null||tokens===void 0||!Number.isFinite(tokens)||tokens<=0)return`—`;if(tokens<1024)return String(Math.round(tokens));const k=tokens/1024;return`${k>=10?String(Math.round(k)):k.toFixed(1).replace(/\.0$/,``)}K`}function formatDate(value){if(typeof value!==`string`||value.length<10)return``;const date=new Date(value);if(Number.isNaN(date.getTime()))return``;return date.toISOString().slice(0,10)}function isHttpUrl(value){try{const url=new URL(value);return url.protocol===`http:`||url.protocol===`https:`}catch{return false}}function isSha256(value){return/^[a-f0-9]{64}$/i.test(value.trim())}function catalogPageUrl(source,repoId){const id=repoId.trim().replace(/^\/+|\/+$/g,``);if(id.length===0)return void 0;const encoded=id.split(`/`).map(segment=>encodeURIComponent(segment)).join(`/`);if(source===`huggingface`)return`https://huggingface.co/${encoded}`;if(source===`modelscope`)return`https://modelscope.cn/models/${encoded}`}function isGatedError(error){if(error===null||typeof error!==`object`)return false;const candidate=error;if(typeof candidate.code===`string`&&/gated|restricted|access_denied/i.test(candidate.code))return true;const message=typeof candidate.message===`string`?candidate.message:``;return/gated|受限|私有|需要授权|无权访问/i.test(message)}function parseApiError(status,body){const fallbackCode=status>0?`http_${status}`:`request_failed`;if(body!==null&&typeof body===`object`){const record=body;const nested=record.error;if(nested!==null&&typeof nested===`object`){const inner=nested;return{code:typeof inner.code===`string`&&inner.code.length>0?inner.code:fallbackCode,message:(typeof inner.message===`string`?inner.message:``).trim()}}if(typeof nested===`string`&&nested.trim().length>0)return{code:fallbackCode,message:nested.trim()};if(typeof record.message===`string`&&record.message.trim().length>0)return{code:fallbackCode,message:record.message.trim()}}return{code:fallbackCode,message:``}}function classifyApiResponse(httpOk,status,body){const envelope=body;if(httpOk&&envelope!==null&&typeof envelope===`object`&&envelope.ok===true)return{kind:`ok`,data:envelope.data};if(httpOk&&(envelope===null||typeof envelope!==`object`||typeof envelope.ok!==`boolean`))return{kind:`bad_response`,code:`bad_response`,message:``};const parsed=parseApiError(status,body);return{kind:`api`,code:parsed.code,message:parsed.message,status}}function publisherOf(model){const explicit=typeof model.publisher===`string`?model.publisher.trim():``;if(explicit.length>0)return explicit;return typeof model.vendor===`string`?model.vendor.trim():``}function modelVendorOf(model){return typeof model.modelVendor===`string`?model.modelVendor.trim():``}function publisherKindOf(model){return model.publisherKind===`official`||model.publisherKind===`community`?model.publisherKind:void 0}function normalizeOriginName(value){return value.normalize(`NFKC`).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,``)}function sameOriginName(left,right){const a=normalizeOriginName(left);return a.length>0&&a===normalizeOriginName(right)}function showModelVendor(model){const vendor=modelVendorOf(model);if(vendor.length===0)return false;const publisher=publisherOf(model);if(publisher.length>0&&sameOriginName(publisher,vendor))return false;return true}function uniquePublishers(items){const seen=/* @__PURE__ */ new Set;const publishers=[];for(const item of items){const publisher=publisherOf(item);if(publisher.length===0)continue;const key=publisher.toLowerCase();if(seen.has(key))continue;seen.add(key);publishers.push(publisher)}return publishers}function filterByPublisher(items,publisher){const wanted=typeof publisher===`string`?publisher.trim().toLowerCase():``;if(wanted.length===0)return[...items];return items.filter(item=>publisherOf(item).toLowerCase()===wanted)}function basename(value){const trimmed=value.replace(/[\\/]+$/,``);const index=Math.max(trimmed.lastIndexOf(`/`),trimmed.lastIndexOf(`\\`));return index<0?trimmed:trimmed.slice(index+1)}function isDownloadOpen(status){return status!==`completed`}function downloadPercent(task){if(task.status===`completed`||task.status===`verifying`)return 100;return progressPercent(task.downloadedBytes,task.totalBytes)}function runtimeTone(runtime){if(runtime.installInProgress===true)return`installing`;if(runtime.available)return runtime.ready?`running`:`ready`;if(typeof runtime.installError===`string`&&runtime.installError.length>0)return`error`;return`missing`}function canInstallRuntime(runtime){return!runtime.available&&runtime.installInProgress!==true&&runtime.installSupported===true}function downloadStatusTone(status){switch(status){case`completed`:return`success`;case`error`:return`error`;case`paused`:return`warn`;case`queued`:case`verifying`:case`downloading`:return`info`}}function modelStatusTone(status){switch(status){case`loaded`:return`success`;case`loading`:case`sleeping`:return`info`;case`error`:case`missing`:return`error`;default:return`neutral`}}function supportsImage(modalities){return Array.isArray(modalities)&&modalities.includes(`image`)}function isVisionInstalled(model){if(supportsImage(model.inputModalities))return true;return Array.isArray(model.files)&&model.files.some(file=>file?.role===`mmproj`)}function isVisionCatalog(model){return supportsImage(model.inputModalities)}function variantHasMmproj(variant){return Array.isArray(variant.files)&&variant.files.some(file=>file?.role===`mmproj`)}function cleanPathInput(value){return value.trim().replace(/^["']|["']$/g,``)}function isGgufPath(value){return/\.gguf$/i.test(cleanPathInput(value))}const FIT_OVERHEAD_RATIO=.15;const FIT_MIN_OVERHEAD_BYTES=805306368;function estimateMinMemoryBytes(sizeBytes){if(sizeBytes===null||sizeBytes===void 0||!Number.isFinite(sizeBytes)||sizeBytes<=0)return void 0;return Math.ceil(sizeBytes+Math.max(sizeBytes*FIT_OVERHEAD_RATIO,FIT_MIN_OVERHEAD_BYTES))}function machineMemoryTarget(hardware){if(hardware===null||hardware===void 0)return void 0;const vram=hardware.vramBytes;if(typeof vram===`number`&&Number.isFinite(vram)&&vram>0)return{target:`vram`,availableBytes:vram};const ram=hardware.totalMemoryBytes;if(typeof ram===`number`&&Number.isFinite(ram)&&ram>0)return{target:`ram`,availableBytes:ram}}function machineMemoryFit(sizeBytes,hardware){const needBytes=estimateMinMemoryBytes(sizeBytes);const machine=machineMemoryTarget(hardware);if(needBytes===void 0||machine===void 0)return void 0;return{...machine,needBytes,tooLarge:needBytes>machine.availableBytes}}function isRepoAggregateSize(model){if(model===null||model===void 0)return false;if(model.sizeScope===`repo`)return true;if(model.sizeScope===`model`)return false;return model.source===`huggingface`||model.source===`modelscope`}function isOffloadMoEModel(model){if(model===null||model===void 0)return false;const text=`${model.name??``} ${model.repoId??``} ${model.family??``}`.toLowerCase();return/qwen4/.test(text)&&/(a3b|35b|engram)/.test(text)}var LmApiError=class extends Error{kind;code;status;constructor(message,options){super(message);this.name=`LmApiError`;this.kind=options.kind;this.code=options.code;this.status=options.status}};async function request(path,options={}){const method=options.method??`GET`;let response;try{response=await fetch(`${API_PREFIX}${path}`,{method,cache:`no-store`,credentials:`same-origin`,headers:{accept:`application/json`,...options.body===void 0?{}:{"content-type":`application/json`}},...options.body===void 0?{}:{body:JSON.stringify(options.body)},...options.signal===void 0?{}:{signal:options.signal}})}catch(error){if(isAbortError(error))throw error;throw new LmApiError(``,{kind:`network`,code:`network`})}let text=``;try{text=await response.text()}catch(error){if(isAbortError(error))throw error;throw new LmApiError(``,{kind:`bad_response`,code:`bad_response`})}let body;if(text.length>0)try{body=JSON.parse(text)}catch{body=void 0}const outcome=classifyApiResponse(response.ok,response.status,body);if(outcome.kind===`ok`)return outcome.data;if(outcome.kind===`bad_response`)throw new LmApiError(``,{kind:`bad_response`,code:`bad_response`});throw new LmApiError(outcome.message,{kind:`api`,code:outcome.code,status:outcome.status})}const api={getState(signal){return request(`/state`,{signal})},search(body,signal){return request(`/search`,{method:`POST`,body,signal})},detail(body,signal){return request(`/detail`,{method:`POST`,body,signal})},startDownload(body){return request(`/downloads`,{method:`POST`,body})},downloadAction(id,action){return request(`/downloads/action`,{method:`POST`,body:{id,action}})},modelAction(body){return request(`/models/action`,{method:`POST`,body})},updateModel(body){return request(`/models/update`,{method:`POST`,body})},categoryAction(body){return request(`/categories/action`,{method:`POST`,body})},importModel(body){return request(`/import`,{method:`POST`,body})},runtime(action){return request(`/runtime`,{method:`POST`,body:{action}})}};function errorMessage(t,error){if(error instanceof LmApiError){if(error.kind===`network`)return t(`error.network`);if(error.kind===`bad_response`)return t(`error.badResponse`);if(error.message.length>0)return error.message;return t(`error.http`,{status:error.status??0})}if(error instanceof Error&&error.message.length>0)return error.message;return t(`error.unknown`)}const NS=`local-models`;const zh={"nav":`本地模型`,"title":`本地模型`,"intro":`在本机运行 GGUF 模型，支持文字模型与带配套 mmproj 的视觉模型。从模型库挑选合适的量化版本，下载后即可在会话底部的模型选择器里直接使用；对话内容不会离开这台电脑。`,"refresh":`刷新`,"refreshing":`刷新中…`,"hardware.thisMachine":`本机`,"hardware.gpu":`{gpu} · {vram} 显存`,"hardware.ram":`{memory} 内存`,"engine.running":`引擎运行中`,"engine.ready":`引擎就绪`,"engine.installing":`正在安装引擎`,"engine.installingPct":`正在安装引擎 {pct}%`,"engine.error":`引擎安装失败`,"engine.missing":`未检测到引擎`,"engine.statusAria":`llama.cpp 引擎状态：{status}`,"banner.missing.title":`还需要一个推理引擎`,"banner.missing.body":`本地模型由 llama.cpp 驱动。可以一键安装官方固定版本的运行时，也可以先自行安装后重新检测。`,"banner.noInstaller":`当前平台暂不支持一键安装。请自行安装 llama.cpp，并在插件配置的 runtime.executable 中填写 llama-server 的路径，然后重新检测。`,"banner.install":`安装运行时`,"banner.installing.title":`正在安装 llama.cpp 运行时`,"banner.installing.body":`下载并解压完成后会自动启用，不需要重启 DSH。`,"banner.installError.title":`运行时安装没有完成`,"banner.retryInstall":`重试安装`,"banner.detect":`重新检测`,"banner.detecting":`检测中…`,"tabs.label":`本地模型页面`,"tab.catalog":`模型库`,"tab.installed":`已安装`,"tab.add":`添加模型`,"tab.downloadsBadgeTitle":`{n} 个下载任务尚未完成`,"feedback.dismiss":`关闭提示`,"feedback.actionFailed":`操作没有完成：{message}`,"feedback.stateError":`无法读取本地模型状态：{message}`,"feedback.stateErrorTitle":`无法读取本地模型状态`,"feedback.offline":`无法连接到本地服务，正在自动重试…`,"feedback.retry":`重试`,"feedback.loading":`正在读取本地模型…`,"error.network":`无法连接到本地服务，请确认 DSH 仍在运行。`,"error.badResponse":`本地服务返回了无法解析的响应。`,"error.http":`请求失败（HTTP {status}）`,"error.unknown":`发生了未知错误，请稍后重试。`,"catalog.search.label":`搜索模型`,"catalog.search.placeholder":`搜索模型，例如 Qwen3、Qwen3-VL、Llama、DeepSeek…`,"catalog.search.clear":`清除搜索`,"catalog.search.loading":`正在搜索…`,"catalog.source.label":`模型来源`,"catalog.source.curated":`精选`,"catalog.source.huggingface":`Hugging Face`,"catalog.source.modelscope":`ModelScope`,"catalog.source.hint.curated":`内置的已校验模型，离线可浏览。`,"catalog.source.hint.live":`实时搜索公开仓库；发布者可能是社区作者或组织，不一定是模型原厂。`,"catalog.vendor.label":`发布者`,"catalog.vendor.all":`全部发布者`,"catalog.origin.publisherTitle":`发布者：上传该仓库的账号`,"catalog.origin.official":`原厂官方`,"catalog.origin.officialTitle":`发布者是该模型原厂官方账号`,"catalog.origin.community":`第三方/社区`,"catalog.origin.communityTitle":`非原厂官方账号（第三方量化、实验室或个人上传）`,"catalog.origin.vendor":`原厂：{vendor}`,"catalog.origin.vendorTitle":`模型原厂品牌（与上传仓库的发布者不同）`,"catalog.origin.legend":`原厂 = 模型品牌；发布者 = 上传仓库的账号。只有原厂官方账号标「原厂官方」，其余标「第三方/社区」；来源标记不代表模型质量。`,"catalog.empty.title":`没有找到模型`,"catalog.empty.body":`换一个关键词或来源试试；也可以到「添加模型」粘贴直链，或通过仓库地址查看文件。`,"catalog.empty.reset":`清除筛选`,"catalog.error.title":`模型库暂时不可用`,"catalog.error.retry":`重新加载`,"catalog.loadMore":`加载更多`,"catalog.loadingMore":`正在加载…`,"catalog.detail.back":`返回模型库`,"catalog.detail.downloads":`{n} 次下载`,"catalog.detail.likes":`{n} 个赞`,"catalog.detail.updated":`更新于 {date}`,"catalog.detail.quantizations":`选择量化版本`,"catalog.detail.quantizationsHint":`推荐版本已标注。数值越小占用越少，质量也相应降低；视觉模型的量化大小已包含配套的 mmproj。`,"catalog.detail.recommended":`推荐`,"catalog.detail.download":`下载`,"catalog.detail.starting":`准备下载…`,"catalog.detail.gated.title":`这个仓库需要先接受许可`,"catalog.detail.gated.body":`请先到模型页面登录并同意许可条款。当前版本还不支持带令牌下载，暂时无法从这里直接下载。`,"catalog.detail.gatedBadge":`需授权`,"catalog.detail.openPage":`打开模型页面`,"catalog.detail.noVariants":`这个仓库里没有找到可下载的 GGUF 量化文件。`,"catalog.detail.files":`{n} 个文件`,"catalog.detail.license":`许可证`,"catalog.detail.params":`参数量`,"catalog.detail.size":`大小`,"catalog.detail.repoSizeShort":`仓库合计`,"catalog.detail.repoSize":`仓库合计大小：该仓库所有量化与文件的合计，不是单个量化的大小；请以详情里每个量化的大小为准。`,"catalog.detail.loading":`正在读取量化版本…`,"catalog.detail.error":`无法读取模型详情`,"catalog.detail.retry":`重试`,"catalog.detail.unknownLicense":`未声明许可`,"catalog.fit.minVram":`最小显存约 {size}`,"catalog.fit.minRam":`最小内存约 {size}`,"catalog.fit.estimateHint":`按模型文件大小 + 至少 15%/768MiB 缓存余量估算，仅供参考。`,"catalog.fit.warnTitleVram":`按文件大小 + 至少 15%/768MiB 缓存余量估算，本机显存约 {available}，可能跑不动；请换更小量化或更大显存的机器。`,"catalog.fit.warnTitleRam":`按文件大小 + 至少 15%/768MiB 缓存余量估算，本机内存约 {available}，可能跑不动；请换更小量化或内存更大的机器。`,"catalog.fit.noteVram":`本机显存约 {available}，按估算可能加载失败；建议换更小量化或更大显存的机器。`,"catalog.fit.noteRam":`本机内存约 {available}，按估算可能加载失败；建议换更小量化或内存更大的机器。`,"catalog.fit.fullLoadVram":`全量载入约 {size} 显存`,"catalog.fit.fullLoadRam":`全量载入约 {size} 内存`,"catalog.fit.offloadHint":`这里只按整包一次性载入显存/内存估算；Qwen4 等超稀疏 MoE（Engram）可把专家/嵌入表分层卸载到内存或 SSD（社区实测 8GB 显存 + 32GB 内存 + NVMe + Strata 可运行），所以全量载入数不代表最低显存，本插件默认 llama-server 也未启用这种卸载。`,"catalog.visionBadge":`视觉`,"catalog.visionHint":`视觉模型 · 支持图片输入`,"catalog.detail.visionLine":`支持图片输入；所选量化会一并下载配套的视觉投影文件（mmproj）。`,"catalog.detail.includesMmproj":`含视觉投影文件`,"catalog.detail.includesMmprojHint":`该量化包含配套的视觉投影文件（mmproj），下载时会与主模型一并安装。`,"installed.downloadsTitle":`下载任务`,"installed.title":`已安装模型`,"installed.empty.title":`还没有本地模型`,"installed.empty.body":`去模型库挑一个适合本机的模型，或导入已经下载好的 .gguf 文件。`,"installed.empty.browse":`浏览模型库`,"installed.empty.import":`导入本机文件`,"installed.start":`启动`,"installed.starting":`启动中…`,"installed.stop":`关闭`,"installed.stopping":`关闭中…`,"installed.retryStart":`重新启动`,"installed.delete":`删除`,"installed.deleting":`删除中…`,"installed.deleteConfirmTitle":`删除「{name}」？`,"installed.deleteConfirmManaged":`将同时删除已下载的模型文件，之后需要重新下载。`,"installed.deleteConfirmLocal":`只从列表中移除这条记录，不会删除本机原文件。`,"installed.deleteConfirm":`确认删除`,"installed.cancel":`取消`,"installed.mode.label":`对话模式`,"installed.mode.light":`轻聊`,"installed.mode.standard":`标准`,"installed.mode.lightHint":`精简系统提示，不发送工具定义，适合日常对话与小模型。`,"installed.mode.standardHint":`发送完整的系统提示与工具，适合能力较强的模型执行 Agent 任务。`,"installed.mode.standardNeedsContext":`标准模式需 ≥32K 上下文`,"installed.mode.standardUnavailable":`标准模式会发送完整的 DSH 提示和工具，至少需要 32K 上下文；这个模型只有 {context}，一发送就会超出上下文，所以只能用「轻聊」。`,"installed.mode.saving":`正在保存模式…`,"installed.manageCategories":`管理分类`,"installed.manageCategoriesClose":`收起分类管理`,"installed.categories.title":`分类管理`,"installed.categories.hint":`给模型分组后，设置页按分类显示，模型选择器里会在模型名旁显示分类标签。`,"installed.categories.newPlaceholder":`新分类名称（如：视觉、聊天）`,"installed.categories.add":`添加`,"installed.categories.rename":`改名`,"installed.categories.save":`保存`,"installed.categories.cancel":`取消`,"installed.categories.delete":`删除`,"installed.categories.deleteHint":`删除分类后，其中的模型会回到「未分类」，模型和文件不会被删除。`,"installed.categories.empty":`还没有分类。在下面输入名称新建一个。`,"installed.uncategorized":`未分类`,"installed.hiddenCount":`已从选择器隐藏 {n} 个`,"installed.hiddenHint":`隐藏的模型仍在这里，只是不出现在模型选择器中。`,"installed.records.summary":`已完成 {n} 条下载记录`,"installed.records.hint":`默认收起；点开可查看或移除记录。移除记录不会删除模型文件。`,"installed.card.organize":`整理`,"installed.card.collapse":`收起`,"installed.card.displayName":`显示名称`,"installed.card.nameHint":`只改显示名称；设置页和选择器都会用这个名字。`,"installed.card.saveName":`保存`,"installed.card.category":`分类`,"installed.card.showInSelector":`在模型选择器中显示`,"installed.card.showInSelectorHint":`关闭后只在设置页可见；模型保持安装，随时可再打开。`,"installed.card.hiddenBadge":`选择器已隐藏`,"installed.card.defaultReasoning":`默认思考档位`,"installed.card.reasoningHint":`新对话默认用这一档；对话里仍可在 DSH 的思考选项里随时切换。`,"installed.card.unsupportedReasoning":`这个模型不提供思考档位。`,"installed.reasoning.off":`关`,"installed.reasoning.low":`低`,"installed.reasoning.medium":`中`,"installed.reasoning.high":`高`,"installed.reasoning.offHint":`不思考，直接回答（最快）`,"installed.reasoning.lowHint":`轻度思考`,"installed.reasoning.mediumHint":`中度思考`,"installed.reasoning.highHint":`深度思考（更慢，可能更准）`,"installed.reasoning.on":`开`,"installed.reasoning.onHint":`开启思考：先推理再回答（更慢；Qwen3.5 只提供开/关两档）`,"action.metaSaved":`已更新「{name}」的设置`,"action.categoryAdded":`已添加分类「{name}」`,"action.categoryRenamed":`分类已改名为「{name}」`,"action.categoryDeleted":`已删除分类「{name}」，其中的模型已移到「未分类」`,"installed.context":`{context} 上下文`,"installed.source.curated":`精选`,"installed.source.huggingface":`Hugging Face`,"installed.source.modelscope":`ModelScope`,"installed.source.url":`直接链接`,"installed.source.local":`本机导入`,"installed.status.unloaded":`未启动`,"installed.status.loading":`加载中…`,"installed.status.loaded":`运行中`,"installed.status.sleeping":`休眠中`,"installed.status.error":`启动失败`,"installed.status.missing":`文件缺失`,"installed.runtimeMissingHint":`先安装或检测到 llama.cpp 引擎后才能启动模型。`,"installed.visionBadge":`视觉`,"installed.visionHint":`视觉模型 · 支持图片输入`,"downloads.queued":`排队中`,"downloads.downloading":`下载中`,"downloads.verifying":`校验中`,"downloads.paused":`已暂停`,"downloads.error":`下载失败`,"downloads.completed":`已完成`,"downloads.pause":`暂停`,"downloads.resume":`继续`,"downloads.cancel":`取消`,"downloads.retry":`重试`,"downloads.dismiss":`移除记录`,"downloads.progressLabel":`{name} 下载进度`,"downloads.bytes":`{done} / {total}`,"downloads.eta":`剩余 {eta}`,"downloads.files":`文件 {done}/{total}`,"downloads.verifyingHint":`正在校验文件完整性…`,"downloads.pausedHint":`已暂停，可随时继续。`,"add.intro":`除了模型库，还可以导入本机已有的 GGUF 文件，或通过直链与仓库地址添加模型。支持文字 GGUF；带配套 mmproj 的视觉 GGUF 也可导入、下载，并在支持图片的对话中识图。模型本身仍需 llama.cpp 支持。`,"add.import.title":`导入本机文件`,"add.import.desc":`登记一个已经下载好的 .gguf 文件；视觉模型请同时填写配套的 mmproj。文件不会被复制或移动；删除模型时只移除记录。`,"add.import.pathLabel":`主模型 GGUF 文件路径`,"add.import.pathPlaceholder":`例如 D:\\models\\Qwen3-4B-Q4_K_M.gguf`,"add.import.mmprojLabel":`视觉投影文件（mmproj）路径（可选）`,"add.import.mmprojPlaceholder":`例如 D:\\models\\Qwen3-VL-4B-mmproj-F16.gguf`,"add.import.mmprojHint":`导入视觉模型时填写配套 mmproj GGUF 的绝对路径；纯文字模型留空。`,"add.import.mmprojInvalid":`视觉投影文件路径需要指向一个 .gguf 文件。`,"add.import.nameLabel":`显示名称（可选）`,"add.import.namePlaceholder":`默认使用文件名`,"add.import.submit":`导入模型`,"add.import.busy":`正在导入…`,"add.import.required":`请填写 GGUF 文件路径。`,"add.import.invalid":`路径需要指向一个 .gguf 文件。`,"add.import.success":`已导入模型「{name}」。`,"add.url.title":`通过直接链接下载`,"add.url.desc":`粘贴一个 .gguf 文件的 https 直链；填写 SHA-256 可以在下载完成后校验完整性。直链一次只下载一个文件；视觉模型需要配套 mmproj，请改用本机导入或仓库地址添加。`,"add.url.urlLabel":`文件直链`,"add.url.urlPlaceholder":`https://…/model-Q4_K_M.gguf`,"add.url.nameLabel":`显示名称（可选）`,"add.url.namePlaceholder":`默认使用文件名`,"add.url.shaLabel":`SHA-256（可选）`,"add.url.shaPlaceholder":`64 位十六进制摘要`,"add.url.submit":`开始下载`,"add.url.busy":`正在创建下载…`,"add.url.required":`请填写文件直链。`,"add.url.invalid":`请输入以 http:// 或 https:// 开头的有效链接。`,"add.url.shaInvalid":`SHA-256 应为 64 位十六进制字符。`,"add.url.started":`已开始下载「{name}」。`,"add.repo.title":`通过仓库地址添加`,"add.repo.desc":`输入 Hugging Face 或 ModelScope 的仓库 ID，查看其中的 GGUF 文件后选择量化版本下载；带配套 mmproj 的视觉模型会在量化行中标注。`,"add.repo.sourceLabel":`仓库来源`,"add.repo.repoLabel":`仓库 ID`,"add.repo.repoPlaceholder":`例如 Qwen/Qwen3-4B-GGUF`,"add.repo.submit":`查看文件`,"add.repo.busy":`正在读取…`,"add.repo.required":`请填写仓库 ID。`,"add.repo.invalid":`仓库 ID 的格式应类似 owner/repo。`,"add.repo.error":`无法读取仓库文件`,"add.repo.resultTitle":`选择要下载的量化版本`,"add.repo.close":`收起`,"action.started":`已启动「{name}」。`,"action.stopped":`已关闭「{name}」，并释放它占用的内存。`,"action.deleted":`已删除「{name}」。`,"action.modeSaved":`「{name}」已切换为{mode}模式。`,"action.downloadStarted":`已开始下载「{name}」。`,"action.downloadPaused":`已暂停下载「{name}」。`,"action.downloadResumed":`已继续下载「{name}」。`,"action.downloadCancelled":`已取消下载「{name}」。`,"action.downloadRetried":`已重新开始下载「{name}」。`,"action.downloadDismissed":`已移除下载记录。`,"action.downloadCompleted":`下载完成：「{name}」现在可以启动了。`,"action.installStarted":`已开始安装 llama.cpp 运行时，请保持 DSH 运行。`,"action.installDone":`llama.cpp 运行时已安装。`,"action.detectDone":`已重新检测 llama.cpp 运行时。`,"action.detectFound":`已找到可用的 llama.cpp 运行时。`,"footer.dataDir":`数据目录`,"footer.provider":`模型提供方`,"footer.version":`版本 {version}`,"footer.localOnly":`模型与对话都留在这台电脑上`};const en={"nav":`Local models`,"title":`Local models`,"intro":`Run GGUF models on this machine — text models and vision models with a paired mmproj. Pick a quantization from the library and use it right from the conversation model selector — your prompts never leave this computer.`,"refresh":`Refresh`,"refreshing":`Refreshing…`,"hardware.thisMachine":`This machine`,"hardware.gpu":`{gpu} · {vram} VRAM`,"hardware.ram":`{memory} RAM`,"engine.running":`Engine running`,"engine.ready":`Engine ready`,"engine.installing":`Installing engine`,"engine.installingPct":`Installing engine {pct}%`,"engine.error":`Engine install failed`,"engine.missing":`No engine detected`,"engine.statusAria":`llama.cpp engine status: {status}`,"banner.missing.title":`An inference engine is still needed`,"banner.missing.body":`Local models are powered by llama.cpp. Install the pinned official runtime with one click, or install it yourself and detect it again.`,"banner.noInstaller":`One-click install is not available on this platform yet. Install llama.cpp yourself, set runtime.executable to the llama-server binary in the plugin configuration, then detect again.`,"banner.install":`Install runtime`,"banner.installing.title":`Installing the llama.cpp runtime`,"banner.installing.body":`It turns on by itself once the download and extraction finish — no DSH restart needed.`,"banner.installError.title":`The runtime installation did not finish`,"banner.retryInstall":`Retry install`,"banner.detect":`Detect again`,"banner.detecting":`Detecting…`,"tabs.label":`Local models views`,"tab.catalog":`Model library`,"tab.installed":`Installed`,"tab.add":`Add model`,"tab.downloadsBadgeTitle":`{n} download tasks not finished yet`,"feedback.dismiss":`Dismiss message`,"feedback.actionFailed":`That did not work: {message}`,"feedback.stateError":`Could not read local model state: {message}`,"feedback.stateErrorTitle":`Could not read local model state`,"feedback.offline":`Lost the local service — retrying automatically…`,"feedback.retry":`Retry`,"feedback.loading":`Reading local models…`,"error.network":`Could not reach the local service. Make sure DSH is still running.`,"error.badResponse":`The local service returned a response that could not be read.`,"error.http":`Request failed (HTTP {status})`,"error.unknown":`Something went wrong. Please try again.`,"catalog.search.label":`Search models`,"catalog.search.placeholder":`Search models, e.g. Qwen3, Qwen3-VL, Llama, DeepSeek…`,"catalog.search.clear":`Clear search`,"catalog.search.loading":`Searching…`,"catalog.source.label":`Source`,"catalog.source.curated":`Curated`,"catalog.source.huggingface":`Hugging Face`,"catalog.source.modelscope":`ModelScope`,"catalog.source.hint.curated":`Built-in verified models; browsing works offline.`,"catalog.source.hint.live":`Live search of public repositories. A publisher may be a community author or organization, not necessarily the original model vendor.`,"catalog.vendor.label":`Publisher`,"catalog.vendor.all":`All publishers`,"catalog.origin.publisherTitle":`Publisher: the account that uploaded this repository`,"catalog.origin.official":`Official`,"catalog.origin.officialTitle":`The publisher is the original model vendor’s official account`,"catalog.origin.community":`Third-party`,"catalog.origin.communityTitle":`Not the original vendor’s official account (third-party quantization, a lab, or an individual upload)`,"catalog.origin.vendor":`Vendor: {vendor}`,"catalog.origin.vendorTitle":`Original model brand (distinct from the repository publisher)`,"catalog.origin.legend":`Vendor = original model brand; Publisher = the account that uploaded the repository. Only the vendor’s official account is marked Official; all others are Third-party. Source badges do not imply model quality.`,"catalog.empty.title":`No models found`,"catalog.empty.body":`Try another keyword or source — or paste a direct link in Add model, or look up files by repository ID.`,"catalog.empty.reset":`Clear filters`,"catalog.error.title":`The model library is unavailable`,"catalog.error.retry":`Reload`,"catalog.loadMore":`Load more`,"catalog.loadingMore":`Loading…`,"catalog.detail.back":`Back to the library`,"catalog.detail.downloads":`{n} downloads`,"catalog.detail.likes":`{n} likes`,"catalog.detail.updated":`Updated {date}`,"catalog.detail.quantizations":`Choose a quantization`,"catalog.detail.quantizationsHint":`Recommended variants are marked. Smaller numbers use less space and trade away some quality; sizes for vision models already include their paired mmproj.`,"catalog.detail.recommended":`Recommended`,"catalog.detail.download":`Download`,"catalog.detail.starting":`Starting…`,"catalog.detail.gated.title":`This repository requires accepting a license first`,"catalog.detail.gated.body":`Sign in on the model page and accept its license terms first. This version cannot download with an access token yet, so it cannot be fetched from here for now.`,"catalog.detail.gatedBadge":`Gated`,"catalog.detail.openPage":`Open model page`,"catalog.detail.noVariants":`No downloadable GGUF quantizations were found in this repository.`,"catalog.detail.files":`{n} files`,"catalog.detail.license":`License`,"catalog.detail.params":`Parameters`,"catalog.detail.size":`Size`,"catalog.detail.repoSizeShort":`Repo total`,"catalog.detail.repoSize":`Whole-repository total across all quantizations and files; not the size of one quantization. Check each quantization in the detail list.`,"catalog.detail.loading":`Reading quantizations…`,"catalog.detail.error":`Could not load model details`,"catalog.detail.retry":`Retry`,"catalog.detail.unknownLicense":`License not stated`,"catalog.fit.minVram":`Min VRAM ~{size}`,"catalog.fit.minRam":`Min RAM ~{size}`,"catalog.fit.estimateHint":`Estimated from model file size plus at least 15% / 768 MiB cache headroom; for reference only.`,"catalog.fit.warnTitleVram":`Estimated from file size plus at least 15% / 768 MiB cache headroom. This machine has about {available} VRAM and may not be able to run it — try a smaller quantization or a machine with more VRAM.`,"catalog.fit.warnTitleRam":`Estimated from file size plus at least 15% / 768 MiB cache headroom. This machine has about {available} RAM and may not be able to run it — try a smaller quantization or more RAM.`,"catalog.fit.noteVram":`About {available} VRAM available; this model may fail to load. Try a smaller quantization or more VRAM.`,"catalog.fit.noteRam":`About {available} RAM available; this model may fail to load. Try a smaller quantization or more RAM.`,"catalog.fit.fullLoadVram":`Full load ~{size} VRAM`,"catalog.fit.fullLoadRam":`Full load ~{size} RAM`,"catalog.fit.offloadHint":`This is a full-model load estimate only. Ultra-sparse MoE models with Engram tables such as Qwen4 can offload experts/embeddings to RAM or SSD (a community test ran on 8 GB VRAM + 32 GB RAM + NVMe + Strata), so full-load size is not a minimum VRAM requirement; the plugin’s default llama-server does not enable such offload.`,"catalog.visionBadge":`Vision`,"catalog.visionHint":`Vision model · accepts image input`,"catalog.detail.visionLine":`Accepts image input. The chosen quantization is downloaded together with its paired vision projector (mmproj).`,"catalog.detail.includesMmproj":`Includes vision projector`,"catalog.detail.includesMmprojHint":`This quantization includes the paired vision projector (mmproj); it is installed together with the main model.`,"installed.downloadsTitle":`Downloads`,"installed.title":`Installed models`,"installed.empty.title":`No local models yet`,"installed.empty.body":`Pick a model that fits this machine from the library, or import a .gguf file you already have.`,"installed.empty.browse":`Browse the library`,"installed.empty.import":`Import a local file`,"installed.start":`Start`,"installed.starting":`Starting…`,"installed.stop":`Stop`,"installed.stopping":`Stopping…`,"installed.retryStart":`Start again`,"installed.delete":`Delete`,"installed.deleting":`Deleting…`,"installed.deleteConfirmTitle":`Delete “{name}”?`,"installed.deleteConfirmManaged":`The downloaded model files will be removed too; you will need to download them again.`,"installed.deleteConfirmLocal":`Only this list entry is removed — the original file on disk stays where it is.`,"installed.deleteConfirm":`Delete model`,"installed.cancel":`Cancel`,"installed.mode.label":`Chat mode`,"installed.mode.light":`Light`,"installed.mode.standard":`Standard`,"installed.mode.lightHint":`A short system prompt and no tool definitions — best for everyday chat and small models.`,"installed.mode.standardHint":`The full system prompt and tools — best for capable models doing agent work.`,"installed.mode.standardNeedsContext":`Standard needs ≥32K context`,"installed.mode.standardUnavailable":`Standard mode sends the full DSH prompt and tools and needs at least 32K context. This model has only {context}, so a request would exceed its context immediately; use Light instead.`,"installed.mode.saving":`Saving mode…`,"installed.manageCategories":`Manage categories`,"installed.manageCategoriesClose":`Close category manager`,"installed.categories.title":`Categories`,"installed.categories.hint":`Group models into categories. Settings shows one section per category and the native model selector shows the category as a badge beside the model name.`,"installed.categories.newPlaceholder":`New category name (e.g. Vision, Chat)`,"installed.categories.add":`Add`,"installed.categories.rename":`Rename`,"installed.categories.save":`Save`,"installed.categories.cancel":`Cancel`,"installed.categories.delete":`Delete`,"installed.categories.deleteHint":`Deleting a category moves its models to Uncategorized; models and files are kept.`,"installed.categories.empty":`No categories yet. Type a name below to create one.`,"installed.uncategorized":`Uncategorized`,"installed.hiddenCount":`{n} hidden from selector`,"installed.hiddenHint":`Hidden models stay here but do not appear in the model selector.`,"installed.records.summary":`{n} completed download records`,"installed.records.hint":`Collapsed by default. Open to inspect or remove records; removing a record never deletes model files.`,"installed.card.organize":`Organize`,"installed.card.collapse":`Close`,"installed.card.displayName":`Display name`,"installed.card.nameHint":`Display name only; used in settings and the selector.`,"installed.card.saveName":`Save`,"installed.card.category":`Category`,"installed.card.showInSelector":`Show in model selector`,"installed.card.showInSelectorHint":`When off, the model stays installed but is hidden from the selector.`,"installed.card.hiddenBadge":`Hidden from selector`,"installed.card.defaultReasoning":`Default thinking effort`,"installed.card.reasoningHint":`Default for new chats; you can still switch in the composer.`,"installed.card.unsupportedReasoning":`This model does not expose thinking efforts.`,"installed.reasoning.off":`Off`,"installed.reasoning.low":`Low`,"installed.reasoning.medium":`Medium`,"installed.reasoning.high":`High`,"installed.reasoning.offHint":`No thinking; answer directly (fastest)`,"installed.reasoning.lowHint":`Light thinking`,"installed.reasoning.mediumHint":`Moderate thinking`,"installed.reasoning.highHint":`Deep thinking (slower, possibly more accurate)`,"installed.reasoning.on":`On`,"installed.reasoning.onHint":`Enable thinking: reason before answering (slower; Qwen3.5 offers an on/off switch only)`,"action.metaSaved":`Updated settings for "{name}"`,"action.categoryAdded":`Added category "{name}"`,"action.categoryRenamed":`Category renamed to "{name}"`,"action.categoryDeleted":`Deleted category "{name}"; its models moved to Uncategorized`,"installed.context":`{context} context`,"installed.source.curated":`Curated`,"installed.source.huggingface":`Hugging Face`,"installed.source.modelscope":`ModelScope`,"installed.source.url":`Direct link`,"installed.source.local":`Local import`,"installed.status.unloaded":`Stopped`,"installed.status.loading":`Loading…`,"installed.status.loaded":`Running`,"installed.status.sleeping":`Sleeping`,"installed.status.error":`Failed to start`,"installed.status.missing":`File missing`,"installed.runtimeMissingHint":`Install or detect the llama.cpp engine before starting a model.`,"installed.visionBadge":`Vision`,"installed.visionHint":`Vision model · accepts image input`,"downloads.queued":`Queued`,"downloads.downloading":`Downloading`,"downloads.verifying":`Verifying`,"downloads.paused":`Paused`,"downloads.error":`Download failed`,"downloads.completed":`Completed`,"downloads.pause":`Pause`,"downloads.resume":`Resume`,"downloads.cancel":`Cancel`,"downloads.retry":`Retry`,"downloads.dismiss":`Dismiss`,"downloads.progressLabel":`{name} download progress`,"downloads.bytes":`{done} / {total}`,"downloads.eta":`{eta} left`,"downloads.files":`File {done}/{total}`,"downloads.verifyingHint":`Verifying file integrity…`,"downloads.pausedHint":`Paused — resume any time.`,"add.intro":`Beyond the library, you can import a GGUF file you already have, or add a model from a direct link or repository address. Text GGUFs are supported; vision GGUFs with a paired mmproj can also be imported or downloaded and used for image input in conversations that support images. The model architecture still has to be supported by llama.cpp.`,"add.import.title":`Import a local file`,"add.import.desc":`Register a .gguf file that is already on this computer; for a vision model, also point to its paired mmproj. Files are not copied or moved; deleting the model only removes the entry.`,"add.import.pathLabel":`Main GGUF model file path`,"add.import.pathPlaceholder":`e.g. D:\\models\\Qwen3-4B-Q4_K_M.gguf`,"add.import.mmprojLabel":`Vision projector (mmproj) path (optional)`,"add.import.mmprojPlaceholder":`e.g. D:\\models\\Qwen3-VL-4B-mmproj-F16.gguf`,"add.import.mmprojHint":`For a vision model, enter the absolute path to its paired mmproj GGUF; leave blank for a text-only model.`,"add.import.mmprojInvalid":`The vision projector path must point to a .gguf file.`,"add.import.nameLabel":`Display name (optional)`,"add.import.namePlaceholder":`Defaults to the file name`,"add.import.submit":`Import model`,"add.import.busy":`Importing…`,"add.import.required":`Enter the path to a .gguf file.`,"add.import.invalid":`The path must point to a .gguf file.`,"add.import.success":`Imported “{name}”.`,"add.url.title":`Download from a direct link`,"add.url.desc":`Paste a direct https link to a .gguf file. Add a SHA-256 digest to verify the file once the download finishes. A direct link downloads a single file only; vision models need a paired mmproj, so add them through a repository or local import.`,"add.url.urlLabel":`Direct file URL`,"add.url.urlPlaceholder":`https://…/model-Q4_K_M.gguf`,"add.url.nameLabel":`Display name (optional)`,"add.url.namePlaceholder":`Defaults to the file name`,"add.url.shaLabel":`SHA-256 (optional)`,"add.url.shaPlaceholder":`64-character hex digest`,"add.url.submit":`Start download`,"add.url.busy":`Starting download…`,"add.url.required":`Enter the direct file URL.`,"add.url.invalid":`Enter a valid URL that starts with http:// or https://.`,"add.url.shaInvalid":`SHA-256 must be 64 hexadecimal characters.`,"add.url.started":`Download started for “{name}”.`,"add.repo.title":`Add from a repository`,"add.repo.desc":`Enter a Hugging Face or ModelScope repository ID, look through its GGUF files, then choose a quantization to download. Vision models with a paired mmproj are marked in their quantization rows.`,"add.repo.sourceLabel":`Repository source`,"add.repo.repoLabel":`Repository ID`,"add.repo.repoPlaceholder":`e.g. Qwen/Qwen3-4B-GGUF`,"add.repo.submit":`View files`,"add.repo.busy":`Loading…`,"add.repo.required":`Enter a repository ID.`,"add.repo.invalid":`A repository ID looks like owner/repo.`,"add.repo.error":`Could not read repository files`,"add.repo.resultTitle":`Choose a quantization to download`,"add.repo.close":`Close`,"action.started":`Started “{name}”.`,"action.stopped":`Stopped “{name}” and released its memory.`,"action.deleted":`Deleted “{name}”.`,"action.modeSaved":`“{name}” is now in {mode} mode.`,"action.downloadStarted":`Download started for “{name}”.`,"action.downloadPaused":`Paused “{name}”.`,"action.downloadResumed":`Resumed “{name}”.`,"action.downloadCancelled":`Cancelled “{name}”.`,"action.downloadRetried":`Restarted “{name}”.`,"action.downloadDismissed":`Download record dismissed.`,"action.downloadCompleted":`Download finished: “{name}” is ready to start.`,"action.installStarted":`Started installing the llama.cpp runtime. Keep DSH running.`,"action.installDone":`The llama.cpp runtime is installed.`,"action.detectDone":`Checked for the llama.cpp runtime again.`,"action.detectFound":`Found a usable llama.cpp runtime.`,"footer.dataDir":`Data directory`,"footer.provider":`Provider`,"footer.version":`Version {version}`,"footer.localOnly":`Models and chats stay on this computer`};const SOURCE_LABEL_KEYS={curated:`catalog.source.curated`,huggingface:`catalog.source.huggingface`,modelscope:`catalog.source.modelscope`};const TAB_LABEL_KEYS={catalog:`tab.catalog`,installed:`tab.installed`,add:`tab.add`};const ORIGIN_LABEL_KEYS={curated:`installed.source.curated`,huggingface:`installed.source.huggingface`,modelscope:`installed.source.modelscope`,url:`installed.source.url`,local:`installed.source.local`};const MODE_LABEL_KEYS={light:`installed.mode.light`,standard:`installed.mode.standard`};const REASONING_LABEL_KEYS={off:`installed.reasoning.off`,low:`installed.reasoning.low`,medium:`installed.reasoning.medium`,high:`installed.reasoning.high`};const REASONING_HINT_KEYS={off:`installed.reasoning.offHint`,low:`installed.reasoning.lowHint`,medium:`installed.reasoning.mediumHint`,high:`installed.reasoning.highHint`};const MODEL_STATUS_KEYS={unloaded:`installed.status.unloaded`,loading:`installed.status.loading`,loaded:`installed.status.loaded`,sleeping:`installed.status.sleeping`,error:`installed.status.error`,missing:`installed.status.missing`};const DOWNLOAD_STATUS_KEYS={queued:`downloads.queued`,downloading:`downloads.downloading`,verifying:`downloads.verifying`,paused:`downloads.paused`,error:`downloads.error`,completed:`downloads.completed`};function Svg({size=16,children}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`svg`,{width:size,height:size,viewBox:`0 0 16 16`,fill:`none`,stroke:`currentColor`,strokeWidth:`1.5`,strokeLinecap:`round`,strokeLinejoin:`round`,"aria-hidden":`true`,focusable:`false`,children})}function IconLayers({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.2 5.2 8 2.3l5.8 2.9L8 8.1 2.2 5.2Z`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.2 8.3 8 11.2l5.8-2.9`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.2 11.2 8 14.1l5.8-2.9`})]})}function IconSearch({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`circle`,{cx:`7`,cy:`7`,r:`4.2`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`m10.2 10.2 3.1 3.1`})]})}function IconRefresh({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M13.2 6.1A5.4 5.4 0 0 0 3.4 5`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.8 9.9A5.4 5.4 0 0 0 12.6 11`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M13.4 3.1v3.2h-3.2`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.6 12.9v-3.2h3.2`})]})}function IconClose({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`m4 4 8 8M12 4l-8 8`})})}function IconArrowRight({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M3 8h10M9 4l4 4-4 4`})})}function IconArrowLeft({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M13 8H3M7 4 3 8l4 4`})})}function IconDownload({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M8 2.5v7.3M4.9 6.9 8 10l3.1-3.1`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.8 11.2v1.6c0 .5.4.9.9.9h8.6c.5 0 .9-.4.9-.9v-1.6`})]})}function IconCheck({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`m3 8.4 3.1 3.1L13 4.6`})})}function IconAlert({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M8 2.2 14.2 13H1.8L8 2.2Z`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M8 6.1v3.3`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`circle`,{cx:`8`,cy:`11.1`,r:`0.55`,fill:`currentColor`,stroke:`none`})]})}function IconInfo({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`circle`,{cx:`8`,cy:`8`,r:`5.8`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M8 7.4v3.1`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`circle`,{cx:`8`,cy:`5.1`,r:`0.55`,fill:`currentColor`,stroke:`none`})]})}function IconFolder({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.2 4.4c0-.5.4-.9.9-.9h2.7l1.3 1.5h5.8c.5 0 .9.4.9.9v6.1c0 .5-.4.9-.9.9H3.1a.9.9 0 0 1-.9-.9V4.4Z`})})}function IconLink({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M6.7 9.3a2.8 2.8 0 0 0 4 0l1.9-1.9a2.8 2.8 0 0 0-4-4l-1 1`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M9.3 6.7a2.8 2.8 0 0 0-4 0L3.4 8.6a2.8 2.8 0 0 0 4 4l1-1`})]})}function IconPackage({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M8 1.9 13.4 4.8v6.4L8 14.1 2.6 11.2V4.8L8 1.9Z`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.8 5 8 7.9 13.2 5M8 7.9v6`})]})}function IconTrash({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M2.8 4.4h10.4M6 4.4V3c0-.4.3-.7.7-.7h2.6c.4 0 .7.3.7.7v1.4`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M4.1 4.4 4.6 13c0 .4.4.8.9.8h5c.5 0 .9-.4.9-.8l.5-8.6`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M6.6 7v4M9.4 7v4`})]})}function IconPlay({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M5 3.3v9.4L12.6 8 5 3.3Z`,fill:`currentColor`,stroke:`none`})})}function IconStop({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`rect`,{x:`3.6`,y:`3.6`,width:`8.8`,height:`8.8`,rx:`1.6`,fill:`currentColor`,stroke:`none`})})}function IconLock({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`rect`,{x:`3`,y:`7`,width:`10`,height:`6.6`,rx:`1.4`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7`})]})}function IconSpark({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Svg,{size,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M8 1.8 9.3 5.9 13.4 7.2 9.3 8.5 8 12.6 6.7 8.5 2.6 7.2 6.7 5.9 8 1.8Z`})})}function IconEye({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Svg,{size,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`M1.7 8c1.2-2.3 3.6-3.9 6.3-3.9S13.1 5.7 14.3 8c-1.2 2.3-3.6 3.9-6.3 3.9S2.9 10.3 1.7 8Z`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`circle`,{cx:`8`,cy:`8`,r:`2`})]})}function Chip({tone=`neutral`,children,className}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-chip lm-chipTone-${tone}${className===void 0?``:` ${className}`}`,children})}function ProgressBar({value,tone=`info`,indeterminate=false,label}){const clamped=Math.min(100,Math.max(0,Math.round(value)));return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-progress lm-progressTone-${tone}${indeterminate?` lm-progressIndeterminate`:``}`,role:`progressbar`,"aria-label":label,"aria-valuemin":0,"aria-valuemax":100,"aria-valuenow":indeterminate?void 0:clamped,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-progressFill`,style:{width:`${clamped}%`}})})}function Notice({kind,text,onDismiss,dismissLabel}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-notice lm-notice${kind===`success`?`Success`:kind===`error`?`Error`:`Info`}`,role:`status`,"aria-live":`polite`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-noticeIcon`,children:kind===`success`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconCheck,{size:14}):kind===`error`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:14}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconInfo,{size:14})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-noticeText`,children:text}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-iconBtn`,onClick:onDismiss,"aria-label":dismissLabel,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconClose,{size:13})})]})}function StateBlock({tone,icon,title,body,children}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-state${tone===`error`?` lm-stateError`:``}`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-stateIcon`,children:icon}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-stateTitle`,children:title}),body===void 0?null:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-stateBody`,children:body}),children===void 0?null:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-stateActions`,children})]})}function fitNeedText(t,fit){return t(fit.target===`vram`?`catalog.fit.minVram`:`catalog.fit.minRam`,{size:formatBytes(fit.needBytes)})}function fitFullLoadText(t,fit){return t(fit.target===`vram`?`catalog.fit.fullLoadVram`:`catalog.fit.fullLoadRam`,{size:formatBytes(fit.needBytes)})}function fitWarnTitle(t,fit){return t(fit.target===`vram`?`catalog.fit.warnTitleVram`:`catalog.fit.warnTitleRam`,{available:formatBytes(fit.availableBytes)})}function fitNoteText(t,fit){return t(fit.target===`vram`?`catalog.fit.noteVram`:`catalog.fit.noteRam`,{available:formatBytes(fit.availableBytes)})}function QuantList({t,variants,gated,busyKey,onDownload,hardware,offloadHint=false}){if(variants.length===0)return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-note`,children:t(`catalog.detail.noVariants`)});return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-quantList`,children:variants.map((variant,index)=>{const busy=busyKey===variant.id;const hasMmproj=variantHasMmproj(variant);const firstFile=(variant.files.find(file=>file.role!==`mmproj`)??variant.files[0])?.path??``;const fileCount=variant.files.length;const fit=machineMemoryFit(variant.sizeBytes,hardware);const warn=fit!==void 0&&fit.tooLarge&&!offloadHint;const key=variant.id.length>0?variant.id:`variant-${index}`;return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-variant`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-variantMain`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-variantTitleRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-variantLabel`,children:variant.label.length>0?variant.label:variant.id}),variant.recommended===true?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeBrand`,children:t(`catalog.detail.recommended`)}):null,hasMmproj?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-badge lm-badgeVision`,title:t(`catalog.detail.includesMmprojHint`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconEye,{size:11}),t(`catalog.detail.includesMmproj`)]}):null]}),variant.note===void 0||variant.note.length===0?null:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-variantNote`,children:variant.note}),firstFile.length===0?null:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-variantFiles`,title:variant.files.filter(file=>file.role!==`mmproj`).map(file=>file.path).join(`
`),children:[basename(firstFile),fileCount>1?` · ${t(`catalog.detail.files`,{n:fileCount})}`:``]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-variantSide`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-variantSize`,children:formatBytes(variant.sizeBytes)}),fit!==void 0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-fitChip${warn?` lm-fitChipWarn`:``}`,title:offloadHint?t(`catalog.fit.offloadHint`):fit.tooLarge?fitWarnTitle(t,fit):t(`catalog.fit.estimateHint`),children:[warn?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:11}):null,offloadHint?fitFullLoadText(t,fit):fitNeedText(t,fit)]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnPrimary lm-btnSm`,disabled:gated||busyKey!==null,onClick:()=>onDownload(variant),children:[busy?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconDownload,{size:13}),busy?t(`catalog.detail.starting`):t(`catalog.detail.download`)]})]})]},key)})})}function mergePublishers(current,items){return uniquePublishers([...current.map(publisher=>({publisher})),...items])}function SkeletonGrid(){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-grid`,"aria-hidden":`true`,children:[0,1,2,3].map(index=>/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-skelCard`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine lm-skelLineTall`,style:{width:`62%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`38%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`94%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`76%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`54%`}})]},index))})}function ResultCard({item,t,onOpen,hardware}){const title=item.name.length>0?item.name:item.repoId;const showRepo=item.repoId.length>0&&item.repoId!==title;const publisher=publisherOf(item);const kind=publisherKindOf(item);const modelVendor=modelVendorOf(item);const showVendor=showModelVendor(item);const aggregateSize=isRepoAggregateSize(item);const offloadModel=isOffloadMoEModel(item);const fit=aggregateSize||offloadModel?void 0:machineMemoryFit(item.sizeBytes,hardware);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-result`,onClick:onOpen,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-resultTop`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-resultName`,children:title}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-resultArrow`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconArrowRight,{size:15})})]}),showRepo?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-resultRepo lm-mono`,children:item.repoId}):null,item.description!==void 0&&item.description.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-resultDesc`,children:item.description}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-resultMeta`,children:[publisher.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeBrand`,title:t(`catalog.origin.publisherTitle`),children:publisher}):null,kind===`official`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeOfficial`,title:t(`catalog.origin.officialTitle`),children:t(`catalog.origin.official`)}):null,kind===`community`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeCommunity`,title:t(`catalog.origin.communityTitle`),children:t(`catalog.origin.community`)}):null,showVendor?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.origin.vendorTitle`),children:t(`catalog.origin.vendor`,{vendor:modelVendor})}):null,isVisionCatalog(item)?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-badge lm-badgeVision`,title:t(`catalog.visionHint`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconEye,{size:11}),t(`catalog.visionBadge`)]}):null,item.params!==void 0&&item.params.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.detail.params`),children:item.params}):null,item.sizeBytes!==void 0&&item.sizeBytes>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:aggregateSize?t(`catalog.detail.repoSize`):t(`catalog.detail.size`),children:aggregateSize?`${t(`catalog.detail.repoSizeShort`)} ${formatBytes(item.sizeBytes)}`:formatBytes(item.sizeBytes)}):null,fit!==void 0&&fit.tooLarge?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-fitChip lm-fitChipWarn`,title:fitWarnTitle(t,fit),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:11}),fitNeedText(t,fit)]}):null,item.license!==void 0&&item.license.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.detail.license`),children:item.license}):null,item.gated===true?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-badge lm-badgeWarn`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLock,{size:11}),t(`catalog.detail.gatedBadge`)]}):null,item.downloads!==void 0&&item.downloads>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-metaStat`,title:t(`catalog.detail.downloads`,{n:formatCount(item.downloads)}),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconDownload,{size:11}),formatCount(item.downloads)]}):null,item.likes!==void 0&&item.likes>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-metaStat`,title:t(`catalog.detail.likes`,{n:formatCount(item.likes)}),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconSpark,{size:11}),formatCount(item.likes)]}):null]})]})}function DetailHeader({detail,t,hardware}){const model=detail.model;const title=model.name.length>0?model.name:model.repoId;const pageUrl=detail.pageUrl;const licenseUrl=model.licenseUrl;const publisher=publisherOf(model);const kind=publisherKindOf(model);const modelVendor=modelVendorOf(model);const showVendor=showModelVendor(model);const aggregateSize=isRepoAggregateSize(model);const offloadModel=isOffloadMoEModel(model);const fit=aggregateSize||offloadModel?void 0:machineMemoryFit(model.sizeBytes,hardware);const tags=[];if(model.family!==void 0&&model.family.length>0&&model.family!==modelVendor)tags.push(model.family);if(Array.isArray(model.tags)){for(const tag of model.tags)if(typeof tag===`string`&&tag.length>0&&tag.length<=28&&!tags.includes(tag))tags.push(tag)}const updated=formatDate(model.updatedAt);const safePageUrl=pageUrl!==void 0&&isHttpUrl(pageUrl)?pageUrl:void 0;const safeLicenseUrl=licenseUrl!==void 0&&isHttpUrl(licenseUrl)?licenseUrl:void 0;const vision=isVisionCatalog(model);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-detailCard`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-detailTitle`,children:title}),model.repoId.length>0&&model.repoId!==title?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-detailRepo lm-mono`,children:model.repoId}):null,model.description!==void 0&&model.description.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-detailDesc`,children:model.description}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-detailMeta`,children:[publisher.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeBrand`,title:t(`catalog.origin.publisherTitle`),children:publisher}):null,kind===`official`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeOfficial`,title:t(`catalog.origin.officialTitle`),children:t(`catalog.origin.official`)}):null,kind===`community`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeCommunity`,title:t(`catalog.origin.communityTitle`),children:t(`catalog.origin.community`)}):null,showVendor?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.origin.vendorTitle`),children:t(`catalog.origin.vendor`,{vendor:modelVendor})}):null,vision?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-badge lm-badgeVision`,title:t(`catalog.visionHint`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconEye,{size:11}),t(`catalog.visionBadge`)]}):null,model.params!==void 0&&model.params.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.detail.params`),children:model.params}):null,model.sizeBytes!==void 0&&model.sizeBytes>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:aggregateSize?t(`catalog.detail.repoSize`):t(`catalog.detail.size`),children:aggregateSize?`${t(`catalog.detail.repoSizeShort`)} ${formatBytes(model.sizeBytes)}`:formatBytes(model.sizeBytes)}):null,fit!==void 0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-fitChip${fit.tooLarge?` lm-fitChipWarn`:``}`,title:fit.tooLarge?fitWarnTitle(t,fit):t(`catalog.fit.estimateHint`),children:[fit.tooLarge?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:11}):null,fitNeedText(t,fit)]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.detail.license`),children:model.license!==void 0&&model.license.length>0?model.license:t(`catalog.detail.unknownLicense`)}),model.gated===true?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-badge lm-badgeWarn`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLock,{size:11}),t(`catalog.detail.gatedBadge`)]}):null,model.downloads!==void 0&&model.downloads>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-metaStat`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconDownload,{size:11}),t(`catalog.detail.downloads`,{n:formatCount(model.downloads)})]}):null,model.likes!==void 0&&model.likes>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-metaStat`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconSpark,{size:11}),t(`catalog.detail.likes`,{n:formatCount(model.likes)})]}):null,updated.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaStat`,children:t(`catalog.detail.updated`,{date:updated})}):null]}),fit!==void 0&&fit.tooLarge?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`p`,{className:`lm-fitNote`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-fitNoteIcon`,"aria-hidden":`true`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:12})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:fitNoteText(t,fit)})]}):null,offloadModel?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-originNote`,children:t(`catalog.fit.offloadHint`)}):null,publisher.length>0||kind!==void 0||showVendor?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-originNote`,children:t(`catalog.origin.legend`)}):null,vision?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`p`,{className:`lm-visionLine`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-visionIcon`,"aria-hidden":`true`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconEye,{size:13})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`catalog.detail.visionLine`)})]}):null,tags.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-tagRow`,children:tags.map(tag=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-tag`,children:tag},tag))}):null,safePageUrl!==void 0||safeLicenseUrl!==void 0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-detailLinks`,children:[safePageUrl!==void 0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`a`,{className:`lm-link`,href:safePageUrl,target:`_blank`,rel:`noreferrer noopener`,children:[t(`catalog.detail.openPage`),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconArrowRight,{size:12})]}):null,safeLicenseUrl!==void 0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`a`,{className:`lm-link`,href:safeLicenseUrl,target:`_blank`,rel:`noreferrer noopener`,children:[t(`catalog.detail.license`),model.license!==void 0&&model.license.length>0?` · ${model.license}`:``,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconArrowRight,{size:12})]}):null]}):null]})}function CatalogView({t,notify,switchTab,refresh,hardware}){const[source,setSource]=(0,react.useState)(`curated`);const[query,setQuery]=(0,react.useState)(``);const[debouncedQuery,setDebouncedQuery]=(0,react.useState)(``);const[publisher,setPublisher]=(0,react.useState)(null);const[items,setItems]=(0,react.useState)([]);const[page,setPage]=(0,react.useState)(1);const[hasMore,setHasMore]=(0,react.useState)(false);const[note,setNote]=(0,react.useState)(null);const[status,setStatus]=(0,react.useState)(`loading`);const[error,setError]=(0,react.useState)(null);const[loadingMore,setLoadingMore]=(0,react.useState)(false);const[retryTick,setRetryTick]=(0,react.useState)(0);const[publishers,setPublishers]=(0,react.useState)({curated:[],huggingface:[],modelscope:[]});const[detailFor,setDetailFor]=(0,react.useState)(null);const[detail,setDetail]=(0,react.useState)(null);const[detailStatus,setDetailStatus]=(0,react.useState)(`idle`);const[detailError,setDetailError]=(0,react.useState)(null);const[detailBusyKey,setDetailBusyKey]=(0,react.useState)(null);const searchSeq=(0,react.useRef)(0);const detailSeq=(0,react.useRef)(0);const detailAbort=(0,react.useRef)(null);const loadingMoreRef=(0,react.useRef)(false);const mounted=(0,react.useRef)(true);(0,react.useEffect)(()=>{if(query.trim()===debouncedQuery)return void 0;const timer=window.setTimeout(()=>setDebouncedQuery(query.trim()),320);return()=>window.clearTimeout(timer)},[query,debouncedQuery]);(0,react.useEffect)(()=>{const controller=new AbortController;const seq=++searchSeq.current;loadingMoreRef.current=false;setStatus(`loading`);setError(null);setItems([]);setPage(1);setHasMore(false);setNote(null);setLoadingMore(false);setDetailFor(null);setDetail(null);setDetailError(null);setDetailStatus(`idle`);setDetailBusyKey(null);api.search({source,...debouncedQuery.length>0?{query:debouncedQuery}:{},...publisher!==null?{vendor:publisher}:{},page:1,limit:12},controller.signal).then(result=>{if(seq!==searchSeq.current)return;setItems(result.items);setPage(result.page>0?result.page:1);setHasMore(result.hasMore);setNote(result.note??null);setStatus(`ready`);setPublishers(previous=>({...previous,[source]:publisher===null?mergePublishers([],result.items):mergePublishers(previous[source],result.items)}))}).catch(failure=>{if(isAbortError(failure)||seq!==searchSeq.current)return;setError(failure);setStatus(`error`)});return()=>controller.abort()},[source,debouncedQuery,publisher,retryTick]);(0,react.useEffect)(()=>{mounted.current=true;return()=>{mounted.current=false;searchSeq.current+=1;detailSeq.current+=1;detailAbort.current?.abort()}},[]);const clearQuery=(0,react.useCallback)(()=>{setQuery(``);setDebouncedQuery(``)},[]);const clearFilters=(0,react.useCallback)(()=>{setQuery(``);setDebouncedQuery(``);setPublisher(null)},[]);const changeSource=(0,react.useCallback)(next=>{if(next===source)return;setSource(next);setPublisher(null);setPublishers(previous=>({...previous,[next]:[]}))},[source]);const loadMore=(0,react.useCallback)(()=>{if(loadingMoreRef.current||status!==`ready`||!hasMore)return;loadingMoreRef.current=true;setLoadingMore(true);const seq=searchSeq.current;const nextPage=page+1;api.search({source,...debouncedQuery.length>0?{query:debouncedQuery}:{},...publisher!==null?{vendor:publisher}:{},page:nextPage,limit:12}).then(result=>{if(!mounted.current||seq!==searchSeq.current)return;setItems(previous=>{const seen=new Set(previous.map(item=>`${item.source}:${item.repoId}`));return[...previous,...result.items.filter(item=>!seen.has(`${item.source}:${item.repoId}`))]});setPage(result.page>0?result.page:nextPage);setHasMore(result.hasMore);if(result.note!==void 0)setNote(result.note);if(publisher===null)setPublishers(previous=>({...previous,[source]:mergePublishers(previous[source],result.items)}))}).catch(failure=>{if(isAbortError(failure)||!mounted.current||seq!==searchSeq.current)return;notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}).finally(()=>{loadingMoreRef.current=false;if(mounted.current&&seq===searchSeq.current)setLoadingMore(false)})},[source,debouncedQuery,publisher,page,hasMore,status,notify,t]);const loadDetail=(0,react.useCallback)(target=>{detailAbort.current?.abort();const controller=new AbortController;detailAbort.current=controller;const seq=++detailSeq.current;setDetailFor(target);setDetail(null);setDetailError(null);setDetailStatus(`loading`);setDetailBusyKey(null);api.detail({source:target.source,repoId:target.repoId,...target.revision!==void 0?{revision:target.revision}:{}},controller.signal).then(result=>{if(seq!==detailSeq.current)return;setDetail(result);setDetailStatus(`ready`)}).catch(failure=>{if(isAbortError(failure)||seq!==detailSeq.current)return;setDetailError(failure);setDetailStatus(`error`)})},[]);const closeDetail=(0,react.useCallback)(()=>{detailAbort.current?.abort();detailSeq.current+=1;setDetailFor(null);setDetail(null);setDetailError(null);setDetailStatus(`idle`);setDetailBusyKey(null)},[]);const openDetail=(0,react.useCallback)(item=>{loadDetail({source:item.source,repoId:item.repoId,...item.revision!==void 0?{revision:item.revision}:{},name:item.name})},[loadDetail]);const retryDetail=(0,react.useCallback)(()=>{if(detailFor===null)return;loadDetail(detailFor)},[detailFor,loadDetail]);const download=(0,react.useCallback)(async variant=>{if(detail===null||detailBusyKey!==null)return;setDetailBusyKey(variant.id);const revision=detail.revision??detail.model.revision;try{const result=await api.startDownload({kind:`repo`,source:detail.model.source,repoId:detail.model.repoId,quant:variant.id,...revision!==void 0?{revision}:{}});setDetailBusyKey(null);notify(`success`,t(`action.downloadStarted`,{name:result.task.name}));await refresh();switchTab(`installed`)}catch(failure){setDetailBusyKey(null);notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}},[detail,detailBusyKey,notify,refresh,switchTab,t]);const storedPublishers=publishers[source];const sourcePublishers=publisher!==null&&!storedPublishers.includes(publisher)?[publisher,...storedPublishers]:storedPublishers;const showPublisherFilter=publisher!==null||sourcePublishers.length>1;if(detailFor!==null)return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-detail`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnSm`,onClick:closeDetail,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconArrowLeft,{size:14}),t(`catalog.detail.back`)]})}),detailStatus===`loading`?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-detailCard`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-detailTitle`,children:detailFor.name.length>0?detailFor.name:detailFor.repoId}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-detailRepo lm-mono`,children:detailFor.repoId}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-loadingRow`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}),t(`catalog.detail.loading`)]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`88%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`64%`}})]}):detailStatus===`error`?isGatedError(detailError)?(()=>{const pageUrl=catalogPageUrl(detailFor.source,detailFor.repoId);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(StateBlock,{icon:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLock,{size:20}),title:t(`catalog.detail.gated.title`),body:errorMessage(t,detailError),children:[pageUrl!==void 0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`a`,{className:`lm-link`,href:pageUrl,target:`_blank`,rel:`noreferrer noopener`,children:[t(`catalog.detail.openPage`),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconArrowRight,{size:12})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,onClick:retryDetail,children:t(`catalog.detail.retry`)})]})})():/* @__PURE__ */ (0,react_jsx_runtime.jsx)(StateBlock,{tone:`error`,icon:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:20}),title:t(`catalog.detail.error`),body:errorMessage(t,detailError),children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,onClick:retryDetail,children:t(`catalog.detail.retry`)})}):detail!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(DetailHeader,{detail,t,hardware}),detail.note!==void 0&&detail.note.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-note`,children:detail.note}):null,detail.model.gated===true?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-gatedBanner`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-bannerIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLock,{size:14})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-gatedTitle`,children:t(`catalog.detail.gated.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-gatedBody`,children:t(`catalog.detail.gated.body`)})]})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-sectionHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-sectionTitle`,children:t(`catalog.detail.quantizations`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-sectionHint`,children:t(`catalog.detail.quantizationsHint`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(QuantList,{t,variants:detail.variants,gated:detail.model.gated===true,busyKey:detailBusyKey,hardware,offloadHint:isOffloadMoEModel(detail.model),onDownload:variant=>{download(variant)}})]}):null]});return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-panel`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-toolbar`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`form`,{className:`lm-search`,role:`search`,onSubmit:event=>{event.preventDefault();setDebouncedQuery(query.trim())},children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-searchIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconSearch,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{className:`lm-searchInput`,type:`search`,value:query,"aria-label":t(`catalog.search.label`),placeholder:t(`catalog.search.placeholder`),autoComplete:`off`,spellCheck:false,onChange:event=>setQuery(event.target.value)}),status===`loading`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-searchSpinner`,"aria-hidden":`true`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`})}):null,query.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-iconBtn`,onClick:clearQuery,"aria-label":t(`catalog.search.clear`),children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(ClearGlyph,{})}):null]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-filterRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-filterLabel`,children:t(`catalog.source.label`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-seg`,role:`group`,"aria-label":t(`catalog.source.label`),children:SOURCES.map(option=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-segBtn`,"aria-pressed":source===option,onClick:()=>changeSource(option),children:t(SOURCE_LABEL_KEYS[option])},option))})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-filterHint`,children:source===`curated`?t(`catalog.source.hint.curated`):t(`catalog.source.hint.live`)}),showPublisherFilter?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-filterRow lm-vendorRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-filterLabel`,htmlFor:`lm-vendor-filter`,children:t(`catalog.vendor.label`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`select`,{id:`lm-vendor-filter`,className:`lm-select lm-vendorSelect`,"aria-label":t(`catalog.vendor.label`),value:publisher??``,onChange:event=>setPublisher(event.target.value===``?null:event.target.value),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`option`,{value:``,children:t(`catalog.vendor.all`)}),sourcePublishers.map(option=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`option`,{value:option,children:option},option))]})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-originNote`,children:t(`catalog.origin.legend`)})]}),status===`loading`?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-loadingRow`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}),t(`catalog.search.loading`)]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(SkeletonGrid,{})]}):status===`error`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(StateBlock,{tone:`error`,icon:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:20}),title:t(`catalog.error.title`),body:errorMessage(t,error),children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,onClick:()=>setRetryTick(value=>value+1),children:t(`catalog.error.retry`)})}):(()=>{const visible=filterByPublisher(items,publisher);if(visible.length===0)return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(StateBlock,{icon:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconSearch,{size:20}),title:t(`catalog.empty.title`),body:t(`catalog.empty.body`),children:query.length>0||publisher!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,onClick:clearFilters,children:t(`catalog.empty.reset`)}):null});return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[note!==null&&note.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`p`,{className:`lm-note lm-inlineActions`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconInfo,{size:13}),note]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-grid`,children:visible.map(item=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(ResultCard,{item,t,hardware,onOpen:()=>openDetail(item)},`${item.source}:${item.repoId}`))}),hasMore?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-inlineActions`,style:{justifyContent:`center`},children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,disabled:loadingMore,onClick:loadMore,children:[loadingMore?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):null,loadingMore?t(`catalog.loadingMore`):t(`catalog.loadMore`)]})}):null]})})()]})}function ClearGlyph(){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`svg`,{width:`13`,height:`13`,viewBox:`0 0 16 16`,fill:`none`,stroke:`currentColor`,strokeWidth:`1.6`,strokeLinecap:`round`,"aria-hidden":`true`,focusable:`false`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`path`,{d:`m4 4 8 8M12 4l-8 8`})})}function failureText(t,failure){if(failure===null)return null;if(`key`in failure)return t(failure.key);return errorMessage(t,failure.error)}const REPO_ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;const REPO_SOURCES=[`huggingface`,`modelscope`];function AddView({t,notify,switchTab,refresh,hardware}){const[importPath,setImportPath]=(0,react.useState)(``);const[importMmproj,setImportMmproj]=(0,react.useState)(``);const[importName,setImportName]=(0,react.useState)(``);const[importBusy,setImportBusy]=(0,react.useState)(false);const[importFailure,setImportFailure]=(0,react.useState)(null);const[url,setUrl]=(0,react.useState)(``);const[urlName,setUrlName]=(0,react.useState)(``);const[sha,setSha]=(0,react.useState)(``);const[urlBusy,setUrlBusy]=(0,react.useState)(false);const[urlFailure,setUrlFailure]=(0,react.useState)(null);const[repoSource,setRepoSource]=(0,react.useState)(`huggingface`);const[repoId,setRepoId]=(0,react.useState)(``);const[repoBusy,setRepoBusy]=(0,react.useState)(false);const[repoFailure,setRepoFailure]=(0,react.useState)(null);const[repoDetail,setRepoDetail]=(0,react.useState)(null);const[repoVariantBusyKey,setRepoVariantBusyKey]=(0,react.useState)(null);const submitImport=(0,react.useCallback)(async event=>{event.preventDefault();if(importBusy)return;const raw=cleanPathInput(importPath);if(raw.length===0){setImportFailure({key:`add.import.required`,field:`path`});return}if(!isGgufPath(raw)){setImportFailure({key:`add.import.invalid`,field:`path`});return}const mmprojRaw=cleanPathInput(importMmproj);if(mmprojRaw.length>0&&!isGgufPath(mmprojRaw)){setImportFailure({key:`add.import.mmprojInvalid`,field:`mmproj`});return}setImportFailure(null);setImportBusy(true);const name=importName.trim();try{notify(`success`,t(`add.import.success`,{name:(await api.importModel({path:raw,...mmprojRaw.length>0?{mmprojPath:mmprojRaw}:{},...name.length>0?{name}:{}})).model?.name??(name.length>0?name:raw)}));setImportPath(``);setImportMmproj(``);setImportName(``);await refresh();switchTab(`installed`)}catch(failure){setImportFailure({error:failure})}finally{setImportBusy(false)}},[importBusy,importPath,importMmproj,importName,notify,refresh,switchTab,t]);const submitUrl=(0,react.useCallback)(async event=>{event.preventDefault();if(urlBusy)return;const value=url.trim();if(value.length===0){setUrlFailure({key:`add.url.required`});return}if(!isHttpUrl(value)){setUrlFailure({key:`add.url.invalid`});return}const digest=sha.trim();if(digest.length>0&&!isSha256(digest)){setUrlFailure({key:`add.url.shaInvalid`});return}setUrlFailure(null);setUrlBusy(true);const name=urlName.trim();try{notify(`success`,t(`add.url.started`,{name:(await api.startDownload({kind:`url`,url:value,...name.length>0?{name}:{},...digest.length>0?{sha256:digest.toLowerCase()}:{}})).task.name}));setUrl(``);setUrlName(``);setSha(``);await refresh();switchTab(`installed`)}catch(failure){setUrlFailure({error:failure})}finally{setUrlBusy(false)}},[urlBusy,url,urlName,sha,notify,refresh,switchTab,t]);const submitRepo=(0,react.useCallback)(async event=>{event.preventDefault();if(repoBusy)return;const value=repoId.trim();if(value.length===0){setRepoFailure({key:`add.repo.required`});return}if(!REPO_ID_PATTERN.test(value)){setRepoFailure({key:`add.repo.invalid`});return}setRepoFailure(null);setRepoBusy(true);setRepoDetail(null);setRepoVariantBusyKey(null);try{const detail=await api.detail({source:repoSource,repoId:value});setRepoDetail(detail)}catch(failure){setRepoFailure({error:failure})}finally{setRepoBusy(false)}},[repoBusy,repoId,repoSource]);const changeRepoSource=(0,react.useCallback)(next=>{if(next===repoSource)return;setRepoSource(next);setRepoDetail(null);setRepoVariantBusyKey(null);setRepoFailure(null)},[repoSource]);const downloadVariant=(0,react.useCallback)(async variant=>{if(repoDetail===null||repoVariantBusyKey!==null)return;setRepoVariantBusyKey(variant.id);const revision=repoDetail.revision??repoDetail.model.revision;try{const result=await api.startDownload({kind:`repo`,source:repoDetail.model.source,repoId:repoDetail.model.repoId,quant:variant.id,...revision!==void 0?{revision}:{}});setRepoVariantBusyKey(null);notify(`success`,t(`action.downloadStarted`,{name:result.task.name}));await refresh();switchTab(`installed`)}catch(failure){setRepoVariantBusyKey(null);notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}},[repoDetail,repoVariantBusyKey,notify,refresh,switchTab,t]);const importError=failureText(t,importFailure);const importField=importFailure!==null&&`key`in importFailure?importFailure.field:void 0;const urlError=failureText(t,urlFailure);const repoError=failureText(t,repoFailure);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-add`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-addIntro`,children:t(`add.intro`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`section`,{className:`lm-addCard`,"aria-labelledby":`lm-add-import-title`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-addHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-addIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconFolder,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-addTitleWrap`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-addTitle`,id:`lm-add-import-title`,children:t(`add.import.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-addDesc`,children:t(`add.import.desc`)})]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`form`,{className:`lm-form`,onSubmit:event=>{submitImport(event)},noValidate:true,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-import-path`,children:t(`add.import.pathLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-import-path`,className:`lm-input lm-inputMono`,type:`text`,value:importPath,placeholder:t(`add.import.pathPlaceholder`),autoComplete:`off`,autoCapitalize:`off`,autoCorrect:`off`,spellCheck:false,disabled:importBusy,"aria-invalid":importFailure!==null&&importField!==`mmproj`||void 0,"aria-describedby":importError!==null?`lm-import-error`:void 0,onChange:event=>setImportPath(event.target.value)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-import-mmproj`,children:t(`add.import.mmprojLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-import-mmproj`,className:`lm-input lm-inputMono`,type:`text`,value:importMmproj,placeholder:t(`add.import.mmprojPlaceholder`),autoComplete:`off`,autoCapitalize:`off`,autoCorrect:`off`,spellCheck:false,disabled:importBusy,"aria-invalid":importField===`mmproj`||void 0,"aria-describedby":`lm-import-mmproj-hint${importError!==null?` lm-import-error`:``}`,onChange:event=>setImportMmproj(event.target.value)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint`,id:`lm-import-mmproj-hint`,children:t(`add.import.mmprojHint`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-import-name`,children:t(`add.import.nameLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-import-name`,className:`lm-input`,type:`text`,value:importName,placeholder:t(`add.import.namePlaceholder`),autoComplete:`off`,spellCheck:false,disabled:importBusy,onChange:event=>setImportName(event.target.value)})]}),importError!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldError`,id:`lm-import-error`,role:`status`,children:importError}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-formActions`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`submit`,className:`lm-btn lm-btnPrimary`,disabled:importBusy,"aria-busy":importBusy||void 0,children:[importBusy?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconFolder,{size:14}),importBusy?t(`add.import.busy`):t(`add.import.submit`)]})})]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`section`,{className:`lm-addCard`,"aria-labelledby":`lm-add-url-title`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-addHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-addIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLink,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-addTitleWrap`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-addTitle`,id:`lm-add-url-title`,children:t(`add.url.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-addDesc`,children:t(`add.url.desc`)})]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`form`,{className:`lm-form`,onSubmit:event=>{submitUrl(event)},noValidate:true,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-url-url`,children:t(`add.url.urlLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-url-url`,className:`lm-input lm-inputMono`,type:`url`,value:url,placeholder:t(`add.url.urlPlaceholder`),autoComplete:`off`,autoCapitalize:`off`,autoCorrect:`off`,spellCheck:false,disabled:urlBusy,"aria-invalid":urlFailure!==null||void 0,"aria-describedby":urlError!==null?`lm-url-error`:void 0,onChange:event=>setUrl(event.target.value)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-formRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-url-name`,children:t(`add.url.nameLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-url-name`,className:`lm-input`,type:`text`,value:urlName,placeholder:t(`add.url.namePlaceholder`),autoComplete:`off`,spellCheck:false,disabled:urlBusy,onChange:event=>setUrlName(event.target.value)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-url-sha`,children:t(`add.url.shaLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-url-sha`,className:`lm-input lm-inputMono`,type:`text`,value:sha,placeholder:t(`add.url.shaPlaceholder`),autoComplete:`off`,autoCapitalize:`off`,autoCorrect:`off`,spellCheck:false,disabled:urlBusy,"aria-invalid":urlFailure!==null||void 0,"aria-describedby":urlError!==null?`lm-url-error`:void 0,onChange:event=>setSha(event.target.value)})]})]}),urlError!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldError`,id:`lm-url-error`,role:`status`,children:urlError}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-formActions`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`submit`,className:`lm-btn lm-btnPrimary`,disabled:urlBusy,"aria-busy":urlBusy||void 0,children:[urlBusy?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLink,{size:14}),urlBusy?t(`add.url.busy`):t(`add.url.submit`)]})})]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`section`,{className:`lm-addCard`,"aria-labelledby":`lm-add-repo-title`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-addHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-addIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconPackage,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-addTitleWrap`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-addTitle`,id:`lm-add-repo-title`,children:t(`add.repo.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-addDesc`,children:t(`add.repo.desc`)})]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`form`,{className:`lm-form`,onSubmit:event=>{submitRepo(event)},noValidate:true,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-formRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-repo-source`,children:t(`add.repo.sourceLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`select`,{id:`lm-repo-source`,className:`lm-select`,value:repoSource,disabled:repoBusy,onChange:event=>changeRepoSource(event.target.value===`modelscope`?`modelscope`:`huggingface`),children:REPO_SOURCES.map(option=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`option`,{value:option,children:t(SOURCE_LABEL_KEYS[option])},option))})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`label`,{className:`lm-label`,htmlFor:`lm-repo-id`,children:t(`add.repo.repoLabel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-repo-id`,className:`lm-input lm-inputMono`,type:`text`,value:repoId,placeholder:t(`add.repo.repoPlaceholder`),autoComplete:`off`,autoCapitalize:`off`,autoCorrect:`off`,spellCheck:false,disabled:repoBusy,"aria-invalid":repoFailure!==null||void 0,"aria-describedby":repoError!==null?`lm-repo-error`:void 0,onChange:event=>setRepoId(event.target.value)})]})]}),repoError!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldError`,id:`lm-repo-error`,role:`status`,children:repoError}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-formActions`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`submit`,className:`lm-btn lm-btnPrimary`,disabled:repoBusy,"aria-busy":repoBusy||void 0,children:[repoBusy?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconPackage,{size:14}),repoBusy?t(`add.repo.busy`):t(`add.repo.submit`)]})})]}),repoDetail!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-repoResult`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-repoResultHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h4`,{className:`lm-repoResultTitle`,children:t(`add.repo.resultTitle`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnXs`,onClick:()=>{setRepoDetail(null);setRepoVariantBusyKey(null)},children:t(`add.repo.close`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(DetailHeader,{detail:repoDetail,t,hardware}),repoDetail.note!==void 0&&repoDetail.note.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-note`,children:repoDetail.note}):null,repoDetail.model.gated===true?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-gatedBanner`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-bannerIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLock,{size:14})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-gatedTitle`,children:t(`catalog.detail.gated.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-gatedBody`,children:t(`catalog.detail.gated.body`)})]})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(QuantList,{t,variants:repoDetail.variants,gated:repoDetail.model.gated===true,busyKey:repoVariantBusyKey,hardware,offloadHint:isOffloadMoEModel(repoDetail.model),onDownload:variant=>{downloadVariant(variant)}})]}):null]})]})}const REASONING_LEVELS=[`off`,`low`,`medium`,`high`];function normalizeReasoningLevel(value){return value===`off`||value===`low`||value===`medium`||value===`high`?value:void 0}function reasoningFamily(model){const text=`${model.family??``} ${model.name??``}`.toLowerCase();if(/qwen[\s._-]*3[\s._-]*5(?!\d)/.test(text))return`qwen35`;if(/qwen[\s._-]*4(?!\d)/.test(text))return`qwen4`}function reasoningLevelsFor(model){switch(reasoningFamily(model)){case`qwen4`:return REASONING_LEVELS;case`qwen35`:return[`off`,`high`];default:return[]}}function isToggleReasoningModel(model){return reasoningFamily(model)===`qwen35`}const MIN_STANDARD_MODE_CONTEXT=32768;function canUseStandardMode(contextWindow){return Number.isFinite(contextWindow)&&Math.floor(contextWindow)>=32768}function originLabel(t,task){return t(ORIGIN_LABEL_KEYS[task.source]??`installed.source.local`)}function taskActions(status){switch(status){case`queued`:return[`cancel`];case`downloading`:return[`pause`,`cancel`];case`verifying`:return[`cancel`];case`paused`:return[`resume`,`cancel`];case`error`:return[`retry`,`dismiss`];case`completed`:return[`dismiss`]}}function taskActionLabel(t,action){switch(action){case`pause`:return t(`downloads.pause`);case`resume`:return t(`downloads.resume`);case`cancel`:return t(`downloads.cancel`);case`retry`:return t(`downloads.retry`);case`dismiss`:return t(`downloads.dismiss`)}}function TaskRow({task,t,pending,onAction}){const busy=pending!==null&&pending.id===task.id;const tone=downloadStatusTone(task.status);const indeterminate=task.status===`queued`||task.status===`verifying`;const percent=downloadPercent(task);const showProgress=task.status!==`completed`;const metaParts=[originLabel(t,task),task.quant,task.params,task.vendor].filter(part=>typeof part===`string`&&part.length>0);const speed=formatSpeed(task.bytesPerSecond);const eta=formatEta(task.etaSeconds);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-task${task.status===`completed`?` lm-taskCompleted`:``}`,"aria-busy":busy||void 0,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-taskTop`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-taskIdentity`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-taskName`,children:task.name.length>0?task.name:task.modelId}),metaParts.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-taskMeta`,children:metaParts.join(` · `)}):null]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Chip,{tone,children:[task.status===`downloading`||task.status===`verifying`||task.status===`queued`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):null,t(DOWNLOAD_STATUS_KEYS[task.status])]})]}),showProgress?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(ProgressBar,{value:percent,tone,indeterminate,label:t(`downloads.progressLabel`,{name:task.name.length>0?task.name:task.modelId})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-taskStats`,children:[task.totalBytes>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`downloads.bytes`,{done:formatBytes(task.downloadedBytes),total:formatBytes(task.totalBytes)})}):null,task.totalBytes>0&&(speed.length>0||eta.length>0)?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-taskStatSep`,children:`·`}):null,speed.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:speed}):null,speed.length>0&&eta.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-taskStatSep`,children:`·`}):null,eta.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`downloads.eta`,{eta})}):null,task.filesTotal>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[task.totalBytes>0||speed.length>0||eta.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-taskStatSep`,children:`·`}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`downloads.files`,{done:task.filesDone,total:task.filesTotal})})]}):null]}),task.status===`paused`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-taskHint`,children:t(`downloads.pausedHint`)}):task.status===`verifying`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-taskHint`,children:t(`downloads.verifyingHint`)}):null,task.status===`error`&&task.error!==void 0&&task.error.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-taskError`,role:`status`,children:task.error}):null]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-taskActions`,children:taskActions(task.status).map(action=>{const isPending=busy&&pending?.action===action;return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnXs ${action===`resume`||action===`retry`?`lm-btnPrimary`:action===`cancel`?`lm-btnDanger`:`lm-btnSecondary`}`,disabled:busy,"aria-busy":isPending||void 0,onClick:()=>onAction(task,action),children:[isPending?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):null,taskActionLabel(t,action)]},action)})})]})}function ModelCard({model,t,runtimeAvailable,pending,confirming,categories,onStart,onStop,onSetMode,onUpdate,onAskDelete,onCancelDelete,onConfirmDelete}){const busy=pending!==null&&pending.id===model.id;const busyAction=busy?pending?.action:void 0;const starting=busyAction===`start`;const stopping=busyAction===`stop`;const status=model.runtimeStatus;const statusKey=MODEL_STATUS_KEYS[status]??`installed.status.unloaded`;const tone=modelStatusTone(status);const canStop=status===`loaded`||status===`loading`||status===`sleeping`;const canStart=runtimeAvailable&&status!==`missing`;const startLabel=status===`error`?t(`installed.retryStart`):t(`installed.start`);const startDisabled=!canStart||busy||confirming;const startTitle=!runtimeAvailable?t(`installed.runtimeMissingHint`):void 0;const origin=t(ORIGIN_LABEL_KEYS[model.source]??`installed.source.local`);const publisher=publisherOf(model);const kind=publisherKindOf(model);const modelVendor=modelVendorOf(model);const showVendor=showModelVendor(model);const legacyVendor=publisher.length===0&&modelVendor.length===0?model.vendor:void 0;const subParts=[origin,model.quant,model.params,legacyVendor].filter(part=>typeof part===`string`&&part.length>0);const size=model.sizeBytes>0?model.sizeBytes:model.files.reduce((sum,file)=>sum+(Number.isFinite(file.sizeBytes)?file.sizeBytes:0),0);const runtimeMessage=typeof model.runtimeMessage===`string`&&model.runtimeMessage.trim().length>0?model.runtimeMessage.trim():void 0;const showError=status===`error`||status===`missing`;const errorText=runtimeMessage??t(statusKey);const modeBusy=busy&&busyAction===`setMode`;const deleting=busy&&busyAction===`delete`;const vision=isVisionInstalled(model);const[organizing,setOrganizing]=(0,react.useState)(false);const[nameDraft,setNameDraft]=(0,react.useState)(model.name);(0,react.useEffect)(()=>{setNameDraft(model.name)},[model.name]);const trimmedName=nameDraft.trim();const reasoningLevels=reasoningLevelsFor(model);const reasoningSupported=reasoningLevels.length>0;const toggleReasoning=isToggleReasoningModel(model);const standardAllowed=canUseStandardMode(model.contextWindow);const currentReasoning=normalizeReasoningLevel(model.reasoningDefault)??`off`;const saveName=()=>{if(busy||trimmedName.length===0||trimmedName===model.name)return;onUpdate(model,{name:trimmedName})};return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-model`,"aria-busy":busy||void 0,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-modelTop`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-modelIdentity`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-modelName`,title:model.primaryFile,children:model.name.length>0?model.name:model.id}),subParts.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-modelSub`,children:subParts.join(` · `)}):null]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(Chip,{tone,children:[status===`loading`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-dot`,"aria-hidden":`true`}),t(statusKey)]})]}),model.description!==void 0&&model.description.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-modelDesc`,children:model.description}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-modelMeta`,children:[publisher.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeBrand`,title:t(`catalog.origin.publisherTitle`),children:publisher}):null,kind===`official`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeOfficial`,title:t(`catalog.origin.officialTitle`),children:t(`catalog.origin.official`)}):null,kind===`community`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeCommunity`,title:t(`catalog.origin.communityTitle`),children:t(`catalog.origin.community`)}):null,showVendor?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.origin.vendorTitle`),children:t(`catalog.origin.vendor`,{vendor:modelVendor})}):null,vision?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-badge lm-badgeVision`,title:t(`installed.visionHint`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconEye,{size:11}),t(`installed.visionBadge`)]}):null,model.showInSelector===false?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-badge lm-badgeWarn`,title:t(`installed.card.showInSelectorHint`),children:t(`installed.card.hiddenBadge`)}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.detail.size`),children:formatBytes(size)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,children:t(`installed.context`,{context:formatContext(model.contextWindow)})}),model.license!==void 0&&model.license.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-metaChip`,title:t(`catalog.detail.license`),children:model.license}):null]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-quickRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-quickGroup`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-quickLabel`,children:t(`installed.card.category`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-choiceChips`,role:`group`,"aria-label":t(`installed.card.category`),children:[categories.map(category=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-choiceChip`,"aria-pressed":model.category===category,disabled:busy||confirming,onClick:()=>{if(model.category!==category)onUpdate(model,{category})},children:category},category)),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-choiceChip`,"aria-pressed":!model.category||!categories.includes(model.category),disabled:busy||confirming,onClick:()=>{if(model.category)onUpdate(model,{category:null})},children:t(`installed.uncategorized`)})]})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`label`,{className:`lm-quickToggle`,title:t(`installed.card.showInSelectorHint`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{type:`checkbox`,className:`lm-check`,checked:model.showInSelector!==false,disabled:busy||confirming,onChange:event=>onUpdate(model,{showInSelector:event.target.checked})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-checkLabel`,children:t(`installed.card.showInSelector`)})]})]}),organizing?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-organize`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-organizeRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`label`,{className:`lm-field lm-organizeGrow`,htmlFor:`lm-name-${model.id}`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-label`,children:t(`installed.card.displayName`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{id:`lm-name-${model.id}`,className:`lm-input`,value:nameDraft,maxLength:80,disabled:busy||confirming,onChange:event=>setNameDraft(event.target.value),onKeyDown:event=>{if(event.key===`Enter`){event.preventDefault();saveName()}}})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm lm-organizeSave`,disabled:busy||confirming||trimmedName.length===0||trimmedName===model.name,onClick:saveName,children:t(`installed.card.saveName`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint lm-organizeHint`,children:t(`installed.card.nameHint`)}),reasoningSupported?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-field`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-label`,children:t(`installed.card.defaultReasoning`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-modeSeg`,role:`group`,"aria-label":t(`installed.card.defaultReasoning`),children:reasoningLevels.map(level=>{const isOn=toggleReasoning&&level!==`off`;return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-modeBtn`,"aria-pressed":currentReasoning===level,disabled:busy||confirming,title:t(isOn?`installed.reasoning.onHint`:REASONING_HINT_KEYS[level]),onClick:()=>{if(currentReasoning!==level)onUpdate(model,{reasoningDefault:level})},children:t(isOn?`installed.reasoning.on`:REASONING_LABEL_KEYS[level])},level)})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint lm-organizeHint`,children:t(`installed.card.reasoningHint`)})]}):null]}):null,showError?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`p`,{className:`lm-modelError`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{"aria-hidden":`true`,style:{flex:`0 0 auto`,display:`inline-flex`,marginTop:`1px`},children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:13})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:errorText})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-modelBottom`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-mode`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-modeLabel`,children:t(`installed.mode.label`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-modeSeg`,role:`group`,"aria-label":t(`installed.mode.label`),children:[`light`,`standard`].map(mode=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-modeBtn`,"aria-pressed":model.mode===mode,disabled:busy||confirming||mode===`standard`&&!standardAllowed,title:mode===`standard`&&!standardAllowed?t(`installed.mode.standardUnavailable`,{context:formatContext(model.contextWindow)}):t(mode===`light`?`installed.mode.lightHint`:`installed.mode.standardHint`),onClick:()=>onSetMode(model,mode),children:t(MODE_LABEL_KEYS[mode])},mode))}),modeBusy?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`,"aria-label":t(`installed.mode.saving`)}):null,!standardAllowed?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-modeLabel`,title:t(`installed.mode.standardUnavailable`,{context:formatContext(model.contextWindow)}),children:t(`installed.mode.standardNeedsContext`)}):null]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-modelActions`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnSm`,"aria-expanded":organizing,disabled:busy||confirming,onClick:()=>setOrganizing(open=>!open),children:organizing?t(`installed.card.collapse`):t(`installed.card.organize`)}),canStop&&!starting||stopping?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,disabled:busy||confirming,"aria-busy":stopping||void 0,onClick:()=>onStop(model),children:[stopping?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconStop,{size:13}),stopping?t(`installed.stopping`):t(`installed.stop`)]}):/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnPrimary lm-btnSm`,disabled:startDisabled,"aria-busy":starting||void 0,title:startTitle,onClick:()=>onStart(model),children:[starting?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconPlay,{size:13}),starting?t(`installed.starting`):startLabel]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnDanger lm-btnSm`,disabled:busy||confirming,onClick:()=>onAskDelete(model),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconTrash,{size:13}),t(`installed.delete`)]})]})]}),confirming?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-confirm`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-confirmText`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-confirmTitle`,children:t(`installed.deleteConfirmTitle`,{name:model.name})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-confirmBody`,children:model.managed?t(`installed.deleteConfirmManaged`):t(`installed.deleteConfirmLocal`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-confirmActions`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,disabled:deleting,onClick:onCancelDelete,children:t(`installed.cancel`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnDanger lm-btnSm`,disabled:deleting,"aria-busy":deleting||void 0,onClick:()=>onConfirmDelete(model),children:[deleting?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):null,deleting?t(`installed.deleting`):t(`installed.deleteConfirm`)]})]})]}):null]})}function CategoryManager({t,categories,busy,onAction}){const[newName,setNewName]=(0,react.useState)(``);const[renaming,setRenaming]=(0,react.useState)(null);const[renameDraft,setRenameDraft]=(0,react.useState)(``);const create=async()=>{const name=newName.trim();if(busy||name.length===0)return;if(await onAction({action:`create`,name}))setNewName(``)};const rename=async()=>{if(renaming===null||busy)return;const to=renameDraft.trim();if(to.length===0)return;if(to===renaming){setRenaming(null);return}if(await onAction({action:`rename`,from:renaming,to}))setRenaming(null)};return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-catManager`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-catHead`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-label`,children:t(`installed.categories.title`)})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint lm-organizeHint`,children:t(`installed.categories.hint`)}),categories.length===0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint lm-organizeHint`,children:t(`installed.categories.empty`)}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-catRows`,children:categories.map(category=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-catRow`,children:renaming===category?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{className:`lm-input lm-catRenameInput`,value:renameDraft,maxLength:32,autoFocus:true,disabled:busy,"aria-label":t(`installed.categories.rename`),onChange:event=>setRenameDraft(event.target.value),onKeyDown:event=>{if(event.key===`Enter`){event.preventDefault();rename()}else if(event.key===`Escape`)setRenaming(null)}}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-catRowActions`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnPrimary lm-btnXs`,disabled:busy||renameDraft.trim().length===0,onClick:()=>{rename()},children:t(`installed.categories.save`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnXs`,disabled:busy,onClick:()=>setRenaming(null),children:t(`installed.categories.cancel`)})]})]}):/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-tag`,children:category}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-catRowActions`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnXs`,disabled:busy,onClick:()=>{setRenaming(category);setRenameDraft(category)},children:t(`installed.categories.rename`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnDanger lm-btnXs`,disabled:busy,onClick:()=>{onAction({action:`delete`,name:category})},children:t(`installed.categories.delete`)})]})]})},category))}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-catAddRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`input`,{className:`lm-input`,value:newName,maxLength:32,disabled:busy,placeholder:t(`installed.categories.newPlaceholder`),"aria-label":t(`installed.categories.newPlaceholder`),onChange:event=>setNewName(event.target.value),onKeyDown:event=>{if(event.key===`Enter`){event.preventDefault();create()}}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,disabled:busy||newName.trim().length===0,onClick:()=>{create()},children:t(`installed.categories.add`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint lm-organizeHint`,children:t(`installed.categories.deleteHint`)})]})}function InstalledView({t,state,notify,switchTab,refresh}){const[taskPending,setTaskPending]=(0,react.useState)(null);const[modelPending,setModelPending]=(0,react.useState)(null);const[confirmDeleteId,setConfirmDeleteId]=(0,react.useState)(null);const[managingCategories,setManagingCategories]=(0,react.useState)(false);const[categoryBusy,setCategoryBusy]=(0,react.useState)(false);const runTask=(0,react.useCallback)(async(task,action)=>{if(taskPending!==null)return;setTaskPending({id:task.id,action});try{await api.downloadAction(task.id,action);const name=task.name.length>0?task.name:task.modelId;notify(`success`,action===`pause`?t(`action.downloadPaused`,{name}):action===`resume`?t(`action.downloadResumed`,{name}):action===`cancel`?t(`action.downloadCancelled`,{name}):action===`retry`?t(`action.downloadRetried`,{name}):t(`action.downloadDismissed`));await refresh()}catch(failure){notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}finally{setTaskPending(null)}},[taskPending,notify,refresh,t]);const runModel=(0,react.useCallback)(async(model,action,mode)=>{if(modelPending!==null)return;setModelPending({id:model.id,action});try{await api.modelAction({id:model.id,action,...mode!==void 0?{mode}:{}});if(action===`start`)notify(`success`,t(`action.started`,{name:model.name}));else if(action===`stop`)notify(`success`,t(`action.stopped`,{name:model.name}));else if(action===`delete`){notify(`success`,t(`action.deleted`,{name:model.name}));setConfirmDeleteId(null)}else if(mode!==void 0)notify(`success`,t(`action.modeSaved`,{name:model.name,mode:t(MODE_LABEL_KEYS[mode])}));await refresh()}catch(failure){notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}finally{setModelPending(null)}},[modelPending,notify,refresh,t]);const runMeta=(0,react.useCallback)(async(model,patch)=>{if(modelPending!==null)return;setModelPending({id:model.id,action:`update`});try{await api.updateModel({id:model.id,...patch});notify(`success`,t(`action.metaSaved`,{name:patch.name??model.name}));await refresh()}catch(failure){notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}finally{setModelPending(null)}},[modelPending,notify,refresh,t]);const runCategory=(0,react.useCallback)(async request=>{if(categoryBusy)return false;setCategoryBusy(true);try{await api.categoryAction(request);notify(`success`,request.action===`create`?t(`action.categoryAdded`,{name:request.name}):request.action===`rename`?t(`action.categoryRenamed`,{name:request.to}):t(`action.categoryDeleted`,{name:request.name}));await refresh();return true}catch(failure){notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}));return false}finally{setCategoryBusy(false)}},[categoryBusy,notify,refresh,t]);const models=state.models;const categories=state.categories??[];const tasks=[...state.downloads].sort((left,right)=>Number(left.status===`completed`)-Number(right.status===`completed`));const activeTasks=tasks.filter(task=>task.status!==`completed`);const completedTasks=tasks.filter(task=>task.status===`completed`);const hiddenCount=models.filter(model=>model.showInSelector===false).length;const groupedModels=categories.map(category=>({category,models:models.filter(model=>model.category===category)})).filter(group=>group.models.length>0);const ungrouped=models.filter(model=>!model.category||!categories.includes(model.category));if(ungrouped.length>0)groupedModels.push({category:void 0,models:ungrouped});const renderModelCard=model=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(ModelCard,{model,t,runtimeAvailable:state.runtime.available,pending:modelPending,confirming:confirmDeleteId===model.id,categories,onStart:target=>{runModel(target,`start`)},onStop:target=>{runModel(target,`stop`)},onSetMode:(target,mode)=>{if(target.mode===mode)return;runModel(target,`setMode`,mode)},onUpdate:(target,patch)=>{runMeta(target,patch)},onAskDelete:target=>setConfirmDeleteId(target.id),onCancelDelete:()=>setConfirmDeleteId(null),onConfirmDelete:target=>{runModel(target,`delete`)}},model.id);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-panel`,children:[activeTasks.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`section`,{"aria-label":t(`installed.downloadsTitle`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-sectionHead`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-sectionTitle`,children:t(`installed.downloadsTitle`)})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-tasks`,style:{marginTop:`8px`},children:activeTasks.map(task=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(TaskRow,{task,t,pending:taskPending,onAction:(target,action)=>{runTask(target,action)}},task.id))})]}):null,completedTasks.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`details`,{className:`lm-records`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`summary`,{className:`lm-recordsSummary`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-sectionTitle`,children:t(`installed.records.summary`,{n:completedTasks.length})})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-fieldHint lm-organizeHint`,children:t(`installed.records.hint`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-tasks`,style:{marginTop:`8px`},children:completedTasks.map(task=>/* @__PURE__ */ (0,react_jsx_runtime.jsx)(TaskRow,{task,t,pending:taskPending,onAction:(target,action)=>{runTask(target,action)}},task.id))})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`section`,{"aria-label":t(`installed.title`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-sectionHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h3`,{className:`lm-sectionTitle`,children:t(`installed.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-inlineActions`,children:[hiddenCount>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-sectionHint`,title:t(`installed.hiddenHint`),children:t(`installed.hiddenCount`,{n:hiddenCount})}):null,models.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnSm`,"aria-expanded":managingCategories,onClick:()=>setManagingCategories(open=>!open),children:managingCategories?t(`installed.manageCategoriesClose`):t(`installed.manageCategories`)}):null]})]}),!state.runtime.available&&models.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-note`,style:{marginTop:`6px`},children:t(`installed.runtimeMissingHint`)}):null,managingCategories&&models.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(CategoryManager,{t,categories,busy:categoryBusy,onAction:runCategory}):null,models.length===0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{style:{marginTop:`8px`},children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(StateBlock,{icon:tasks.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconDownload,{size:20}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLayers,{size:20}),title:t(`installed.empty.title`),body:t(`installed.empty.body`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,onClick:()=>switchTab(`catalog`),children:[t(`installed.empty.browse`),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconArrowRight,{size:13})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnGhost lm-btnSm`,onClick:()=>switchTab(`add`),children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconFolder,{size:13}),t(`installed.empty.import`)]})]})}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-modelGroups`,style:{marginTop:`8px`},children:groupedModels.map(group=>/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-categoryGroup`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-categoryHead`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-categoryTitle`,children:group.category??t(`installed.uncategorized`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-sectionHint`,children:group.models.length})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-models`,children:group.models.map(renderModelCard)})]},group.category??`__uncategorized__`))})]})]})}const STYLES=`
.lm-root {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.5;
  padding-bottom: 4px;
}
.lm-root *,
.lm-root *::before,
.lm-root *::after { box-sizing: border-box; }
.lm-root button,
.lm-root input,
.lm-root select { font-family: inherit; }
.lm-srOnly {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}
.lm-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

/* ── Header ─────────────────────────────────────────────── */
.lm-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 18px;
  flex-wrap: wrap;
  min-width: 0;
}
.lm-heading { flex: 1 1 260px; min-width: 0; }
.lm-titleRow { display: flex; align-items: center; gap: 9px; min-width: 0; }
.lm-mark {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 24%, var(--dsw-alias-border-l1));
}
.lm-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.3; }
.lm-intro {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--dsw-alias-label-secondary);
  max-width: 68ch;
}
.lm-hardware {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 8px;
  margin-top: 8px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
}
.lm-hardwareSep { opacity: 0.55; }
.lm-headerSide { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 0 0 auto; }

/* ── Chips ──────────────────────────────────────────────── */
.lm-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  vertical-align: middle;
}
.lm-chipTone-neutral {
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l1);
}
.lm-chipTone-info {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
}
.lm-chipTone-success {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, var(--dsw-alias-border-l1));
}
.lm-chipTone-warn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1));
}
.lm-chipTone-error {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, var(--dsw-alias-border-l1));
}
.lm-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex: 0 0 auto;
}
.lm-engineChip { height: 28px; padding: 0 11px; font-size: 12px; gap: 6px; }
.lm-engineChipInner { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.lm-chipCount {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 14%, transparent);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

/* ── Buttons ────────────────────────────────────────────── */
.lm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  flex: 0 0 auto;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease, opacity 0.15s ease;
}
.lm-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.lm-btn:active { opacity: 0.82; }
.lm-btn:disabled { opacity: 0.5; cursor: default; }
.lm-btn:disabled:hover { background: transparent; }
.lm-btn:focus-visible,
.lm-segBtn:focus-visible,
.lm-modeBtn:focus-visible,
.lm-tab:focus-visible,
.lm-iconBtn:focus-visible,
.lm-result:focus-visible,
.lm-link:focus-visible,
.lm-input:focus-visible,
.lm-select:focus-visible,
.lm-searchInput:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.lm-btnPrimary {
  background: var(--dsw-alias-label-primary);
  border-color: var(--dsw-alias-label-primary);
  color: var(--dsw-alias-bg-base);
}
.lm-btnPrimary:hover { background: var(--dsw-alias-label-primary); opacity: 0.88; }
.lm-btnPrimary:disabled:hover { background: var(--dsw-alias-label-primary); opacity: 0.5; }
.lm-btnSecondary {
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-primary);
}
.lm-btnSecondary:hover { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); }
.lm-btnGhost { color: var(--dsw-alias-label-secondary); }
.lm-btnGhost:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.lm-btnDanger {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1));
}
.lm-btnDanger:hover {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 13%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 48%, var(--dsw-alias-border-l1));
}
.lm-btnSm { height: 28px; padding: 0 10px; font-size: 12.5px; border-radius: 7px; }
.lm-btnXs { height: 26px; padding: 0 8px; font-size: 12px; border-radius: 6px; gap: 4px; }
.lm-btnWide { width: 100%; }
.lm-iconBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  flex: 0 0 auto;
  transition: background 0.15s ease, color 0.15s ease;
}
.lm-iconBtn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.lm-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  font-size: 12px;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
}
.lm-link:hover { text-decoration: underline; text-underline-offset: 2px; }

/* ── Spinner ────────────────────────────────────────────── */
.lm-spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  border-right-color: transparent;
  animation: lm-spin 0.75s linear infinite;
}
@keyframes lm-spin { to { transform: rotate(360deg); } }

/* ── Feedback notice ────────────────────────────────────── */
.lm-notice {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 9px 10px 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12.5px;
  line-height: 1.55;
}
.lm-noticeSuccess {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 8%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 26%, var(--dsw-alias-border-l1));
}
.lm-noticeError {
  color: var(--dsw-alias-state-error-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1));
}
.lm-noticeInfo { color: var(--dsw-alias-label-primary); }
.lm-noticeIcon { display: inline-flex; margin-top: 1px; flex: 0 0 auto; }
.lm-noticeText { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; color: var(--dsw-alias-label-primary); }
.lm-noticeError .lm-noticeText { color: inherit; }
.lm-noticeSuccess .lm-noticeText { color: inherit; }
.lm-notice .lm-iconBtn { margin: -4px -3px -4px 0; }

/* ── Engine banner ──────────────────────────────────────── */
.lm-banner {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: 13px 14px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.lm-bannerWarn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 30%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.lm-bannerError {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.lm-bannerInfo {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-1));
}
.lm-bannerIcon {
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: color-mix(in srgb, currentColor 12%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-warn-primary);
}
.lm-bannerError .lm-bannerIcon { color: var(--dsw-alias-state-error-primary); }
.lm-bannerInfo .lm-bannerIcon { color: var(--dsw-alias-brand-primary); }
.lm-bannerBody { flex: 1 1 auto; min-width: 0; }
.lm-bannerTitle { margin: 1px 0 0; font-size: 13px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary); }
.lm-bannerText { margin: 3px 0 0; font-size: 12px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-bannerActions { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
.lm-bannerProgress { margin-top: 10px; display: flex; flex-direction: column; gap: 5px; }
.lm-bannerProgressText { font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }

/* ── Tabs ───────────────────────────────────────────────── */
.lm-tabs {
  display: flex;
  align-items: stretch;
  gap: 2px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  overflow-x: auto;
  scrollbar-width: none;
  margin-top: -2px;
}
.lm-tabs::-webkit-scrollbar { display: none; }
.lm-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 8px 8px 0 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  flex: 0 0 auto;
  transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.lm-tab:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }
.lm-tab[aria-selected="true"] {
  color: var(--dsw-alias-label-primary);
  font-weight: 600;
  border-bottom-color: var(--dsw-alias-brand-primary);
}
.lm-tab:focus-visible { outline-offset: -3px; }
.lm-tabCount {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.lm-tab[aria-selected="true"] .lm-tabCount { color: var(--dsw-alias-label-primary); }
.lm-tabDot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
  flex: 0 0 auto;
}
.lm-panel { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.lm-panel[hidden] { display: none; }

/* ── Toolbar and filters ────────────────────────────────── */
.lm-toolbar { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.lm-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  padding: 0 8px 0 11px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
  transition: border-color 0.15s ease;
  min-width: 0;
}
.lm-search:focus-within { border-color: var(--dsw-alias-brand-primary); }
.lm-searchIcon { display: inline-flex; flex: 0 0 auto; }
.lm-searchInput {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.4;
}
.lm-searchInput::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.78; }
.lm-searchInput:focus-visible { outline: none; }
.lm-searchInput::-webkit-search-cancel-button,
.lm-searchInput::-webkit-search-decoration {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.lm-searchSpinner { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); display: inline-flex; }
.lm-filterRow { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; min-width: 0; }
.lm-filterLabel { font-size: 11.5px; color: var(--dsw-alias-label-secondary); flex: 0 0 auto; }
.lm-filterHint { margin: -4px 0 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-vendorRow { gap: 6px 8px; }
.lm-originNote { margin: 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
  flex-wrap: wrap;
  max-width: 100%;
}
.lm-segBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.lm-segBtn:hover { color: var(--dsw-alias-label-primary); }
.lm-segBtn[aria-pressed="true"],
.lm-segBtn[aria-selected="true"] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border-color: var(--dsw-alias-border-l1);
}
/* ── Section headings ───────────────────────────────────── */
.lm-sectionHead { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.lm-sectionTitle { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.45; }
.lm-sectionHint { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }

/* ── Catalog cards ──────────────────────────────────────── */
.lm-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; min-width: 0; }
.lm-result {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
  min-width: 0;
  padding: 13px 14px;
  text-align: left;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.lm-result:hover {
  border-color: var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, var(--dsw-alias-bg-layer-1));
}
.lm-resultTop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.lm-resultName {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.lm-resultArrow { flex: 0 0 auto; color: var(--dsw-alias-label-secondary); margin-top: 2px; transition: color 0.15s ease, transform 0.15s ease; }
.lm-result:hover .lm-resultArrow { color: var(--dsw-alias-brand-primary); transform: translateX(1px); }
.lm-resultRepo {
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
  line-height: 1.5;
}
.lm-resultDesc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.lm-resultMeta { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 7px; margin-top: 1px; min-width: 0; }
.lm-metaChip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lm-metaStat {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.lm-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  flex: 0 0 auto;
}
.lm-badgeBrand {
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, var(--dsw-alias-bg-layer-1));
}
.lm-badgeWarn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, var(--dsw-alias-bg-layer-1));
}
.lm-badgeVision {
  gap: 3px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-border-l1));
}
.lm-badgeOfficial {
  color: var(--dsw-alias-state-success-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, var(--dsw-alias-bg-layer-1));
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, var(--dsw-alias-border-l1));
}
.lm-badgeCommunity {
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l1);
}
.lm-fitChip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  max-width: 100%;
  font-variant-numeric: tabular-nums;
  flex: 0 0 auto;
}
.lm-fitChipWarn {
  color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, var(--dsw-alias-border-l1));
}
.lm-fitNote {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 6px 9px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.lm-fitNoteIcon { display: inline-flex; flex: 0 0 auto; margin-top: 1px; color: var(--dsw-alias-state-warn-primary); }

/* ── Skeleton and states ────────────────────────────────── */
.lm-skelCard {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-skelLine {
  height: 10px;
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-2);
  animation: lm-pulse 1.4s ease-in-out infinite;
}
.lm-skelLineTall { height: 13px; }
@keyframes lm-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
.lm-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding: 30px 18px 28px;
  border-radius: 12px;
  border: 1px dashed var(--dsw-alias-border-l1);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 60%, transparent);
  min-width: 0;
}
.lm-stateIcon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  margin-bottom: 4px;
  border-radius: 12px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2);
}
.lm-stateError .lm-stateIcon { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-layer-1)); }
.lm-stateTitle { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; }
.lm-stateBody { margin: 0; max-width: 46ch; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-stateActions { display: flex; flex-wrap: wrap; justify-content: center; gap: 7px; margin-top: 8px; }
.lm-loadingRow { display: inline-flex; align-items: center; gap: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; padding: 10px 2px; }
.lm-note { margin: 0; font-size: 11.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }

/* ── Detail ─────────────────────────────────────────────── */
.lm-detail { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.lm-detailCard {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 16px 16px 15px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-detailTitle { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.35; overflow-wrap: anywhere; }
.lm-detailRepo { font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-detailDesc { margin: 0; font-size: 13px; line-height: 1.7; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; white-space: pre-line; }
.lm-tagRow { display: flex; flex-wrap: wrap; gap: 5px; }
.lm-tag {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 6px;
  border-radius: 5px;
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1;
  white-space: nowrap;
}
.lm-detailMeta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 12px; }
.lm-visionLine {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 1px 0 0;
  min-width: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.lm-visionIcon { display: inline-flex; flex: 0 0 auto; margin-top: 2px; color: var(--dsw-alias-brand-primary); }
.lm-detailLinks { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; }
.lm-quantList { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.lm-variant {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
  transition: border-color 0.15s ease;
}
.lm-variant:hover { border-color: var(--dsw-alias-border-l2); }
.lm-variantMain { flex: 1 1 210px; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.lm-variantTitleRow { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.lm-variantLabel { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.lm-variantNote { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-variantFiles { font-size: 10.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-variantSide { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; flex: 0 0 auto; }
.lm-variantSize { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.lm-gatedBanner {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-warn-primary);
  font-size: 12px;
  line-height: 1.6;
}
.lm-gatedBanner .lm-bannerIcon { width: 22px; height: 22px; border-radius: 6px; }
.lm-gatedTitle { display: block; font-weight: 600; color: var(--dsw-alias-label-primary); }
.lm-gatedBody { display: block; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }

/* ── Progress ───────────────────────────────────────────── */
.lm-progress {
  position: relative;
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
.lm-progressFill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-brand-primary);
  transition: width 0.35s ease;
  min-width: 0;
}
.lm-progressTone-success .lm-progressFill { background: var(--dsw-alias-state-success-primary); }
.lm-progressTone-error .lm-progressFill { background: var(--dsw-alias-state-error-primary); }
.lm-progressTone-warn .lm-progressFill { background: var(--dsw-alias-state-warn-primary); }
.lm-progressIndeterminate .lm-progressFill {
  width: 35% !important;
  animation: lm-slide 1.3s ease-in-out infinite;
}
@keyframes lm-slide { 0% { transform: translateX(-110%); } 100% { transform: translateX(300%); } }

/* ── Download tasks ─────────────────────────────────────── */
.lm-tasks, .lm-models { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.lm-task {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 13px;
  border-radius: 11px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-taskTop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.lm-taskIdentity { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.lm-taskName { font-size: 13px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.lm-taskMeta { font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; line-height: 1.5; }
.lm-taskStats { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.lm-taskStatSep { opacity: 0.55; }
.lm-taskActions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.lm-taskError { margin: 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.lm-taskHint { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.lm-taskCompleted { opacity: 0.92; }

/* ── Installed model cards ──────────────────────────────── */
.lm-model {
  display: flex;
  flex-direction: column;
  gap: 9px;
  padding: 14px 14px 12px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
  transition: border-color 0.15s ease;
}
.lm-model:hover { border-color: var(--dsw-alias-border-l2); }
.lm-modelTop { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 12px; flex-wrap: wrap; min-width: 0; }
.lm-modelIdentity { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px; }
.lm-modelName { font-size: 14px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
.lm-modelSub { display: flex; align-items: center; flex-wrap: wrap; gap: 3px 7px; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-modelDesc { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lm-modelMeta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 7px; min-width: 0; }
.lm-modelBottom { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; padding-top: 8px; margin-top: 1px; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.lm-modelActions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.lm-modelError {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1));
  color: var(--dsw-alias-state-error-primary);
  font-size: 11.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.lm-mode { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.lm-modeLabel { font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.lm-modeSeg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
}
.lm-modeBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 24px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-size: 11.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.lm-modeBtn:hover { color: var(--dsw-alias-label-primary); }
.lm-modeBtn[aria-pressed="true"] {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  border-color: var(--dsw-alias-border-l1);
  font-weight: 600;
}
.lm-modeBtn:disabled { opacity: 0.55; cursor: default; }
.lm-confirm {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 10px 11px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 34%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1));
  min-width: 0;
}
.lm-confirmText { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px; }
.lm-confirmTitle { font-size: 12px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.lm-confirmBody { font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-confirmActions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 0 0 auto; }

/* ── Add model ──────────────────────────────────────────── */
.lm-add { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.lm-addIntro { margin: 0; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary); max-width: 68ch; }
.lm-addCard {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 15px 15px 14px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.lm-addHead { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.lm-addIcon {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1));
}
.lm-addTitleWrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.lm-addTitle { margin: 0; font-size: 14px; font-weight: 600; line-height: 1.45; }
.lm-addDesc { margin: 0; font-size: 12.5px; line-height: 1.65; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-form { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
.lm-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.lm-label { font-size: 11.5px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.lm-input, .lm-select {
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  line-height: 1.4;
  outline: 0;
  transition: border-color 0.15s ease;
  min-width: 0;
}
.lm-input::placeholder { color: var(--dsw-alias-label-secondary); opacity: 0.7; }
.lm-input:hover, .lm-select:hover { border-color: var(--dsw-alias-border-l2); }
.lm-input:focus, .lm-select:focus { border-color: var(--dsw-alias-brand-primary); outline: 2px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); outline-offset: 0; }
.lm-input:disabled, .lm-select:disabled { opacity: 0.6; cursor: default; }
.lm-select.lm-vendorSelect {
  width: auto;
  min-width: 160px;
  max-width: min(290px, 100%);
  height: 30px;
  padding: 0 9px;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  cursor: pointer;
}
.lm-inputMono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
.lm-fieldError { margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.lm-fieldHint { margin: 0; font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-formRow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 9px; }
.lm-formActions { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.lm-repoResult { display: flex; flex-direction: column; gap: 9px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.lm-repoResultHead { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; min-width: 0; }
.lm-repoResultTitle { margin: 0; font-size: 12.5px; font-weight: 600; line-height: 1.45; overflow-wrap: anywhere; }
.lm-repoResultMeta { font-size: 11px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.lm-inlineActions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* ── Footer ─────────────────────────────────────────────── */
.lm-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 11px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  min-width: 0;
}
.lm-footerItem { display: inline-flex; align-items: baseline; gap: 5px; min-width: 0; max-width: 100%; }
.lm-footerValue { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; word-break: break-word; }
.lm-footerSpacer { flex: 1 1 auto; }

/* ── Responsive ─────────────────────────────────────────── */
/* ── Model groups, metadata editor and collapsed records ──── */
.lm-quickRow { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; min-width: 0; }
.lm-quickGroup { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.lm-quickLabel { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.lm-choiceChips { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; }
.lm-choiceChip { height: 24px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11.5px; cursor: pointer; }
.lm-choiceChip:hover:not(:disabled) { color: var(--dsw-alias-label-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, var(--dsw-alias-border-l1)); }
.lm-choiceChip[aria-pressed="true"] { color: var(--dsw-alias-brand-primary); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, var(--dsw-alias-bg-layer-1)); font-weight: 500; }
.lm-choiceChip:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.lm-choiceChip:disabled { opacity: 0.55; cursor: default; }
.lm-quickToggle { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; white-space: nowrap; }
.lm-quickToggle .lm-check { margin-top: 0; }
.lm-modelGroups { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.lm-categoryGroup { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.lm-categoryHead { display: flex; align-items: baseline; gap: 6px; padding-bottom: 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.lm-categoryTitle { font-size: 12.5px; font-weight: 600; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.lm-records { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 8px 12px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.lm-recordsSummary { display: flex; align-items: center; gap: 6px; cursor: pointer; list-style: none; user-select: none; }
.lm-recordsSummary::-webkit-details-marker { display: none; }
.lm-recordsSummary::before { content: '▸'; color: var(--dsw-alias-label-secondary); font-size: 11px; }
.lm-records[open] > .lm-recordsSummary::before { content: '▾'; }
.lm-recordsSummary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 4px; }
.lm-organize { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; border: 1px dashed var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); min-width: 0; }
.lm-organizeRow { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 8px; min-width: 0; }
.lm-organizeGrow { flex: 1 1 190px; min-width: 0; }
.lm-organizeSave { flex: 0 0 auto; margin-bottom: 1px; }
.lm-organize .lm-input, .lm-organize .lm-select { height: 32px; font-size: 12.5px; }
.lm-organizeHint { margin-top: -3px; }
.lm-checkRow { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; padding-top: 2px; }
.lm-check { margin-top: 2px; width: 14px; height: 14px; accent-color: var(--dsw-alias-brand-primary); flex: 0 0 auto; }
.lm-checkText { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.lm-checkLabel { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.lm-catManager { display: flex; flex-direction: column; gap: 8px; margin-top: 9px; padding: 11px 12px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.lm-catHead { display: flex; align-items: center; gap: 6px; }
.lm-catRows { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.lm-catRow { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px; padding: 5px 7px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); min-width: 0; }
.lm-catRowActions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.lm-catRenameInput { flex: 1 1 150px; min-width: 0; height: 30px; font-size: 12px; }
.lm-catAddRow { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.lm-catAddRow .lm-input { flex: 1 1 180px; min-width: 0; height: 32px; font-size: 12.5px; }

@media (max-width: 760px) {
  .lm-grid { grid-template-columns: minmax(0, 1fr); }
  .lm-title { font-size: 19px; }
  .lm-headerSide { width: 100%; }
  .lm-formRow { grid-template-columns: minmax(0, 1fr); }
  .lm-state { padding: 24px 14px 22px; }
}
@media (max-width: 480px) {
  .lm-root { gap: 13px; }
  .lm-header { gap: 10px; }
  .lm-title { font-size: 18px; }
  .lm-intro { font-size: 12.5px; }
  .lm-headerSide { gap: 6px; }
  .lm-engineChip { height: 26px; padding: 0 9px; font-size: 11.5px; }
  .lm-result { padding: 12px; }
  .lm-detailCard { padding: 13px; }
  .lm-detailTitle { font-size: 17px; }
  .lm-variant { padding: 10px; }
  .lm-variantSide { width: 100%; justify-content: space-between; }
  .lm-variantSide .lm-btn { flex: 1 1 auto; }
  .lm-task { padding: 11px; }
  .lm-model { padding: 12px 11px 10px; }
  .lm-addCard { padding: 13px 12px 12px; }
  .lm-modelBottom { align-items: flex-start; flex-direction: column; }
  .lm-modelActions { width: 100%; }
  .lm-modelActions .lm-btn { flex: 1 1 auto; }
  .lm-taskActions .lm-btn { flex: 1 1 auto; }
  .lm-confirmActions { width: 100%; }
  .lm-confirmActions .lm-btn { flex: 1 1 auto; }
  .lm-formActions .lm-btn { flex: 1 1 auto; }
  .lm-addHead { gap: 8px; }
  .lm-addIcon { width: 26px; height: 26px; border-radius: 8px; }
  .lm-banner { padding: 11px 11px; gap: 9px; }
  .lm-bannerActions .lm-btn { flex: 1 1 auto; }
  .lm-stateActions { width: 100%; }
  .lm-stateActions .lm-btn { flex: 1 1 auto; }
  .lm-footer { font-size: 10.5px; }
}
@media (max-width: 390px) {
  .lm-title { font-size: 17px; }
  .lm-titleRow { gap: 7px; }
  .lm-mark { width: 27px; height: 27px; border-radius: 8px; }
  .lm-tab { height: 34px; padding: 0 9px; font-size: 12.5px; }
  .lm-segBtn { padding: 0 8px; font-size: 11.5px; }
  .lm-resultName { font-size: 13px; }
  .lm-variantSide { gap: 7px; }
  .lm-modelActions .lm-btn, .lm-taskActions .lm-btn { min-width: 0; }
  .lm-footerItem { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .lm-spinner, .lm-skelLine, .lm-progressIndeterminate .lm-progressFill, .lm-progressFill { animation: none !important; transition: none !important; }
  .lm-resultArrow { transition: none !important; }
}
`;function readStoredTab(){try{if(typeof window!==`undefined`){const stored=window.localStorage.getItem(SETTINGS_TAB_STORAGE_KEY);if(stored===`catalog`||stored===`installed`||stored===`add`)return stored}}catch{}return null}function initialView(){const tab=readStoredTab()??`catalog`;return{tab,visited:[tab]}}function InitialSkeleton({label}){return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-loadingRow`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}),label]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-grid`,"aria-hidden":`true`,children:[0,1,2,3].map(index=>/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-skelCard`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine lm-skelLineTall`,style:{width:`58%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`34%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`92%`}}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-skelLine`,style:{width:`72%`}})]},index))})]})}function EngineChip({t,runtime}){const tone=runtimeTone(runtime);const pct=normalizePercent(runtime.installProgress);const label=tone===`installing`?t(`engine.installingPct`,{pct}):tone===`running`?t(`engine.running`):tone===`ready`?t(`engine.ready`):tone===`error`?t(`engine.error`):t(`engine.missing`);const chipTone=tone===`running`||tone===`ready`?`success`:tone===`installing`?`info`:tone===`error`?`error`:`warn`;const title=[runtime.version!==void 0&&runtime.version.length>0?`llama.cpp ${runtime.version}`:void 0,runtime.message,runtime.executablePath].filter(part=>typeof part===`string`&&part.length>0).join(` · `);return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Chip,{tone:chipTone,className:`lm-engineChip`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-engineChipInner`,title:title.length>0?title:void 0,"aria-label":t(`engine.statusAria`,{status:label}),children:[tone===`installing`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-dot`,"aria-hidden":`true`}),label]})})}function EngineBanner({t,runtime,busy,onInstall,onDetect}){const tone=runtimeTone(runtime);if(tone===`running`||tone===`ready`)return null;const installSupported=runtime.installSupported===true;const canInstall=canInstallRuntime(runtime)&&installSupported;const detectButton=/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,disabled:busy!==null,"aria-busy":busy===`detect`||void 0,onClick:onDetect,children:[busy===`detect`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):null,busy===`detect`?t(`banner.detecting`):t(`banner.detect`)]});const installButton=canInstall?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnPrimary lm-btnSm`,disabled:busy!==null,"aria-busy":busy===`install`||void 0,onClick:onInstall,children:[busy===`install`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):null,busy===`install`?t(`engine.installing`):tone===`error`?t(`banner.retryInstall`):t(`banner.install`)]}):null;if(tone===`installing`){const pct=normalizePercent(runtime.installProgress);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-banner lm-bannerInfo`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-bannerIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconInfo,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-bannerBody`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-bannerTitle`,children:t(`banner.installing.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-bannerText`,children:t(`banner.installing.body`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-bannerProgress`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(ProgressBar,{value:pct,tone:`info`,indeterminate:runtime.installProgress===void 0,label:t(`banner.installing.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-bannerProgressText`,children:[pct,`%`]})]})]})]})}if(tone===`error`){const detail=runtime.installError!==void 0&&runtime.installError.length>0?runtime.installError:runtime.message!==void 0&&runtime.message.length>0?runtime.message:t(`banner.missing.body`);return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-banner lm-bannerError`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-bannerIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-bannerBody`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-bannerTitle`,children:t(`banner.installError.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-bannerText`,children:detail}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-bannerActions`,children:[installButton,detectButton]})]})]})}return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-banner lm-bannerWarn`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-bannerIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:15})}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-bannerBody`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-bannerTitle`,children:t(`banner.missing.title`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-bannerText`,children:installSupported?t(`banner.missing.body`):t(`banner.noInstaller`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-bannerActions`,children:[installButton,detectButton]})]})]})}function LocalModelsPage({t}){const[state,setState]=(0,react.useState)(null);const[loadError,setLoadError]=(0,react.useState)(null);const[refreshing,setRefreshing]=(0,react.useState)(false);const[view,setView]=(0,react.useState)(initialView);const[notice,setNotice]=(0,react.useState)(null);const[runtimeBusy,setRuntimeBusy]=(0,react.useState)(null);const noticeSeq=(0,react.useRef)(0);const stateSeq=(0,react.useRef)(0);const appliedSeq=(0,react.useRef)(0);const pollAbort=(0,react.useRef)(null);const pollInFlight=(0,react.useRef)(false);const refreshCount=(0,react.useRef)(0);const prevStatuses=(0,react.useRef)(null);const mounted=(0,react.useRef)(true);(0,react.useEffect)(()=>{try{window.localStorage.removeItem(SETTINGS_TAB_STORAGE_KEY)}catch{}},[]);const notify=(0,react.useCallback)((kind,text)=>{noticeSeq.current+=1;setNotice({kind,text,seq:noticeSeq.current})},[]);const switchTab=(0,react.useCallback)(tab=>{setView(previous=>previous.tab===tab?previous:{tab,visited:previous.visited.includes(tab)?previous.visited:[...previous.visited,tab]})},[]);const fetchState=(0,react.useCallback)(async signal=>{const seq=++stateSeq.current;try{const next=await api.getState(signal);if(signal?.aborted)return null;if(seq>=appliedSeq.current){appliedSeq.current=seq;setState(next);setLoadError(null)}return next}catch(failure){if(isAbortError(failure)||signal?.aborted)return null;if(seq>=appliedSeq.current)setLoadError(failure);return null}},[]);const refresh=(0,react.useCallback)(async()=>{refreshCount.current+=1;setRefreshing(true);try{return await fetchState()}finally{refreshCount.current-=1;if(refreshCount.current===0)setRefreshing(false)}},[fetchState]);(0,react.useEffect)(()=>{mounted.current=true;const tick=()=>{if(!mounted.current)return;if(typeof document!==`undefined`&&document.visibilityState===`hidden`)return;if(pollInFlight.current)return;const controller=new AbortController;pollAbort.current=controller;pollInFlight.current=true;fetchState(controller.signal).finally(()=>{pollInFlight.current=false;if(pollAbort.current===controller)pollAbort.current=null})};tick();const timer=window.setInterval(tick,POLL_MS);const onVisibility=()=>{if(typeof document!==`undefined`&&document.visibilityState===`visible`)tick()};document.addEventListener(`visibilitychange`,onVisibility);return()=>{mounted.current=false;window.clearInterval(timer);document.removeEventListener(`visibilitychange`,onVisibility);pollAbort.current?.abort()}},[fetchState]);(0,react.useEffect)(()=>{if(state===null)return;const previous=prevStatuses.current;const next=/* @__PURE__ */ new Map;for(const task of state.downloads){next.set(task.id,task.status);const before=previous?.get(task.id);if(before!==void 0&&before!==`completed`&&task.status===`completed`)notify(`success`,t(`action.downloadCompleted`,{name:task.name.length>0?task.name:task.modelId}))}prevStatuses.current=next},[state,t,notify]);const installRuntime=(0,react.useCallback)(async()=>{if(runtimeBusy!==null)return;setRuntimeBusy(`install`);try{await api.runtime(`install`);const next=await refresh();if(next!==null&&next.runtime.available)notify(`success`,t(`action.installDone`));else if(next!==null&&next.runtime.installError!==void 0&&next.runtime.installError.length>0)notify(`error`,t(`feedback.actionFailed`,{message:next.runtime.installError}));else notify(`info`,t(`action.installStarted`))}catch(failure){notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}finally{setRuntimeBusy(null)}},[runtimeBusy,refresh,notify,t]);const detectRuntime=(0,react.useCallback)(async()=>{if(runtimeBusy!==null)return;setRuntimeBusy(`detect`);try{await api.runtime(`detect`);const next=await refresh();if(next!==null&&next.runtime.available)notify(`success`,t(`action.detectFound`));else notify(`info`,t(`action.detectDone`))}catch(failure){notify(`error`,t(`feedback.actionFailed`,{message:errorMessage(t,failure)}))}finally{setRuntimeBusy(null)}},[runtimeBusy,refresh,notify,t]);const hardwareParts=[];if(state!==null){const hardware=state.hardware;if(hardware.gpuName!==void 0&&hardware.gpuName.length>0)hardwareParts.push(hardware.vramBytes!==void 0&&hardware.vramBytes>0?t(`hardware.gpu`,{gpu:hardware.gpuName,vram:formatBytes(hardware.vramBytes)}):hardware.gpuName);else if(hardware.cpu!==void 0&&hardware.cpu.length>0)hardwareParts.push(hardware.cpu);if(hardware.totalMemoryBytes>0)hardwareParts.push(t(`hardware.ram`,{memory:formatBytes(hardware.totalMemoryBytes)}))}const openDownloads=state===null?0:state.downloads.filter(task=>isDownloadOpen(task.status)).length;const initialError=state===null&&loadError!==null;const loadingInitial=state===null&&loadError===null;return/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-root`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`style`,{children:STYLES}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`header`,{className:`lm-header`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-heading`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-titleRow`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-mark`,"aria-hidden":`true`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLayers,{size:18})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`h2`,{className:`lm-title`,children:t(`title`)})]}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`p`,{className:`lm-intro`,children:t(`intro`)}),hardwareParts.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-hardware`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`hardware.thisMachine`)}),hardwareParts.map((part,index)=>/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{style:{display:`inline-flex`,alignItems:`center`,gap:`8px`,minWidth:0},children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-hardwareSep`,"aria-hidden":`true`,children:`·`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:part})]},`${part}-${index}`))]}):null]}),/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-headerSide`,children:[state!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(EngineChip,{t,runtime:state.runtime}):null,state!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,disabled:refreshing,"aria-busy":refreshing||void 0,onClick:()=>{refresh()},children:[refreshing?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-spinner`,"aria-hidden":`true`}):/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconRefresh,{size:14}),refreshing?t(`refreshing`):t(`refresh`)]}):null]})]}),notice!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(Notice,{kind:notice.kind,text:notice.text,dismissLabel:t(`feedback.dismiss`),onDismiss:()=>setNotice(null)}):null,initialError?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(StateBlock,{tone:`error`,icon:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:20}),title:t(`feedback.stateErrorTitle`),body:errorMessage(t,loadError),children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnSm`,onClick:()=>{refresh()},children:t(`feedback.retry`)})}):loadingInitial?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-panel`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(InitialSkeleton,{label:t(`feedback.loading`)})}):state!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment,{children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(EngineBanner,{t,runtime:state.runtime,busy:runtimeBusy,onInstall:()=>{installRuntime()},onDetect:()=>{detectRuntime()}}),loadError!==null?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`div`,{className:`lm-notice lm-noticeError`,role:`status`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-noticeIcon`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconAlert,{size:14})}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-noticeText`,children:t(`feedback.offline`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`button`,{type:`button`,className:`lm-btn lm-btnSecondary lm-btnXs`,onClick:()=>{refresh()},children:t(`feedback.retry`)})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{className:`lm-tabs`,role:`tablist`,"aria-label":t(`tabs.label`),children:TABS.map(tab=>/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`button`,{type:`button`,role:`tab`,id:`lm-tab-${tab}`,className:`lm-tab`,"aria-selected":view.tab===tab,"aria-controls":`lm-panel-${tab}`,onClick:()=>switchTab(tab),children:[t(TAB_LABEL_KEYS[tab]),tab===`installed`?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-tabCount`,children:state.models.length}):null,tab===`installed`&&openDownloads>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-tabDot`,role:`img`,"aria-label":t(`tab.downloadsBadgeTitle`,{n:openDownloads})}):null]},tab))}),view.visited.includes(`catalog`)?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{role:`tabpanel`,id:`lm-panel-catalog`,"aria-labelledby":`lm-tab-catalog`,hidden:view.tab!==`catalog`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(CatalogView,{t,notify,switchTab,refresh,hardware:state.hardware})}):null,view.visited.includes(`installed`)?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{role:`tabpanel`,id:`lm-panel-installed`,"aria-labelledby":`lm-tab-installed`,hidden:view.tab!==`installed`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(InstalledView,{t,state,notify,switchTab,refresh})}):null,view.visited.includes(`add`)?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`div`,{role:`tabpanel`,id:`lm-panel-add`,"aria-labelledby":`lm-tab-add`,hidden:view.tab!==`add`,children:/* @__PURE__ */ (0,react_jsx_runtime.jsx)(AddView,{t,notify,switchTab,refresh,hardware:state.hardware})}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`footer`,{className:`lm-footer`,children:[state.dataDir.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-footerItem`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`footer.dataDir`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-footerValue lm-mono`,title:state.dataDir,children:state.dataDir})]}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsxs)(`span`,{className:`lm-footerItem`,children:[/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{children:t(`footer.provider`)}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-footerValue`,children:state.providerName.length>0?state.providerName:state.provider})]}),state.version.length>0?/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-footerItem`,children:t(`footer.version`,{version:state.version})}):null,/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-footerSpacer`}),/* @__PURE__ */ (0,react_jsx_runtime.jsx)(`span`,{className:`lm-footerItem`,children:t(`footer.localOnly`)})]})]}):null]})}const inject=[`slots`,`locale`];const fallbackTranslate=(key,params)=>{let text=zh[key]??key;if(params!==void 0)for(const[name,value]of Object.entries(params))text=text.split(`{${name}}`).join(String(value));return text};function LocalModelsSection(props){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(LocalModelsPage,{t:props.t??fallbackTranslate})}function LocalModelsNavIcon({size=16}){return/* @__PURE__ */ (0,react_jsx_runtime.jsx)(IconLayers,{size})}function apply(ctx){ctx.effect(()=>ctx.locale.register(NS,{zh,en}),`local-models: dictionaries`);const t=ctx.locale.bind(NS);ctx.slots.inject(`settings.section`,()=>{return ctx.slots.register({name:`settings.section`,id:`local-models`,order:15,label:()=>t(`nav`),locale:NS},LocalModelsSection)});ctx.slots.inject(`settings.section.icon`,()=>{return ctx.slots.register({name:`settings.section.icon`,id:`local-models`,order:15,label:()=>t(`nav`)},LocalModelsNavIcon)})}var client_default={inject,apply};exports.apply=apply;exports.default=client_default;exports.inject=inject;return module.exports}});
//# sourceMappingURL=client.js.map