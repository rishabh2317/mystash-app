import { importProviderFetch } from '../user-import/workContext';
import OpenAI from 'openai';
import { getEnv } from '../env';

export function createOpenAIClient(): OpenAI {
  const key = getEnv('OPENAI_API_KEY');
  if (!key) {
    throw new Error('OPENAI_API_KEY is not set');
  }
  return new OpenAI({ apiKey: key, maxRetries:0, fetch: importProviderFetch });
}

export function defaultOpenAiModel(): string {
  return getEnv('OPENAI_MODEL') ?? 'gpt-4o-mini';
}
