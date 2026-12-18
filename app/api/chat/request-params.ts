import type Anthropic from "@anthropic-ai/sdk";
import type { BetaRunnableTool } from "@anthropic-ai/sdk/lib/tools/BetaRunnableTool";
import { CHAT_MODELS, type ChatModelId } from "./models";
import type { ChatMessage } from "./types";

/**
 * The exact tool-runner request the chat route sends for a given model. Shared by
 * route.ts and the routing eval (eval/chat-routing/) so the eval measures what
 * production actually sends rather than a hand-copied approximation.
 */
export function buildChatRequestParams({
  model,
  tools,
  system,
  messages,
}: {
  model: ChatModelId;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  tools: BetaRunnableTool<any>[];
  system: string;
  messages: ChatMessage[];
}) {
  const modelConfig = CHAT_MODELS.find((m) => m.id === model)!;

  return {
    model,
    max_tokens: 8000,
    // Some models (e.g. Haiku 4.5) reject adaptive thinking / output_config.effort with a
    // 400. Only attach them for models known to support them.
    ...(modelConfig.supportsAdaptiveThinking
      ? { thinking: { type: "adaptive" as const }, output_config: { effort: "medium" as const } }
      : {}),
    // Server-side refusal fallback: if a safety classifier declines the request, the API
    // re-runs it on a fallback model inside the same call (routed by refusal category),
    // so the user still gets an answer. Not every model supports it — see models.ts.
    ...(modelConfig.supportsServerSideFallback
      ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const }
      : {}),
    system,
    // Dynamic filtering (web_search_20260318) improves result accuracy/token efficiency
    // but 400s on some models (e.g. Haiku 4.5) — fall back to the basic
    // web_search_20250305 variant there. Anthropic runs the search server-side either
    // way; capped at 3 uses per message to bound cost/latency for a single question.
    tools: [
      ...tools,
      {
        type: modelConfig.supportsDynamicWebSearch ? ("web_search_20260318" as const) : ("web_search_20250305" as const),
        name: "web_search" as const,
        max_uses: 3,
      },
    ],
    messages: messages as Anthropic.Beta.BetaMessageParam[],
    stream: true as const,
  };
}
