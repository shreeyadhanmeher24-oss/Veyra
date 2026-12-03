import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isPublicAddress } from '../src/monitoring/ipAddress.js'

test('public address policy allows global unicast and rejects non-public IPv4 ranges', () => {
  assert.equal(isPublicAddress('93.184.216.34'), true)
  for (const address of [
    '0.0.0.0',
    '10.2.3.4',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.0.2.4',
    '192.168.1.1',
    '198.18.0.1',
    '203.0.113.8',
    '224.0.0.1',
    '255.255.255.255',
  ]) assert.equal(isPublicAddress(address), false, address)
})

test('public address policy only permits globally routable IPv6 unicast', () => {
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true)
  for (const address of [
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '64:ff9b::a00:1',
    '2001:db8::1',
    '2002::1',
    'fc00::1',
    'fe80::1',
    'ff02::1',
  ]) assert.equal(isPublicAddress(address), false, address)
})
