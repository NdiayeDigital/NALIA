import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { ImageUp, QrCode, ScanLine, X } from "lucide-react";

type QrScannerModalProps = {
  title?: string;
  subtitle?: string;
  placeholder?: string;
  onDetected: (value: string) => void;
  onClose: () => void;
};

export function extractSalonCodeFromQr(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/salon\/([^/?#\s]+)/i);
  if (urlMatch?.[1]) {
    try {
      return decodeURIComponent(urlMatch[1]).trim().toUpperCase();
    } catch {
      return urlMatch[1].trim().toUpperCase();
    }
  }
  if (/^[A-Za-z0-9_-]{3,24}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

export default function QrScannerModal({
  title = "Scanner le QR code du salon",
  subtitle = "Pointez la caméra vers l’affiche QR du salon ou importez une photo.",
  placeholder = "Ex. NIA247",
  onDetected,
  onClose,
}: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraError, setCameraError] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [status, setStatus] = useState("Initialisation de la caméra…");
  const detectedRef = useRef(false);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let rafId = 0;
    let active = true;

    const tick = () => {
      if (!active || detectedRef.current) return;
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
          if (decoded?.data) {
            detectedRef.current = true;
            setStatus("QR code détecté !");
            onDetected(decoded.data);
            return;
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("La caméra n’est pas disponible sur ce navigateur. Importez une image ou saisissez le code.");
        setStatus("");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setStatus("Caméra prête — placez le QR code dans le cadre");
        rafId = window.requestAnimationFrame(tick);
      } catch {
        setCameraError("Autorisez l’accès à la caméra, importez une photo QR ou saisissez le code ci-dessous.");
        setStatus("");
      }
    };

    void start();

    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      stream?.getTracks().forEach(track => track.stop());
    };
  }, [onDetected]);

  const handleImageFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) { bitmap.close(); return; }
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (decoded?.data) {
        onDetected(decoded.data);
      } else {
        setCameraError("Aucun QR code détecté sur cette image. Essayez une photo plus nette.");
      }
    } catch {
      setCameraError("Impossible de lire cette image.");
    }
  };

  const submitManual = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = manualCode.trim();
    if (!cleaned) return;
    onDetected(cleaned);
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="scan-modal" role="dialog" aria-modal="true" aria-labelledby="universal-scan-title" onClick={e => e.stopPropagation()}>
        <div className="scan-modal-head">
          <span className="scan-modal-icon"><ScanLine size={19} /></span>
          <button type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>
        <span className="eyebrow">SCAN UNIVERSEL · IOS & ANDROID</span>
        <h2 id="universal-scan-title">{title}</h2>
        <p>{subtitle}</p>

        <div className="camera-box">
          <video ref={videoRef} autoPlay muted playsInline />
          <canvas ref={canvasRef} style={{ display: "none" }} />
          <div className="camera-corners"><i /><i /><i /><i /></div>
          <span className="camera-label">
            <QrCode size={14} /> {status || "Lecteur QR prêt"}
          </span>
        </div>

        {cameraError && <div className="camera-help">{cameraError}</div>}

        <label className="button button-secondary button-wide" style={{ marginTop: 12, cursor: "pointer" }}>
          <ImageUp size={15} /> Importer une photo du QR code
          <input type="file" accept="image/*" onChange={handleImageFile} style={{ display: "none" }} />
        </label>

        <form onSubmit={submitManual} className="ticket-lookup">
          Ou saisir le code manuellement
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={manualCode}
              onChange={e => setManualCode(e.target.value)}
              placeholder={placeholder}
              autoCapitalize="characters"
              style={{ flex: 1 }}
            />
            <button type="submit" className="button button-primary button-small">Ouvrir</button>
          </div>
        </form>
      </section>
    </div>
  );
}
