import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getPageDataSource, isDemoDataPage } from '../src/components/app/pageDataSource.js'

test('API-backed workspace pages are classified as live data', () => {
  for (const path of [
    '/app/monitors',
    '/app/incidents',
    '/app/alert-channels',
    '/app/analytics',
    '/app/ai-intelligence',
  ]) {
    assert.equal(getPageDataSource(path), 'live', path)
    assert.equal(isDemoDataPage(path), false, path)
  }
})

test('hardcoded and browser-local workspace pages retain demo labels', () => {
  for (const path of ['/app', '/app/overview', '/app/team', '/app/settings']) {
    assert.equal(getPageDataSource(path), 'demo', path)
    assert.equal(isDemoDataPage(path), true, path)
  }
})

test('unclassified workspace routes default to demo labels', () => {
  assert.equal(getPageDataSource('/app/unknown'), 'demo')
})
