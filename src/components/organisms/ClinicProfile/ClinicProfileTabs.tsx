'use client'

import * as React from 'react'
import { flushSync } from 'react-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'
import motion from './ClinicProfileMotion.module.css'
import { useClinicProfileCopy } from './clinicProfileCopy'

export const clinicTabs = [{ id: 'overview' }, { id: 'treatments' }, { id: 'reviews' }, { id: 'doctors' }] as const

export type ClinicTab = (typeof clinicTabs)[number]['id']
type TabEntry = { onComplete?: () => void; skipAnchor?: boolean }
const overflowControlWidth = 44
const scrollInset = 48

export function useClinicProfileTabs(id: string) {
  const [active, setActive] = React.useState<ClinicTab>('overview')
  const [displayed, setDisplayed] = React.useState<ClinicTab>('overview')
  const [fade, setFade] = React.useState(false)
  const anchorNode = React.useRef<HTMLDivElement>(null)
  const cancel = React.useRef<(() => void) | undefined>(undefined)
  const requested = React.useRef<ClinicTab>('overview')
  const entry = React.useRef(0)

  const anchor = React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    anchorNode.current = node
    const unsubscribe = cancelClinicMotionOnReduce(() => setFade(false))
    return () => {
      anchorNode.current = null
      entry.current += 1
      cancel.current?.()
      unsubscribe()
    }
  }, [])

  const activate = (tab: ClinicTab, { onComplete, skipAnchor }: TabEntry = {}) => {
    if (requested.current === tab && !onComplete) return
    const previous = requested.current
    cancel.current?.()
    const generation = ++entry.current
    requested.current = tab
    setActive(tab)
    setFade(false)
    const preference = clinicMotionPreference()
    const start = window.scrollY
    const target = Math.min(
      start + (anchorNode.current?.getBoundingClientRect().top || 0),
      Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
    )
    const distance = target - start
    const reveal = (motion: boolean) => {
      setDisplayed(tab)
      setFade(motion)
    }
    const complete = () => {
      if (onComplete)
        requestAnimationFrame(() => {
          if (entry.current === generation) onComplete()
        })
    }
    if (skipAnchor || preference.matches || Math.abs(distance) <= 24) {
      if (!skipAnchor) window.scrollTo({ top: target, behavior: 'instant' })
      reveal(!skipAnchor && !preference.matches && previous !== tab)
      complete()
      return
    }

    let frame = 0
    let revealed = false
    let lastScroll = start
    const duration = Math.min(520, 320 + Math.abs(distance) * 0.16)
    const started = performance.now()
    const cleanup = () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('wheel', interrupt)
      window.removeEventListener('touchstart', interrupt)
      window.removeEventListener('pointerdown', interrupt)
      window.removeEventListener('keydown', keydown, true)
      window.removeEventListener('scroll', externalScroll)
      preference.removeEventListener('change', settle)
      cancel.current = undefined
    }
    const interrupt = () => {
      cleanup()
      if (!revealed) reveal(false)
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' && !revealed) {
        cleanup()
        flushSync(() => reveal(false))
        window.scrollTo({ top: target, behavior: 'instant' })
        if (!event.shiftKey && event.target instanceof Element && event.target.closest('[role="tab"]')) {
          const panel = document.getElementById(`${id}-panel-${tab}`)
          const destination =
            panel?.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled), a[href]') || panel
          if (destination) {
            event.preventDefault()
            destination.focus({ preventScroll: true })
          }
        }
      } else if (['Tab', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) {
        interrupt()
      }
    }
    const externalScroll = () => {
      if (Math.abs(window.scrollY - lastScroll) > 3) interrupt()
    }
    const settle = () => {
      if (!preference.matches) return
      cleanup()
      window.scrollTo({ top: target, behavior: 'instant' })
      if (!revealed) reveal(false)
      else setFade(false)
      complete()
    }
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / duration)
      const eased = progress ** 3 * (progress * (progress * 6 - 15) + 10)
      const top = start + distance * eased
      window.scrollTo({ top, behavior: 'instant' })
      lastScroll = window.scrollY
      if (!revealed && (Math.abs(top - target) <= 24 || progress === 1)) {
        revealed = true
        reveal(previous !== tab)
      }
      if (progress < 1) frame = requestAnimationFrame(step)
      else {
        cleanup()
        complete()
      }
    }

    cancel.current = cleanup
    window.addEventListener('wheel', interrupt, { passive: true })
    window.addEventListener('touchstart', interrupt, { passive: true })
    window.addEventListener('pointerdown', interrupt, { passive: true })
    window.addEventListener('keydown', keydown, true)
    window.addEventListener('scroll', externalScroll, { passive: true })
    preference.addEventListener('change', settle)
    frame = requestAnimationFrame(step)
  }

  return { active, displayed, fade, anchor, activate }
}

