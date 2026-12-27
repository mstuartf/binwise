# Binwise

Recycling Checker: a chat agent on Cloudflare Workers that tells you how to dispose of packaging under your local council's rules. See [SPEC.md](SPEC.md).

Built from [cloudflare/agents-starter](https://github.com/cloudflare/agents-starter) (MIT, see `LICENSE`).

## Run locally

Requires Node 22+ (`nvm use`) and a Cloudflare login, since Workers AI has no local simulator.

```bash
npm install
npx wrangler login              # once
cp .dev.vars.example .dev.vars  # then add your Brave Search API key
npm run dev                     # http://localhost:5173
```

`MAX_STEPS` in `wrangler.jsonc` caps how many model steps (tool round trips) the agent takes per message.

## Deploy

```bash
npx wrangler secret put BRAVE_API_KEY   # once
npm run deploy
```

After changing `wrangler.jsonc`, run `npm run types` to regenerate `env.d.ts`.
