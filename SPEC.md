# Binwise: Recycling Checker

## Problem

Recycling rules vary by council, and packaging labels are often unclear. People guess, and the wrong item in the recycling bin can contaminate a whole load.

## Solution

A chat interface where users interact with a Recycling Agent. Users can describe their packaging, upload images, and provide their local council name. The agent will provide instructions for how to dispose of the packaging.

## Implementation

* Implemented as a Cloudflare Worker serving a chat UI and an agent built using the Agents SDK.
* The agent uses tool calling in a loop, rather than following a workflow with fixed steps.
* Recycling rules for each council should be stored in Cloudflare KV.
* When rules do not already exist, the agent can determine them using web search tools and save them to KV.
* Use TypeScript and Wrangler.
* Built from the Agents SDK starter (React chat UI).
* LLM: a Workers AI model that supports both image input and tool calling.
* The maximum number of tool-loop steps is configurable (Wrangler var).
* Councils are identified by ONS (GSS) code. The agent works out the council from the user's description and resolves the code with the find_council tool, never from its own knowledge.
* A static list of UK local authority names and ONS codes is bundled with the Worker.
* web_search uses the Brave Search API (API key stored as a Wrangler secret).
* Sessions are anonymous and are not persisted.
* Single environment (no separate dev/prod).

## Tools required

* web_search (input: free text, output: list of web pages: title, URL, snippet)
* web_fetch (input: URL, output: text)
* find_council (input: council name or place, output: list of matching councils with name and ONS code; may return several for ambiguous names so the agent can ask)
* get_council_rules (input: ONS council code, output: list of recycling rules | null)
* save_council_rules (input: ONS council code and list of recycling rules, output: void)

## Out of scope

* User feedback on results
* Recycling rules provided by users
* Rule freshness, refresh and source-quality controls
* Persistent chat history and user accounts
* Image size/format limits (v1)
* Citing sources in answers

## To be decided during implementation

* Schema for recycling rules
* Behaviour when no reliable rules can be found
* Whether the agent asks for the council before or after giving general guidance

## Delivery

1. Chat interface with LLM (including image upload support)
2. Add system prompt, web_search and web_fetch tools, and looping behaviour to agent
3. Add find_council, get_council_rules and save_council_rules tools
