import { isIP } from 'node:net'

function parseIpv4(address) {
  if (isIP(address) !== 4) return null
  return address.split('.').reduce((value, part) => (value << 8n) | BigInt(part), 0n)
}

function parseIpv6(address) {
  if (isIP(address) !== 6 || address.includes('%')) return null
  let input = address.toLowerCase()

  const embeddedIpv4 = input.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (embeddedIpv4) {
    const ipv4 = parseIpv4(embeddedIpv4[1])
    if (ipv4 === null) return null
    const high = Number((ipv4 >> 16n) & 0xffffn).toString(16)
    const low = Number(ipv4 & 0xffffn).toString(16)
    input = input.replace(embeddedIpv4[1], `${high}:${low}`)
  }

  const halves = input.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - left.length - right.length
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null

  const words = [...left, ...Array(missing).fill('0'), ...right]
  if (words.length !== 8 || words.some((word) => !/^[0-9a-f]{1,4}$/.test(word))) return null
  return words.reduce((value, word) => (value << 16n) | BigInt(`0x${word}`), 0n)
}

function inCidr(value, base, bits, prefix) {
  const shift = BigInt(bits - prefix)
  return value >> shift === base >> shift
}

const IPV4_NON_PUBLIC_RANGES = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.31.196.0', 24],
  ['192.52.193.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['192.175.48.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].map(([base, prefix]) => [parseIpv4(base), prefix])

const IPV6_NON_PUBLIC_RANGES = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2001:2::', 48],
  ['2002::', 16],
  ['3fff::', 20],
].map(([base, prefix]) => [parseIpv6(base), prefix])

export function isPublicAddress(address) {
  const family = isIP(address)
  if (family === 4) {
    const value = parseIpv4(address)
    return !IPV4_NON_PUBLIC_RANGES.some(([base, prefix]) => inCidr(value, base, 32, prefix))
  }

  if (family === 6) {
    const value = parseIpv6(address)
    if (value === null || !inCidr(value, parseIpv6('2000::'), 128, 3)) return false
    return !IPV6_NON_PUBLIC_RANGES.some(([base, prefix]) => inCidr(value, base, 128, prefix))
  }

  return false
}
