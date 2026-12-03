export function readDemoValue(key, fallback) {
  try {
    const value = window.localStorage.getItem(`veyra-demo-${key}`)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

export function writeDemoValue(key, value) {
  window.localStorage.setItem(`veyra-demo-${key}`, JSON.stringify(value))
}
