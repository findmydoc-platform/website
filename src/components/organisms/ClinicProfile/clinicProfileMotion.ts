export function clinicMotionPreference() {
  return window.matchMedia('(prefers-reduced-motion: reduce)')
}

export function cancelClinicMotionOnReduce(cancel: () => void, preference = clinicMotionPreference()) {
  const onChange = (event: MediaQueryListEvent) => {
    if (event.matches) cancel()
  }
  preference.addEventListener('change', onChange)
  return () => preference.removeEventListener('change', onChange)
}
