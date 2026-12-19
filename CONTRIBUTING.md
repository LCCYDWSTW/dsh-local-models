# Contributing to dsh-local-models

Thanks for your interest! This is an independent community plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Contributions of bug reports, fixes, documentation, translations, curated catalog updates and testing on other hardware are welcome.

By participating you agree to keep discussion respectful and constructive. By submitting a contribution you agree that it is licensed under the project's [MIT License](LICENSE), like the rest of the repository.

## Where to start

- **Found a bug?** Open an issue with the [bug report template](https://github.com/LCCYDWSTW/dsh-local-models/issues/new/choose). Include your DSH version, OS, GPU/VRAM, plugin version, install route, runtime build and the exact reproduction steps.
- **Have a feature idea?** Open a feature request first for anything beyond a small fix so the scope can be agreed before code is written.
- **Found a security problem?** Do **not** open a public issue. Follow [SECURITY.md](SECURITY.md) and use GitHub Security Advisories.
- **Not sure where to start?** Documentation fixes, both README languages, and reports of successful (or failed) runs on macOS/Linux or other GPUs are valuable. Live verification that the pinned runtime manifest still matches GitHub Releases (`node scripts/verify-runtime-manifest.mjs --live`) is also useful.

Please search existing issues and pull requests before opening a new one.

## Development setup

Prerequisites: Node.js **24** (the package declares `>= 22.19`, CI and verified builds use 24), npm, git, and — for manual testing — DSH 0.3.0-rc.3. A real GGUF and a `llama-server` are optional for the integration test.

```bash
npm ci
npm run build
npm test
npm run verify
```

- The full guide — architecture, test map, live scripts, curated/runtime refresh, and the release process — is in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).
- The module and data-flow reference is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- `npm test` includes an opt-in real-runtime integration test that is skipped unless `DSH_LOCAL_MODELS_TEST_GGUF` (or `DSH_TEST_GGUF`) points at a real GGUF and a usable `llama-server` can be detected.

## Pull request process

1. Fork the repository and create a focused branch (`fix/...`, `feat/...`, `docs/...`).
2. Make the change. Keep unrelated refactors out of the same pull request.
3. Add or update tests for the behaviour you changed. Bug fixes should come with a regression test.
4. Update documentation: **both** `README.md` and `README.zh.md` when user-visible behaviour, install steps, configuration, or limitations change; `docs/` for internals; add a `CHANGELOG.md` entry under the next version or `Unreleased`.
5. Run locally:
   ```bash
   npm run build
   npm test
   npm run verify
   git diff --check
   ```
6. Fill in the pull request template: what changed, why, how it was tested, and anything still unverified. Link the issue it fixes (`Fixes #123`).

A maintainer reviews the diff and the test evidence. Small, well-tested, clearly described changes are merged fastest. Do not bump the package version, create release tags, or edit `CHANGELOG.md` release dates in a normal pull request — releases are done by the maintainer with the tagged workflow.

## Code guidelines

### General

- TypeScript with `strict: true`, ESM, NodeNext resolution. Host code lives under `src/host/`, shared types under `src/shared/`, browser code under `src/client/`.
- Prefer small, pure, tested helpers. Keep I/O at the edges. Tests must not reach the public internet: use loopback mock servers and temporary directories.
- Avoid adding runtime dependencies. `fflate` is the only one; anything else (a new package, a native module, a bundler change) needs a clear justification and maintainer agreement first. `@deepseek-ai/dsh-llm` and friends are peers/dev dependencies pinned to DSH 0.3.0-rc.3.
- Keep error messages user-facing and actionable; keep machine codes stable. API responses use the `{ ok: true, data }` / `{ ok: false, error: { code, message } }` envelope.
- No secrets, credentials, personal paths, model weights, runtime binaries or `node_modules/` in commits. `lib/` is tracked on purpose so GitHub checkouts work without building: after changing `src/`, run `npm run build` and include the refreshed output in your commit; do not commit a stale or partial `lib/`.

### Host side

