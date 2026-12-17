/**
 * Build the Web client half. The served artifact is the DSH client bundle
 * format: `window.__ModuleLoader__.load({ id, factory })`, with React kept as
 * browser module-table imports and every helper inlined.
 */
import { defineConfig } from 'tsdown'

const PACKAGE_ID = 'dsh-local-models'
const EXTERNALS = ['react', 'react/jsx-runtime']
const MODE = process.env.NODE_ENV ?? 'production'

export default defineConfig({
  name: `${PACKAGE_ID}/client`,
  entry: { client: 'src/client/index.tsx' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  clean: false,
  dts: false,
  sourcemap: true,
  minify: { compress: false, mangle: false },
  fixedExtension: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify(MODE),
    'import.meta.env.MODE': JSON.stringify(MODE),
    'import.meta.env': JSON.stringify({ MODE }),
  },
  deps: {
    neverBundle: [...EXTERNALS],
    alwaysBundle: (specifier: string) => !EXTERNALS.includes(specifier),
  },
  outputOptions: {
    entryFileNames: 'client.js',
    chunkFileNames: 'client.[name].js',
    banner: (chunk) =>
      `window.__ModuleLoader__.load({ id: ${JSON.stringify(PACKAGE_ID)}, `
      + `${chunk.isEntry ? '' : `chunk: ${JSON.stringify(chunk.fileName)}, `}factory: (require) => {`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    footer: 'return module.exports; } });',
    sourcemapExcludeSources: false,
  },
})

