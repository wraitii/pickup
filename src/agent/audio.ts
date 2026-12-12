import type { Context, Model } from '@earendil-works/pi-ai'

// pi's model catalog only describes text and image inputs.
export function supportsAudio(model: Model<any>) {
  return model.provider === 'local' ||
    (model.provider === 'openrouter' && model.api === 'openai-completions' && model.id === 'xiaomi/mimo-v2.6-pro')
}

// Keep audio out of the transcript, including on cancellation. pi passes the
// tool's details object through to the next request.
const previews = new WeakMap<object, string>()

export async function audioDetails(wav: Blob) {
  const bytes = new Uint8Array(await wav.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  }
  const details = {}
  previews.set(details, btoa(binary))
  return details
}

export function takeAudio(context: Context) {
  const clips: string[] = []
  for (let i = context.messages.length - 1; i >= 0; i--) {
    const m = context.messages[i]
    if (m.role !== 'toolResult') break
    if (!m.details || typeof m.details !== 'object') continue
    const data = previews.get(m.details)
    if (data) {
      clips.unshift(data)
      previews.delete(m.details)
    }
  }
  return clips
}

// Chat completions accepts input_audio in user messages. Keep the tool
// results contiguous and attach their WAVs in call order after the batch.
export function withAudio(clips: string[]) {
  return (payload: any) => {
    payload.messages.push({
      role: 'user',
      content: [
        { type: 'text', text: 'Pickup listen_audio results in call order:' },
        ...clips.map(data => ({ type: 'input_audio', input_audio: { format: 'wav', data } })),
      ],
    })
  }
}
