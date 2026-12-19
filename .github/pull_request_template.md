## Summary

<!-- What changed and why? Link the issue with "Fixes #123" or "Closes #123". -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Documentation
- [ ] Curated catalog or runtime pin update
- [ ] Tests / refactor / tooling
- [ ] Breaking change (describe the impact below)

## What changed

<!-- A short walkthrough of the diff, including any user-visible behaviour or configuration changes. -->

## How it was tested

<!-- Check what applies and add the real results. "Not tested" is an acceptable answer if explained. -->

- [ ] `npm run build`
- [ ] `npm test` — result: 
- [ ] `npm run verify`
- [ ] Manual test in DSH 0.3.0-rc.3 — OS / DSH / runtime build / model / steps:
- [ ] Not tested — why:

<!-- If a real-runtime check was run, say whether DSH_LOCAL_MODELS_TEST_GGUF was set. Do not claim a visual review that did not happen. -->
<!-- For an attached-bundle check, say what was exercised (adoption, resume, size/SHA-256) and do not imply the kit was installed, extracted or run. -->

## Screenshots / logs

<!-- Optional. Redact tokens, prompts and personal paths. For UI changes, say what was exercised and what was not. -->

## Checklist

- [ ] Tests added or updated for the changed behaviour (bug fixes include a regression test).
- [ ] `README.md` and `README.zh.md` updated for user-visible changes (install, config, limitations, verification scope).
- [ ] `docs/ARCHITECTURE.md` / `docs/DEVELOPMENT.md` updated if internals, data layout or the development process changed.
- [ ] `CHANGELOG.md` entry added under the next version / Unreleased.
- [ ] No secrets, tokens, private prompts, model weights, runtime binaries or personal/local paths in the diff.
- [ ] Path, checksum and redirect safety preserved for anything touching downloads, archives or the runtime installer.
- [ ] Attached-bundle changes stay download-only: pinned paths/sizes/SHA-256 and credential-free URLs, target confined under `dataDir` outside reserved directories, one-time adoption marker and cancel/dismiss semantics preserved, never registered in `ModelStore`/`models/`/the selector, and the engine archive/installer are never extracted, executed or installed. README/CHANGELOG caveats (8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74 upstream benchmark; no 15 GB-RAM claim) remain accurate.
- [ ] Vision/image changes keep image data local (DSH attachment service → loopback llama-server only), respect the request limits, and keep text-only placeholder degradation working; `mmproj` files are validated/verified like model weights.
- [ ] Docs and CHANGELOG state what was tested for vision (e.g. SmolVLM vs. metadata-only Qwen2.5-VL); no unverified vision claim is added.
- [ ] Source-provenance rules/badges and the memory/size hints (if touched) are described as rule-based/advisory hints — never as platform certification, a quality ranking, measured VRAM or a minimum for a repository total — with tests and README wording updated; online `sizeScope: 'repo'` totals never feed fit warnings, Qwen4 Engram rows keep full-load wording, and the legacy `vendor` wire field and compact Publisher select are preserved.
- [ ] `git diff --check` is clean.
