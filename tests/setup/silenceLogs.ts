const SHOW_LOGS = (process.env.TEST_SHOW_LOGS || '').toLowerCase() === 'true' || process.env.TEST_SHOW_LOGS === '1'

type OriginalConsole = {
  log: typeof console.log
  info: typeof console.info
  warn: typeof console.warn
  error: typeof console.error
  debug: typeof console.debug
  trace: typeof console.trace
  dir?: typeof console.dir
}

type GlobalHolder = {
  __originalConsole?: OriginalConsole
}

const globalHolder = globalThis as unknown as GlobalHolder

if (!SHOW_LOGS) {
  globalHolder.__originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
    trace: console.trace,
    dir: console.dir,
  }

  console.log = () => {}
  console.info = () => {}
  console.warn = () => {}
  console.debug = () => {}
  console.trace = () => {}
  if (typeof console.dir === 'function') console.dir = () => {}
}

export function restoreConsole() {
  const orig = globalHolder.__originalConsole
  if (!orig) return
  console.log = orig.log
  console.info = orig.info
  console.warn = orig.warn
  console.error = orig.error
  console.debug = orig.debug
  console.trace = orig.trace
  if (orig.dir) console.dir = orig.dir
  delete globalHolder.__originalConsole
}
