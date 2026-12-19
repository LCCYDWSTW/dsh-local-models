# Security policy

## Supported versions

Security fixes are provided for the latest published `1.x` release of
`dsh-local-models` (currently `1.3.1`), targeting DeepSeek Harness
`0.3.0-rc.3`.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub Security
Advisories on this repository (Security → Report a vulnerability). Do not open
a public issue for a vulnerability that could expose other users before a fix
is available. Include the affected version, steps to reproduce, and the
observed impact.

Useful details include the DSH version, operating system, whether a managed
runtime or an existing `llama-server` was used, and the relevant Host log
lines. Never include Hugging Face tokens, API keys, private prompts, or model
files in a report.

## Design boundaries

- The plugin runs a local `llama-server` bound to `127.0.0.1` with a fresh
  random API key each time the router starts. The port is chosen dynamically;
  the key is not exposed to the browser or written to logs.
- Model weights, vision projectors (`mmproj`) and the llama.cpp runtime are
  downloaded only after explicit user action. Downloads are checked against
  pinned sizes and SHA-256 digests for every file (main model and paired
  projector); archives are rejected if they contain absolute or
  parent-traversing paths. The optional attached asset bundle is
  auto-adopted only when its preset folder already exists under `dataDir`;
  a fresh install with no such folder downloads nothing.
- **Attached asset bundles are download-only.** A bundle comes only from the
  static `BUNDLE_PRESETS` table in `src/host/bundles.ts` (currently the
  Qwen4-35B-A3B Strata 8GB kit, six files, 35,580,272,742 bytes). Adoption at
  init writes a `downloads/bundles.json` marker, and restored plans are
  re-validated: safe relative target directory under `dataDir` outside
  `models/`, `partial/`, `downloads/`, `logs/` and `runtime/`; unique safe
  relative file paths confined to the bundle directory; positive sizes;
  64-hex SHA-256; credential-free `http(s)` URLs. Files stream directly into
  the bundle folder and are verified by exact size + SHA-256 (no GGUF magic,
  because the kit includes an archive and an installer). Bundle files never
  enter `models.json`, `models/` or the model selector, and `onModelsChanged`
  is not fired. Cancel removes only unfinished bundle files; dismiss keeps
  all files.
- Repository code, model-card scripts, and executable files from model
  repositories are never executed. Only `.gguf` model data files are fetched
  from model repositories. The attached Qwen4 Strata bundle additionally
  fetches a pinned Strata Windows CUDA 13 engine archive and installer from
  the GitHub `Niko1221/Strata` release into
  `<dataDir>/qwen4-8gb-strata/engine/`; the plugin only stores and verifies
  these bytes and never extracts, executes, installs or loads them.
- The plugin does not send prompts, image attachments or model files anywhere.
  No telemetry is collected. Search terms are sent only to the catalog source
  the user selects.
- For a vision model, image attachments are read through DSH's local attachment
  service, prepared within fixed request budgets (longest side ≤ 1280 px,
  ≤ 1280×1280 pixels, 4 MiB hard / 3 MiB target) and sent only to the loopback
  `llama-server` as `image_url` data URLs. The plugin does not upload images
  to a cloud service or log their bytes.
- The settings API is registered on DSH's own authenticated, same-origin Web
  route; no additional network listener is opened by the plugin.
- The 1.3.0 metadata routes (`POST /models/update`, `POST /categories/action`)
  only edit this plugin's local registry data in `models.json` — display name,
  category, selector visibility, default thinking effort and category order.
  They cannot change file paths, model files, provider routing or runtime
  arguments. Values are length/type-checked, assigned categories must already
  exist, and `未分类` / `uncategorized` / `ungrouped` are reserved. The
  default thinking effort is validated against the levels that model actually
  offers (Qwen4: four; Qwen3.5: `off` / `high` only), and the per-request
  Qwen3.5 switch is limited to `chat_template_kwargs.enable_thinking` as a
  boolean. Deleting a category only unassigns models; it never deletes model
  files.
