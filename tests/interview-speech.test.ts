import assert from "node:assert/strict";
import { test } from "node:test";
import { startSpeechPlayback } from "../lib/interview-speech";

function setup() {
  let spoken: SpeechSynthesisUtterance | null = null;
  let resumed = 0;
  let speakCalls = 0;
  const synthesis = {
    resume() { resumed += 1; },
    speak(utterance: SpeechSynthesisUtterance) { speakCalls += 1; spoken = utterance; },
  } as unknown as SpeechSynthesis;
  const utterance = { onstart: null, onend: null, onerror: null } as unknown as SpeechSynthesisUtterance;
  return { synthesis, utterance, get spoken() { return spoken; }, get resumed() { return resumed; }, get speakCalls() { return speakCalls; } };
}

const playbackEvent = () => new Event("speech") as SpeechSynthesisEvent;
const playbackError = () => new Event("speech-error") as SpeechSynthesisErrorEvent;

test("speech completion is the only successful playback outcome", async () => {
  const fake = setup();
  const result = startSpeechPlayback(fake.synthesis, fake.utterance, 42, 0.001);
  assert.equal(fake.resumed, 1);
  assert.equal(fake.speakCalls, 1);
  assert.equal(fake.spoken, fake.utterance);
  fake.utterance.onstart?.(playbackEvent());
  fake.utterance.onend?.(playbackEvent());
  assert.equal(await result, "ended");
});

test("a speech synthesis error is not treated as completed speech", async () => {
  const fake = setup();
  const result = startSpeechPlayback(fake.synthesis, fake.utterance, 42, 0.001);
  fake.utterance.onerror?.(playbackError());
  assert.equal(await result, "error");
});

test("speech that never starts fails through the start watchdog", async () => {
  const fake = setup();
  assert.equal(await startSpeechPlayback(fake.synthesis, fake.utterance, 42, 0.001), "timeout");
});

test("speech that starts but never ends fails through the playback watchdog", async () => {
  const fake = setup();
  const result = startSpeechPlayback(fake.synthesis, fake.utterance, 42, 0.001);
  fake.utterance.onstart?.(playbackEvent());
  assert.equal(await result, "timeout");
});

test("a thrown browser speech error fails closed", async () => {
  const fake = setup();
  const broken = { resume() { throw new Error("blocked"); }, speak() { throw new Error("not reached"); } } as unknown as SpeechSynthesis;
  assert.equal(await startSpeechPlayback(broken, fake.utterance, 42, 0.001), "error");
});
