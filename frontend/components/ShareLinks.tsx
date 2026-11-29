"use client";

import { useState } from "react";
import { LocalTime } from "./LocalTime";
import { SHARE_DAY_OPTIONS, SHARE_DEFAULT_DAYS, createShare, revokeShare, type ShareLink } from "@/lib/share";

/** The URL is the credential, so it is shown once at creation; the list can only say a link exists. */
export function ShareLinks({ versionId, initial }: { versionId: string; initial: ShareLink[] }) {
  const [links, setLinks] = useState(initial);
  const [days, setDays] = useState(SHARE_DEFAULT_DAYS);
  const [fresh, setFresh] = useState<{ id: string; url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const create = async () => {
    setBusy(true);
    setError(null);
    setCopied(false);
    const created = await createShare(versionId, days);
    setBusy(false);
    if (typeof created === "string") return setError(created);
    const { id, token, createdAt, expiresAt } = created;
    setFresh({ id, url: `${window.location.origin}/shared/${token}`, expiresAt });
    setLinks((current) => [{ id, createdAt, expiresAt, revokedAt: null, active: true }, ...current]);
  };

  const revoke = async (id: string) => {
    setBusy(true);
    setError(null);
    const failed = await revokeShare(id);
    setBusy(false);
    if (failed) return setError(failed);
    setFresh((current) => (current?.id === id ? null : current));
    const revokedAt = new Date().toISOString();
    setLinks((current) => current.map((link) => (link.id === id ? { ...link, revokedAt, active: false } : link)));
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
            {SHARE_DAY_OPTIONS.map((option) => (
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
          {links.map((link) => {
            const [state, verb, at] = link.active ? ["Active", "expires", link.expiresAt]
              : link.revokedAt ? ["Withdrawn", "withdrawn", link.revokedAt] : ["Expired", "expired", link.expiresAt];
            return (
              <li key={link.id} data-active={link.active}>
                <div>
                  <b>{state}</b>
                  <p className="method-note">
                    Created <LocalTime value={link.createdAt} /> · {verb} <LocalTime value={at} />
                  </p>
                </div>
                {link.active && (
                  <button type="button" className="secondary" disabled={busy} onClick={() => revoke(link.id)}>
                    Withdraw
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
