import closeWithGrace from 'close-with-grace'
import { createApp } from './app.ts'
import { loadAssistant } from './assistant.ts'
import { loadConfig } from './config.ts'
import { loggerOptions } from './logger.ts'

const config = loadConfig()
const app = await createApp({
  config,
  assistant: await loadAssistant(config.ASSISTANT_CONFIG),
  logger: loggerOptions(config.LOG_LEVEL),
})

closeWithGrace({ delay: 10_000 }, async ({ signal, err }) => {
  if (err) app.log.error({ err }, 'Shutting down after an error')
  else app.log.info({ signal }, 'Shutdown requested')
  await app.close()
})

await app.listen({ port: config.PORT, host: config.HOST })
