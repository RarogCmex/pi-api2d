# pi-api2d

[API2D.com](https://api2d.com/) provider plugin (`api2d`) for the `pi` coding agent.

## Installation & Setup

Load the extension directly in `pi`:

```bash
pi -e /path/to/pi-api2d
```

Or add the path to `~/.pi/agent/settings.json` under `extensions`.

### Authentication

API2D uses **Forward Keys** (`fk...`) created in the [API2D console](https://api2d.com/):

- Interactive login: run `/login api2d` in `pi`. The plugin trims whitespace, validates the key against `GET {root}/dashboard/billing/credit_grants` (zero inference cost), and prints your available Points balance (`P`).
- Environment variable: `export API2D_API_KEY="fk..."`.

## Architecture & Routing

API2D exposes two distinct upstream protocol families behind the same gateway host (`https://oa.api2d.net` by default):

| Family | Default `api` | Default endpoint | Models |
|---|---|---|---|
| OpenAI / Gemini / Grok | `openai-completions` | `{root}/v1/chat/completions` | GPT-3.5 / 4 / 4o / 4.1 / 5 / 5.x / 6.x, o1 / o3 / o4-mini, Gemini 2.5 / 3, Grok 3 / 4 |
| Claude | `anthropic-messages` | `{root}/claude/v1/messages` | Claude 3.5 / 3.7 / 4 / 4.5 / 4.6 / 5 / Fable |

Note: `/v1/responses` is disabled on API2D (`403` code `40301`), so all OpenAI-family models use `openai-completions` with `max_tokens` (capped at the measured gateway ceiling of `128,000` tokens), `system` role, and omitted `store` / `prompt_cache_*` fields.

### Environment Switches

| Variable | Values | Default | Notes |
|---|---|---|---|
| `API2D_API_KEY` | `fk...` | — | Forward Key for non-interactive or env-based auth |
| `API2D_MIRROR` | `oa` \| `openai` | `oa` | Selects `https://oa.api2d.net` or `https://openai.api2d.net` |
| `API2D_BASE_URL` | `https://...` | — | Custom gateway root URL (overrides `API2D_MIRROR`) |
| `API2D_CLAUDE_SURFACE` | `anthropic` \| `chat` | `anthropic` | `chat` downgrades Claude models to `openai-completions` on `/claude/v1/chat/completions` |

Unrecognized values for `API2D_MIRROR` or `API2D_CLAUDE_SURFACE` fall back to defaults and emit a session-start warning in interactive UI mode.

## Pricing & Points (`P`)

API2D bills in **Points (`P`)**, not USD, and pre-freezes Points based on `max_tokens` (or model max output when omitted) before inference. All catalog entries therefore publish zero USD cost (`0`) with a Points unit note rather than an invented USD conversion rate.

## Development & Verification

```bash
npm run link-pi    # symlink pi-coding-agent / pi-ai / typebox / @types/node into ./node_modules
npm run typecheck  # tsc -p tsconfig.json
npm test           # offline 4-layer suite (fetch blocked via test/no-network.ts)
npm run check      # typecheck + offline tests
npm run live       # bounded live smoke test (reads API2D_API_KEY or ./secret.env)
```
