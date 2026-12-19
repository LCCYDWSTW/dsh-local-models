# Security policy

## Supported versions

Security fixes are provided for the latest published `1.x` release of
`dsh-local-models`, targeting DeepSeek Harness `0.3.0-rc.3`.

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
  parent-traversing paths.
- Repository code, model-card scripts, and executable files from model
  repositories are never executed. Only `.gguf` model data files are fetched.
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
- Optional `HF_TOKEN` / `MODELSCOPE_API_TOKEN` values are sent only to the
  matching configured origin and are not forwarded across redirects. Catalog
  and download clients validate URLs and restrict auth headers to first-party
  origins.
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
  only load models from publishers you trust. Other auxiliary files (MTP
  heads, `dflash`, …) are not used.
- The **Official / Third-party provenance badges**, the original-vendor chip
  and the publisher label are rule-based UI hints from an in-plugin registry
  and name/repo-id patterns. They are not a platform certification, audit or
  quality/security guarantee, and they do not change checksums, integrity
  checks or download behaviour. A `community` upload can be well maintained;
  an `official` label is not a safety review. For installed models the labels
  are derived at read time from `source`/`repoId` and are not persisted. Always
  verify the repository, license and checksums yourself.
- The **minimum-memory estimate** shown in the library is a lower bound derived
  only from file size (`sizeBytes + max(15%, 768 MiB)`). It is not a measurement
  or a compatibility/safety guarantee and never blocks a download or start;
  real usage depends on context window, backend, drivers and other processes.
- The plugin pins llama.cpp release `b13146`; mirrors can serve the bytes but
  cannot change them undetected because the SHA-256 is verified before use.
  GitHub Releases is a network dependency for first-time runtime installation.
- Model licenses vary. Downloading a model does not grant rights beyond its
  license; check the license link shown before downloading. Gated or private
  repositories are not supported for download in 1.2.0.
- The optional compaction compatibility bridge edits DSH's `compaction-basic`
  configuration only for this plugin's provider, and only when a top-level,
  active row is addressable; other provider policies and other settings are
  preserved. It is best-effort and does not touch inference data.
