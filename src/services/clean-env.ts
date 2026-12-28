// @ai-sdk/openai lit cette variable dès son chargement et s'arrête si elle est présente mais vide,
// comme dans .env.example. À importer avant lui.
if (process.env.OPENAI_BASE_URL?.trim() === '') delete process.env.OPENAI_BASE_URL
