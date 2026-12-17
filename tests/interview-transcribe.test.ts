import test from "node:test";
import assert from "node:assert/strict";
import { transcribeInterviewAudio, transcriptionConfigured } from "../lib/interview-transcribe";

const realFetch = globalThis.fetch;

type Call = { url: string; model: string };
function stubFetch(handler: (url: string, call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body as FormData;
    const model = String(body?.get?.("model") ?? "");
    const call = { url, model };
    calls.push(call);
    return handler(url, call);
  }) as typeof fetch;
  return calls;
}

function withEnv(vars: Record<string, string | undefined>, run: () => Promise<void>) {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) { previous[key] = process.env[key]; if (vars[key] === undefined) delete process.env[key]; else process.env[key] = vars[key]; }
  return run().finally(() => {
    for (const key of Object.keys(vars)) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    globalThis.fetch = realFetch;
  });
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("transcription is configured by Groq or an OpenAI-compatible fallback key", async () => {
  await withEnv({ GROQ_API_KEY: undefined, OPENAI_API_KEY: undefined }, async () => {
    assert.equal(transcriptionConfigured(), false);
    await assert.rejects(transcribeInterviewAudio(new Blob(["x"]), "webm"), /interview_transcription_not_configured/);
  });
  await withEnv({ GROQ_API_KEY: undefined, OPENAI_API_KEY: "oa" }, async () => {
    assert.equal(transcriptionConfigured(), true);
  });
});

test("Groq transcribes the recording and reports the provider", async () => {
  await withEnv({ GROQ_API_KEY: "g", OPENAI_API_KEY: undefined, GROQ_TRANSCRIPTION_URL: undefined }, async () => {
    const calls = stubFetch(() => json({ text: "  Hello   I am Edwin ", duration: 12.5 }));
    const result = await transcribeInterviewAudio(new Blob(["audio"]), "webm");
    assert.equal(result.text, "Hello I am Edwin");
    assert.equal(result.durationSeconds, 12.5);
    assert.equal(result.provider, "groq");
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /api\.groq\.com/);
    assert.equal(calls[0].model, "whisper-large-v3");
  });
});

test("a failing primary provider falls back to the secondary before reporting failure", async () => {
  await withEnv({ GROQ_API_KEY: "g", OPENAI_API_KEY: "oa", GROQ_TRANSCRIPTION_URL: undefined, OPENAI_TRANSCRIPTION_URL: undefined }, async () => {
    const calls = stubFetch((url) => (url.includes("groq") ? json({ error: "down" }, 503) : json({ text: "fallback transcript", duration: 9 })));
    const result = await transcribeInterviewAudio(new Blob(["audio"]), "webm");
    assert.equal(result.provider, "openai");
    assert.equal(result.text, "fallback transcript");
    assert.equal(calls.filter((call) => call.url.includes("groq.com")).length, 2);
    assert.equal(calls.filter((call) => call.url.includes("openai.com")).length, 1);
  });
});

test("an empty transcription from one provider is re-checked by the fallback", async () => {
  await withEnv({ GROQ_API_KEY: "g", OPENAI_API_KEY: "oa", GROQ_TRANSCRIPTION_URL: undefined, OPENAI_TRANSCRIPTION_URL: undefined }, async () => {
    stubFetch((url) => json(url.includes("groq") ? { text: "   " } : { text: "Real words" }));
    const result = await transcribeInterviewAudio(new Blob(["audio"]), "webm");
    assert.equal(result.text, "Real words");
    assert.equal(result.provider, "openai");
  });
});

test("every provider returning empty text means no speech, not a failure", async () => {
  await withEnv({ GROQ_API_KEY: "g", OPENAI_API_KEY: "oa", GROQ_TRANSCRIPTION_URL: undefined, OPENAI_TRANSCRIPTION_URL: undefined }, async () => {
    stubFetch(() => json({ text: "" }));
    const result = await transcribeInterviewAudio(new Blob(["audio"]), "webm");
    assert.equal(result.text, "");
  });
});

test("all providers failing throws so the client can retry the answer", async () => {
  await withEnv({ GROQ_API_KEY: "g", OPENAI_API_KEY: undefined, GROQ_TRANSCRIPTION_URL: undefined }, async () => {
    const originalError = console.error;
    console.error = () => undefined;
    try {
      stubFetch(() => { throw new TypeError("network down"); });
      await assert.rejects(transcribeInterviewAudio(new Blob(["audio"]), "webm"), /interview_transcription_failed/);
    } finally {
      console.error = originalError;
    }
  });
});
