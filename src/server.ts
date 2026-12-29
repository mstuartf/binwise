import { createWorkersAI } from "workers-ai-provider";
import { routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  pruneMessages,
  stepCountIs,
  streamText
} from "ai";
import { systemPrompt } from "./prompt";
import { createCouncilTools } from "./tools/councils";
import { createWebTools } from "./tools/web";

// Must accept image input and support tool calling.
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const DEFAULT_MAX_STEPS = 10;

export class ChatAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 100;

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const workersai = createWorkersAI({ binding: this.env.AI });
    const maxSteps = parseMaxSteps(this.env.MAX_STEPS);

    const result = streamText({
      model: workersai(MODEL, { sessionAffinity: this.sessionAffinity }),
      system: systemPrompt(new Date()),
      // Drop old reasoning and tool results (fetched pages are large) from
      // earlier turns; the model's answers to those turns are kept.
      messages: pruneMessages({
        messages: await convertToModelMessages(this.messages),
        toolCalls: "before-last-2-messages",
        reasoning: "before-last-message"
      }),
      tools: {
        ...createCouncilTools(this.env),
        ...createWebTools(this.env)
      },
      stopWhen: stepCountIs(maxSteps),
      // On the last allowed step, withhold tools so the model has to answer
      // with what it has instead of stopping mid-search.
      prepareStep: ({ stepNumber }) =>
        stepNumber >= maxSteps - 1 ? { toolChoice: "none" } : {},
      // Tool errors (including inputs that fail schema validation) go back to
      // the model rather than being thrown, so log them for observability.
      onStepFinish: ({ content }) => {
        for (const part of content) {
          if (part.type === "tool-error") {
            console.error("tool error", {
              tool: part.toolName,
              error:
                part.error instanceof Error
                  ? part.error.message
                  : String(part.error)
            });
          }
        }
      },
      onError: ({ error }) => {
        console.error("streamText error", {
          error: error instanceof Error ? error.message : String(error)
        });
      },
      abortSignal: options?.abortSignal
    });

    return result.toUIMessageStreamResponse();
  }
}

function parseMaxSteps(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_STEPS;
}

export default {
  async fetch(request: Request, env: Env) {
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
