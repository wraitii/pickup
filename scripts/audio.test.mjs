import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, unlink, rmdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createModels, Type } from '@earendil-works/pi-ai'
import { Agent } from '@earendil-works/pi-agent-core'
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter'
import { audioDetails, supportsAudio, takeAudio, withAudio } from '../src/agent/audio.ts'
import { localStream, localModel, LOCAL_RELAY } from '../src/agent/local.ts'
import { encodeWav } from '../src/music/wav.ts'

const wav = encodeWav([new Float32Array([1, 0]), new Float32Array([0, -1])], 44100)
const bytes = Buffer.from(await wav.arrayBuffer())
const data = bytes.toString('base64')

test('MiMo receives WAVs once in a user message following tool results', async () => {
  const models = createModels()
  models.setProvider(openrouterProvider())
  const model = models.getModel('openrouter', 'xiaomi/mimo-v2.6-pro')
  assert.ok(supportsAudio(model))
  assert.ok(!supportsAudio(models.getModel('openrouter', 'anthropic/claude-sonnet-5')))
  const context = { messages: [
    { role: 'user', content: 'listen', timestamp: 1 },
    { role: 'assistant', content: [{ type: 'toolCall', id: 'a', name: 'listen_audio', arguments: {} }],
      model: model.id, provider: model.provider, api: model.api, stopReason: 'toolUse', usage: { totalTokens: 0 }, timestamp: 2 },
    { role: 'toolResult', toolName: 'listen_audio', toolCallId: 'a', content: [{ type: 'text', text: 'preview' }],
      details: await audioDetails(wav), isError: false, timestamp: 3 },
  ] }
  assert.ok(!JSON.stringify(context).includes(data))
  const clips = takeAudio(context)
  assert.deepEqual(takeAudio(context), [])
  let messages
  const result = await models.streamSimple(model, context, {
    apiKey: 'test-key', onPayload: withAudio(clips),
    fetch: async (_, init) => {
      messages = JSON.parse(init.body).messages
      return new Response('data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    },
  }).result()
  assert.ok(messages, result.errorMessage)
  assert.equal(messages.at(-2).role, 'tool')
  assert.equal(messages.at(-1).role, 'user')
  assert.deepEqual(messages.at(-1).content.at(-1), { type: 'input_audio', input_audio: { format: 'wav', data } })
})

test('Local agent delivers audio as JSON or a private WAV file', { timeout: 10000 }, async t => {
  const env = { ...process.env, PICKUP_BAND_PORT: String(20000 + process.pid % 30000) }
  const server = spawn(process.execPath, ['scripts/band.mjs', 'serve'], { env })
  t.after(() => server.kill())
  await once(server.stdout, 'data')
  const call = async (...args) => (await promisify(execFile)(process.execPath, ['scripts/band.mjs', ...args], { env })).stdout.trim()
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = (url, opts) => original(url.replace(LOCAL_RELAY, 'http://127.0.0.1:' + env.PICKUP_BAND_PORT), opts)
  const agent = new Agent({
    initialState: { model: localModel, systemPrompt: 'Test band', tools: [{
      name: 'listen_audio', label: 'Listen', description: 'preview', parameters: Type.Object({}),
      execute: async () => ({ content: [{ type: 'text', text: 'preview' }], details: await audioDetails(wav) }),
    }] },
    streamFn: localStream,
  })
  const done = agent.prompt('listen')
  assert.equal(await call('wait'), 'listen')
  assert.match(await call('system'), /Test band/)
  const json = JSON.parse(await call('tool', '--json', 'listen_audio', '{}'))
  assert.deepEqual(json.content[1], { type: 'audio', mimeType: 'audio/wav', data })
  const out = await call('tool', 'listen_audio', '{}')
  const file = out.match(/\[audio saved to (.*\.wav)\]/)[1]
  assert.deepEqual(await readFile(file), bytes)
  await unlink(file)
  await rmdir(dirname(file))
  await call('say', 'done')
  await done
  assert.ok(!JSON.stringify(agent.state.messages).includes(data))
})
