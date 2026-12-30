import assert from 'node:assert/strict'
import { test } from 'node:test'

// The example's service worker, with a browser of two tabs in place of its own.
type Said = { run: string | null; body?: ArrayBuffer | null }
const heard: Record<string, Said[]> = { one: [], two: [] }
const tab = (id: string) => ({
  id,
  postMessage(said: Said, [port]: MessagePort[]) {
    heard[id]!.push(said)
    if (said.run !== null && said.run !== id) return port!.postMessage(null)
    port!.onmessage = ({ data }: MessageEvent<Said>) => {
      heard[id]!.push(data)
      port!.postMessage({ status: 200, type: 'text/plain', body: `from ${id}` })
      port!.close()
    }
    port!.postMessage('here')
  },
})
const listeners: Record<string, (event: object) => void> = {}
Object.assign(globalThis, {
  self: {
    location: { origin: 'https://example.test' },
    clients: { matchAll: async () => [tab('one'), tab('two')] },
    addEventListener: (name: string, listener: (event: object) => void) => {
      listeners[name] = listener
    },
  },
})
await import('../../example/worker')

async function ask(clientId: string, path: string, init?: RequestInit): Promise<string> {
  for (const said of Object.values(heard)) said.length = 0
  let answer: Promise<Response> | undefined
  listeners['fetch']!({
    clientId,
    request: new Request(`https://example.test${path}`, init),
    respondWith: (made: Promise<Response>) => {
      answer = made
    },
  })
  return (await answer!).text()
}

test('what a visitor adds reaches only the tab that holds it', async () => {
  assert.equal(
    await ask('two', '/api/scan', {
      method: 'POST',
      body: 'a scan',
      headers: { 'x-egret': 'two' },
    }),
    'from two',
  )
  assert.equal(Buffer.from(heard['two']![1]!.body!).toString(), 'a scan')
  assert.deepEqual(heard['one'], [{ run: 'two' }])
})
test('a link opened in another tab is answered by the tab that made it', async () => {
  assert.equal(await ask('', '/files/print.pdf?run=one'), 'from one')
  assert.deepEqual(heard['two'], [{ run: 'one' }])
})
test('a tab that asks which run it holds asks no other tab', async () => {
  assert.equal(await ask('two', '/api/run'), 'from two')
  assert.deepEqual(heard['one'], [])
})
