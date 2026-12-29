import { expect, waitFor, within } from 'storybook/test'

export async function assertHeroMedia(hero: HTMLElement, mediaAlt: string, playbackRate = 1) {
  const canvas = within(hero)
  const poster = canvas.getByAltText<HTMLImageElement>(mediaAlt)
  await poster.decode()
  await expect(poster).toBeVisible()
  await expect(poster.naturalWidth).toBeGreaterThan(0)
  await expect(canvas.queryByTestId('hero-video-placeholder')).not.toBeInTheDocument()

  await waitFor(async () => {
    const clip = hero.querySelector('video')
    if (!clip) return
    await expect(clip.currentTime).toBeGreaterThan(0)
    await expect(clip.muted).toBe(true)
    await expect(clip.loop).toBe(true)
    await expect(clip.playbackRate).toBe(playbackRate)
  })
}
