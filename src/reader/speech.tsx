import { useEffect, useRef, useState } from "react";

function languageRoot(lang: string) {
  return lang.toLowerCase().split(/[-_]/)[0];
}

export function useSpeech() {
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const timeout = useRef(0);
  const [speaking, setSpeaking] = useState("");
  const [notice, setNotice] = useState("");

  function stop() {
    window.clearTimeout(timeout.current);
    if (current.current) {
      current.current = null;
      window.speechSynthesis.cancel();
    }
    setSpeaking("");
    setNotice("");
  }

  useEffect(() => {
    if (window.speechSynthesis) window.speechSynthesis.getVoices();
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function play(id: string, text: string, lang: string) {
    stop();
    if (speaking === id) return;

    const synthesis = window.speechSynthesis;
    if (!synthesis || typeof SpeechSynthesisUtterance !== "function") {
      setNotice("当前浏览器不支持朗读。");
      return;
    }
    const voices = synthesis.getVoices().filter(voice => voice.localService && languageRoot(voice.lang) === languageRoot(lang));
    const voice = voices.find(candidate => candidate.lang.toLowerCase() === lang.toLowerCase()) || voices[0];
    if (!voice) {
      setNotice("没有可用的本机朗读语音。");
      return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice.lang;
    utterance.voice = voice;
    utterance.rate = 0.92;
    current.current = utterance;
    setSpeaking(id);

    function finish(failed = false) {
      if (current.current !== utterance) return;
      window.clearTimeout(timeout.current);
      current.current = null;
      setSpeaking("");
      if (failed) setNotice("这段朗读没有播出，请再试一次。");
    }

    utterance.onend = () => finish();
    utterance.onerror = () => finish(true);
    try {
      timeout.current = window.setTimeout(() => {
        if (!synthesis.speaking) finish(true);
      }, 3200);
      synthesis.speak(utterance);
    } catch {
      finish(true);
    }
  }

  return { speaking, notice, play };
}

export type Speech = ReturnType<typeof useSpeech>;

export function Speak({ id, label, text, speech, lang }: { id: string; label: string; text: string; speech: Speech; lang: string }) {
  const playing = speech.speaking === id;
  const title = playing ? "停止朗读" : `朗读${label}`;
  return (
    <button className="wordbook-audio" type="button" aria-label={title} aria-pressed={playing} title={title} onClick={() => speech.play(id, text, lang)}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {playing ? <rect x="6" y="6" width="12" height="12" rx="1" fill="currentColor" stroke="none" /> : <path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14" />}
      </svg>
    </button>
  );
}
