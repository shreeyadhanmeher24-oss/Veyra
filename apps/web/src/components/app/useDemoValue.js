import { useState } from 'react'
import { readDemoValue, writeDemoValue } from './demoState.js'

export function useDemoValue(key, initialValue) {
  const [value, setValue] = useState(() => readDemoValue(key, initialValue))
  function updateValue(next) {
    setValue((current) => {
      const resolved = typeof next === 'function' ? next(current) : next
      writeDemoValue(key, resolved)
      return resolved
    })
  }
  return [value, updateValue]
}
