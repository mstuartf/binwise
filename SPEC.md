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
* LLM must support images.

## Tools required

* web_search (input: free text, output: list of web pages)
* web_fetch (input: URL, output: text)
* get_council_rules (input: local council id, output: list of recycling rules | null)
* save_council_rules (input: local council id and list of recycling rules, output: void)

## Out of scope

* User feedback on results
* Recycling rules provided by users

## Delivery

1. Chat interface with LLM (including image upload support)
2. Add system prompt, web_search and web_fetch tools, and looping behaviour to agent
3. Add get_council_rules and save_council_rules tools
