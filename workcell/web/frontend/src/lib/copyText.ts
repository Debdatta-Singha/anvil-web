/**
 * Puts `text` on the clipboard. The page is plain HTTP on any address but localhost, where browsers withhold the
 * Clipboard API, so a selected textarea and `execCommand` stand in for it there.
 */
export async function copyText(text: string): Promise<void> {
  if (window.isSecureContext) return navigator.clipboard.writeText(text)
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  document.execCommand('copy')
  area.remove()
}
