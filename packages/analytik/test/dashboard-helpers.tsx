import { MotionGlobalConfig } from 'motion/react'

import { actAsync, click, settled } from './react-render'

// Animations finish at once, so exits unmount and tweens land on their final value within `settled()`.
MotionGlobalConfig.skipAnimations = true

// Reduced motion also switches off the Recharts animations, which would otherwise keep frames running in every test.
const matchMedia = window.matchMedia.bind(window)
const ignore = (): void => undefined
window.matchMedia = (query: string) =>
  query.includes('prefers-reduced-motion')
    ? ({
        matches: query.includes('reduce'),
        media: query,
        onchange: null,
        addEventListener: ignore,
        removeEventListener: ignore,
        dispatchEvent: () => false,
      } as unknown as MediaQueryList)
    : matchMedia(query)

// happy-dom has no layout, so every box measures 0 and Recharts would draw nothing; give chart containers a size.
// Recharts up to 3.10 reads getBoundingClientRect, 3.11 and later clientWidth and clientHeight.
const isChart = (el: Element): boolean => el.classList.contains('recharts-responsive-container')
const chartHeight = (el: Element): number => parseFloat((el as HTMLElement).style.height) || 200
const measure = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect')?.value as (
  this: Element,
) => DOMRect
HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  return isChart(this) ? DOMRect.fromRect({ width: 640, height: chartHeight(this) }) : measure.call(this)
}
Object.defineProperties(HTMLElement.prototype, {
  clientWidth: {
    configurable: true,
    get(this: HTMLElement) {
      return isChart(this) ? 640 : 0
    },
  },
  clientHeight: {
    configurable: true,
    get(this: HTMLElement) {
      return isChart(this) ? chartHeight(this) : 0
    },
  },
})

/** Waits until `find` returns something (see `waitFor` in react-render); a number is a poll budget of 10 ms each. */
export { waitFor } from './react-render'

/** A pointer press on an element, the way Base UI list items expect it before their click. */
export async function press(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error('nothing to press')
  await actAsync(() => {
    element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0 }))
  })
  await click(element)
}

/** Opens a Base UI select or combobox popup from its trigger and picks the option with this text. */
export async function choose(trigger: Element | null | undefined, option: string): Promise<void> {
  await click(trigger)
  await settled()
  // Options with a second line (a site's domain) are matched on their first line.
  const item = [...document.querySelectorAll('[role="option"]')].find(
    (o) => (o.querySelector('.analytik-menu-text > *') ?? o).textContent.trim() === option,
  )
  await press(item)
  await settled()
}

/** The trigger of a select labelled `label` (by aria-label or a Base UI label). */
export function selectTrigger(container: Element, label: string): HTMLElement | undefined {
  const direct = container.querySelector<HTMLElement>(`[role="combobox"][aria-label="${label}"]`)
  if (direct) return direct
  const labelEl = [...container.querySelectorAll('.analytik-field-label')].find((l) => l.textContent === label)
  return labelEl?.parentElement?.querySelector<HTMLElement>('[role="combobox"]') ?? undefined
}

/** The switch whose visible label is `text`. */
export function switchFor(container: Element, text: string): HTMLElement | undefined {
  const label = [...container.querySelectorAll('.analytik-switch-field')].find((l) => l.textContent.trim() === text)
  return label?.querySelector<HTMLElement>('[role="switch"]') ?? undefined
}

/** The text input of the combobox labelled `label`. */
export function comboboxInput(container: Element, label: string): HTMLInputElement | undefined {
  const labelEl = [...container.querySelectorAll('label')].find((l) => l.textContent === label)
  const id = labelEl?.getAttribute('for')
  return id ? (container.querySelector<HTMLInputElement>(`[id="${id}"]`) ?? undefined) : undefined
}

/** Types into a text input like a person (an `insertText` input event), which is what opens a Base UI combobox. */
export async function type(input: HTMLInputElement | null | undefined, text: string): Promise<void> {
  if (!input) throw new Error('nothing to type into')
  await actAsync(() => {
    Reflect.set(HTMLInputElement.prototype, 'value', text, input)
    input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }))
  })
  await settled()
}