export function ClinicProfileTabs({
  id,
  active,
  anchor,
  counts,
  onActivate,
}: {
  id: string
  active: ClinicTab
  anchor: React.Ref<HTMLDivElement>
  counts: Record<Exclude<ClinicTab, 'overview'>, number>
  onActivate: (tab: ClinicTab) => void
}) {
  const copy = useClinicProfileCopy()
  const labels: Record<ClinicTab, string> = {
    overview: copy.tabs.overview,
    treatments: copy.treatments.heading,
    reviews: copy.reviews.tab,
    doctors: copy.doctors.tab,
  }
  const strip = React.useRef<HTMLDivElement>(null)
  const earlierControl = React.useRef<HTMLButtonElement>(null)
  const laterControl = React.useRef<HTMLButtonElement>(null)
  const buttons = React.useRef<Partial<Record<ClinicTab, HTMLButtonElement | null>>>({})
  const activeTab = React.useRef(active)
  const indicator = React.useRef<HTMLSpanElement>(null)
  const indicatorMotion = React.useRef<Animation | null>(null)
  const [roving, setRoving] = React.useState(active)
  const [overflow, setOverflow] = React.useState({ needed: false, before: false, after: false })

  const measure = React.useCallback(() => {
    const list = strip.current
    if (!list) return
    const needed = list.scrollWidth > list.clientWidth + 1
    const before = list.scrollLeft > 1
    const after = list.scrollLeft < list.scrollWidth - list.clientWidth - 1
    const focused = list.ownerDocument.activeElement
    const reachedEdge =
      focused === earlierControl.current && !before
        ? clinicTabs[0]
        : focused === laterControl.current && !after
          ? clinicTabs.at(-1)
          : undefined
    if (reachedEdge) {
      setRoving(reachedEdge.id)
      buttons.current[reachedEdge.id]?.focus({ preventScroll: true })
    }
    setOverflow((current) =>
      current.needed === needed && current.before === before && current.after === after
        ? current
        : { needed, before, after },
    )
  }, [])

  const reveal = React.useCallback((item: ClinicTab) => {
    const list = strip.current
    const button = buttons.current[item]
    if (!list || !button || list.scrollWidth <= list.clientWidth) return
    const box = list.getBoundingClientRect()
    const target = button.getBoundingClientRect()
    if (target.left < box.left + overflowControlWidth) list.scrollLeft += target.left - box.left - scrollInset
    else if (target.right > box.right - overflowControlWidth) list.scrollLeft += target.right - box.right + scrollInset
  }, [])

  const alignIndicator = React.useCallback((item: ClinicTab, animate: boolean) => {
    const line = indicator.current
    const tab = buttons.current[item]
    if (!line || !tab) return
    const computed = animate && !clinicMotionPreference().matches ? getComputedStyle(line) : null
    const previous = computed ? { transform: computed.transform, width: computed.width } : null
    const next = { transform: `translateX(${tab.offsetLeft}px)`, width: `${tab.offsetWidth}px` }
    indicatorMotion.current?.cancel()
    Object.assign(line.style, next)
    indicatorMotion.current = previous
      ? line.animate([previous, next], { duration: 160, easing: 'cubic-bezier(.2,.7,.2,1)' })
      : null
  }, [])

  React.useLayoutEffect(() => {
    const onResize = () => {
      reveal(activeTab.current)
      alignIndicator(activeTab.current, false)
      measure()
    }
    const observer = new ResizeObserver(onResize)
    if (strip.current) observer.observe(strip.current)
    let mounted = true
    void document.fonts.ready.then(() => {
      if (mounted) onResize()
    })
    const unsubscribe = cancelClinicMotionOnReduce(() => indicatorMotion.current?.cancel())
    return () => {
      mounted = false
      observer.disconnect()
      unsubscribe()
      indicatorMotion.current?.cancel()
    }
  }, [alignIndicator, measure, reveal])

  React.useLayoutEffect(() => {
    const previous = activeTab.current
    activeTab.current = active
    setRoving(active)
    reveal(active)
    alignIndicator(active, previous !== active)
    measure()
  }, [active, alignIndicator, measure, reveal])

  const moveStrip = (direction: 'earlier' | 'later') => {
    const list = strip.current
    if (!list) return
    const box = list.getBoundingClientRect()
    const bounds = clinicTabs.flatMap(({ id }) => {
      const button = buttons.current[id]
      return button ? [button.getBoundingClientRect()] : []
    })
    const target =
      direction === 'later'
        ? bounds.find((tab) => tab.right > box.right - overflowControlWidth)
        : bounds.reverse().find((tab) => tab.left < box.left + overflowControlWidth)
    if (!target) return
    const left = direction === 'later' ? target.right - box.right + scrollInset : target.left - box.left - scrollInset
    list.scrollBy({ left, behavior: clinicMotionPreference().matches ? 'instant' : 'smooth' })
  }

  return (
    <>
      <div ref={anchor} className="mt-4" />
      <div className="sticky top-0 z-30 -mx-6 flex border-b border-border bg-site-canvas md:mx-0">
        {overflow.needed ? (
          <button
            ref={earlierControl}
            type="button"
            aria-label={copy.tabs.earlier}
            disabled={!overflow.before}
            className="absolute inset-y-0 left-0 z-10 flex w-11 cursor-pointer items-center justify-center bg-site-canvas text-secondary shadow-[8px_0_12px_var(--site-canvas)] outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-primary disabled:invisible"
            onClick={() => moveStrip('earlier')}
          >
            <ChevronLeft aria-hidden="true" className="size-[18px]" strokeWidth={1.7} />
          </button>
        ) : null}
        <div
          ref={strip}
          role="tablist"
          aria-label={copy.tabs.information}
          className="relative flex min-w-0 flex-1 [scrollbar-width:none] gap-6 overflow-x-auto px-12 md:gap-[30px] md:px-0 [&::-webkit-scrollbar]:hidden"
          onScroll={measure}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setRoving(active)
          }}
        >
          {clinicTabs.map((tab, index) => {
            const selected = active === tab.id
            const count = tab.id === 'overview' ? 0 : counts[tab.id]
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  buttons.current[tab.id] = node
                }}
                id={`${id}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${id}-panel-${tab.id}`}
                tabIndex={roving === tab.id ? 0 : -1}
                className={`flex min-h-[58px] min-w-11 shrink-0 cursor-pointer items-center gap-[7px] text-xs whitespace-nowrap outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-primary md:min-h-[65px] md:text-sm ${selected ? 'font-bold text-secondary' : motion.quietText}`}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true })
                  setRoving(tab.id)
                  onActivate(tab.id)
                }}
                onKeyDown={(event) => {
                  const indexes: Record<string, number> = {
                    ArrowRight: (index + 1) % clinicTabs.length,
                    ArrowLeft: (index + clinicTabs.length - 1) % clinicTabs.length,
                    Home: 0,
                    End: clinicTabs.length - 1,
                  }
                  const next = clinicTabs[indexes[event.key] ?? -1]
                  if (!next) return
                  event.preventDefault()
                  setRoving(next.id)
                  buttons.current[next.id]?.focus({ preventScroll: true })
                  reveal(next.id)
                }}
              >
                {labels[tab.id]}
                {count ? <span className="rounded-sm bg-secondary/5 px-[5px] text-[10px]">{count}</span> : null}
              </button>
            )
          })}
          <span
            ref={indicator}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 bg-secondary"
          />
        </div>
        {overflow.needed ? (
          <button
            ref={laterControl}
            type="button"
            aria-label={copy.tabs.later}
            disabled={!overflow.after}
            className="absolute inset-y-0 right-0 z-10 flex w-11 cursor-pointer items-center justify-center bg-site-canvas text-secondary shadow-[-8px_0_12px_var(--site-canvas)] outline-offset-[-4px] focus-visible:outline-2 focus-visible:outline-primary disabled:invisible"
            onClick={() => moveStrip('later')}
          >
            <ChevronRight aria-hidden="true" className="size-[18px]" strokeWidth={1.7} />
          </button>
        ) : null}
      </div>
    </>
  )
}
