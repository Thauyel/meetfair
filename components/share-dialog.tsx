"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { renderSVG } from "uqr";
import { copyText, shareLink } from "@/lib/client";
import { Dialog, toast } from "./bits";

/** `link(hide)` builds the address, with exact starting points or with rounded ones. */
export function ShareDialog({ title, hint, text, link, canHide = true, onClose }: { title: string; hint: string; text?: string; link: (hide: boolean) => string; canHide?: boolean; onClose: () => void }) {
  const t = useTranslations("share");
  const [hide, setHide] = useState(false);
  const url = link(hide);
  const qr = useMemo(() => {
    try {
      // Built from our own URL by a library that emits rects only.
      return renderSVG(url, { border: 0, ecc: "L" });
    } catch {
      return null; // too long for a QR code: the link still works
    }
  }, [url]);

  return (
    <Dialog title={title} onClose={onClose}>
      <p className="tb-muted">{hint}</p>
      {canHide && (
        <label className="mf-check">
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
          <span>{t("hide")}<br /><span className="mf-hint">{t("hideHint")}</span></span>
        </label>
      )}
      <div className="mf-actions">
        <button type="button" className="tb-btn primary" onClick={async () => {
          const r = await shareLink(title, url, text);
          if (r === "copied") toast(t("copied"));
          if (r === "failed") toast(t("failed"));
          if (r === "copied" || r === "shared") onClose();
        }}>{t("button")}</button>
        <button type="button" className="tb-btn" onClick={async () => toast((await copyText(url)) === "copied" ? t("copied") : t("failed"))}>{t("copy")}</button>
        <button type="button" className="tb-btn ghost" onClick={onClose}>{t("close")}</button>
      </div>
      {qr && (
        <figure className="mf-qrbox">
          <div className="mf-qr" role="img" aria-label={t("qr")} dangerouslySetInnerHTML={{ __html: qr }} />
          <figcaption className="mf-hint" style={{ textAlign: "center", marginTop: 8 }}>{t("qr")}</figcaption>
        </figure>
      )}
    </Dialog>
  );
}
