"use client";

import * as React from "react";
import { Camera, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

// Front-camera selfie capture used by Time-in / Time-out. Returns a JPEG Blob.
// Uses getUserMedia for a live capture; falls back to a file input with the
// front camera when the live stream isn't available (older device, denied).
export function SelfieCapture({
  open,
  kind,
  busy,
  onCancel,
  onCapture,
}: {
  open: boolean;
  kind: "in" | "out";
  busy: boolean;
  onCancel: () => void;
  onCapture: (blob: Blob) => void;
}) {
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const streamRef = React.useRef<MediaStream | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [blob, setBlob] = React.useState<Blob | null>(null);
  const [noCamera, setNoCamera] = React.useState(false);
  const [nonce, setNonce] = React.useState(0);

  const stop = React.useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  React.useEffect(() => {
    if (!open || preview) return;
    let cancelled = false;
    (async () => {
      try {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          setNoCamera(true);
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setNoCamera(true);
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [open, preview, nonce, stop]);

  // Reset everything when the modal is (re)opened.
  React.useEffect(() => {
    if (open) {
      setPreview(null);
      setBlob(null);
      setNoCamera(false);
    } else {
      stop();
    }
  }, [open, stop]);

  function capture() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    const cw = Math.round(v.videoWidth * scale);
    const ch = Math.round(v.videoHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, cw, ch);
    canvas.toBlob(
      (b) => {
        if (!b) return;
        setBlob(b);
        setPreview(URL.createObjectURL(b));
        stop();
      },
      "image/jpeg",
      0.7,
    );
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBlob(f);
    setPreview(URL.createObjectURL(f));
  }

  function retake() {
    setPreview(null);
    setBlob(null);
    setNonce((n) => n + 1);
  }

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={kind === "in" ? "Selfie to time in" : "Selfie to time out"}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          {preview ? (
            <>
              <Button variant="berryGhost" onClick={retake} disabled={busy}>
                <RefreshCw className="w-4 h-4 mr-1.5" /> Retake
              </Button>
              <Button onClick={() => blob && onCapture(blob)} disabled={busy || !blob}>
                {busy ? "Saving…" : "Use photo"}
              </Button>
            </>
          ) : !noCamera ? (
            <Button onClick={capture} disabled={busy}>
              <Camera className="w-4 h-4 mr-1.5" /> Capture
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-inkSoft">
          A selfie is required to {kind === "in" ? "time in" : "time out"}. Face the camera and capture.
        </p>
        <div className="rounded-lg overflow-hidden bg-ink/90 aspect-[3/4] flex items-center justify-center">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="Selfie preview" className="w-full h-full object-cover" />
          ) : !noCamera ? (
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          ) : (
            <div className="p-6 text-center text-white/90 text-sm space-y-3">
              <p>Camera isn&rsquo;t available here. Take a photo instead:</p>
              <input
                type="file"
                accept="image/*"
                capture="user"
                onChange={onFile}
                className="block w-full text-xs text-white"
              />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
