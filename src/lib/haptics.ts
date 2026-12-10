/*
 * Haptic feedback. Android: Vibration API. iOS 18+: toggling a native
 * <input switch> triggers the Taptic Engine (must run inside a user gesture).
 */
let label: HTMLLabelElement | null = null

export function haptic(kind: 'light' | 'medium' | 'success' = 'light') {
  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function' && !/iPhone|iPad/.test(navigator.userAgent)) {
      navigator.vibrate(kind === 'success' ? [12, 60, 18] : kind === 'medium' ? 16 : 8)
      return
    }
    if (!label) {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.setAttribute('switch', '')
      input.id = '__haptic'
      input.style.cssText = 'position:fixed;opacity:0;pointer-events:none;width:0;height:0'
      label = document.createElement('label')
      label.htmlFor = '__haptic'
      label.style.cssText = 'position:fixed;opacity:0;pointer-events:none;width:0;height:0'
      document.body.append(input, label)
    }
    label.click()
    if (kind === 'success') setTimeout(() => label?.click(), 90)
  } catch {
    /* no haptics */
  }
}
