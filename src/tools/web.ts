import { tool } from "ai";
import { z } from "zod";

const SEARCH_RESULT_COUNT = 8;
const FETCH_TIMEOUT_MS = 10_000;
// Keeps a single page from filling the model's context window
const MAX_PAGE_CHARS = 15_000;

interface BraveWebResult {
  title?: string;
  url?: string;
  description?: string;
}

export function createWebTools(env: Env) {
  return {
    web_search: tool({
      description:
        "Search the web. Returns a list of pages with title, URL and snippet. Use web_fetch to read a page in full.",
      inputSchema: z.object({
        query: z.string().describe("The search query")
      }),
      execute: async ({ query }) => {
        const url = new URL("https://api.search.brave.com/res/v1/web/search");
        url.searchParams.set("q", query);
        url.searchParams.set("count", String(SEARCH_RESULT_COUNT));
        url.searchParams.set("country", "GB");

        const res = await fetch(url, {
          headers: {
            Accept: "application/json",
            "X-Subscription-Token": env.BRAVE_API_KEY
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
        });
        if (!res.ok) {
          return { error: `Search failed with HTTP ${res.status}` };
        }

        const data = (await res.json()) as {
          web?: { results?: BraveWebResult[] };
        };
        const results = (data.web?.results ?? []).map((r) => ({
          title: stripTags(r.title ?? ""),
          url: r.url ?? "",
          snippet: stripTags(r.description ?? "")
        }));
        return { results };
      }
    }),

    web_fetch: tool({
      description:
        "Fetch a web page and return its text content. Only HTML and plain-text pages are supported.",
      inputSchema: z.object({
        url: z.string().describe("The full http(s) URL to fetch")
      }),
      execute: async ({ url }) => {
        let target: URL;
        try {
          target = new URL(url);
        } catch {
          return { error: "Invalid URL" };
        }
        if (target.protocol !== "https:" && target.protocol !== "http:") {
          return { error: "Only http and https URLs are supported" };
        }

        let res: Response;
        try {
          res = await fetch(target, {
            headers: { Accept: "text/html,text/plain;q=0.9" },
            redirect: "follow",
            signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
          });
        } catch (e) {
          return { error: `Fetch failed: ${(e as Error).message}` };
        }
        if (!res.ok) {
          return { error: `Fetch failed with HTTP ${res.status}` };
        }

        const type = res.headers.get("content-type") ?? "";
        let text: string;
        if (type.includes("text/html")) {
          text = await htmlToText(res);
        } else if (type.startsWith("text/")) {
          text = await res.text();
        } else {
          return { error: `Unsupported content type: ${type || "unknown"}` };
        }

        const truncated = text.length > MAX_PAGE_CHARS;
        return {
          url: res.url,
          text: truncated ? text.slice(0, MAX_PAGE_CHARS) : text,
          truncated
        };
      }
    })
  };
}

function stripTags(s: string): string {
  return s.replace(/<[^>]*>/g, "");
}

// Elements whose text is never page content
const SKIPPED =
  "script, style, noscript, svg, template, iframe, head, nav, footer";
// Elements that should start a new line in the extracted text
const BLOCKS =
  "p, div, li, h1, h2, h3, h4, h5, h6, tr, br, section, article, header, table, ul, ol, dt, dd";

async function htmlToText(res: Response): Promise<string> {
  const chunks: string[] = [];
  let skipDepth = 0;

  const rewriter = new HTMLRewriter()
    .on(SKIPPED, {
      element(el) {
        skipDepth++;
        el.onEndTag(() => {
          skipDepth--;
        });
      }
    })
    .on(BLOCKS, {
      element() {
        chunks.push("\n");
      }
    })
    // Write each link's target after its text, so the model can follow it
    .on("a[href]", {
      element(el) {
        if (skipDepth > 0) return;
        const href = absoluteLink(el.getAttribute("href"), res.url);
        if (href) el.onEndTag(() => void chunks.push(` (${href})`));
      }
    })
    .on("*", {
      text(t) {
        if (skipDepth === 0) chunks.push(t.text);
      }
    });

  await rewriter.transform(res).arrayBuffer();

  return decodeEntities(chunks.join(""))
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n[\n ]*/g, "\n")
    .trim();
}

function absoluteLink(href: string | null, base: string): string | null {
  if (!href || href.startsWith("#")) return null;
  try {
    const url = new URL(href, base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
