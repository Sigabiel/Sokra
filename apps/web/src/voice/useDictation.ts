import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Dictation: speech becomes text in the input, and the learner sends it to the text model like a
 * typed message (see docs/architecture.md, "Dictation mode"). This is the seam for transcription:
 * the first backend is the browser's own speech recognition (Web Speech API), where the browser has
 * one; a server-side transcription model can replace `createRecognizer` without touching the views.
 */

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognizerClass = new () => Recognizer;

function recognizerClass(): RecognizerClass | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognizerClass;
    webkitSpeechRecognition?: RecognizerClass;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type DictationError = "not-allowed" | "failed";

export function useDictation({ lang, onText }: { lang: string; onText: (text: string) => void }) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<DictationError | null>(null);
  const recognizer = useRef<Recognizer | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const supported = recognizerClass() !== null;

  useEffect(() => {
    if (!listening) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 500);
    return () => clearInterval(timer);
  }, [listening]);

  useEffect(() => () => recognizer.current?.stop(), []);

  const stop = useCallback(() => {
    recognizer.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Class = recognizerClass();
    if (!Class || recognizer.current) return;
    const r = new Class();
    r.lang = lang;
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let pending = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (!result) continue;
        if (result.isFinal) onTextRef.current(result[0].transcript.trim());
        else pending += result[0].transcript;
      }
      setInterim(pending);
    };
    r.onerror = (e) => setError(e.error === "not-allowed" ? "not-allowed" : "failed");
    r.onend = () => {
      recognizer.current = null;
      setListening(false);
      setInterim("");
    };
    recognizer.current = r;
    setError(null);
    setSeconds(0);
    setListening(true);
    r.start();
  }, [lang]);

  return { supported, listening, interim, seconds, error, start, stop };
}
