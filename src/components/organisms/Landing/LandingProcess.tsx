'use client'

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import Image, { type StaticImageData } from 'next/image'
import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

import { Heading } from '@/components/atoms/Heading'
import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { Container } from '@/components/molecules/Container'
import { SectionHeading } from '@/components/molecules/SectionHeading'
import { usePrefersReducedMotion } from '@/utilities/use-prefers-reduced-motion'
import { cn } from '@/utilities/ui'

gsap.registerPlugin(ScrollTrigger)

type ProcessStepType = {
  step: number
  title: string
  description: string
}

export type LandingProcessCurveConfig = {
  pathD: string
  viewBox: string
  curveClassName?: string
  dotClassName?: string
  strokeWidth?: number
  dotRadius?: number
  labelOffsetPx: {
    x: number
    y: number
  }
  labelEnterShiftPx: number
  stepTriggerClassNames?: ReadonlyArray<string | undefined>
  labelProgresses?: ReadonlyArray<number>
}

type LandingProcessProps = {
  steps: ProcessStepType[]
  image?: StaticImageData | string
  imageAlt?: string
  title: string
  subtitle: string
  stepImages?: ReadonlyArray<{
    src: StaticImageData | string
    alt: string
    sizes?: string
    quality?: number
    aiDisclosure?: AiImageDisclosureDisplay
  }>
  triggerClassName?: string
  tailClassName?: string
  imageFadeDuration?: number
  curve?: Partial<LandingProcessCurveConfig>
  stepPercentages?: ReadonlyArray<number>
  stepActivationOffsetPx?: number | ReadonlyArray<number>
  stepProgresses?: ReadonlyArray<number>
  stepTriggerClassNames?: ReadonlyArray<string | undefined>
  labelPercentages?: ReadonlyArray<number>
  labelProgresses?: ReadonlyArray<number>
  showGradientBackground?: boolean
}
const DEFAULT_CURVE: LandingProcessCurveConfig = {
  pathD: 'M11.33203 10.689453C128.832 237.689 147.332 382.689 11.33203 624.189',
  viewBox: '0 0 109 625',
  curveClassName: 'text-border',
  dotClassName: 'fill-primary',
  strokeWidth: 3,
  dotRadius: 6,
  labelOffsetPx: { x: 48, y: 100 },
  labelEnterShiftPx: 20,

  labelProgresses: [0, 0.29, 0.6, 0.88],
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const percentToProgress = (value: number): number => value / 100

const resolveProgressInput = ({
  stepCount,
  percentages,
  progresses,
}: {
  stepCount: number
  percentages?: ReadonlyArray<number>
  progresses?: ReadonlyArray<number>
}): ReadonlyArray<number> | undefined => {
  if (percentages?.length === stepCount) return percentages.map(percentToProgress)
  if (progresses?.length === stepCount) return progresses
  return undefined
}

const resolveActivationOffsetsPx = (
  stepCount: number,
  provided?: number | ReadonlyArray<number>,
): ReadonlyArray<number> => {
  if (stepCount <= 0) return []

  if (typeof provided === 'number' && Number.isFinite(provided)) {
    return Array.from({ length: stepCount }, () => provided)
  }

  if (Array.isArray(provided)) {
    return Array.from({ length: stepCount }, (_, index) => {
      const value = provided[index]
      return Number.isFinite(value) ? value : 0
    })
  }

  return Array.from({ length: stepCount }, () => 0)
}

const offsetsPxToProgress = (offsetsPx: ReadonlyArray<number>, pathLength: number): number[] =>
  offsetsPx.map((offsetPx) => (pathLength > 0 ? offsetPx / pathLength : 0))

const resolveStepProgresses = (stepCount: number, provided?: ReadonlyArray<number>): number[] => {
  if (stepCount <= 1) return [0]

  const fallback = Array.from({ length: stepCount }, (_, index) => index / (stepCount - 1))
  const base = provided && provided.length === stepCount ? [...provided] : fallback

  const normalized = base.map((value, index) => {
    const fallbackValue = fallback[index] ?? 0
    const candidate = Number.isFinite(value) ? value : fallbackValue
    return clamp01(candidate)
  })

  for (let index = 1; index < normalized.length; index += 1) {
    const current = normalized[index] ?? 0
    const previous = normalized[index - 1] ?? 0
    normalized[index] = Math.max(current, previous)
  }

  return normalized
}

const findActiveStepIndex = (
  progress: number,
  stepThresholds: ReadonlyArray<number>,
  stepActivationOffsets: ReadonlyArray<number>,
): number => {
  let activeIndex = 0

  for (let index = 0; index < stepThresholds.length; index += 1) {
    const threshold = stepThresholds[index] ?? 0
    const activationOffset = stepActivationOffsets[index] ?? 0

    if (progress + activationOffset >= threshold) {
      activeIndex = index
      continue
    }

    break
  }

  return activeIndex
}

export const LandingProcess: React.FC<LandingProcessProps> = ({
  steps,
  image = '/images/placeholders/clinic-placeholder.webp',
  imageAlt = 'Step-by-step process visualization',
  title,
  subtitle,
  stepImages,
  triggerClassName = 'h-[40vh]',
  tailClassName = 'h-[90vh]',
  imageFadeDuration = 0.35,
  curve,
  stepPercentages,
  stepActivationOffsetPx,
  stepProgresses,
  stepTriggerClassNames,
  labelPercentages,
  labelProgresses,
  showGradientBackground = false,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion()
  const resolvedCurve = useMemo<LandingProcessCurveConfig>(() => {
    const curveLabelOffsetX = curve?.labelOffsetPx?.x
    const curveLabelOffsetY = curve?.labelOffsetPx?.y

    const labelOffsetX = isFiniteNumber(curveLabelOffsetX) ? curveLabelOffsetX : DEFAULT_CURVE.labelOffsetPx.x
    const labelOffsetY = isFiniteNumber(curveLabelOffsetY) ? curveLabelOffsetY : DEFAULT_CURVE.labelOffsetPx.y

    return {
      ...DEFAULT_CURVE,
      ...curve,
      labelOffsetPx: { x: labelOffsetX, y: labelOffsetY },
    }
  }, [curve])

  const stepProgressInput = useMemo(
    () =>
      resolveProgressInput({
        stepCount: steps.length,
        percentages: stepPercentages,
        progresses: stepProgresses,
      }),
    [stepPercentages, stepProgresses, steps.length],
  )
  const labelProgressInput = useMemo(
    () =>
      resolveProgressInput({
        stepCount: steps.length,
        percentages: labelPercentages,
        progresses: labelProgresses,
      }) ??
      resolvedCurve.labelProgresses ??
      stepProgressInput,
    [labelPercentages, labelProgresses, resolvedCurve.labelProgresses, stepProgressInput, steps.length],
  )
  const resolvedStepProgresses = useMemo(
    () => resolveStepProgresses(steps.length, stepProgressInput),
    [stepProgressInput, steps.length],
  )
  const resolvedLabelProgresses = useMemo(
    () => resolveStepProgresses(steps.length, labelProgressInput),
    [labelProgressInput, steps.length],
  )
  const resolvedStepTriggerClassNames = useMemo(
    () => stepTriggerClassNames ?? resolvedCurve.stepTriggerClassNames,
    [resolvedCurve.stepTriggerClassNames, stepTriggerClassNames],
  )
  const resolvedStepActivationOffsetsPx = useMemo(
    () => resolveActivationOffsetsPx(steps.length, stepActivationOffsetPx),
    [stepActivationOffsetPx, steps.length],
  )
  const resolvedStepImages = useMemo(
    () =>
      steps.map((step, index) => ({
        key: `${step.step}-${index}`,
        src: stepImages?.[index]?.src ?? image,
        alt: stepImages?.[index]?.alt ?? imageAlt,
        sizes: stepImages?.[index]?.sizes,
        quality: stepImages?.[index]?.quality,
        aiDisclosure: stepImages?.[index]?.aiDisclosure,
      })),
    [image, imageAlt, stepImages, steps],
  )

  const rootRef = useRef<HTMLDivElement | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)
  const pathRef = useRef<SVGPathElement | null>(null)
  const scrollAreaRef = useRef<HTMLDivElement | null>(null)
  const dotRefs = useRef<Array<SVGCircleElement | null>>([])
  const labelRefs = useRef<Array<HTMLDivElement | null>>([])
  const imageRefs = useRef<Array<HTMLDivElement | null>>([])
  const activeIndexRef = useRef(-1)
  const [activeImageIndex, setActiveImageIndex] = useState(0)

  useLayoutEffect(() => {
    const root = rootRef.current
    const svg = svgRef.current
    const path = pathRef.current
    const scrollArea = scrollAreaRef.current

    if (!root || !svg || !path || !scrollArea || steps.length === 0) return
    activeIndexRef.current = -1

    const context = gsap.context(() => {
      const pathLength = path.getTotalLength()
      const stepActivationOffsets = offsetsPxToProgress(resolvedStepActivationOffsetsPx, pathLength)
      const labelOffsetX = resolvedCurve.labelOffsetPx.x
      const labelOffsetY = resolvedCurve.labelOffsetPx.y
      const labelShiftX = prefersReducedMotion ? 0 : resolvedCurve.labelEnterShiftPx

      const updatePositions = () => {
        const viewBox = svg.viewBox.baseVal
        const rect = svg.getBoundingClientRect()
        const scaleX = rect.width / viewBox.width
        const scaleY = rect.height / viewBox.height

        const dotDistances = resolvedStepProgresses.map((progress) => progress * pathLength)
        const labelDistances = resolvedLabelProgresses.map((progress) => progress * pathLength)

        dotDistances.forEach((distance, index) => {
          const dot = dotRefs.current[index]
          if (!dot) return

          const point = path.getPointAtLength(distance)
          dot.setAttribute('cx', point.x.toFixed(2))
          dot.setAttribute('cy', point.y.toFixed(2))
        })

        labelDistances.forEach((distance, index) => {
          const label = labelRefs.current[index]
          if (!label) return

          const point = path.getPointAtLength(distance)
          const xPx = (point.x - viewBox.x) * scaleX
          const yPx = (point.y - viewBox.y) * scaleY

          label.style.left = `${(xPx + labelOffsetX).toFixed(2)}px`
          label.style.top = `${(yPx + labelOffsetY).toFixed(2)}px`
        })
      }

      updatePositions()

      const resizeObserver = new ResizeObserver(() => {
        updatePositions()
        ScrollTrigger.refresh()
      })

      resizeObserver.observe(svg)

      gsap.set(path, {
        strokeDasharray: pathLength,
        strokeDashoffset: prefersReducedMotion ? 0 : pathLength,
      })

      dotRefs.current.forEach((dot) => {
        if (!dot) return
        gsap.set(dot, { scale: 0, opacity: 0, transformOrigin: 'center' })
      })

      labelRefs.current.forEach((label) => {
        if (!label) return
        gsap.set(label, { autoAlpha: 0, x: labelShiftX })
      })

      imageRefs.current.forEach((imageNode, index) => {
        if (!imageNode) return
        gsap.set(imageNode, { autoAlpha: index === 0 ? 1 : 0 })
      })

      const setStepVisibility = (index: number, isVisible: boolean) => {
        const dot = dotRefs.current[index]
        const label = labelRefs.current[index]

        if (dot) gsap.set(dot, { scale: isVisible ? 1 : 0, opacity: isVisible ? 1 : 0 })
        if (label) gsap.set(label, { autoAlpha: isVisible ? 1 : 0, x: isVisible ? 0 : labelShiftX })
      }

      const setActiveImage = (index: number) => {
        setActiveImageIndex(index)
        imageRefs.current.forEach((imageNode, imageIndex) => {
          if (!imageNode) return
          gsap.to(imageNode, {
            autoAlpha: imageIndex === index ? 1 : 0,
            duration: prefersReducedMotion ? 0 : imageFadeDuration,
            ease: 'power2.out',
          })
        })
      }

      const stepThresholds = resolvedStepProgresses.length > 0 ? resolvedStepProgresses : [0]

      const updateActive = (progress: number) => {
        const nextActive = findActiveStepIndex(progress, stepThresholds, stepActivationOffsets)

        if (nextActive === activeIndexRef.current) return

        if (nextActive > activeIndexRef.current) {
          for (let index = activeIndexRef.current + 1; index <= nextActive; index += 1) {
            setStepVisibility(index, true)
          }
        } else {
          for (let index = activeIndexRef.current; index > nextActive; index -= 1) {
            setStepVisibility(index, false)
          }
          setStepVisibility(nextActive, true)
        }

        activeIndexRef.current = nextActive
        setActiveImage(Math.max(nextActive, 0))
      }

      const syncToProgress = (progress: number) => {
        const clampedProgress = clamp01(progress)

        if (!prefersReducedMotion) {
          gsap.set(path, {
            strokeDashoffset: pathLength * (1 - clampedProgress),
          })
        }

        updateActive(clampedProgress)
      }

      const progressTrigger = ScrollTrigger.create({
        trigger: scrollArea,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => syncToProgress(self.progress),
        onRefresh: (self) => syncToProgress(self.progress),
      })

      syncToProgress(progressTrigger.progress)

      return () => {
        resizeObserver.disconnect()
        progressTrigger.kill()
      }
    }, root)

    return () => context.revert()
  }, [
    imageFadeDuration,
    prefersReducedMotion,
    resolvedCurve,
    resolvedStepActivationOffsetsPx,
    resolvedLabelProgresses,
    resolvedStepProgresses,
    steps,
  ])

  if (steps.length === 0) return null

  return (
    <section className="bg-site-canvas py-16 sm:py-20">
      <Container>
        <SectionHeading className="mb-16" title={title} description={subtitle} size="section" align="center" />

        <div className="space-y-10 lg:hidden">
          {resolvedStepImages[0] ? (
            <AiImageDisclosureFrame display={resolvedStepImages[0].aiDisclosure}>
              <div className="relative aspect-[16/11] w-full overflow-hidden rounded-3xl bg-background">
                <Image
                  src={resolvedStepImages[0].src}
                  alt={resolvedStepImages[0].alt}
                  fill
                  sizes={resolvedStepImages[0].sizes ?? '100vw'}
                  quality={resolvedStepImages[0].quality}
                  className="object-cover"
                />
              </div>
            </AiImageDisclosureFrame>
          ) : null}

          <ol className="space-y-5">
            {steps.map((step) => (
              <li key={`mobile-${step.step}`} className="rounded-3xl border border-border/70 bg-white p-5 shadow-sm">
                <div className="flex items-start gap-4">
                  <span className="w-10 shrink-0 text-3xl leading-none font-bold text-foreground tabular-nums">
                    {step.step}.
                  </span>
                  <div className="min-w-0">
                    <Heading as="h3" size="h6" align="left" className="mb-2 text-xl leading-snug text-foreground">
                      {step.title}
                    </Heading>
                    <p className="text-sm leading-7 text-muted-foreground">{step.description}</p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="relative hidden lg:block" ref={rootRef}>
          <div className="sticky top-24">
            <div className="grid gap-12 lg:grid-cols-2">
              <div className="relative z-10">
                {showGradientBackground && (
                  <div className={cn('pointer-events-none absolute z-0 hidden opacity-70 lg:block', 'top-50 left-110')}>
                    <Image
                      src="/images/our-process-gradient.png"
                      alt=""
                      aria-hidden="true"
                      width={1088}
                      height={1685}
                      priority={false}
                      className="h-auto scale-[2.58]"
                    />
                  </div>
                )}

                <AiImageDisclosureFrame display={resolvedStepImages[activeImageIndex]?.aiDisclosure} className="z-10">
                  <div className="relative aspect-576/968 max-h-160 w-full overflow-hidden rounded-3xl bg-background md:max-h-192">
                    {resolvedStepImages.map((stepImage, index) => (
                      <div
                        key={stepImage.key}
                        ref={(node) => {
                          imageRefs.current[index] = node
                        }}
                        className={cn('absolute inset-0 bg-background', index !== 0 && 'invisible opacity-0')}
                      >
                        <Image
                          src={stepImage.src}
                          alt={stepImage.alt}
                          fill
                          sizes={stepImage.sizes ?? '(min-width: 1024px) 50vw, 100vw'}
                          quality={stepImage.quality}
                          className="object-cover"
                        />
                      </div>
                    ))}
                  </div>
                </AiImageDisclosureFrame>
              </div>

              <div className="relative z-10">
                <div className={cn('relative', 'min-h-160')}>
                  <svg
                    ref={svgRef}
                    className={cn(
                      'absolute top-20 left-0 h-full w-24',
                      resolvedCurve.curveClassName ?? DEFAULT_CURVE.curveClassName,
                    )}
                    viewBox={resolvedCurve.viewBox}
                    fill="none"
                    preserveAspectRatio="xMinYMin meet"
                    aria-hidden="true"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      ref={pathRef}
                      d={resolvedCurve.pathD}
                      stroke="currentColor"
                      strokeWidth={resolvedCurve.strokeWidth ?? DEFAULT_CURVE.strokeWidth}
                      vectorEffect="non-scaling-stroke"
                    />
                    {steps.map((step, index) => (
                      <circle
                        key={`${step.step}-${index}`}
                        ref={(node) => {
                          dotRefs.current[index] = node
                        }}
                        r={resolvedCurve.dotRadius ?? DEFAULT_CURVE.dotRadius}
                        className={resolvedCurve.dotClassName ?? DEFAULT_CURVE.dotClassName}
                      />
                    ))}
                  </svg>

                  {steps.map((step, index) => (
                    <div
                      key={`${step.step}-label-${index}`}
                      ref={(node) => {
                        labelRefs.current[index] = node
                      }}
                      className="absolute max-w-md -translate-y-1/2 opacity-0"
                      aria-hidden="true"
                    >
                      <div className="flex flex-row items-start gap-4">
                        <span className="w-14 shrink-0 text-5xl leading-none font-bold text-foreground tabular-nums">
                          {step.step}.
                        </span>
                        <div className="flex min-w-0 flex-col pt-1">
                          <Heading as="h3" size="h6" align="left" className="mb-2 text-xl leading-snug text-foreground">
                            {step.title}
                          </Heading>
                          <p className="text-md leading-relaxed text-muted-foreground">{step.description}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div aria-hidden="true" className="pt-8" ref={scrollAreaRef}>
            {steps.map((step, index) => (
              <div
                key={`${step.step}-trigger-${index}`}
                className={resolvedStepTriggerClassNames?.[index] ?? triggerClassName}
              />
            ))}
            <div className={tailClassName} />
          </div>
        </div>

        <ol className="sr-only">
          {steps.map((step) => (
            <li key={step.step}>
              {step.step}. {step.title}. {step.description}
            </li>
          ))}
        </ol>
      </Container>
    </section>
  )
}
