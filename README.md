# Briefing Agents

Briefing Agents turns a research topic into a structured, sourced briefing. Its
Verifier independently re-fetches the cited Wikipedia evidence and checks every
inline citation occurrence before delivery. The verification report shows the
claim, source, verdict, reason, and Gemini's advisory assessment when available.

## Architecture

```text
Browser (vanilla HTML, CSS, JavaScript)
  |
  +-- Topic + model --> Planner --> Researcher --> Writer --> Verifier --> Briefing
  |                                    |                       |
  |                              Wikipedia discovery      Independent fetch
  |                              and text extracts        and sentence match
  |
  +-- Live Gemini calls --> /api/generate --> Gemini API
  |                   or -> Gemini API directly (BYOK)
  |
  +-- Sample replay --> sample-briefing.json --> same stages and rendering
```

The Planner sets the scope and asks 3–5 focused questions. The Researcher searches
English Wikipedia with OpenSearch and falls back to article search, then supplies
retrieved extracts to Gemini. The Writer receives numbered sources and produces
Markdown with inline citations. The Verifier requests the same evidence URLs
again with browser caching disabled, once per distinct cited URL in its pass. It
checks each occurrence separately and verifies complete sentences after
normalizing whitespace, case, and surrounding punctuation. Missing sources,
failed fetches, and unmatched claims are flagged. Gemini's support assessment is
advisory. The delivered briefing includes flagged citations for inspection and
excludes them from the verified count.

The live trace displays stage timings, retries, and source failures. Download
JSON saves the timestamped run log. Copy Markdown includes the briefing, source
list, and verification report.

## Run locally

No dependencies, package installation, or build step are required. From the
repository root:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000` and select **Run sample briefing**. For a live run
with this static server, open **Bring your own Gemini key**, enter a key, select
a model, and submit a research topic. The default model is Gemini 4 Hydrogen and
Gemini 4 Neon, Carbon, and Argon are also selectable.

You can also open `index.html` directly for sample replay. The file-mode
fallback embeds the same fixture because browsers generally restrict local
`fetch()` calls. When editing the fixture, update the offline copy in
`index.html` as well. Use the local HTTP server or a static host for live mode
if your browser blocks requests from a file origin.

## Deploy

1. Import the repository into Cloudflare Pages via Git integration. Choose no
   framework or build command and use the repository root (`.`) as the output
   directory. The root `functions/` directory provides the Pages Function at
   `/api/generate`. The `_headers` file lets the browser discover the Pages
   proxy without sending requests to a missing endpoint on static-only hosts.
2. Add a secret named `GEMINI_API_KEY` under the project's **Settings → Variables
   and Secrets** for the environment being deployed. Deploy or redeploy after
   saving. The function returns HTTP 501 if the secret is absent.
3. Open the deployed site. **Proxy** should appear when configured. Run the sample
   first, then generate a live briefing to test the deployment.

Other static hosts can serve the root files for BYOK and sample mode. A
Cloudflare Pages deployment runs the Function. A static file upload or Python
server does not execute it. See the [Cloudflare Pages Functions documentation](https://developers.cloudflare.com/pages/functions/).

## Key modes

- **Proxy** is preferred when configured. The browser sends only
  `{prompt, model}` to the same-origin Pages Function. The Function adds its
  environment secret to the outbound Gemini request and returns `{text}` or
  `{error}`.
- **BYOK** is available when the proxy is unavailable. The app stores the
  supplied key only in browser local storage and sends it directly to Google
  via the `x-goog-api-key` header. Clear the key field to remove it. If the
  browser disallows storage, the key is available for the current page only.
- **Demo** needs no key. It replays the bundled outputs for **The history of the
  International Space Station**, including a deliberately flagged claim.
  The report is labeled SAMPLE. It uses recorded verdicts and makes no live
  evidence or Gemini calls.

## Third-party services and assets

- The [Google Gemini API](https://ai.google.dev/api/generate-content) handles
  live agent generation. Google receives the prompts, including the topic and
  relevant evidence.
- The [Wikipedia MediaWiki Action API](https://www.mediawiki.org/wiki/API:Main_page)
  provides discovery and [plain-text extracts](https://www.mediawiki.org/wiki/Extension:TextExtracts).
  Wikipedia receives live search terms. The sample uses attributed excerpts from
  the linked Wikipedia articles under [Wikipedia's licensing terms](https://en.wikipedia.org/wiki/Wikipedia:Copyrights).
- Cloudflare Pages hosts the static app and its optional Function. The app uses
  browser APIs and system fonts. There are no third-party libraries, tracking,
  external fonts, or CDN assets.

## Known limitations

English Wikipedia introduction extracts limit coverage. Sentence matching is
conservative and can flag accurate paraphrases, abbreviations, and details
outside an extract. A verified citation establishes a text match to that
source at fetch time. Uncited text, the source's underlying accuracy, and
completeness of research remain outside that check.

Gemini and Wikipedia availability and quotas affect live runs. HTTP 429s retry
with exponential backoff up to three total attempts per request. A public Pages
Function consumes the configured project's Gemini quota and has no application
authentication. Briefing state and run logs live in the page until reload unless
exported.

Built for the Zyrelyx Global AI Hackathon 2026 (Round 1 sprint, Dec 1–7, 2026) by
solo builder [starwingmaxx](https://github.com/starwingmaxx).
