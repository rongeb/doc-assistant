export interface StreamEvent { name: string; data: unknown }

/** Lit un flux SSE reçu par fetch (EventSource ne sait pas envoyer de POST). */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader()
  let buffer = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) return
    buffer += value
    const blocks = buffer.split('\n\n')
    buffer = blocks.pop()!            // dernier bloc peut-être incomplet
    for (const block of blocks) {
      const name = /^event: (.+)$/m.exec(block)?.[1]
      const data = /^data: (.*)$/m.exec(block)?.[1]
      if (name && data !== undefined) yield { name, data: JSON.parse(data) }
    }
  }
}
