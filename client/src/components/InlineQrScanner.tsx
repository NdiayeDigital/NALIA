import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { ArrowRight, Camera, ImageUp, QrCode, RefreshCw } from "lucide-react";

type InlineQrScannerProps = {
  active: boolean;
  placeholder?: string;
  submitLabel?: string;
  statusIdle?: string;
  onDetected: (value: string) => void;
};

export default function InlineQrScanner({
  active,
  placeholder = "Ex. NL-4821",
  submitLabel = "Valider",
  statusIdle = "Placez le QR code dans le cadre",
  onDetected,
}: InlineQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraError, setCameraError] = useState("");
  const [status, setStatus] = useState(statusIdle);
  const [manualValue, setManualValue] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const lastDetectedAtRef = useRef(0);

  useEffect(() => {
    if (!active) {
      setCameraError("");
      setStatus(statusIdle);
      return;
    }

    let stream: MediaStream | undefined;
    let rafId = 0;
    let cancelled = false;

    const tick = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        const w = Math.min(video.videoWidth, 640);
        const h = Math.round((video.videoHeight / video.videoWidth) * w);
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "dontInvert",
          });
          if (decoded?.data && Date.now() - lastDetectedAtRef.current > 1800) {
            lastDetectedAtRef.current = Date.now();
            setStatus("QR code détecté !");
            onDetectedRef.current(decoded.data);
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startCamera = async () => {
      setCameraError("");
      setStatus("Activation de la caméra…");
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Caméra indisponible ici. Importez une photo ou saisissez le code.");
        setStatus("");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStatus(statusIdle);
        rafId = window.requestAnimationFrame(tick);
      } catch {
        setCameraError("Autorisez la caméra, importez une image ou saisissez le code.");
        setStatus("");
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach(track => track.stop());
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [active, retryTick, statusIdle]);

  const handleImagePick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setCameraError("");
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) {
        bitmap.close();
        return;
      }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (decoded?.data) {
        setStatus("QR code détecté !");
        onDetectedRef.current(decoded.data);
      } else {
        setCameraError("Aucun QR détecté sur cette image. Essayez une photo plus nette.");
      }
    } catch {
      setCameraError("Impossible de lire cette image.");
    }
  };

  const handleManualSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = manualValue.trim();
    if (!cleaned) return;
    onDetectedRef.current(cleaned);
    setManualValue("");
  };

  return (
    <div className="inline-qr-scanner">
      <div className="inline-qr-viewport">
        <video ref={videoRef} autoPlay muted playsInline />
        <canvas ref={canvasRef} style={{ display: "none" }} />
        <div className="camera-corners" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        {!cameraError ? (
          <span className="inline-qr-status">
            <QrCode size={14} aria-hidden="true" />
            <span>{status || statusIdle}</span>
          </span>
        ) : (
          <div className="inline-qr-fallback-msg" role="status">
            <Camera size={22} aria-hidden="true" />
            <p>{cameraError}</p>
            <button
              type="button"
              className="button button-light button-small"
              onClick={() => setRetryTick(t => t + 1)}
            >
              <RefreshCw size={14} aria-hidden="true" /> Réessayer
            </button>
          </div>
        )}
      </div>

      <div className="inline-qr-actions">
        <label className="button button-secondary button-wide nalia-touch-btn inline-qr-upload">
          <ImageUp size={16} aria-hidden="true" />
          <span>Importer une photo QR</span>
          <input type="file" accept="image/*" onChange={handleImagePick} style={{ display: "none" }} />
        </label>

        <form className="inline-qr-manual" onSubmit={handleManualSubmit}>
          <input
            value={manualValue}
            onChange={e => setManualValue(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            autoCapitalize="characters"
            autoComplete="off"
          />
          <button type="submit" className="button button-primary nalia-touch-btn">
            <span>{submitLabel}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
}
