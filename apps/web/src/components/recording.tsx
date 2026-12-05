
"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { Button, Notice, useWords } from "./ui";

const targetRate = 16000;

async function toWav(blob: Blob) {
  const context = new AudioContext();
  let source: AudioBuffer;
  try { source = await context.decodeAudioData(await blob.arrayBuffer()); }
  finally { await context.close(); }
  const frames = Math.min(targetRate * 60, Math.floor(source.duration * targetRate));
  if (!frames) throw Error();
  const offline = new OfflineAudioContext(1, frames, targetRate);
  const node = offline.createBufferSource();
  node.buffer = source;
  node.connect(offline.destination);
  node.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  function chunk(index: number, name: string) {
    for (let i = 0; i < name.length; i++) view.setUint8(index + i, name.charCodeAt(i));
  }
  chunk(0, "RIFF"); view.setUint32(4, buffer.byteLength - 8, true); chunk(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true); view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); chunk(36, "data"); view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + 2 * index, Math.max(-1, Math.min(1, sample)) * 32767, true));
  return new Blob([buffer], { type: "audio/wav" });
}

export function AudioDraft({ audio, update, busy, onPending }: { audio: Blob | null; update: (value: Blob | null) => void; busy: boolean; onPending: (pending: boolean) => void }) {
  const t = useWords();
  const active = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const mounted = useRef(true);
  const [seconds, setSeconds] = useState(0);
  const [state, setState] = useState<"idle" | "recording" | "working">("idle");
  const [failed, setFailed] = useState(false);
  const [url, setUrl] = useState("");

  function release() {
    if (timer.current) clearInterval(timer.current);
    stream.current?.getTracks().forEach(track => track.stop());
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (active.current?.state === "recording") active.current.stop();
      release();
      onPending(false);
    };
  }, [onPending]);
  useEffect(() => {
    if (!audio) { setUrl(""); return; }
    const object = URL.createObjectURL(audio);
    setUrl(object);
    return () => URL.revokeObjectURL(object);
  }, [audio]);

  async function start() {
    setFailed(false); setState("working"); onPending(true);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) { release(); return; }
      const recorder = new MediaRecorder(stream.current);
      active.current = recorder;
      const parts: Blob[] = [];
      recorder.ondataavailable = event => { if (event.data.size) parts.push(event.data); };
      recorder.onerror = () => {
        release();
        if (mounted.current) { setFailed(true); setState("idle"); onPending(false); }
      };
      recorder.onstop = async () => {
        release();
        if (!mounted.current) return;
        setState("working");
        try {
          const wav = await toWav(new Blob(parts, { type: recorder.mimeType }));
          if (mounted.current) update(wav);
        } catch { if (mounted.current) setFailed(true); }
        if (mounted.current) { setState("idle"); onPending(false); }
      };
      recorder.start();
      const startTime = performance.now();
      setSeconds(0); setState("recording");
      timer.current = setInterval(() => {
        const elapsed = (performance.now() - startTime) / 1000;
        setSeconds(Math.min(60, Math.floor(elapsed)));
        if (elapsed >= 60 && recorder.state === "recording") recorder.stop();
      }, 200);
    } catch {
      release();
      if (mounted.current) { setFailed(true); setState("idle"); onPending(false); }
    }
  }

  return <div className="stack">
    <p className="muted">{t("voiceHint")}</p>{failed && <Notice>{t("micError")}</Notice>}
    {url && <audio controls src={url} preload="metadata"/>}
    {state === "recording" ? <Button variant="secondary" onClick={() => active.current?.stop()}>
      <Square size={17}/>{t("stop")} · {seconds}/60
    </Button> : <Button variant="secondary" onClick={() => void start()} disabled={state === "working" || busy}>
      <Mic size={18}/>{t(state === "working" ? "loading" : "record")}
    </Button>}
  </div>;
}
