import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/Button'

/**
 * Puts `text` on the clipboard. The page is plain HTTP on any address but localhost, where browsers withhold the
 * Clipboard API, so a selected textarea and `execCommand` stand in for it there.
 */
async function copy(text: string): Promise<void> {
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

/** A command or URL to copy, in mono, with its copy button. */
export function CopyLine({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-sm bg-surface py-1 pr-1 pl-3.5">
      <code className="min-w-0 flex-1 py-2 font-mono text-[13px] wrap-break-word text-ink-2">{text}</code>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Copy ${label}`}
        title={copied ? 'Copied' : `Copy ${label}`}
        onClick={() => void copy(text).then(() => setCopied(true))}
      >
        {copied ? <Check className="size-4 text-ok" /> : <Copy className="size-4" />}
      </Button>
    </div>
  )
}
