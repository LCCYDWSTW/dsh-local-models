/**
 * CatalogService tests against a local mock HTTP server (no external network).
 * Covers HF search/detail/tree pagination/gated errors, ModelScope search/
 * detail/files/guard rails, retries/caching, and the offline curated catalog.
 */
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import assert from 'node:assert/strict'

import { CatalogService, CatalogError } from '../src/host/catalog.js'
import type { CatalogModel } from '../src/shared/contracts.js'

interface MockRequest {
  method: string
  path: string
  url: URL
  headers: http.IncomingHttpHeaders
}

type Handler = (req: MockRequest, res: http.ServerResponse) => void | Promise<void>

async function startMock(handler: Handler) {
  const requests: MockRequest[] = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://mock.local')
    const record: MockRequest = { method: req.method ?? 'GET', path: url.pathname, url, headers: req.headers }
    requests.push(record)
    Promise.resolve(handler(record, res)).catch(error => {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: String(error) }))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  return {
    base: `http://127.0.0.1:${port}`,
    requests,
    async close() {
      server.closeAllConnections?.()
      await new Promise<void>(resolve => server.close(() => resolve()))
    },
  }
}

function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers })
  res.end(typeof body === 'string' ? body : JSON.stringify(body))
}

function hasCatalogError(code: string, fragment?: string) {
  return (error: unknown): boolean => {
    assert.ok(error instanceof CatalogError, `expected CatalogError, got ${String(error)}`)
    assert.equal(error.code, code)
    if (fragment !== undefined) assert.ok(error.message.includes(fragment), `message "${error.message}" should include "${fragment}"`)
    return true
  }
}

function ids(items: CatalogModel[]): string[] {
  return items.map(item => item.repoId)
}

// ------------------------------------------------------------------ HF search

test('HF search: params, gated/audio filtering, buffered pages, caching and tokens', async () => {
  const SHA = 'a'.repeat(40)
  const good = (id: string, vendor: string, downloads: number) => ({
    id,
    author: vendor,
    likes: 120,
    downloads,
    pipeline_tag: 'text-generation',
    gated: false,
    sha: SHA,
    lastModified: '2026-01-01T00:00:00Z',
    tags: ['gguf', 'text-generation', 'license:apache-2.0'],
    gguf: { total: 1000, totalFileSize: 2000, architecture: 'qwen3' },
    cardData: { license: 'apache-2.0', short_description: 'Qwen3 8B', base_model: ['Qwen/Qwen3-8B'] },
  })
  const fixture = [
    good('Qwen/Qwen3-8B-GGUF', 'Qwen', 5000),
    { id: 'org/gated-GGUF', author: 'org', gated: 'manual', pipeline_tag: 'text-generation', tags: ['gguf', 'text-generation'], downloads: 4999 },
    { id: 'audio/audio.cpp-gguf', author: 'audio', gated: false, pipeline_tag: 'automatic-speech-recognition', tags: ['gguf'], downloads: 4998 },
    { id: 'org/private-GGUF', private: true, author: 'org', pipeline_tag: 'text-generation', tags: ['gguf'], downloads: 4997 },
    { id: 'org/pure-image-GGUF', author: 'org', gated: false, pipeline_tag: 'text-to-image', tags: ['gguf', 'text-to-image'], downloads: 4996 },
    {
      id: 'unsloth/Qwen3.8-27B-GGUF',
      author: 'unsloth',
      gated: false,
      pipeline_tag: 'image-text-to-text',
      tags: ['gguf', 'image-text-to-text', 'license:apache-2.0'],
      sha: SHA,
      likes: 50,
      downloads: 4900,
      lastModified: '2026-01-01T00:00:00Z',
      cardData: { license: 'apache-2.0' },
    },
    good('unsloth/Qwen3-4B-GGUF', 'unsloth', 400),
    ...Array.from({ length: 30 }, (_, i) => good(`Filler${i}/Qwen3-Tiny-${i}-GGUF`, 'Filler', 300 - i)),
  ]
  const mock = await startMock((req, res) => {
    if (req.path === '/api/models') {
      const limit = Number(req.url.searchParams.get('limit') ?? '20')
      json(res, 200, fixture.slice(0, limit))
      return
    }
    json(res, 404, { error: 'not found' })
  })
  try {
    const catalog = new CatalogService({ hfEndpoint: mock.base, tokens: { huggingface: 'hf_secret' }, retries: 0, cacheTtlMs: 60_000 })
    const page1 = await catalog.search({ source: 'huggingface', query: 'qwen', vendor: 'Qwen', limit: 2 })
    assert.equal(page1.source, 'huggingface')
    assert.equal(page1.page, 1)
    assert.deepEqual(ids(page1.items), ['Qwen/Qwen3-8B-GGUF', 'unsloth/Qwen3.8-27B-GGUF'])
    assert.equal(page1.hasMore, true)
    assert.match(page1.note ?? '', /Hugging Face/)
    assert.match(page1.note ?? '', /过滤/)
    const item = page1.items[0]!
    assert.equal(item.name, 'Qwen3-8B')
    assert.equal(item.vendor, 'Qwen')
    assert.equal(item.family, 'Qwen3-8B')
    assert.equal(item.license, 'apache-2.0')
    assert.equal(item.licenseUrl, `${mock.base}/Qwen/Qwen3-8B-GGUF`)
    assert.equal(item.params, '8B')
    assert.equal(item.sizeBytes, 2000)
    assert.equal(item.downloads, 5000)
    assert.equal(item.likes, 120)
    assert.equal(item.revision, SHA)
    assert.equal(item.gated, false)
    assert.equal(item.curated, false)
    assert.deepEqual(item.inputModalities, ['text'])
    assert.equal(item.publisher, 'Qwen')
    assert.equal(item.modelVendor, 'Qwen')
    assert.equal(item.publisherKind, 'official')
    assert.equal(item.vendor, 'Qwen', 'legacy vendor stays the uploader')
    // Vision GGUF repo accepted with image capability; audio, gated, private
    // and pure image generation were filtered out.
    const visual = page1.items[1]!
    assert.equal(visual.vendor, 'unsloth')
    assert.equal(visual.name, 'Qwen3.8-27B')
    assert.equal(visual.params, '27B')
    assert.deepEqual(visual.inputModalities, ['text', 'image'])
    assert.equal(visual.vendor, 'unsloth', 'legacy vendor stays the uploader')
    assert.equal(visual.publisher, 'unsloth')
    assert.equal(visual.modelVendor, 'Qwen', 'third-party Qwen upload is still a Qwen model')
    assert.equal(visual.publisherKind, 'community', 'unsloth is not the Qwen official account')
    assert.ok(page1.items.every(entry => entry.gated === false))
    assert.ok(!ids(page1.items).includes('audio/audio.cpp-gguf'))
    assert.ok(!ids(page1.items).includes('org/pure-image-GGUF'))

    assert.equal(mock.requests.length, 1)
    const first = mock.requests[0]!
    assert.equal(first.path, '/api/models')
    assert.equal(first.headers.authorization, 'Bearer hf_secret')
    assert.equal(first.url.searchParams.get('search'), 'qwen')
    assert.equal(first.url.searchParams.get('author'), 'Qwen')
    // Only gguf is filtered upstream (HF ANDs filter values); task filtering is client-side.
    assert.deepEqual(first.url.searchParams.getAll('filter'), ['gguf'])
    assert.equal(first.url.searchParams.get('sort'), 'downloads')
    assert.equal(first.url.searchParams.get('direction'), '-1')
    assert.ok(Number(first.url.searchParams.get('limit')) >= 4)
    for (const key of ['cardData', 'gguf', 'downloadsAllTime', 'pipeline_tag', 'sha']) {
      assert.ok(first.url.searchParams.getAll('expand').includes(key), `expand=${key}`)
    }

    // Cached page 1: no new upstream request.
    const again = await catalog.search({ source: 'huggingface', query: 'qwen', vendor: 'Qwen', limit: 2 })
    assert.deepEqual(ids(again.items), ids(page1.items))
    assert.equal(mock.requests.length, 1)

    // Page 2 slices the filtered list, not the raw list.
    const page2 = await catalog.search({ source: 'huggingface', query: 'qwen', vendor: 'Qwen', page: 2, limit: 2 })
    assert.deepEqual(ids(page2.items), ['unsloth/Qwen3-4B-GGUF', 'Filler0/Qwen3-Tiny-0-GGUF'])
    assert.equal(page2.hasMore, true)
    assert.equal(mock.requests.length, 2)
    assert.ok(Number(mock.requests[1]!.url.searchParams.get('limit')) >= 6)

    catalog.clearCache()
    await catalog.search({ source: 'huggingface', query: 'qwen', vendor: 'Qwen', limit: 2 })
    assert.equal(mock.requests.length, 3)

    // Vendor filter maps to author; page hasMore becomes false near the end.
    const vendorPage = await catalog.search({ source: 'huggingface', vendor: 'unsloth', limit: 2 })
    assert.equal(mock.requests[3]!.url.searchParams.get('author'), 'unsloth')
    assert.equal(mock.requests[3]!.url.searchParams.get('search'), null)
    assert.ok(vendorPage.items.length >= 1)

    await assert.rejects(catalog.search({ source: 'huggingface', limit: 51 }), hasCatalogError('invalid_request'))
    await assert.rejects(catalog.search({ source: 'huggingface', page: 0 }), hasCatalogError('invalid_request'))
    await assert.rejects(catalog.search({ source: 'bogus' as never }), hasCatalogError('invalid_request'))
    await assert.rejects(catalog.search({ source: 'huggingface', query: 'x'.repeat(121) }), hasCatalogError('invalid_request'))
  } finally {
    await mock.close()
  }
})

