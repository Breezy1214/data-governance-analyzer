"use client";

import { useState } from "react";
import { LocalTime } from "./LocalTime";
import {
  SHARE_DEFAULT_DAYS, SHARE_MAX_DAYS, SHARE_MIN_DAYS, isShareLink, type ShareLink,
} from "@/lib/share";

/**
 * Read-only share links for legal or partner review (SCRUM-36).
 *
 * The URL is the credential, so the token is shown once, at creation, and never again:
 * the list below can only say that a link exists, when it expires, and whether it has
 * been withdrawn. Losing the URL means making a new link, not recovering the old one.
 */

const FAILED = "That didn't work. Try again.";

export function ShareLinks({ versionId, initial }: { versionId: string; initial: ShareLink[] }) {
  const [links, setLinks] = useState(initial);
  const [days, setDays] = useState(SHARE_DEFAULT_DAYS);
  const [fresh, setFresh] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const refresh = async () => {
    const response = await fetch(`/api/shares/${versionId}`, { cache: "no-store" });
    if (!response.ok) return;
    const body: unknown = await response.json().catch(() => null);
    if (Array.isArray(body)) setLinks(body.filter(isShareLink));
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const response = await fetch("/api/shares", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId, days }),
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !body || typeof body !== "object" || !("token" in body)) throw new Error(FAILED);
      const { token, expiresAt } = body as { token: string; expiresAt: string };
      setFresh({ url: `${window.location.origin}/shared/${token}`, expiresAt });
      await refresh();
    } catch {
      setError(FAILED);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/shares/${id}`, { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error(FAILED);
      // A withdrawn link is dead immediately; drop the copied URL with it.
      setFresh(null);
      await refresh();
    } catch {
      setError(FAILED);
    } finally {
      setBusy(false);
    }
  };

  const active = links.filter((link) => link.active);
  return (
    <div className="card shares">
      <h3 className="card-title">Share for review</h3>
      <p className="lede">
        Create a link that lets someone read this assessment without an account. The link
        expires, you can withdraw it at any time, and it shows no account details of yours.
      </p>

      <div className="share-create">
        <label className="select-field" htmlFor="share-days">
          <span>Link expires after</span>
          <select
            id="share-days"
            value={days}
            disabled={busy}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            {[SHARE_MIN_DAYS, 7, 30, SHARE_MAX_DAYS].map((option) => (
              <option key={option} value={option}>{option} {option === 1 ? "day" : "days"}</option>
            ))}
          </select>
        </label>
        <button type="button" className="primary" disabled={busy} aria-busy={busy} onClick={create}>
          {busy ? "Working…" : "Create link"}
        </button>
      </div>

      {fresh && (
        <div className="save-note share-fresh">
          <p><b>Copy this link now.</b> It is shown once and cannot be shown again.</p>
          <code className="share-url">{fresh.url}</code>
          <div className="draft-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                navigator.clipboard?.writeText(fresh.url).then(() => setCopied(true), () => setCopied(false));
              }}
            >
              {copied ? "Copied" : "Copy link"}
            </button>
            <span className="method-note">Stops working <LocalTime value={fresh.expiresAt} />.</span>
          </div>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}

      <h4 className="share-list-title">
        Links for this version <span className="outcome-counts">{active.length} active</span>
      </h4>
      {links.length === 0 ? (
        <p className="method-note">No links yet.</p>
      ) : (
        <ul className="share-list">
          {links.map((link) => (
            <li key={link.id} data-active={link.active}>
              <div>
                <b>{link.active ? "Active" : link.revokedAt ? "Withdrawn" : "Expired"}</b>
                <p className="method-note">
                  Created <LocalTime value={link.createdAt} />
                  {link.active
                    ? <> · expires <LocalTime value={link.expiresAt} /></>
                    : link.revokedAt
                      ? <> · withdrawn <LocalTime value={link.revokedAt} /></>
                      : <> · expired <LocalTime value={link.expiresAt} /></>}
                </p>
              </div>
              {link.active && (
                <button type="button" className="secondary" disabled={busy} onClick={() => revoke(link.id)}>
                  Withdraw
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
