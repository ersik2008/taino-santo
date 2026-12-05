"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

const SoundContext = createContext({ enabled: false, toggle: () => {} });

export function SoundProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    try { setEnabled(localStorage.getItem("taino-sound") === "on"); } catch {}
  }, []);

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    try { localStorage.setItem("taino-sound", next ? "on" : "off"); } catch {}
  }

  return <SoundContext.Provider value={{ enabled, toggle }}>
    <BackgroundMusic enabled={enabled}/>
    {children}
  </SoundContext.Provider>;
}

export function useSound() {
  return useContext(SoundContext);
}

function BackgroundMusic({ enabled }: { enabled: boolean }) {
  const player = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = player.current;
    if (!audio || !enabled) return;
    audio.volume = 0.12;

    function playWhenVisible() {
      if (audio && !document.hidden && audio.paused) void audio.play().catch(() => {});
    }
    function visibilityChanged() {
      if (document.hidden) audio?.pause();
      else playWhenVisible();
    }

    playWhenVisible();
    // Browsers can require a gesture before restoring the saved sound preference.
    document.addEventListener("pointerdown", playWhenVisible);
    document.addEventListener("keydown", playWhenVisible);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      audio.pause();
      document.removeEventListener("pointerdown", playWhenVisible);
      document.removeEventListener("keydown", playWhenVisible);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [enabled]);

  return <audio ref={player} src="/audio/jingle-bells-calm.mp3" loop preload="none" hidden/>;
}
