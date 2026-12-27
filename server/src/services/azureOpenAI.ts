/**
 * Minimal Azure OpenAI client, shared by every AI feature.
 *
 * Settings (AI features stay switched off while any of them is empty):
 *   AZURE_OPENAI_ENDPOINT    https://<resource>.openai.azure.com
 *   AZURE_OPENAI_API_KEY
 *   AZURE_OPENAI_DEPLOYMENT  the name of your model deployment
 */
import { HttpError } from "../utils/http";

export type ChatPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export type ChatMessage = { role: "system" | "user"; content: string | ChatPart[] };

const TIMEOUT_MS = 45_000;

function settings() {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT?.trim().replace(/\/+$/, "");
  const apiKey = process.env.AZURE_OPENAI_API_KEY?.trim();
  const deployment = process.env.AZURE_OPENAI_DEPLOYMENT?.trim();
  return endpoint && apiKey && deployment ? { endpoint, apiKey, deployment } : null;
}

export const isAiConfigured = () => settings() !== null;

/**
 * Asks the model for JSON matching `schema` (a strict JSON Schema: every
 * property required, additionalProperties false). Throws HttpError with a
 * message that is safe to show to users.
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  options: { name: string; schema: object; maxTokens?: number }
): Promise<T> {
  const config = settings();
  if (!config) throw new HttpError(503, "AI help is not available yet");

  let response: Awaited<ReturnType<typeof fetch>>;
  let data: any;
  try {
    response = await fetch(`${config.endpoint}/openai/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": config.apiKey },
      body: JSON.stringify({
        model: config.deployment,
        messages,
        max_completion_tokens: options.maxTokens ?? 4000,
        response_format: {
          type: "json_schema",
          json_schema: { name: options.name, strict: true, schema: options.schema },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await response.json().catch(() => null);
  } catch (err) {
    console.error("Azure OpenAI request failed:", (err as Error).message);
    throw new HttpError(502, "AI help could not be reached. Please try again.");
  }

  const choice = data?.choices?.[0];
  if (
    data?.error?.code === "content_filter" ||
    choice?.finish_reason === "content_filter" ||
    choice?.message?.refusal
  ) {
    throw new HttpError(422, "AI help can't work with that. Please try something different.");
  }
  if (!response.ok) {
    // Never log the prompt: it contains people's private messages.
    console.error("Azure OpenAI error:", response.status, data?.error?.code, data?.error?.message);
    throw response.status === 429
      ? new HttpError(429, "AI help is busy. Please try again in a minute.")
      : new HttpError(502, "AI help is having trouble. Please try again.");
  }
  try {
    return JSON.parse(choice.message.content) as T;
  } catch {
    console.error("Azure OpenAI returned unusable output:", choice?.finish_reason);
    throw new HttpError(502, "AI help is having trouble. Please try again.");
  }
}
