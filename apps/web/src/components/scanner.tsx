
"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Notice, useWords } from "./ui";

export function parseInvite(value: string) {
  const raw = value.trim();
  if (/^\d{3}\s?\d{3}$/.test(raw)) return raw.replace(/\s/g, "");
  try {
    const url = new URL(raw);
    if (url.hostname === "t.me" || url.hostname === "www.t.me") {
      const start = url.searchParams.get("startapp") ?? url.searchParams.get("start");
      const code = /^invite_(\d{6})$/.exec(start ?? "")?.[1];
      if (code && url.protocol === "https:") return code;
    }
    const match = /^\/invite\/(\d{6})\/?$/.exec(url.pathname);
    if (["http:","https:"].includes(url.protocol) && match) return match[1];
  } catch {}
  return null;
}

export function Scanner({ choose }: { choose: (code: string) => void }) {
  const t = useWords();
  const video = useRef<HTMLVideoElement>(null);
  const [failure, setFailure] = useState<"cameraError" | "qrMissing" | null>(null);

  useEffect(() => {
    let stopped = false;
    let frame = 0;
    let stream: MediaStream | null = null;
    async function run() {
      try {
        const { default: scan } = await import("jsqr");
        if (!navigator.mediaDevices) throw Error();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped || !video.current) { stream.getTracks().forEach(track => track.stop()); return; }
        const view = video.current;
        view.srcObject = stream;
        await view.play();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw Error();
        function step() {
          if (stopped) return;
          if (view.videoWidth && view.readyState >= 2) {
            const width = Math.min(view.videoWidth, 640);
            const height = Math.round(width * view.videoHeight / view.videoWidth);
            if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
            context!.drawImage(view, 0, 0, width, height);
            const result = scan(context!.getImageData(0, 0, width, height).data, width, height);
            const code = result && parseInvite(result.data);
            if (code) { choose(code); return; }
          }
          frame = requestAnimationFrame(step);
        }
        step();
      } catch { if (!stopped) setFailure("cameraError"); }
    }
    void run();
    return () => { stopped = true; cancelAnimationFrame(frame); stream?.getTracks().forEach(track => track.stop()); };
  }, [choose]);

  async function decode(file: File) {
    try {
      const image = await createImageBitmap(file);
      const width = Math.min(image.width, 1400);
      const height = Math.round(width * image.height / image.width);
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0, width, height);
      image.close();
      const { default: scan } = await import("jsqr");
      const result = scan(context.getImageData(0, 0, width, height).data, width, height);
      const code = result && parseInvite(result.data);
      if (!code) throw Error();
      choose(code);
    } catch { setFailure("qrMissing"); }
  }

  return <div className="stack"><p className="muted">{t("qrHint")}</p>
    <video ref={video} autoPlay muted playsInline className="camera" hidden={failure === "cameraError"}/>
    {failure && <Notice>{t(failure)}</Notice>}
    <label className="button secondary file-label"><ImagePlus size={19}/>{t("qrPhoto")}
      <input className="sr-only" type="file" accept="image/*" onChange={event => {
        const file = event.target.files?.[0]; if (file) void decode(file);
      }}/>
    </label>
  </div>;
}
