import { useEffect, useRef } from 'react'

/**
 * The Lottie file at `src`, one of `assets/animations`, playing to fill its box: on a loop, or `loops` times and then
 * still, for one that may stay on screen long after anyone looks at it; frozen on its first frame for an operator who
 * asked the system for less motion. The player and the file are fetched as it mounts, so a page carries neither until
 * it shows one.
 */
export function Animation({ src, loops, className }: { src: string; loops?: number; className?: string }) {
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let destroy = () => {}
    let current = true
    // Both at once and as it mounts: a view's own loads, asked for after, would otherwise hold them behind every
    // connection to the box. The SVG-only player, a third of the full one; the animations use none of what it leaves out.
    void Promise.all([
      import('lottie-web/build/player/lottie_light'),
      fetch(src).then((reply) => reply.json() as Promise<unknown>),
    ]).then(([{ default: lottie }, animationData]) => {
      if (!current || stage.current === null) return
      const animation = lottie.loadAnimation({
        container: stage.current,
        renderer: 'svg',
        // Lottie's count is of the plays after the first.
        loop: loops === undefined ? true : loops - 1,
        autoplay: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        animationData,
        // A size of its own, so a button's rule sizing the icons in it leaves the drawing filling its box.
        rendererSettings: { className: 'size-full' },
      })
      destroy = () => animation.destroy()
    })
    return () => {
      current = false
      destroy()
    }
  }, [src, loops])

  return <div ref={stage} aria-hidden className={className} />
}