- Keep wire/persistence types in `src/shared/contracts.ts` dependency-free so both build targets can import them. If you change a contract, update both halves, the API tests, and this repo's docs.
- Keep the LLM adapter cheap on `listModels`/`resolveModel`: no filesystem probes, runtime calls, or network. All heavy work belongs in `stream()` or in the runtime manager.
- Runtime and downloader operations must be safe under concurrency and cancellation. Use the existing serial queues/AbortControllers; never leave a partially extracted runtime or an unverified model visible to the store.
- Attached asset bundles are download-only sidecars: presets must live in `src/host/bundles.ts` and pin every file's relative path, byte size, 64-hex SHA-256 and credential-free `http(s)` URL. Do not let bundle files enter `ModelStore`, `models/`, the provider/model selector or `onModelsChanged`, and never extract, execute or install the engine archive or installer. Keep the target confined under `dataDir` outside `models/`, `partial/`, `downloads/`, `logs/` and `runtime/`, keep the one-time adoption marker (`downloads/bundles.json`), exact size + SHA-256 verification without GGUF magic, the separate bundle lane, and the cancel/dismiss file semantics.
- Any file path derived from a plan, archive or request must be normalized and checked (`isSafeRelativePath`, confinement under `modelsDir`/`runtimeDir`). Archive handling needs traversal/symlink tests.
- Preserve the security properties listed in [SECURITY.md](SECURITY.md): no repository scripts executed, tokens only to first-party origins, per-hop redirect checks, checksum/size verification before extraction or install, no unauthenticated listener, router key never logged/exposed.
- Vision/image input must stay local and bounded: read images only through DSH's `attachments` service (`readImageRequest`), respect `IMAGE_REQUEST_LIMITS` in `src/host/history.ts`, never log image bytes or prompts, and keep the text-only placeholder path working. `mmproj` projectors are untrusted model input like the main weights — validate their paths/roles, pin their checksums, and never load one as a standalone model.
- Provenance and memory hints are advisory, not certification or measurement: the Official / Third-party badges and vendor chips come from the built-in `provenance.ts` rules, and the minimum-memory chip is a file-size-based lower bound. Online search/detail sizes are whole-repository aggregates (`sizeScope: 'repo'`), labelled Repo total and never compared with VRAM; Qwen4 Engram rows use informational Full-load wording, not a minimum requirement. Never present hints as platform verification, quality rankings or measured usage; keep the README/FAQ caveats and the UI tooltips accurate, and add tests when the vendor registry, size scope or estimate formula changes.
- The compaction bridge is best-effort and conditional: it may only edit a top-level, live `compaction-basic` row (a preset-embedded row has no live fiber and must be left alone). It must never throw into model operations. Keep the docs in sync if the formulas or eligibility rules change.
- Configuration fields belong in `ConfigSchema` (`src/host/config.ts`), the shipped defaults (`cordis.patch.yml`), and the READMEs' configuration table.

### Browser side

- The client is bundled by `tsdown` into DSH's module-loader format. React and `react/jsx-runtime` stay external; **do not import DSH client primitives** as modules (the release preflight rejects it).
- Use only the DSH theme tokens in `styles.ts` (`--dsw-alias-*`); keep the page usable in light and dark themes and at narrow widths. Do not write raw DOM or add global styles outside the `lm-` prefix.
- Every visible string goes through `src/client/locales.ts` — add keys to **both** `zh` and `en` (the client test enforces coverage). Components should degrade gracefully if a locale seat is missing.
- Keep the page's polling and requests cancellable; do not leak intervals/listeners across unmount.

### Tests and documentation

- Tests use `node:test` and must pass on Windows and POSIX (CI runs both). Prefer `mkdtemp` + `node:path` over hard-coded paths. Runtime/network-dependent tests must skip cleanly when their prerequisites are absent.
- Do not claim verification that did not happen. If a change was only tested on one OS or with mocks, say so in the PR and update the "verified scope"/"known limitations" sections of the READMEs if the facts changed. Never present a screenshot-less UI change as visually verified.
- When changing provenance rules, size scopes or the memory estimate, update the relevant tests (`tests/provenance.test.ts`, `tests/client.test.mjs`, catalog tests) and both READMEs; keep repository totals out of fit warnings, do not reintroduce the old chip wall or rename the legacy `vendor` wire field.
- When changing an attached bundle preset or the download lanes, update `tests/downloads.test.ts` (the adoption/resume/no-install test and the preset pin), both READMEs, `docs/ARCHITECTURE.md`, `docs/DEVELOPMENT.md`, `CHANGELOG.md` and `NOTICE`. Describe the kit as a download-only bundle, not a model runtime or Strata installer, and do not claim it runs on hardware that was not tested (the upstream benchmark is 8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74; this project makes no 15 GB-RAM claim).
- Keep `README.md` and `README.zh.md` in sync; they are both published.
- Do not hand-edit `src/host/curated-data.ts` — regenerate it (`npm run build:curated` or `node scripts/build-curated.mjs --only <repo>`), explain the seed change, and confirm both Hugging Face and ModelScope agree on the pinned files.
- Do not hand-edit runtime hashes. Follow [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#updating-the-pinned-llamacpp-runtime) and include the `--live` output in the PR.

## Model and catalog contributions

- Only propose models that are publicly downloadable and whose license permits redistribution/download. Link the upstream repository and license.
- The curated catalog requires **both** Hugging Face and ModelScope sources with a pinned commit and byte-identical file sets (sizes and SHA-256). If a model is only on one hub, use the live catalog instead; do not add a one-sided curated entry. A vision seed must pin its `mmproj` projector on both hubs too and include it in the variant size; the group logic auto-pairs one projector per variant.
- Do not upload weights, model files, `mmproj` projectors, screenshots of gated content, or access tokens. Never accept license terms on behalf of other users.
- Descriptions are summaries written for this plugin; do not copy upstream model cards.

## Reporting and conduct

- Keep issue reports reproducible: minimal steps, expected vs. actual, affected versions, relevant log lines with secrets/paths redacted.
- Never paste API keys, Hugging Face/ModelScope tokens, private prompts, session contents, or model files. Redact usernames and local paths from logs.
- Security issues follow [SECURITY.md](SECURITY.md) — private GitHub Security Advisories only.
- Harassment, discrimination, or deliberate disruption is not welcome. Maintainers may moderate issues and pull requests to keep the project useful and safe.

## License

By contributing, you agree that your contribution is licensed under the MIT License, the same license as this repository. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
