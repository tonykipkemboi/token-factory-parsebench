// Use a fixed origin for both the study replay and the user-selected page.
// Only application-defined errors should ever reach the UI.
export async function infer({model, key, url, system, prompt, limit, signal}) {
  let response;
  try {
    response = await fetch("https://api.tokenfactory.nebius.com/v1/chat/completions", {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal,
      headers: {"Content-Type": "application/json", Authorization: "Bearer " + key},
      body: JSON.stringify({
        model, temperature: 0, max_tokens: limit,
        messages: [
          {role: "system", content: system},
          {role: "user", content: [
            {type: "image_url", image_url: {url}},
            {type: "text", text: prompt},
          ]},
        ],
      }),
    });
  } catch {
    throw Error("Request failed. Check your connection.");
  }
  if (!response.ok) {
    const error = Error({
      401: "Key rejected. Check your Nebius API key.",
      402: "Insufficient credits. Check your project balance.",
      403: "This key cannot access that endpoint.",
      404: "Endpoint unavailable. Try another model.",
      429: "Rate limit reached. Try again later.",
    }[response.status] || "Endpoint returned HTTP " + response.status);
    error.status = response.status;
    throw error;
  }
  const data = await response.json().catch(() => null);
  const choice = data?.choices?.[0];
  const text = choice?.message?.content;
  if (typeof text !== "string" || !text.trim())
    throw Error("No text returned. Check the model’s output budget.");
  const input = data.usage?.prompt_tokens, output = data.usage?.completion_tokens;
  const usage = [input, output].every(n => Number.isSafeInteger(n) && n >= 0) ? {input, output} : null;
  return {text, finish: choice.finish_reason, usage};
}