// ------------------------------------------------------------------ HF detail

test('HF detail: paginated tree, quant grouping, plan, auth headers and gated/error handling', async () => {
  const COMMIT = 'c'.repeat(40)
  const OTHER = 'd'.repeat(40)
  let base = ''
  const mock = await startMock((req, res) => {
    if (req.path === '/api/models/Test/Demo-7B-GGUF') {
      json(res, 200, {
        id: 'Test/Demo-7B-GGUF',
        author: 'Test',
        gated: false,
        private: false,
        disabled: false,
        sha: COMMIT,
        pipeline_tag: 'image-text-to-text',
        tags: ['gguf', 'image-text-to-text', 'license:mit'],
        cardData: { license: 'mit', base_model: ['Test/Demo-7B'] },
        likes: 7,
        downloads: 70,
        lastModified: '2026-05-01T00:00:00Z',
        gguf: { total: 1200, totalFileSize: 5000 },
      })
      return
    }
    if (req.path.startsWith('/api/models/Test/Demo-7B-GGUF/tree/')) {
      const cursor = req.url.searchParams.get('cursor')
      if (cursor === 'p2') {
        json(res, 200, [
          { type: 'file', path: 'Q8_0/Demo-7B-Q8_0.gguf', size: 3000, lfs: { oid: '4'.repeat(64) } },
          { type: 'file', path: 'MTP/mtp-Demo-7B-Q4_K_M.gguf', size: 400, lfs: { oid: '5'.repeat(64) } },
        ])
      } else {
        json(
          res,
          200,
          [
            { type: 'file', path: 'Q4_K_M/Demo-7B-Q4_K_M-00001-of-00002.gguf', size: 1000, lfs: { oid: '1'.repeat(64) } },
            { type: 'file', path: 'Q4_K_M/Demo-7B-Q4_K_M-00002-of-00002.gguf', size: 2000, lfs: { oid: '2'.repeat(64) } },
            { type: 'file', path: 'mmproj-F16.gguf', size: 500, lfs: { oid: '3'.repeat(64) } },
            { type: 'file', path: 'README.md', size: 10 },
            { type: 'directory', path: 'Q8_0', size: 0 },
          ],
          { Link: `<${base}${req.path}?recursive=true&expand=true&limit=100&cursor=p2>; rel="next"` },
        )
      }
      return
    }
    if (req.path.startsWith('/api/models/') && req.path.endsWith('/tree/'.concat(OTHER))) {
      json(res, 200, [])
      return
    }
    if (req.path === '/api/models/meta-llama/Llama-3.1-8B-Instruct') {
      json(res, 200, {
        id: 'meta-llama/Llama-3.1-8B-Instruct',
        gated: 'manual',
        private: false,
        sha: COMMIT,
        pipeline_tag: 'text-generation',
        tags: ['gguf', 'text-generation', 'license:llama3.1'],
        cardData: { license: 'llama3.1' },
      })
      return
    }
    if (req.path === '/api/models/org/hidden-GGUF') {
      json(res, 401, { error: 'Access to model org/hidden-GGUF is restricted.' }, { 'x-error-code': 'GatedRepo' })
      return
    }
    if (req.path === '/api/models/org/missing-GGUF') {
      json(res, 404, { error: 'not found' })
      return
    }
    if (req.path === '/api/models/audio/audio.cpp-gguf') {
      json(res, 200, {
        id: 'audio/audio.cpp-gguf',
        gated: false,
        sha: COMMIT,
        pipeline_tag: 'automatic-speech-recognition',
        tags: ['gguf'],
        cardData: { license: 'mit' },
      })
      return
    }
    if (req.path.startsWith('/api/models/audio/audio.cpp-gguf/tree/')) {
      json(res, 200, [])
      return
    }
    json(res, 404, { error: 'not found' })
  })
  base = mock.base
  try {
    const catalog = new CatalogService({ hfEndpoint: base, tokens: { huggingface: 'hf_secret' }, retries: 0 })
    const treeRequests = () => mock.requests.filter(r => r.path.includes('/tree/')).length

    const detail = await catalog.detail({ source: 'huggingface', repoId: 'Test/Demo-7B-GGUF' })
    assert.equal(detail.model.source, 'huggingface')
    assert.equal(detail.model.repoId, 'Test/Demo-7B-GGUF')
    assert.equal(detail.model.name, 'Demo-7B')
    assert.equal(detail.model.publisher, 'Test')
    assert.equal(detail.model.vendor, 'Test', 'legacy uploader vendor preserved')
    assert.equal(detail.model.modelVendor, undefined, 'unknown brand must not be invented')
    assert.equal(detail.model.publisherKind, 'community')
    assert.equal(detail.model.license, 'mit')
    assert.equal(detail.model.params, '7B')
    assert.deepEqual(detail.model.inputModalities, ['text', 'image'])
    assert.equal(detail.revision, COMMIT)
    assert.equal(detail.pageUrl, `${base}/Test/Demo-7B-GGUF`)
    assert.match(detail.note ?? '', /mmproj 视觉投影/)
    assert.ok(!(detail.note ?? '').includes('mmproj/MTP 等辅助文件不在此列出'))
    assert.deepEqual(detail.variants.map(v => v.id), ['Q4_K_M', 'Q8_0'])
    const q4 = detail.variants[0]!
    assert.equal(q4.recommended, true)
    assert.equal(q4.sizeBytes, 3500, 'shards (3000) + projector (500)')
    assert.deepEqual(q4.files.map(f => [f.path, f.role ?? 'model']), [
      ['Q4_K_M/Demo-7B-Q4_K_M-00001-of-00002.gguf', 'model'],
      ['Q4_K_M/Demo-7B-Q4_K_M-00002-of-00002.gguf', 'model'],
      ['mmproj-F16.gguf', 'mmproj'],
    ])
    assert.deepEqual(q4.files.map(f => f.sha256), ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64)])
    assert.match(q4.note ?? '', /2 个分片/)
    assert.match(q4.note ?? '', /含视觉投影文件 mmproj-F16\.gguf/)
    const q8Detail = detail.variants[1]!
    assert.equal(q8Detail.sizeBytes, 3500, 'Q8_0 model (3000) + projector (500)')
    assert.deepEqual(q8Detail.files.map(f => [f.path, f.role ?? 'model']), [
      ['Q8_0/Demo-7B-Q8_0.gguf', 'model'],
      ['mmproj-F16.gguf', 'mmproj'],
    ])
    // MTP/dflash stay excluded even in vision repos.
    for (const variant of detail.variants) {
      assert.equal(variant.files.filter(f => f.role === 'mmproj').length, 1)
      assert.ok(!variant.files.some(f => f.path.includes('MTP') || f.path.includes('dflash')))
      assert.equal(variant.files[variant.files.length - 1]!.role, 'mmproj')
    }
    assert.equal(treeRequests(), 2, 'should follow Link cursor to page 2')
    // Second detail is cached.
    const cached = await catalog.detail({ source: 'huggingface', repoId: 'Test/Demo-7B-GGUF' })
    assert.equal(cached.model.publisher, 'Test')
    assert.equal(cached.model.publisherKind, 'community')
    assert.equal(cached.model.modelVendor, undefined, 'clone/detail cache must preserve provenance fields')
    assert.equal(treeRequests(), 2)
    // Explicit commit revision is honored.
    const other = await catalog.detail({ source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', revision: OTHER })
    assert.equal(other.revision, OTHER)
    assert.ok(mock.requests.some(r => r.path.includes(`/tree/${OTHER}`)))

    // downloadPlan pins the commit and exposes the raw resolve URL + auth.
    const plan = await catalog.downloadPlan({ source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', quant: 'q4_k_m' })
    assert.equal(plan.kind, 'repo')
    assert.equal(plan.source, 'huggingface')
    assert.equal(plan.repoId, 'Test/Demo-7B-GGUF')
    assert.equal(plan.name, 'Demo-7B')
    assert.equal(plan.quant, 'Q4_K_M')
    assert.equal(plan.quantLabel, 'Q4_K_M')
    assert.equal(plan.sizeBytes, 3500)
    assert.equal(plan.files.length, 3)
    assert.deepEqual(plan.files.map(f => f.role ?? 'model'), ['model', 'model', 'mmproj'])
    assert.equal(plan.files[2]!.path, 'mmproj-F16.gguf')
    assert.equal(plan.revision, COMMIT)
    assert.deepEqual(plan.sources, [{ source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', revision: COMMIT }])
    assert.equal(plan.pageUrl, `${base}/Test/Demo-7B-GGUF`)
    const resolved = catalog.resolveFileRequest(plan, plan.files[0]!)
    assert.equal(
      resolved.url,
      `${base}/Test/Demo-7B-GGUF/resolve/${COMMIT}/Q4_K_M/Demo-7B-Q4_K_M-00001-of-00002.gguf`,
    )
    assert.deepEqual(resolved.headers, { Authorization: 'Bearer hf_secret' })
    assert.equal(resolved.source, 'huggingface')
    assert.equal(resolved.revision, COMMIT)
    const resolvedProjector = catalog.resolveFileRequest(plan, plan.files[2]!)
    assert.equal(resolvedProjector.url, `${base}/Test/Demo-7B-GGUF/resolve/${COMMIT}/mmproj-F16.gguf`)
    assert.equal(resolvedProjector.source, 'huggingface')
    assert.throws(() => catalog.resolveFileRequest(plan, { path: '../evil.gguf', sizeBytes: 1 }), hasCatalogError('invalid_request'))
    await assert.rejects(
      catalog.downloadPlan({ source: 'huggingface', repoId: 'Test/Demo-7B-GGUF', quant: 'NOPE' }),
      hasCatalogError('not_found', 'Q4_K_M'),
    )

    await assert.rejects(
      catalog.detail({ source: 'huggingface', repoId: 'meta-llama/Llama-3.1-8B-Instruct' }),
      hasCatalogError('gated', '受限'),
    )
    await assert.rejects(catalog.detail({ source: 'huggingface', repoId: 'org/hidden-GGUF' }), hasCatalogError('gated'))
    await assert.rejects(catalog.detail({ source: 'huggingface', repoId: 'org/missing-GGUF' }), hasCatalogError('not_found'))
    await assert.rejects(
      catalog.detail({ source: 'huggingface', repoId: 'audio/audio.cpp-gguf' }),
      hasCatalogError('invalid_request', '文本或视觉对话模型'),
    )
    await assert.rejects(catalog.detail({ source: 'huggingface', repoId: 'not-a-repo' }), hasCatalogError('invalid_request'))
  } finally {
    await mock.close()
  }
})

// ------------------------------------------------------------- ModelScope

test('ModelScope search/detail/plan: page guards, commit pinning, files and error envelopes', async () => {
  const MS_COMMIT = 'e'.repeat(40)
  const MS_COMMIT2 = 'f'.repeat(40)
  const searchFixture = [
    {
      id: 'Qwen/Qwen3-8B-GGUF',
      display_name: 'Qwen3-8B-GGUF',
      downloads: 900,
      likes: 9,
      license: 'apache-2.0',
      tasks: ['text-generation'],
      file_size: 4096,
      params: 8_190_000_000,
      tags: ['gguf', 'license:apache-2.0'],
      gated: false,
      private: false,
    },
    {
      id: 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF',
      display_name: 'Qwen2.5-VL-3B-Instruct-GGUF',
      downloads: 800,
      likes: 8,
      license: 'apache-2.0',
      tasks: ['image-text-to-text'],
      file_size: 8192,
      params: 3_000_000_000,
      tags: ['library:gguf', 'library:pytorch', 'custom_tag:vision'],
      gated: false,
      private: false,
    },
    {
      id: 'org/image-gen-GGUF',
      display_name: 'ImageGen',
      downloads: 790,
      license: 'mit',
      tasks: ['text-to-image'],
      tags: ['library:gguf'],
      gated: false,
      private: false,
    },
    {
      id: 'unsloth/Qwen3-4B-GGUF',
      display_name: 'Qwen3-4B-GGUF',
      downloads: 600,
      likes: 6,
      license: 'apache-2.0',
      tasks: ['text-generation'],
      file_size: 2048,
      params: 4_000_000_000,
      tags: ['gguf'],
      gated: false,
      private: false,
    },
    { id: 'org/gated-GGUF', display_name: 'gated', tasks: ['text-generation'], gated: true, downloads: 5 },
    { id: 'org/audio-GGUF', tasks: ['automatic-speech-recognition'], downloads: 4 },
  ]
  const mock = await startMock((req, res) => {
    if (req.path === '/openapi/v1/models') {
      const pageSize = Number(req.url.searchParams.get('page_size') ?? '20')
      const page = Number(req.url.searchParams.get('page_number') ?? '1')
      json(res, 200, {
        success: true,
        data: {
          models: searchFixture.slice((page - 1) * pageSize, page * pageSize),
          total_count: 5000,
          page_number: page,
          page_size: pageSize,
        },
      })
      return
    }
    if (req.path === '/openapi/v1/models/Qwen/Qwen3-8B-GGUF') {
      json(res, 200, {
        success: true,
        data: {
          id: 'Qwen/Qwen3-8B-GGUF',
          display_name: 'Qwen3-8B-GGUF',
          downloads: 900,
          likes: 9,
          license: 'apache-2.0',
          tasks: ['text-generation'],
          file_size: 4096,
          params: 8_190_000_000,
          tags: ['gguf'],
          gated: false,
          private: false,
          last_modified: '2026-03-01T00:00:00Z',
        },
      })
      return
    }
    if (req.path === '/api/v1/models/Qwen/Qwen3-8B-GGUF/commits') {
      json(res, 200, { Code: 200, Data: { Commit: [{ Id: MS_COMMIT, Message: 'init' }] }, Success: true })
      return
    }
    if (req.path === '/api/v1/models/Qwen/Qwen3-8B-GGUF/repo/files') {
      json(res, 200, {
        Code: 200,
        Data: {
          Files: [
            { Path: 'Q4_K_M', Type: 'tree', Size: 0 },
            { Path: 'Q4_K_M/Qwen3-8B-Q4_K_M-00001-of-00002.gguf', Type: 'blob', Size: 500, Sha256: '5'.repeat(64), IsLFS: true },
            { Path: 'Q4_K_M/Qwen3-8B-Q4_K_M-00002-of-00002.gguf', Type: 'blob', Size: 700, Sha256: '6'.repeat(64), IsLFS: true },
            { Path: 'README.md', Type: 'blob', Size: 10 },
          ],
        },
        Success: true,
      })
      return
    }
    if (req.path === '/openapi/v1/models/org/huge-GGUF') {
      json(res, 200, { success: true, data: { id: 'org/huge-GGUF', license: 'mit', tasks: ['text-generation'], gated: false, private: false } })
      return
    }
    if (req.path === '/api/v1/models/org/huge-GGUF/commits') {
      json(res, 200, { Code: 200, Data: { Commit: [{ Id: MS_COMMIT2 }] } })
      return
    }
    if (req.path === '/api/v1/models/org/huge-GGUF/repo/files') {
      json(res, 200, { Code: 200, Data: { Files: Array.from({ length: 3000 }, (_, i) => ({ Path: `d${i}`, Type: 'tree', Size: 0 })) } })
      return
    }
    if (req.path === '/openapi/v1/models/org/gated-GGUF') {
      json(res, 200, { success: true, data: { id: 'org/gated-GGUF', license: 'mit', tasks: ['text-generation'], gated: true, private: false } })
      return
    }
    if (req.path === '/openapi/v1/models/org/noaccess-GGUF') {
      json(res, 200, { success: false, code: '10010200001', message: 'no access' })
      return
    }
    if (req.path === '/openapi/v1/models/org/missing-GGUF') {
      json(res, 404, { success: false, code: '10010205001', message: 'not found' })
      return
    }
    json(res, 404, { error: 'not found' })
  })
  try {
    const catalog = new CatalogService({ msEndpoint: mock.base, tokens: { modelscope: 'ms_secret' }, retries: 0 })
    const found = await catalog.search({ source: 'modelscope', query: 'qwen', vendor: 'Qwen', limit: 2 })
    assert.equal(found.source, 'modelscope')
    assert.deepEqual(ids(found.items), ['Qwen/Qwen3-8B-GGUF', 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF'])
    assert.equal(found.hasMore, true)
    assert.match(found.note ?? '', /3000/)
    assert.match(found.note ?? '', /视觉/)
    const mapped = found.items[0]!
    assert.equal(mapped.name, 'Qwen3-8B')
    assert.equal(mapped.vendor, 'Qwen')
    assert.equal(mapped.license, 'apache-2.0')
    assert.equal(mapped.params, '8.2B')
    assert.equal(mapped.sizeBytes, 4096)
    assert.equal(mapped.licenseUrl, `${mock.base}/models/Qwen/Qwen3-8B-GGUF`)
    assert.equal(mapped.source, 'modelscope')
    assert.deepEqual(mapped.inputModalities, ['text'])
    assert.equal(mapped.publisher, 'Qwen')
    assert.equal(mapped.modelVendor, 'Qwen')
    assert.equal(mapped.publisherKind, 'official')
    assert.equal(mapped.vendor, 'Qwen', 'legacy vendor preserved')
    // Vision GGUF result comes from the same downloads-sorted stream.
    const mappedVisual = found.items[1]!
    assert.equal(mappedVisual.vendor, 'ggml-org')
    assert.equal(mappedVisual.name, 'Qwen2.5-VL-3B-Instruct')
    assert.deepEqual(mappedVisual.inputModalities, ['text', 'image'])
    assert.equal(mappedVisual.publisher, 'ggml-org')
    assert.equal(mappedVisual.modelVendor, 'Qwen')
    assert.equal(mappedVisual.publisherKind, 'community', 'ggml-org upload of Qwen is community, not official')
    assert.ok(found.items.every(item => item.gated === false && item.private !== true))
    assert.ok(!ids(found.items).includes('org/image-gen-GGUF'))
    assert.ok(!ids(found.items).includes('org/audio-GGUF'))
    const searchReq = mock.requests[0]!
    assert.deepEqual(searchReq.url.searchParams.getAll('filter.library'), ['gguf'])
    // ModelScope ignores additional filter.task values, so task filtering is client-side.
    assert.deepEqual(searchReq.url.searchParams.getAll('filter.task'), [])
    assert.equal(searchReq.url.searchParams.get('search'), 'qwen')
    assert.equal(searchReq.url.searchParams.get('owner'), 'Qwen')
    assert.equal(searchReq.url.searchParams.get('sort'), 'downloads')
    assert.equal(searchReq.url.searchParams.get('page_size'), '2')
    assert.equal(searchReq.url.searchParams.get('page_number'), '1')
    assert.equal(searchReq.headers.authorization, 'Bearer ms_secret')
    // 3000 result cap guard (before any network call).
    await assert.rejects(catalog.search({ source: 'modelscope', page: 1000, limit: 4 }), hasCatalogError('invalid_request', '3000'))
    await assert.rejects(catalog.search({ source: 'modelscope', page: 3001, limit: 1 }), hasCatalogError('invalid_request'))
    await assert.rejects(catalog.search({ source: 'modelscope', limit: 51 }), hasCatalogError('invalid_request'))

    const detail = await catalog.detail({ source: 'modelscope', repoId: 'Qwen/Qwen3-8B-GGUF' })
    assert.equal(detail.revision, MS_COMMIT)
    assert.equal(detail.pageUrl, `${mock.base}/models/Qwen/Qwen3-8B-GGUF`)
    assert.equal(detail.model.source, 'modelscope')
    assert.equal(detail.model.name, 'Qwen3-8B')
    assert.equal(detail.model.vendor, 'Qwen')
    assert.equal(detail.model.publisher, 'Qwen')
    assert.equal(detail.model.modelVendor, 'Qwen')
    assert.equal(detail.model.publisherKind, 'official')
    assert.equal(detail.model.params, '8.2B')
    assert.deepEqual(detail.model.inputModalities, ['text'], 'text repo stays text-only')
    assert.deepEqual(detail.variants.map(v => v.id), ['Q4_K_M'])
    const q4 = detail.variants[0]!
    assert.equal(q4.recommended, true)
    assert.equal(q4.sizeBytes, 1200)
    assert.deepEqual(q4.files.map(f => f.sha256), ['5'.repeat(64), '6'.repeat(64)])
    assert.equal(q4.files.length, 2)
    assert.ok(q4.files.every(f => f.role === undefined), 'no projector role in a text-only repo')
    assert.ok(!(q4.note ?? '').includes('视觉投影'))
    assert.match(detail.note ?? '', /mmproj 视觉投影会配对到对应量化变体/)
    const commitsReq = mock.requests.find(r => r.path.endsWith('/commits'))!
    assert.equal(commitsReq.url.searchParams.get('Ref'), 'master')
    assert.equal(commitsReq.url.searchParams.get('PageSize'), '1')
    const filesReq = mock.requests.find(r => r.path.endsWith('/repo/files'))!
    assert.equal(filesReq.url.searchParams.get('Revision'), MS_COMMIT)
    assert.equal(filesReq.url.searchParams.get('Recursive'), 'true')
    const countBefore = mock.requests.length
    await catalog.detail({ source: 'modelscope', repoId: 'Qwen/Qwen3-8B-GGUF' })
    assert.equal(mock.requests.length, countBefore, 'detail should be cached')

    const plan = await catalog.downloadPlan({ source: 'modelscope', repoId: 'Qwen/Qwen3-8B-GGUF', quant: 'Q4_K_M' })
    assert.equal(plan.source, 'modelscope')
    assert.deepEqual(plan.sources, [{ source: 'modelscope', repoId: 'Qwen/Qwen3-8B-GGUF', revision: MS_COMMIT }])
    assert.equal(plan.sizeBytes, 1200)
    assert.equal(plan.files.length, 2)
    assert.ok(plan.files.every(f => f.role === undefined))
    const resolved = catalog.resolveFileRequest(plan, plan.files[0]!)
    assert.equal(
      resolved.url,
      `${mock.base}/api/v1/models/Qwen/Qwen3-8B-GGUF/repo?Revision=${MS_COMMIT}&FilePath=Q4_K_M%2FQwen3-8B-Q4_K_M-00001-of-00002.gguf`,
    )
    assert.deepEqual(resolved.headers, { Authorization: 'Bearer ms_secret' })
    assert.equal(resolved.source, 'modelscope')

    await assert.rejects(
      catalog.detail({ source: 'modelscope', repoId: 'org/huge-GGUF' }),
      hasCatalogError('too_large', '3000'),
    )
    await assert.rejects(catalog.detail({ source: 'modelscope', repoId: 'org/gated-GGUF' }), hasCatalogError('gated'))
    await assert.rejects(catalog.detail({ source: 'modelscope', repoId: 'org/noaccess-GGUF' }), hasCatalogError('access_denied'))
    await assert.rejects(catalog.detail({ source: 'modelscope', repoId: 'org/missing-GGUF' }), hasCatalogError('not_found'))
    await assert.rejects(
      catalog.detail({ source: 'modelscope', repoId: 'Qwen/Qwen3-8B-GGUF', revision: 'dev' }),
      hasCatalogError('invalid_request', 'master'),
    )
  } finally {
    await mock.close()
  }
})

// ------------------------------------------------- retries, errors, curated

test('transient retries and readable network/upstream errors', async () => {
  const hits = new Map<string, number>()
  const mock = await startMock((req, res) => {
    const count = (hits.get(req.path) ?? 0) + 1
    hits.set(req.path, count)
    if (req.path === '/api/models') {
      if (count === 1) {
        json(res, 500, { error: 'temporary' })
        return
      }
      json(res, 200, [])
      return
    }
    if (req.path === '/api/models/Org/Err-GGUF') {
      json(res, 500, { error: 'temporary' })
      return
    }
    json(res, 404, { error: 'not found' })
  })
  try {
    const catalog = new CatalogService({ hfEndpoint: mock.base, tokens: {}, retries: 1, timeoutMs: 2000 })
    const result = await catalog.search({ source: 'huggingface', query: 'x', limit: 2 })
    assert.deepEqual(result.items, [])
    assert.equal(hits.get('/api/models'), 2)
    await assert.rejects(catalog.detail({ source: 'huggingface', repoId: 'Org/Err-GGUF' }), hasCatalogError('upstream_error', 'Hugging Face'))
    assert.equal(hits.get('/api/models/Org/Err-GGUF'), 2)
    await assert.rejects(catalog.detail({ source: 'huggingface', repoId: 'Org/Missing-GGUF' }), hasCatalogError('not_found', 'Hugging Face'))

    const offline = new CatalogService({ hfEndpoint: 'http://127.0.0.1:1', tokens: {}, retries: 0, timeoutMs: 1500 })
    await assert.rejects(offline.search({ source: 'huggingface', query: 'x' }), hasCatalogError('upstream_unavailable', 'Hugging Face'))
  } finally {
    await mock.close()
  }
})

test('curated catalog: offline search, filters, pagination, detail and dual-source plans', async () => {
  let fetchCalls = 0
  const disabledFetch = (async () => {
    fetchCalls += 1
    throw new Error('network disabled in test')
  }) as typeof fetch
  const catalog = new CatalogService({ fetch: disabledFetch, tokens: {}, preferSource: 'huggingface' })
  const tokenCatalog = new CatalogService({
    fetch: disabledFetch,
    tokens: { huggingface: 'hf_x', modelscope: 'ms_y' },
    preferSource: 'huggingface',
  })
  const msFirstCatalog = new CatalogService({ fetch: disabledFetch, tokens: {}, preferSource: 'modelscope' })

  // Search + vendor + query + size hint from the recommended variant.
  const qwen = await catalog.search({ source: 'curated', query: 'qwen' })
  assert.ok(qwen.items.length >= 3, `qwen matches=${qwen.items.length}`)
  assert.ok(qwen.items.every(item => item.source === 'curated' && item.curated === true && item.gated === false))
  assert.ok(qwen.items.every(item => /qwen/i.test(item.repoId)))
  assert.equal(qwen.items[0]!.repoId, 'Qwen/Qwen3-8B-GGUF')

  const tiny = await catalog.search({ source: 'curated', query: 'tiny' })
  assert.deepEqual(ids(tiny.items).sort(), [
    'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    'ggml-org/SmolVLM-256M-Instruct-GGUF',
    'unsloth/gemma-3-1b-it-GGUF',
  ])
  for (const item of tiny.items) {
    assert.ok((item.sizeBytes ?? Number.MAX_SAFE_INTEGER) <= 1024 * 1024 * 1024, `${item.repoId} recommended size should be <= 1GB`)
  }
  assert.deepEqual(tiny.items.find(item => item.repoId === 'ggml-org/SmolVLM-256M-Instruct-GGUF')?.inputModalities, ['text', 'image'])
  assert.deepEqual(tiny.items.find(item => item.repoId === 'Qwen/Qwen2.5-0.5B-Instruct-GGUF')?.inputModalities, ['text'])
  const tinySmol = tiny.items.find(item => item.repoId === 'ggml-org/SmolVLM-256M-Instruct-GGUF')!
  assert.equal(tinySmol.publisher, 'ggml-org')
  assert.equal(tinySmol.modelVendor, 'Hugging Face')
  assert.equal(tinySmol.publisherKind, 'community')
  assert.equal(tinySmol.vendor, 'Hugging Face', 'legacy curated vendor is still the brand')
  const tinyQwen = tiny.items.find(item => item.repoId === 'Qwen/Qwen2.5-0.5B-Instruct-GGUF')!
  assert.equal(tinyQwen.publisher, 'Qwen')
  assert.equal(tinyQwen.publisherKind, 'official')
  const tinyGemma = tiny.items.find(item => item.repoId === 'unsloth/gemma-3-1b-it-GGUF')!
  assert.equal(tinyGemma.publisher, 'unsloth')
  assert.equal(tinyGemma.modelVendor, 'Google')
  assert.equal(tinyGemma.publisherKind, 'community')

  // `vendor` is the legacy wire name for the publisher (repo owner) filter.
  const qwenOfficial = await catalog.search({ source: 'curated', vendor: 'Qwen' })
  assert.deepEqual(ids(qwenOfficial.items).sort(), ['Qwen/Qwen2.5-0.5B-Instruct-GGUF', 'Qwen/Qwen3-8B-GGUF'])
  assert.ok(qwenOfficial.items.every(item => item.publisher === 'Qwen' && item.publisherKind === 'official' && item.modelVendor === 'Qwen' && item.vendor === 'Qwen'))
  assert.deepEqual(ids((await catalog.search({ source: 'curated', vendor: 'qwen' })).items), ids(qwenOfficial.items), 'publisher filter is case-insensitive')

  const unsloth = await catalog.search({ source: 'curated', vendor: 'unsloth' })
  assert.deepEqual(ids(unsloth.items).sort(), [
    'unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF',
    'unsloth/Phi-4-mini-instruct-GGUF',
    'unsloth/gemma-3-1b-it-GGUF',
    'unsloth/gpt-oss-20b-GGUF',
  ])
  const brandByRepo = new Map(unsloth.items.map(item => [item.repoId, item]))
  assert.equal(brandByRepo.get('unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF')?.modelVendor, 'DeepSeek')
  assert.equal(brandByRepo.get('unsloth/DeepSeek-R1-Distill-Qwen-7B-GGUF')?.vendor, 'DeepSeek', 'legacy brand vendor preserved')
  assert.equal(brandByRepo.get('unsloth/gemma-3-1b-it-GGUF')?.modelVendor, 'Google')
  assert.equal(brandByRepo.get('unsloth/Phi-4-mini-instruct-GGUF')?.modelVendor, 'Microsoft')
  assert.equal(brandByRepo.get('unsloth/gpt-oss-20b-GGUF')?.modelVendor, 'OpenAI')
  assert.ok(unsloth.items.every(item => item.publisher === 'unsloth' && item.publisherKind === 'community'))

  const bartowski = await catalog.search({ source: 'curated', vendor: 'bartowski' })
  assert.deepEqual(ids(bartowski.items).sort(), [
    'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF',
    'bartowski/Mistral-7B-Instruct-v0.3-GGUF',
  ])
  assert.ok(bartowski.items.every(item => item.publisher === 'bartowski' && item.publisherKind === 'community'))
  const metaLlama = bartowski.items.find(item => item.repoId === 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF')!
  assert.equal(metaLlama.modelVendor, 'Meta')
  assert.equal(metaLlama.vendor, 'Meta')
  assert.equal(metaLlama.publisherKind, 'community', 'bartowski is a community quantizer, not Meta')

  const ggml = await catalog.search({ source: 'curated', vendor: 'ggml-org' })
  assert.deepEqual(ids(ggml.items).sort(), ['ggml-org/Qwen2.5-VL-3B-Instruct-GGUF', 'ggml-org/SmolVLM-256M-Instruct-GGUF'])
  assert.ok(ggml.items.every(item => item.publisher === 'ggml-org' && item.publisherKind === 'community'))
  assert.equal(ggml.items.find(item => item.repoId === 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF')?.modelVendor, 'Qwen')
  assert.equal(ggml.items.find(item => item.repoId === 'ggml-org/SmolVLM-256M-Instruct-GGUF')?.modelVendor, 'Hugging Face')

  // Old brand values must not be treated as publisher filters.
  for (const brand of ['Meta', 'Google', 'DeepSeek', 'Mistral', 'Microsoft', 'OpenAI', 'Hugging Face']) {
    assert.deepEqual((await catalog.search({ source: 'curated', vendor: brand })).items, [], `brand ${brand} is not a publisher account here`)
  }
  // Query search still matches brands through the preserved haystack (entry.vendor/tags/name).
  const metaQuery = await catalog.search({ source: 'curated', query: 'Meta' })
  assert.ok(ids(metaQuery.items).includes('bartowski/Meta-Llama-3.1-8B-Instruct-GGUF'))
  const metaQueryItem = metaQuery.items.find(item => item.repoId === 'bartowski/Meta-Llama-3.1-8B-Instruct-GGUF')!
  assert.equal(metaQueryItem.vendor, 'Meta')
  assert.equal(metaQueryItem.modelVendor, 'Meta')
  assert.equal(metaQueryItem.publisher, 'bartowski')
  assert.equal(metaQueryItem.publisherKind, 'community')
  assert.match(metaQuery.note ?? '', /离线精选目录/)
  const brandQuery = await catalog.search({ source: 'curated', query: 'Hugging Face' })
  assert.ok(ids(brandQuery.items).includes('ggml-org/SmolVLM-256M-Instruct-GGUF'))
  assert.deepEqual((await catalog.search({ source: 'curated', vendor: 'Nope' })).items, [])

  const page1 = await catalog.search({ source: 'curated', limit: 3, page: 1 })
  const page2 = await catalog.search({ source: 'curated', limit: 3, page: 2 })
  const page3 = await catalog.search({ source: 'curated', limit: 3, page: 3 })
  const page4 = await catalog.search({ source: 'curated', limit: 3, page: 4 })
  assert.equal(page1.items.length, 3)
  assert.equal(page1.hasMore, true)
  assert.equal(page2.items.length, 3)
  assert.equal(page2.hasMore, true)
  assert.equal(page3.items.length, 3)
  assert.equal(page3.hasMore, true)
  assert.equal(page4.items.length, 1)
  assert.equal(page4.hasMore, false)
  const allIds = [...page1.items, ...page2.items, ...page3.items, ...page4.items].map(item => item.repoId)
  assert.equal(new Set(allIds).size, 10)

  const detail = await catalog.detail({ source: 'curated', repoId: 'Qwen/Qwen3-8B-GGUF' })
  assert.equal(detail.model.source, 'curated')
  assert.equal(detail.model.name, 'Qwen3-8B')
  assert.equal(detail.model.publisher, 'Qwen')
  assert.equal(detail.model.modelVendor, 'Qwen')
  assert.equal(detail.model.publisherKind, 'official')
  assert.equal(detail.model.vendor, 'Qwen')
  assert.equal(detail.revision, '7c41481f57cb95916b40956ab2f0b139b296d974')
  assert.equal(detail.pageUrl, 'https://huggingface.co/Qwen/Qwen3-8B-GGUF')
  assert.ok(detail.variants.length >= 5)
  assert.equal(detail.variants[0]!.id, 'Q4_K_M')
  assert.equal(detail.variants[0]!.recommended, true)
  assert.equal(detail.variants[0]!.sizeBytes, 5027783488)
  assert.deepEqual(detail.model.inputModalities, ['text'], 'text curated entry stays text-only')
  assert.ok(detail.variants.every(variant => variant.files.every(file => file.role === undefined)))
  assert.ok(!(detail.note ?? '').includes('视觉投影'))
  assert.match(detail.note ?? '', /离线精选/)
  const byId = await catalog.detail({ source: 'curated', repoId: 'qwen3-8b' })
  assert.equal(byId.model.repoId, 'Qwen/Qwen3-8B-GGUF')
  assert.equal(byId.model.publisher, 'Qwen', 'cached/detail clone keeps provenance')
  assert.equal(byId.model.modelVendor, 'Qwen')
  assert.equal(byId.model.publisherKind, 'official')
  assert.equal(byId.variants[0]!.sizeBytes, 5027783488)

  const plan = await catalog.downloadPlan({ source: 'curated', repoId: 'Qwen/Qwen3-8B-GGUF', quant: 'Q4_K_M' })
  assert.equal(plan.source, 'curated')
  assert.equal(plan.name, 'Qwen3-8B')
  assert.equal(plan.quant, 'Q4_K_M')
  assert.equal(plan.sizeBytes, 5027783488)
  assert.equal(plan.files.length, 1)
  assert.equal(plan.files[0]!.role, undefined)
  assert.equal(plan.license, 'apache-2.0')
  assert.deepEqual(plan.sources.map(s => s.source), ['huggingface', 'modelscope'])
  assert.equal(plan.sources[0]!.revision, '7c41481f57cb95916b40956ab2f0b139b296d974')
  assert.equal(plan.sources[1]!.revision, '9837f991e156bf8135941d367244c34de5807b73')
  assert.ok(plan.sources.every(s => s.repoId === 'Qwen/Qwen3-8B-GGUF'))
  const hfReq = catalog.resolveFileRequest(plan, plan.files[0]!, 0)
  assert.equal(
    hfReq.url,
    `https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/${plan.sources[0]!.revision}/Qwen3-8B-Q4_K_M.gguf`,
  )
  assert.deepEqual(hfReq.headers, {})
  const msReq = catalog.resolveFileRequest(plan, plan.files[0]!, 1)
  assert.ok(msReq.url.startsWith(`https://www.modelscope.cn/api/v1/models/Qwen/Qwen3-8B-GGUF/repo?Revision=${plan.sources[1]!.revision}&FilePath=`))
  assert.ok(msReq.url.includes('Qwen3-8B-Q4_K_M.gguf'))
  assert.equal(msReq.source, 'modelscope')
  assert.throws(() => catalog.resolveFileRequest(plan, plan.files[0]!, 5), hasCatalogError('invalid_request'))
  // Token headers are computed from the source being resolved.
  const hfTok = tokenCatalog.resolveFileRequest(plan, plan.files[0]!, 0)
  const msTok = tokenCatalog.resolveFileRequest(plan, plan.files[0]!, 1)
  assert.deepEqual(hfTok.headers, { Authorization: 'Bearer hf_x' })
  assert.deepEqual(msTok.headers, { Authorization: 'Bearer ms_y' })
  assert.ok(!hfTok.url.includes('hf_x') && !msTok.url.includes('ms_y'))

  const msPlan = await msFirstCatalog.downloadPlan({ source: 'curated', repoId: 'Qwen/Qwen3-8B-GGUF', quant: 'Q4_K_M' })
  assert.deepEqual(msPlan.sources.map(s => s.source), ['modelscope', 'huggingface'])
  assert.equal(msPlan.sources[0]!.revision, '9837f991e156bf8135941d367244c34de5807b73')
  assert.ok(msFirstCatalog.resolveFileRequest(msPlan, msPlan.files[0]!, 0).url.startsWith('https://www.modelscope.cn/'))

  // ---- visual curated entries: mmproj pairing, role propagation, modalities ----
  const vlEntry = 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF'
  const vlDetail = await catalog.detail({ source: 'curated', repoId: vlEntry })
  assert.deepEqual(vlDetail.model.inputModalities, ['text', 'image'])
  assert.equal(vlDetail.model.publisher, 'ggml-org')
  assert.equal(vlDetail.model.modelVendor, 'Qwen')
  assert.equal(vlDetail.model.publisherKind, 'community', 'ggml-org is not the official Qwen account')
  assert.equal(vlDetail.model.vendor, 'Qwen', 'legacy brand field preserved')
  assert.match(vlDetail.note ?? '', /含视觉投影文件/)
  assert.deepEqual(vlDetail.variants.map(variant => variant.id), ['Q4_K_M', 'Q8_0', 'F16'])
  const vlQ4 = vlDetail.variants[0]!
  assert.equal(vlQ4.recommended, true)
  assert.deepEqual(vlQ4.files.map(file => [file.path, file.role ?? 'model']), [
    ['Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf', 'model'],
    ['mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf', 'mmproj'],
  ])
  assert.equal(vlQ4.sizeBytes, 1_929_901_056 + 844_757_728)
  assert.match(vlQ4.note ?? '', /推荐；.*含视觉投影文件 mmproj-Qwen2\.5-VL-3B-Instruct-Q8_0\.gguf/)
  const vlF16 = vlDetail.variants.find(variant => variant.id === 'F16')!
  assert.deepEqual(vlF16.files.map(file => [file.path, file.role ?? 'model']), [
    ['Qwen2.5-VL-3B-Instruct-f16.gguf', 'model'],
    ['mmproj-Qwen2.5-VL-3B-Instruct-f16.gguf', 'mmproj'],
  ])
  const vlPlan = await catalog.downloadPlan({ source: 'curated', repoId: vlEntry, quant: 'Q4_K_M' })
  assert.equal(vlPlan.sizeBytes, 1_929_901_056 + 844_757_728)
  assert.equal(vlPlan.files.length, 2)
  assert.equal(vlPlan.files[1]!.role, 'mmproj')
  const vlHfReq = catalog.resolveFileRequest(vlPlan, vlPlan.files[1]!, 0)
  assert.ok(vlHfReq.url.endsWith('/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf'))
  const vlMsReq = catalog.resolveFileRequest(vlPlan, vlPlan.files[1]!, 1)
  assert.ok(vlMsReq.url.includes('FilePath=mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf'))
  assert.equal(vlMsReq.source, 'modelscope')

  const smolDetail = await catalog.detail({ source: 'curated', repoId: 'ggml-org/SmolVLM-256M-Instruct-GGUF' })
  assert.equal(smolDetail.model.publisher, 'ggml-org')
  assert.equal(smolDetail.model.modelVendor, 'Hugging Face')
  assert.equal(smolDetail.model.publisherKind, 'community')
  assert.equal(smolDetail.model.vendor, 'Hugging Face')
  assert.deepEqual(smolDetail.variants.map(variant => variant.id), ['Q8_0', 'F16'])
  assert.deepEqual(smolDetail.variants[0]!.files.map(file => [file.path, file.role ?? 'model']), [
    ['SmolVLM-256M-Instruct-Q8_0.gguf', 'model'],
    ['mmproj-SmolVLM-256M-Instruct-Q8_0.gguf', 'mmproj'],
  ])
  assert.equal(smolDetail.variants[0]!.recommended, true)
  assert.equal(smolDetail.variants[0]!.sizeBytes, 175_054_528 + 103_769_856)
  assert.deepEqual(smolDetail.model.inputModalities, ['text', 'image'])
  const smolPlan = await catalog.downloadPlan({ source: 'curated', repoId: 'ggml-org/SmolVLM-256M-Instruct-GGUF', quant: 'Q8_0' })
  assert.equal(smolPlan.quant, 'Q8_0')
  assert.equal(smolPlan.sizeBytes, 175_054_528 + 103_769_856)
  assert.equal(smolPlan.files[1]!.role, 'mmproj')
  assert.ok(smolPlan.files[1]!.path.endsWith('mmproj-SmolVLM-256M-Instruct-Q8_0.gguf'))

  await assert.rejects(catalog.detail({ source: 'curated', repoId: 'no/such-model' }), hasCatalogError('not_found'))
  await assert.rejects(
    catalog.downloadPlan({ source: 'curated', repoId: 'Qwen/Qwen3-8B-GGUF', quant: 'Q2_K' }),
    hasCatalogError('not_found', '可选'),
  )
  await assert.rejects(catalog.downloadPlan({ source: 'curated', repoId: 'Qwen/Qwen3-8B-GGUF', quant: ' ' }), hasCatalogError('invalid_request'))
  await assert.rejects(catalog.detail({ source: 'curated', repoId: '' }), hasCatalogError('invalid_request'))
  assert.equal(fetchCalls, 0, 'curated operations must never touch the network')
})

// ------------------------------------------------ HF text-only regression

test('HF text-only repo: no projector pairing, role stays absent, inputModalities stays text', async () => {
  const COMMIT = '9'.repeat(40)
  let base = ''
  const mock = await startMock((req, res) => {
    if (req.path === '/api/models/Test/Text-7B-GGUF') {
      json(res, 200, {
        id: 'Test/Text-7B-GGUF',
        author: 'Test',
        gated: false,
        private: false,
        disabled: false,
        sha: COMMIT,
        pipeline_tag: 'text-generation',
        tags: ['gguf', 'text-generation', 'license:apache-2.0'],
        cardData: { license: 'apache-2.0' },
        likes: 3,
        downloads: 30,
        lastModified: '2026-04-01T00:00:00Z',
        gguf: { total: 3000, totalFileSize: 3000 },
      })
      return
    }
    if (req.path === `/api/models/Test/Text-7B-GGUF/tree/${COMMIT}`) {
      json(
        res,
        200,
        [
          { type: 'file', path: 'Q4_K_M/Text-7B-Q4_K_M-00001-of-00002.gguf', size: 1000, lfs: { oid: '8'.repeat(64) } },
          { type: 'file', path: 'Q4_K_M/Text-7B-Q4_K_M-00002-of-00002.gguf', size: 2000, lfs: { oid: '9'.repeat(64) } },
          { type: 'file', path: 'MTP/mtp-Text-7B-Q4_K_M.gguf', size: 400, lfs: { oid: 'a'.repeat(64) } },
          { type: 'file', path: 'README.md', size: 10 },
        ],
      )
      return
    }
    json(res, 404, { error: 'not found' })
  })
  base = mock.base
  try {
    const catalog = new CatalogService({ hfEndpoint: base, tokens: {}, retries: 0 })
    const detail = await catalog.detail({ source: 'huggingface', repoId: 'Test/Text-7B-GGUF' })
    assert.equal(detail.revision, COMMIT)
    assert.deepEqual(detail.model.inputModalities, ['text'])
    assert.equal(detail.model.name, 'Text-7B')
    assert.equal(detail.model.vendor, 'Test')
    assert.equal(detail.model.publisher, 'Test')
    assert.equal(detail.model.modelVendor, undefined)
    assert.equal(detail.model.publisherKind, 'community')
    assert.deepEqual(detail.variants.map(v => v.id), ['Q4_K_M'])
    const q4 = detail.variants[0]!
    assert.equal(q4.sizeBytes, 3000, 'no projector is added to a text-only repo')
    assert.equal(q4.files.length, 2)
    assert.ok(q4.files.every(file => file.role === undefined), 'legacy variant files keep omitted role')
    assert.ok(!(q4.note ?? '').includes('视觉投影'))
    assert.ok(!(q4.note ?? '').includes('含视觉投影文件'))
    assert.ok(!q4.files.some(file => file.path.includes('MTP')))

    const plan = await catalog.downloadPlan({ source: 'huggingface', repoId: 'Test/Text-7B-GGUF', quant: 'Q4_K_M' })
    assert.equal(plan.sizeBytes, 3000)
    assert.deepEqual(plan.files.map(file => [file.path, file.role]), [
      ['Q4_K_M/Text-7B-Q4_K_M-00001-of-00002.gguf', undefined],
      ['Q4_K_M/Text-7B-Q4_K_M-00002-of-00002.gguf', undefined],
    ])
  } finally {
    await mock.close()
  }
})

// ---------------------------------------------------- ModelScope vision

test('ModelScope visual repo: search + detail + plan pair mmproj by exact quant / Q8_0 preference', async () => {
  const COMMIT = 'e'.repeat(40)
  let base = ''
  const mock = await startMock((req, res) => {
    if (req.path === '/openapi/v1/models') {
      const pageSize = Number(req.url.searchParams.get('page_size') ?? '20')
      json(res, 200, {
        success: true,
        data: {
          models: [
            { id: 'Qwen/Qwen3-8B-GGUF', display_name: 'Qwen3-8B-GGUF', downloads: 900, license: 'apache-2.0', tasks: ['text-generation'], tags: ['gguf'], gated: false, private: false },
            { id: 'Demo/VL-7B-GGUF', display_name: 'VL-7B-GGUF', downloads: 800, license: 'apache-2.0', tasks: ['image-text-to-text'], tags: ['library:gguf', 'gguf'], gated: false, private: false },
            { id: 'org/vlm', display_name: 'vlm', downloads: 700, license: 'mit', tasks: ['image-text-to-text'], tags: [], gated: false, private: false },
            { id: 'org/gated-vl-GGUF', display_name: 'gated', downloads: 600, license: 'mit', tasks: ['image-text-to-text'], tags: ['library:gguf'], gated: true },
          ].slice(0, pageSize),
          total_count: 120,
          page_number: 1,
          page_size: pageSize,
        },
      })
      return
    }
    if (req.path === '/openapi/v1/models/Demo/VL-7B-GGUF') {
      json(res, 200, {
        success: true,
        data: {
          id: 'Demo/VL-7B-GGUF',
          display_name: 'VL-7B-GGUF',
          downloads: 800,
          likes: 20,
          license: 'apache-2.0',
          tasks: ['image-text-to-text'],
          tags: ['library:gguf', 'gguf', 'custom_tag:vision'],
          file_size: 5000,
          params: 7_000_000_000,
          gated: false,
          private: false,
          last_modified: '2026-04-02T00:00:00Z',
        },
      })
      return
    }
    if (req.path === '/api/v1/models/Demo/VL-7B-GGUF/commits') {
      json(res, 200, { Code: 200, Data: { Commit: [{ Id: COMMIT }] }, Success: true })
      return
    }
    if (req.path === '/api/v1/models/Demo/VL-7B-GGUF/repo/files') {
      json(res, 200, {
        Code: 200,
        Data: {
          Files: [
            { Path: 'VL-7B-Q8_0.gguf', Type: 'blob', Size: 2000, Sha256: 'b'.repeat(64), IsLFS: true },
            { Path: 'VL-7B-Q4_K_M.gguf', Type: 'blob', Size: 1000, Sha256: 'a'.repeat(64), IsLFS: true },
            { Path: 'mmproj-VL-7B-f16.gguf', Type: 'blob', Size: 300, Sha256: 'c'.repeat(64), IsLFS: true },
            { Path: 'mmproj-VL-7B-Q8_0.gguf', Type: 'blob', Size: 200, Sha256: 'd'.repeat(64), IsLFS: true },
            { Path: 'MTP/mtp-VL-7B-Q4_K_M.gguf', Type: 'blob', Size: 400, Sha256: 'e'.repeat(64), IsLFS: true },
            { Path: 'README.md', Type: 'blob', Size: 10 },
          ],
        },
        Success: true,
      })
      return
    }
    if (req.path === '/openapi/v1/models/org/vlm') {
      json(res, 200, { success: true, data: { id: 'org/vlm', license: 'mit', tasks: ['image-text-to-text'], tags: [], gated: false, private: false } })
      return
    }
    if (req.path === '/api/v1/models/org/vlm/commits') {
      json(res, 200, { Code: 200, Data: { Commit: [{ Id: COMMIT }] } })
      return
    }
    if (req.path === '/api/v1/models/org/vlm/repo/files') {
      json(res, 200, { Code: 200, Data: { Files: [] } })
      return
    }
    json(res, 404, { error: 'not found' })
  })
  base = mock.base
  try {
    const catalog = new CatalogService({ msEndpoint: base, tokens: { modelscope: 'ms_secret' }, retries: 0 })
    const found = await catalog.search({ source: 'modelscope', query: 'vision', limit: 2 })
    assert.deepEqual(ids(found.items), ['Qwen/Qwen3-8B-GGUF', 'Demo/VL-7B-GGUF'])
    assert.deepEqual(found.items[0]!.inputModalities, ['text'])
    const visualItem = found.items[1]!
    assert.equal(visualItem.name, 'VL-7B')
    assert.equal(visualItem.vendor, 'Demo')
    assert.equal(visualItem.publisher, 'Demo')
    assert.equal(visualItem.modelVendor, undefined, 'unrecognized brand is not guessed')
    assert.equal(visualItem.publisherKind, 'community')
    assert.equal(visualItem.params, '7B')
    assert.deepEqual(visualItem.inputModalities, ['text', 'image'])
    assert.ok(!ids(found.items).includes('org/vlm'), 'visual repo without GGUF evidence is filtered')
    assert.ok(!ids(found.items).includes('org/gated-vl-GGUF'), 'gated visual repo is filtered')

    const detail = await catalog.detail({ source: 'modelscope', repoId: 'Demo/VL-7B-GGUF' })
    assert.equal(detail.revision, COMMIT)
    assert.equal(detail.model.name, 'VL-7B')
    assert.equal(detail.model.vendor, 'Demo')
    assert.equal(detail.model.publisher, 'Demo')
    assert.equal(detail.model.modelVendor, undefined)
    assert.equal(detail.model.publisherKind, 'community')
    assert.deepEqual(detail.model.inputModalities, ['text', 'image'])
    assert.match(detail.note ?? '', /mmproj 视觉投影/)
    assert.deepEqual(detail.variants.map(v => v.id), ['Q4_K_M', 'Q8_0'])
    const q4 = detail.variants[0]!
    const q8 = detail.variants[1]!
    assert.equal(q4.recommended, true)
    // Q4_K_M has no same-quant projector → Q8_0 projector (not F16).
    assert.deepEqual(q4.files.map(f => [f.path, f.role ?? 'model']), [
      ['VL-7B-Q4_K_M.gguf', 'model'],
      ['mmproj-VL-7B-Q8_0.gguf', 'mmproj'],
    ])
    assert.equal(q4.sizeBytes, 1200)
    assert.match(q4.note ?? '', /含视觉投影文件 mmproj-VL-7B-Q8_0\.gguf（2 个候选中选定）/)
    // Q8_0 has an exact-quant projector → Q8_0 projector.
    assert.deepEqual(q8.files.map(f => [f.path, f.role ?? 'model']), [
      ['VL-7B-Q8_0.gguf', 'model'],
      ['mmproj-VL-7B-Q8_0.gguf', 'mmproj'],
    ])
    assert.equal(q8.sizeBytes, 2200)
    for (const variant of detail.variants) {
      assert.equal(variant.files.filter(f => f.role === 'mmproj').length, 1)
      assert.ok(!variant.files.some(f => f.path.includes('MTP') || f.path.includes('mmproj-VL-7B-f16')))
    }

    const plan = await catalog.downloadPlan({ source: 'modelscope', repoId: 'Demo/VL-7B-GGUF', quant: 'Q4_K_M' })
    assert.equal(plan.sizeBytes, 1200)
    assert.deepEqual(plan.files.map(f => [f.path, f.role ?? 'model']), [
      ['VL-7B-Q4_K_M.gguf', 'model'],
      ['mmproj-VL-7B-Q8_0.gguf', 'mmproj'],
    ])
    const projectorReq = catalog.resolveFileRequest(plan, plan.files[1]!)
    assert.ok(projectorReq.url.startsWith(`${base}/api/v1/models/Demo/VL-7B-GGUF/repo?Revision=${COMMIT}&FilePath=`))
    assert.ok(projectorReq.url.includes('mmproj-VL-7B-Q8_0.gguf'))
    assert.deepEqual(projectorReq.headers, { Authorization: 'Bearer ms_secret' })
    assert.equal(projectorReq.source, 'modelscope')

    await assert.rejects(
      catalog.detail({ source: 'modelscope', repoId: 'org/vlm' }),
      hasCatalogError('invalid_request', '文本或视觉对话模型'),
    )
  } finally {
    await mock.close()
  }
})