- Optional `HF_TOKEN` / `MODELSCOPE_API_TOKEN` values are sent only to the
  matching configured origin and are not forwarded across redirects. Catalog
  and download clients validate URLs and restrict auth headers to first-party
  origins. The Hugging Face origin is the plugin's `hfEndpoint` setting, else
  `HF_ENDPOINT`, else `https://huggingface.co`; pointing it at a mirror also
  points the optional Hugging Face token at that mirror, so only use a mirror
  you trust.
- Local imports (a `.gguf` main model and, optionally, its `mmproj` projector)
  are registered by absolute path and are never copied or deleted by the
  plugin. Only files below the managed `models/<id>/` directory are deleted.
- Managed runtime downloads are restricted to GitHub release hosts
  (`github.com`, `api.github.com`, `release-assets.githubusercontent.com`,
  `objects.githubusercontent.com`), and the pinned size and SHA-256 are
  verified before extraction.

## Known supply-chain caveats

- A GGUF file — the main model **or** its `mmproj` projector — is untrusted
  input to the inference engine. Model parsing bugs in llama.cpp could in
  principle be exploited by a malicious file. Both files are passed to
  llama-server; prefer curated sources, keep the runtime pinned/updated, and
  only load models from publishers you trust. For catalog/repository model
  downloads, other auxiliary files (MTP heads, `dflash`, …) are not used; the
  attached bundle's MTP head and projector are only downloaded, never passed
  to llama-server by this plugin.
- **The attached bundle's engine archive and installer are third-party
  binaries.** They are upstream GitHub release assets, not signed, endorsed
  or audited by this project, and the plugin never runs or installs them. A
  matching SHA-256 proves only that the bytes match the pinned upstream file;
  it is not a safety review. The bundle is a download kit, not a model runtime
  or a Strata installer: the plugin does not convert/prepare the GGUF
  trunk/pack or load the kit's files through llama-server. (Separately, since
  1.3.0 a *user-installed* Qwen4 GGUF such as UD-IQ2_XXS can be loaded through
  the normal plugin runtime — that model is not part of this kit.) The
  upstream 8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74 benchmark is not a
  claim that the kit runs on 15 GB-RAM machines. Read the upstream licenses
  and terms before using the files.
- The **Official / Third-party provenance badges**, the original-vendor chip
  and the publisher label are rule-based UI hints from an in-plugin registry
  and name/repo-id patterns. They are not a platform certification, audit or
  quality/security guarantee, and they do not change checksums, integrity
  checks or download behaviour. A `community` upload can be well maintained;
  an `official` label is not a safety review. For installed models the labels
  are derived at read time from `source`/`repoId` and are not persisted. Always
  verify the repository, license and checksums yourself.
- The **minimum-memory estimate** shown in the library is a lower bound derived
  only from a model-scope file size (`sizeBytes + max(15%, 768 MiB)`): a curated
  recommended variant or one quantization row. Online search/detail sizes are
  repository totals (`sizeScope: 'repo'`) and are labelled **Repo total**; they
  never feed a fit warning. Qwen4 Engram rows use informational **Full load**
  wording, not a minimum-VRAM requirement. It is not a measurement or a
  compatibility/safety guarantee and never blocks a download or start; real
  usage depends on context window, backend, drivers and other processes.
- The plugin pins llama.cpp release `b13146`; mirrors can serve the bytes but
  cannot change them undetected because the SHA-256 is verified before use.
  GitHub Releases is a network dependency for first-time runtime installation.
- Model licenses vary. Downloading a model does not grant rights beyond its
  license; check the license link shown before downloading. Gated or private
  repositories are not supported for download in 1.3.1.
- The optional compaction compatibility bridge edits DSH's `compaction-basic`
  configuration only for this plugin's provider, and only when a top-level,
  active row is addressable; other provider policies and other settings are
  preserved. It is best-effort and does not touch inference data.
