export type SpeechPlaybackResult = "ended" | "error" | "timeout";

/** Resolve only when browser speech ends, errors, or exceeds its start/playback watchdog. */
export function startSpeechPlayback(
  synthesis: SpeechSynthesis,
  utterance: SpeechSynthesisUtterance,
  textLength: number,
  timeoutScale = 1,
): Promise<SpeechPlaybackResult> {
  const scale = Number.isFinite(timeoutScale) && timeoutScale > 0 ? timeoutScale : 1;
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (result: SpeechPlaybackResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    utterance.onstart = () => {
      clearTimeout(timer);
      const playbackTimeout = Math.max(20_000, Math.min(90_000, 12_000 + textLength * 140));
      timer = setTimeout(() => finish("timeout"), playbackTimeout * scale);
    };
    utterance.onend = () => finish("ended");
    utterance.onerror = () => finish("error");
    timer = setTimeout(() => finish("timeout"), 8_000 * scale);

    try {
      synthesis.resume();
      synthesis.speak(utterance);
    } catch {
      finish("error");
    }
  });
}
