import { streamText, type LanguageModel } from 'ai'

export interface WriteRequest { instructions: string; message: string; signal?: AbortSignal }
export interface Draft {
  text: AsyncIterable<string>
  /** À attendre une fois le texte entièrement lu. */
  usage(): Promise<{ tokensIn?: number; tokensOut?: number }>
}
export interface Writer { name: string; write(request: WriteRequest): Draft }

export function createWriter(model: LanguageModel, name: string): Writer {
  return {
    name,
    write({ instructions, message, signal }) {
      // textStream s'arrête sans rien lever en cas de panne du fournisseur : on relève l'erreur nous-mêmes
      let error: unknown
      const stream = streamText({
        model,
        instructions,
        messages: [{ role: 'user', content: message }],
        temperature: 0.1,
        maxOutputTokens: 800,
        abortSignal: signal,
        onError: (e) => { error = e.error },
      })

      async function* read() {
        yield* stream.textStream
        if (error) throw error
      }
      return {
        text: read(),
        async usage() {
          const usage = await stream.usage
          return { tokensIn: usage.inputTokens, tokensOut: usage.outputTokens }
        },
      }
    },
  }
}
