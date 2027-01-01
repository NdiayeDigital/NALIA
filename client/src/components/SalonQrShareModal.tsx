import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { jsPDF } from "jspdf";
import { Check, Copy, Download, FileText, Share2, X } from "lucide-react";
import { sanitizeSafeUrl, type Salon } from "@/lib/demoStore";

type Props = {
  salon: Salon;
  onClose: () => void;
};

async function buildPosterCanvas(salon: Salon, url: string): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponible");

  // Warm cream background
  ctx.fillStyle = "#FBF6F3";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Espresso top header band
  ctx.fillStyle = "#2B2220";
  ctx.fillRect(0, 0, canvas.width, 210);

  ctx.fillStyle = "#FBF6F3";
  ctx.font = "bold 54px 'Playfair Display', Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("NALIA", 540, 108);

  ctx.fillStyle = "#F3DCD3";
  ctx.font = "600 22px Inter, sans-serif";
  ctx.fillText("RÉSERVATION & BEAUTÉ", 540, 152);

  // White card container
  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#EADDD6";
  ctx.lineWidth = 4;
  roundRect(ctx, 110, 260, 860, 930, 36);
  ctx.fill();
  ctx.stroke();

  // Optional salon logo above name
  const safeLogo = sanitizeSafeUrl(salon.logoUrl);
  let titleOffsetY = 365;
  if (safeLogo) {
    try {
      const logoImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = safeLogo;
      });
      ctx.save();
      roundRect(ctx, 490, 286, 100, 100, 24);
      ctx.clip();
      ctx.drawImage(logoImg, 490, 286, 100, 100);
      ctx.restore();
      ctx.strokeStyle = "#e6dfd8";
      ctx.lineWidth = 3;
      roundRect(ctx, 490, 286, 100, 100, 24);
      ctx.stroke();
      titleOffsetY = 430;
    } catch {
      // Fallback without logo if CORS blocks external image
    }
  }

  // Salon name & location
  ctx.fillStyle = "#2B2220";
  ctx.font = "bold 54px 'Playfair Display', Georgia, serif";
  ctx.fillText(salon.name.slice(0, 26), 540, titleOffsetY);

  ctx.fillStyle = "#6F5A52";
  ctx.font = "28px Inter, sans-serif";
  const loc = [salon.address, salon.city].filter(Boolean).join(" · ").slice(0, 48);
  ctx.fillText(loc || "Rendez-vous sur NALIA", 540, titleOffsetY + 46);

  // QR code centered — strictly black on white for reliable scanning
  const qrCanvas = document.createElement("canvas");
  await QRCode.toCanvas(qrCanvas, url, {
    width: 480,
    margin: 2,
    color: { dark: "#000000", light: "#FFFFFF" },
  });
  ctx.fillStyle = "#FFFFFF";
  ctx.strokeStyle = "#EADDD6";
  ctx.lineWidth = 3;
  roundRect(ctx, 276, 468, 528, 528, 28);
  ctx.fill();
  ctx.stroke();
  ctx.drawImage(qrCanvas, 300, 492, 480, 480);

  // Code badge
  ctx.fillStyle = "#6F5A52";
  ctx.font = "bold 24px Inter, sans-serif";
  ctx.fillText("CODE DU SALON", 540, 1052);

  ctx.fillStyle = "#2B2220";
  ctx.font = "bold 62px monospace";
  ctx.fillText(salon.code, 540, 1122);

  // Footer CTA
  ctx.fillStyle = "#2B2220";
  ctx.font = "30px Inter, sans-serif";
  ctx.fillText("Scannez pour voir nos coiffures & réserver", 540, 1265);

  ctx.fillStyle = "#6F5A52";
  ctx.font = "22px Inter, sans-serif";
  ctx.fillText(url.replace(/^https?:\/\//, ""), 540, 1308);

  return canvas;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export default function SalonQrShareModal({ salon, onClose }: Props) {
  const publicUrl = `${typeof window === "undefined" ? "https://nalia.app" : window.location.origin}/salon/${salon.code}`;
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState<"png" | "pdf" | "share" | null>(null);

  useEffect(() => {
    QRCode.toDataURL(publicUrl, {
      width: 320,
      margin: 2,
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [publicUrl]);

  const notify = (text: string) => {
    setFeedback(text);
    window.setTimeout(() => setFeedback(""), 2400);
  };

  const downloadPng = async () => {
    setBusy("png");
    try {
      const canvas = await buildPosterCanvas(salon, publicUrl);
      const dataUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = `NALIA-QR-${salon.code}.png`;
      link.href = dataUrl;
      link.click();
      notify("Image PNG téléchargée");
    } catch {
      notify("Erreur lors de la création du PNG");
    } finally {
      setBusy(null);
    }
  };

  const sharePng = async () => {
    setBusy("share");
    try {
      const canvas = await buildPosterCanvas(salon, publicUrl);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
      if (blob && navigator.canShare) {
        const file = new File([blob], `NALIA-QR-${salon.code}.png`, { type: "image/png" });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `Réservez chez ${salon.name}`,
            text: `Scannez le QR code ou utilisez le code ${salon.code} : ${publicUrl}`,
            files: [file],
          });
          notify("Carte partagée");
          return;
        }
      }
      await navigator.clipboard?.writeText(publicUrl);
      notify("Lien copié (partage image non supporté ici)");
    } catch {
      // User cancelled share dialog
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async () => {
    setBusy("pdf");
    try {
      const canvas = await buildPosterCanvas(salon, publicUrl);
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });
      pdf.addImage(imgData, "PNG", 0, 0, 148, 185);
      pdf.setFontSize(9);
      pdf.setTextColor(120, 110, 115);
      pdf.text("Imprimez cette affiche et placez-la au comptoir ou sur votre miroir.", 74, 196, { align: "center" });
      pdf.save(`NALIA-QR-${salon.code}.pdf`);
      notify("Affiche PDF (A5) téléchargée");
    } catch {
      notify("Erreur lors de la création du PDF");
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard?.writeText(publicUrl);
      notify("Lien public copié !");
    } catch {
      notify("Impossible de copier le lien");
    }
  };

  const shareWhatsApp = () => {
    const text = encodeURIComponent(`Bonjour ! Découvrez nos coiffures et réservez votre rendez-vous chez ${salon.name} avec le code ${salon.code} :\n${publicUrl}`);
    window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <section className="scan-modal qr-share-modal" role="dialog" aria-modal="true" aria-labelledby="qr-share-title" onClick={e => e.stopPropagation()}>
        <div className="scan-modal-head">
          <span className="eyebrow">MON QR CODE À PARTAGER</span>
          <button type="button" onClick={onClose} aria-label="Fermer"><X size={19} /></button>
        </div>

        <div className="qr-poster-preview">
          <div className="qr-poster-top">
            <img src="/brand/nalia-app-icon.png" alt="NALIA" />
            <span>NALIA</span>
          </div>
          {sanitizeSafeUrl(salon.logoUrl) && (
            <img
              src={sanitizeSafeUrl(salon.logoUrl)}
              alt={`Logo ${salon.name}`}
              className="qr-poster-logo"
            />
          )}
          <h3 id="qr-share-title">{salon.name}</h3>
          <p className="qr-poster-loc">{salon.city}{salon.address ? ` · ${salon.address}` : ""}</p>
          <div className="qr-poster-frame">
            {qrDataUrl ? <img src={qrDataUrl} alt={`QR code ${salon.code}`} /> : <div className="qr-loading">QR…</div>}
          </div>
          <div className="qr-poster-code">
            <small>CODE DU SALON</small>
            <strong>{salon.code}</strong>
          </div>
          <p className="qr-poster-cta">Scannez pour voir nos coiffures & réserver</p>
        </div>

        <div className="qr-export-grid">
          <button type="button" className="button button-primary" onClick={downloadPng} disabled={busy !== null}>
            <Download size={15} /> {busy === "png" ? "Création…" : "Image PNG"}
          </button>
          <button type="button" className="button button-secondary" onClick={downloadPdf} disabled={busy !== null}>
            <FileText size={15} /> {busy === "pdf" ? "Création…" : "PDF A5"}
          </button>
          <button type="button" className="button button-secondary" onClick={sharePng} disabled={busy !== null}>
            <Share2 size={15} /> Partager
          </button>
          <button type="button" className="button button-secondary" onClick={copyLink}>
            <Copy size={15} /> Copier lien
          </button>
        </div>

        <button type="button" className="button button-whatsapp button-wide" onClick={shareWhatsApp}>
          Envoyer sur WhatsApp
        </button>

        {feedback && <p className="qr-feedback" role="status"><Check size={14} /> {feedback}</p>}
      </section>
    </div>
  );
}
