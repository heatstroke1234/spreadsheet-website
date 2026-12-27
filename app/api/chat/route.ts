import { createClient } from "@/lib/supabase/server";
import { createPeriodService } from "@/app/protected/transaction-manager/periodService";
import { buildChatTools } from "./tools";
import { buildSystemPrompt } from "./prompt";
import { createAnthropicClient } from "./anthropic-client";
import { DEFAULT_CHAT_MODEL_SELECTION, classifyModel, isChatModelSelection } from "./models";
import { buildChatRequestParams } from "./request-params";
import type { ChatRequestBody, ChatStreamEvent } from "./types";

// Amplify cuts a request off at about 30 seconds and, because it buffers the response, the
// user would get nothing at all. Stop just before that and send whatever has been written.
const TIME_LIMIT_MS = 27_000;

export async function POST(request: Request) {
  const startedAt = Date.now();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;

  if (!userId) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  let body: ChatRequestBody;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return new Response(JSON.stringify({ error: "messages must be a non-empty array" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Never trust the client's model string directly — validate against the allow-list so
  // an arbitrary/unsupported model id (or selection) can't be smuggled into the request.
  const selection = isChatModelSelection(body.model) ? body.model : DEFAULT_CHAT_MODEL_SELECTION;
  const lastUserMessage = [...body.messages].reverse().find((m) => m.role === "user");
  const model = selection === "auto" ? classifyModel(lastUserMessage?.content ?? "") : selection;

  const periodService = createPeriodService(supabase, userId);
  const tools = buildChatTools(periodService);
  const system = buildSystemPrompt(body.currentPeriodId);

  const client = createAnthropicClient();
  const abort = new AbortController();
  const runner = client.beta.messages.toolRunner(
    buildChatRequestParams({ model, tools, system, messages: body.messages }),
    { signal: abort.signal }
  );

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => {
        if (closed) return;
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      const close = () => {
        clearTimeout(timer);
        if (closed) return;
        closed = true;
        controller.close();
      };

      // Closes the response itself rather than waiting for the abort to unwind the loop
      // below, which could be held up by a slow tool call.
      timer = setTimeout(() => {
        console.warn(`[chat] time limit reached: model=${model}`);
        send({
          type: "error",
          message: "This answer took too long and was stopped, so anything shown above may be incomplete. Try a narrower question.",
        });
        close();
        abort.abort();
      }, Math.max(0, TIME_LIMIT_MS - (Date.now() - startedAt)));

      try {
        send({ type: "model_selected", model });

        let firstTurn = true;
        for await (const messageStream of runner) {
          // Each iteration is a separate API turn (the tool runner re-calls Claude after
          // sending tool results back). Text in a later turn is a fresh reply, not a
          // continuation of the previous turn's sentence — flag the boundary so the
          // client can insert a paragraph break instead of gluing them together.
          if (!firstTurn) {
            send({ type: "turn_break" });
          }
          firstTurn = false;

          for await (const event of messageStream) {
            if (
              event.type === "content_block_start" &&
              (event.content_block.type === "tool_use" || event.content_block.type === "server_tool_use")
            ) {
              // server_tool_use covers Anthropic-hosted tools like web_search, which run
              // server-side rather than through our own tool-runner dispatch.
              send({ type: "tool_start", name: event.content_block.name });
            } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
              send({ type: "text_delta", text: event.delta.text });
            }
          }

          // A refusal is a normal 200 with stop_reason "refusal", not a thrown error — it
          // can land before any output or mid-stream after partial text. Reaching here
          // means the whole fallback chain (if any) declined; the client discards the
          // partial text rather than presenting it as a complete answer.
          const finalMessage = await messageStream.finalMessage();
          if (finalMessage.stop_reason === "refusal") {
            const details = finalMessage.stop_details;
            const category = details?.type === "refusal" ? details.category : null;
            console.warn(`[chat] refusal from ${finalMessage.model}: category=${category ?? "none"}`);
            send({
              type: "refusal",
              message: "I can't help with that request. Try rephrasing it, or ask about your periods, cards, or spending.",
            });
            return;
          }
        }
        send({ type: "done" });
      } catch (error) {
        // Already answered: this is the abort above, or the user closing the chat.
        if (closed) return;
        console.error("Chat route error:", error);
        send({ type: "error", message: "Something went wrong. Please try again." });
      } finally {
        close();
      }
    },
    cancel() {
      closed = true;
      clearTimeout(timer);
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
