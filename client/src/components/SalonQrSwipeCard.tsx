import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  MessageCircle,
  QrCode,
  ScanLine,
} from "lucide-react";
import InlineQrScanner from "./InlineQrScanner";
import { sanitizeSafeUrl, type Salon } from "@/lib/demoStore";

type SalonQrSwipeCardProps = {
  salon: Salon;
  bookingUrl: string;
  whatsappShareUrl: string;
  canScan: boolean;
  onExportQr: () => void;
  onTicketDetected: (raw: string) => void;
};

export default function SalonQrSwipeCard({
  salon,
  bookingUrl,
  whatsappShareUrl,
  canScan,
  onExportQr,
  onTicketDetected,
}: SalonQrSwipeCardProps) {
  const [face, setFace] = useState<0 | 1>(0);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const horizontalLockedRef = useRef(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(bookingUrl, {
      width: 320,
      margin: 2,
      color: { dark: "#171412", light: "#FFFFFF" },
    })
      .then(url => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [bookingUrl]);

  const goToFace = (next: 0 | 1) => {
    if (next === 1 && !canScan) return;
    setFace(next);
    setDragOffsetPx(0);
    setIsDragging(false);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!canScan) return;
    const touch = event.touches[0];
    startXRef.current = touch.clientX;
    startYRef.current = touch.clientY;
    horizontalLockedRef.current = false;
    setIsDragging(true);
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (startXRef.current === null || startYRef.current === null || !canScan) return;
    const touch = event.touches[0];
    const dx = touch.clientX - startXRef.current;
    const dy = touch.clientY - startYRef.current;

    if (!horizontalLockedRef.current) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) {
        startXRef.current = null;
        startYRef.current = null;
        setIsDragging(false);
        setDragOffsetPx(0);
        return;
      }
      if (Math.abs(dx) > 10) {
        horizontalLockedRef.current = true;
      }
    }

    if (horizontalLockedRef.current) {
      const clamped = Math.max(-180, Math.min(180, dx));
      if ((face === 0 && clamped < 0) || (face === 1 && clamped > 0)) {
        setDragOffsetPx(clamped);
      } else {
        setDragOffsetPx(clamped * 0.25);
      }
    }
  };

  const handleTouchEnd = () => {
    if (!canScan) return;
    if (horizontalLockedRef.current) {
      if (face === 0 && dragOffsetPx < -55) {
        setFace(1);
      } else if (face === 1 && dragOffsetPx > 55) {
        setFace(0);
      }
    }
    startXRef.current = null;
    startYRef.current = null;
    horizontalLockedRef.current = false;
    setIsDragging(false);
    setDragOffsetPx(0);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!canScan) return;
    if (event.key === "ArrowLeft") goToFace(0);
    if (event.key === "ArrowRight") goToFace(1);
  };

  const safeLogo = sanitizeSafeUrl(salon.logoUrl);
  const translateStyle = {
    transform: `translate3d(calc(${face === 0 ? "0%" : "-50%"} + ${dragOffsetPx}px), 0, 0)`,
  };

  return (
    <section
      className="salon-qr-swipe-card"
      aria-label="Carte QR du salon et scanner client"
      onKeyDown={handleKeyDown}
    >
      <div className="salon-qr-swipe-header" role="tablist" aria-label="Mode carte QR">
        <button
          type="button"
          role="tab"
          aria-selected={face === 0}
          className={face === 0 ? "active" : ""}
          onClick={() => goToFace(0)}
        >
          <QrCode size={16} aria-hidden="true" />
          <span>Ma carte QR</span>
        </button>
        {canScan && (
          <button
            type="button"
            role="tab"
            aria-selected={face === 1}
            className={face === 1 ? "active" : ""}
            onClick={() => goToFace(1)}
          >
            <ScanLine size={16} aria-hidden="true" />
            <span>Scanner client</span>
          </button>
        )}
      </div>

      <div
        className="salon-qr-swipe-viewport"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <div
          className={`salon-qr-swipe-track ${isDragging ? "is-dragging" : ""}`}
          style={translateStyle}
        >
          {/* Face 1: Carte QR du salon */}
          <div className="salon-qr-face salon-qr-face-code" aria-hidden={face !== 0}>
            <div className="salon-qr-identity">
              <span className="salon-qr-logo-wrap">
                {safeLogo ? (
                  <img src={safeLogo} alt={`Logo ${salon.name}`} />
                ) : (
                  salon.name.slice(0, 1).toUpperCase()
                )}
              </span>
              <div>
                <span className="eyebrow">CARTE QR DU SALON</span>
                <h2>{salon.name}</h2>
                <small>Code salon : <b>{salon.code}</b></small>
              </div>
            </div>

            <div className="salon-qr-frame">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code de réservation du salon ${salon.name}`}
                  width={220}
                  height={220}
                />
              ) : (
                <div className="salon-qr-placeholder" aria-hidden="true">
                  <QrCode size={48} />
                </div>
              )}
            </div>

            <div className="salon-qr-face-actions">
              <button
                type="button"
                className="button button-primary nalia-touch-btn"
                onClick={onExportQr}
              >
                <Download size={16} aria-hidden="true" />
                <span>PNG / PDF</span>
              </button>
              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="button button-whatsapp nalia-touch-btn"
              >
                <MessageCircle size={16} aria-hidden="true" />
                <span>WhatsApp</span>
              </a>
            </div>

            {canScan && (
              <button
                type="button"
                className="salon-qr-swipe-hint"
                onClick={() => goToFace(1)}
              >
                <span>Glissez vers la gauche pour scanner un ticket client</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Face 2: Scanner le QR d'une cliente */}
          <div className="salon-qr-face salon-qr-face-scan" aria-hidden={face !== 1}>
            <div className="salon-qr-scan-head">
              <div>
                <span className="eyebrow">SCANNER UN TICKET</span>
                <h2>Valider une arrivée</h2>
              </div>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => goToFace(0)}
              >
                <ChevronLeft size={15} aria-hidden="true" /> Carte QR
              </button>
            </div>

            <InlineQrScanner
              active={face === 1 && canScan}
              placeholder="Réf. ticket (ex. NL-82K4)"
              submitLabel="Vérifier"
              statusIdle="Pointez vers le ticket QR de la cliente"
              onDetected={onTicketDetected}
            />
          </div>
        </div>
      </div>

      {canScan && (
        <div className="salon-qr-dots" aria-label="Changer de face de la carte">
          <button
            type="button"
            className={face === 0 ? "dot active" : "dot"}
            onClick={() => goToFace(0)}
            aria-label="Afficher ma carte QR salon"
          />
          <button
            type="button"
            className={face === 1 ? "dot active" : "dot"}
            onClick={() => goToFace(1)}
            aria-label="Afficher le scanner de ticket client"
          />
        </div>
      )}
    </section>
  );
}
