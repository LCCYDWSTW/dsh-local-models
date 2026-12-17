/**
 * Browser half of dsh-local-models.
 *
 * Registers the "Local models" settings section (id `local-models`, order 15,
 * right after Models) and a matching navigation icon, with Chinese and English
 * dictionaries. The page talks only to the plugin's same-origin management API;
 * no custom Remote namespace is needed.
 */
import { LocalModelsPage } from './LocalModelsPage'
import { en, NS, zh, type Translate } from './locales'
import { IconLayers } from './ui'

/** Services the browser half waits for. */
export const inject = ['slots', 'locale']

/**
 * Structural view of the client context this entry uses. Kept local so the
 * browser bundle has no runtime import of host-side DSH packages; tsdown
 * erases the types and React stays the only external module.
 */
interface ClientContext {
  effect(execute: () => void | (() => void), label?: string): void
  locale: {
    register(ns: string, dictionaries: Record<string, Record<string, string>>): () => void
    bind(ns: string): (key: string, params?: Record<string, string | number>) => string
  }
  slots: {
    inject(key: string, callback: () => unknown): void
    register(options: Record<string, unknown>, component: unknown): unknown
  }
}

/**
 * Fallback used only if the component is rendered without the slot's locale
 * seat (the real registration declares `locale: NS`, so the renderer supplies
 * a reactive `t`). Keeps a direct render from crashing.
 */
const fallbackTranslate: Translate = (key, params) => {
  let text: string = zh[key] ?? key
  if (params !== undefined) {
    for (const [name, value] of Object.entries(params)) {
      text = text.split(`{${name}}`).join(String(value))
    }
  }
  return text
}

/** Section component handed to the settings slot. */
function LocalModelsSection(props: { t?: Translate }) {
  return <LocalModelsPage t={props.t ?? fallbackTranslate} />
}

/** Navigation glyph; the shell supplies size and selected state. */
function LocalModelsNavIcon({ size = 16 }: { size?: number; active?: boolean }) {
  return <IconLayers size={size} />
}

/**
 * Register dictionaries, the settings section, and its navigation icon.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'local-models: dictionaries')
  const t = ctx.locale.bind(NS) as Translate

  ctx.slots.inject('settings.section', () => {
    return ctx.slots.register({
      name: 'settings.section',
      id: 'local-models',
      order: 15,
      label: () => t('nav'),
      locale: NS,
    }, LocalModelsSection)
  })

  ctx.slots.inject('settings.section.icon', () => {
    return ctx.slots.register({
      name: 'settings.section.icon',
      id: 'local-models',
      order: 15,
      label: () => t('nav'),
    }, LocalModelsNavIcon)
  })
}

export default { inject, apply }
