const models = new Set(["gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon", "gemini-4-argon"]);

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  if (!env.GEMINI_API_KEY) return json({ error: "Gemini proxy is not configured." }, 501);

  let input;
  try {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "")) {
      return json({ error: "Expected an application/json body." }, 415);
    }
    input = await request.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  if (!input || Object.keys(input).length !== 2 || !models.has(input.model)
    || typeof input.prompt !== "string") {
    return json({ error: "Expected a prompt and a supported model." }, 400);
  }
  if (!input.prompt.trim()) return json({ error: "A non-empty prompt is required." }, 400);
  if (input.prompt.length > 250000) return json({ error: "Prompt is too long." }, 413);

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${input.model}:generateContent`,
      {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(55000),
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ parts: [{ text: input.prompt }] }] })
      }
    );
    if (!response.ok) {
      return json({ error: response.status === 429 ? "Gemini is rate limited." : "Gemini request failed." },
        response.status === 429 ? 429 : 502);
    }
    let result;
    try {
      result = await response.json();
    } catch {
      return json({ error: "Gemini returned an unusable response." }, 502);
    }
    const text = result.candidates?.[0]?.content?.parts
      ?.filter(part => !part.thought && typeof part.text === "string").map(part => part.text).join("");
    if (!text?.trim()) return json({ error: "Gemini returned no usable text." }, 502);
    if (text.includes(env.GEMINI_API_KEY)) return json({ error: "Gemini returned an unusable response." }, 502);
    return json({ text });
  } catch {
    return json({ error: "Could not reach Gemini." }, 502);
  }
}
