import { envSchema } from 'env-schema'
import { Type, type Static } from 'typebox'

const Env = Type.Object({
  PORT: Type.Integer({ default: 3000 }),
  HOST: Type.String({ default: '127.0.0.1' }),
  LOG_LEVEL: Type.String({ default: 'info' }),
  ALLOWED_ORIGINS: Type.String({ default: '' }),
  // adresses des relais de confiance, séparées par des virgules ; vide : aucun
  TRUST_PROXY: Type.String({ default: '' }),
  ASSISTANT_CONFIG: Type.String({ default: 'config/assistant.json' }),
  // adresse du site vue par le navigateur : liens envoyés, retour de Google et Microsoft, contrôle d'origine
  PUBLIC_URL: Type.String({ default: 'http://localhost:5173' }),
  // au-delà, la conversion ou le découpage d'un document est arrêté
  CONVERSION_TIMEOUT_SECONDS: Type.Integer({ minimum: 1, maximum: 600, default: 30 }),
  // questions des visiteurs et réponses supprimées au-delà ; 0 : jamais
  QUESTION_RETENTION_DAYS: Type.Integer({ minimum: 0, maximum: 3650, default: 90 }),
  // passage de cette suppression : tous les N jours, à cette heure UTC
  QUESTION_CLEANUP_EVERY_DAYS: Type.Integer({ minimum: 1, maximum: 31, default: 1 }),
  QUESTION_CLEANUP_TIME_UTC: Type.String({ pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$', default: '01:00' }),
  // connexions externes : désactivées par défaut, seul l'e-mail et le mot de passe sont proposés
  GOOGLE_LOGIN: Type.Boolean({ default: false }),
  GOOGLE_CLIENT_ID: Type.String({ default: '' }),
  GOOGLE_CLIENT_SECRET: Type.String({ default: '' }),
  MICROSOFT_LOGIN: Type.Boolean({ default: false }),
  MICROSOFT_CLIENT_ID: Type.String({ default: '' }),
  MICROSOFT_CLIENT_SECRET: Type.String({ default: '' }),
  MICROSOFT_TENANT: Type.String({ default: 'common', minLength: 1 }),
  SMTP_URL: Type.String({ default: '' }),
  MAIL_FROM: Type.String({ default: '' }),
  PWNED_PASSWORDS_CHECK: Type.Boolean({ default: true }),
  DATABASE_URL: Type.String({ minLength: 1 }),
  OPENAI_API_KEY: Type.String({ minLength: 1 }),
  OPENAI_BASE_URL: Type.String({ default: '' }),
  LLM_API: Type.String({ enum: ['responses', 'chat'], default: 'responses' }),
  LLM_MODEL: Type.String({ minLength: 1 }),
  EMBEDDING_MODEL: Type.String({ minLength: 1 }),
  EMBEDDING_DIMS: Type.Integer({ minimum: 1, maximum: 2000, default: 1024 }),
  RERANK_URL: Type.String({ default: '' }),
  RERANK_MODEL: Type.String({ default: '' }),
  RERANK_API_KEY: Type.String({ default: '' }),
})
export type Config = Static<typeof Env>

export function loadConfig(env: Record<string, unknown> = process.env): Config {
  const config = envSchema<Config>({ schema: Env, data: env, env: false })
  // « true » ferait confiance à toute la chaîne X-Forwarded-For, que le visiteur peut écrire lui-même
  if (config.TRUST_PROXY === 'true') throw new Error('TRUST_PROXY expects the proxy address, for example 127.0.0.1')
  const url = new URL(config.PUBLIC_URL)
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('PUBLIC_URL must use https: passwords and sessions would travel in clear text')
  }
  for (const name of ['GOOGLE', 'MICROSOFT'] as const) {
    if (config[`${name}_LOGIN`] && !(config[`${name}_CLIENT_ID`] && config[`${name}_CLIENT_SECRET`])) {
      throw new Error(`${name}_CLIENT_ID and ${name}_CLIENT_SECRET are required with ${name}_LOGIN=true`)
    }
  }
  if (config.OPENAI_BASE_URL && !/^https?:\/\/[^/]/i.test(config.OPENAI_BASE_URL)) {
    throw new Error('OPENAI_BASE_URL must be a full address such as https://example.com/v1, or empty to use OpenAI')
  }
  if (config.SMTP_URL && !config.MAIL_FROM) throw new Error('MAIL_FROM is required with SMTP_URL')
  return { ...config, PUBLIC_URL: url.origin, TRUST_PROXY: config.TRUST_PROXY === 'false' ? '' : config.TRUST_PROXY }
}
