import {
  DEMO_ENTRY_PAGE,
  normalizePhone,
  type BusinessDto,
  type ShareLinkDto,
  type WebsiteDto,
  type WhatsAppMessageDto,
  type WhatsAppSettingsDto,
} from '@kenyx/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2 } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useT, type Dictionary } from '../i18n/index.ts';
import { api, ApiError, errorText } from '../lib/api.ts';
import { shareMessage, whatsappUrl } from '../lib/whatsapp.ts';
import { Mark } from './Mark.tsx';
import { Field } from './ui.tsx';

/** The WhatsApp glyph, in its own green unless the button is green itself. */
function WhatsAppIcon({ color = '#25D366' }: { color?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" className="wa-icon" aria-hidden>
      <path
        fill={color}
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.1 5.1 0 0 0 1.1 2.7 11.7 11.7 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.7-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3Z"
      />
    </svg>
  );
}

const FRESH = 30_000;
/** Numbers without a country code are read as Indian, like the server's default region. */
const REGION = 'IN';
/** Flags that say the contact number may be wrong. */
const UNSURE_NUMBER = new Set(['CHECK_CONTACT', 'CHECK_HEARD_NUMBER']);
/** Stand in for the links in the preview until they are made. */
const LINK_PLACEHOLDER = '[website link]';
const DEMO_PLACEHOLDER = '[demo software link]';

/** Opens the blank tab now, during the click, so that the browser does not block it. */
function openTab() {
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  return tab;
}

/**
 * Sends the website to its owner on WhatsApp. The button opens a panel with the owner's name, mobile
 * number and the business name, and the message; sending opens WhatsApp with it written in. A new
 * number or name is saved to the business. `compact` shows icons only; `copy` adds copying the link.
 */
export function ShareButton({
  websiteId,
  businessId,
  compact,
  copy,
}: {
  websiteId: string;
  businessId: string;
  compact?: boolean;
  copy?: boolean;
}) {
  const t = useT();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [copied, setCopied] = useState<'yes' | string | null>(null);

  const copyLink = async () => {
    setFailed(false);
    setCopied(null);
    setBusy(true);
    let link: ShareLinkDto | null = null;
    try {
      link = await api.shareWebsite(websiteId);
      await navigator.clipboard.writeText(link.url);
      setCopied('yes');
    } catch {
      // Without clipboard access the link is shown to copy by hand.
      if (link) setCopied(link.url);
      else setFailed(true);
    }
    setBusy(false);
  };

  return (
    <span className={compact ? 'share compact' : 'share'}>
      <button
        ref={button}
        type="button"
        className={compact ? 'quiet icon share-wa' : 'share-wa'}
        aria-label={t.share.send}
        aria-haspopup="dialog"
        title={t.share.send}
        disabled={busy}
        onClick={() => {
          setFailed(false);
          setBlocked(null);
          setOpen(true);
        }}
      >
        {busy ? <Mark tone="busy" /> : <WhatsAppIcon />}
        {!compact && <span>{t.share.send}</span>}
      </button>
      {copy && (
        <button
          type="button"
          className={compact ? 'quiet icon' : 'quiet'}
          aria-label={copied === 'yes' ? t.share.copied : t.share.copy}
          title={t.share.copy}
          disabled={busy}
          onClick={() => void copyLink()}
        >
          <Link2 size={18} aria-hidden />
          {!compact && <span>{copied === 'yes' ? t.share.copied : t.share.copy}</span>}
        </button>
      )}
      {open && (
        <SendPanel
          websiteId={websiteId}
          businessId={businessId}
          onClose={() => {
            setOpen(false);
            button.current?.focus();
          }}
          onBlocked={setBlocked}
        />
      )}
      {copied === 'yes' && compact && (
        <span className="sr" role="status">
          {t.share.copied}
        </span>
      )}
      {copied && copied !== 'yes' && (
        <input
          className="share-url"
          readOnly
          value={copied}
          aria-label={t.share.link}
          onFocus={(e) => e.target.select()}
        />
      )}
      {failed && (
        <span className="lost" role="alert">
          {t.share.failed}
        </span>
      )}
      {/* The browser kept the new tab from opening: the same link, to open by hand */}
      {blocked && (
        <a className="button" href={blocked} target="_blank" rel="noopener noreferrer">
          {t.share.openWhatsApp}
        </a>
      )}
    </span>
  );
}

/** The panel: a modal dialog in the middle of the screen on wide screens, a sheet at the bottom on phones. */
function SendPanel({
  websiteId,
  businessId,
  onClose,
  onBlocked,
}: {
  websiteId: string;
  businessId: string;
  onClose: () => void;
  onBlocked: (url: string) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDialogElement>(null);
  const site = useQuery({
    queryKey: ['website', websiteId],
    queryFn: () => api.website(websiteId),
    staleTime: FRESH,
  });
  const business = useQuery({
    queryKey: ['business', businessId],
    queryFn: () => api.business(businessId),
    staleTime: FRESH,
  });
  // Whether messages go from the organization's own number; any failure means WhatsApp is opened instead.
  const direct = useQuery({ queryKey: ['whatsapp'], queryFn: api.whatsapp, staleTime: 60_000, retry: false });
  const loading = site.isPending || business.isPending || direct.isPending;

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="share-panel"
      aria-labelledby={`${websiteId}-share-title`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <h2 id={`${websiteId}-share-title`}>{site.data?.demo ? t.share.titleDemo : t.share.title}</h2>
      {loading ? (
        <p className="spinner" role="status">
          <Mark tone="busy" /> {t.common.loading}
        </p>
      ) : site.data ? (
        <SendForm
          site={site.data}
          business={business.data ?? null}
          direct={direct.data?.configured ? direct.data : null}
          onClose={onClose}
          onBlocked={onBlocked}
        />
      ) : (
        <>
          <p className="lost" role="alert">
            {t.share.failed}
          </p>
          <button type="button" onClick={onClose}>
            {t.common.cancel}
          </button>
        </>
      )}
    </dialog>
  );
}

function statusText(m: WhatsAppMessageDto, t: Dictionary): string {
  if (m.status === 'failed') {
    const known = t.errors as Partial<Record<string, string>> | null;
    return (known ? known[m.errorCode ?? ''] : m.errorMessage) ?? t.share.sendFailed;
  }
  if (m.status === 'read') return t.share.read;
  if (m.status === 'delivered') return t.share.delivered;
  if (m.status === 'queued') return t.share.sending;
  return t.share.sent;
}

function SendForm({
  site,
  business,
  direct,
  onClose,
  onBlocked,
}: {
  site: WebsiteDto;
  business: BusinessDto | null;
  /** Set up on the server: sent from the organization's number, without opening WhatsApp */
  direct: WhatsAppSettingsDto | null;
  onClose: () => void;
  onBlocked: (url: string) => void;
}) {
  const t = useT();
  const queries = useQueryClient();
  const flagged = !!business?.flags.some((f) => UNSURE_NUMBER.has(f.code));
  const savedName = business?.ownerName ?? '';
  const [name, setName] = useState(savedName);
  const [number, setNumber] = useState(
    site.ownerPhone ?? business?.contactNormalized ?? business?.contactOriginal ?? '',
  );
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const noteId = useId();
  const numberField = useRef<HTMLInputElement>(null);
  const sendField = useRef<HTMLButtonElement>(null);
  // After the dialog is open: the number when it needs a look, otherwise straight to sending.
  useEffect(() => {
    (number && !flagged ? sendField : numberField).current?.focus();
    // Only when the panel opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [failed, setFailed] = useState(false);
  const businessName = site.businessName ?? business?.name ?? null;
  const published = site.publishedVersion !== null && site.publicUrl;
  const [sent, setSent] = useState<WhatsAppMessageDto | null>(null);
  const [refused, setRefused] = useState<{ error: unknown } | null>(null);
  // Delivery receipts, while the panel is open, when the server receives them
  const receipt = useQuery({
    queryKey: ['whatsapp-message', sent?.id],
    queryFn: () => api.whatsappMessage(sent!.id),
    enabled: !!sent && !!direct?.webhooks,
    refetchInterval: (q) => (['queued', 'sent'].includes(q.state.data?.status ?? 'sent') ? 4000 : false),
  });
  const status = receipt.data ?? sent;
  // The approved template reads like the message, without the line about 7 days. With demo
  // software, the second template: the demo opens under the same link as the website.
  const preview = shareMessage({
    ownerName: name,
    businessName,
    link: published
      ? { url: site.publicUrl!, kind: 'published' }
      : { url: LINK_PLACEHOLDER, kind: direct ? 'published' : 'share' },
    demo: site.demo ? (published ? `${site.publicUrl}/app/${DEMO_ENTRY_PAGE}` : DEMO_PLACEHOLDER) : null,
  });

  /** Keeps a new number or name for next time; a refusal never stops the message. */
  const save = async (phone: string) => {
    if (!business) return;
    const newName = name.trim();
    const patch = {
      ...(phone !== business.contactNormalized && { contactNumber: phone }),
      ...(newName && newName !== savedName && { fullName: newName }),
    };
    if (!Object.keys(patch).length) return;
    try {
      await api.updateOwner(business.ownerId, patch);
      void queries.invalidateQueries({ queryKey: ['website', site.id] });
      void queries.invalidateQueries({ queryKey: ['business', business.id] });
    } catch {
      // No permission, or someone else changed the owner: send anyway.
    }
  };

  const checked = () => {
    const phone = normalizePhone(number.trim(), REGION);
    setInvalid(!phone);
    return phone;
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    const phone = checked();
    if (!phone) return;
    setFailed(false);
    setRefused(null);
    if (direct) {
      setBusy(true);
      void (async () => {
        await save(phone);
        try {
          setSent(await api.sendWhatsApp(site.id, { to: phone, ownerName: name.trim() || null }));
          if (business) void queries.invalidateQueries({ queryKey: ['business-whatsapp', business.id] });
        } catch (err) {
          setRefused({ error: err });
        }
        setBusy(false);
      })();
      return;
    }
    openWhatsApp(phone, true);
  };

  /** The wa.me way: a blank tab now, during the click, then WhatsApp with the message written in. */
  const openWhatsApp = (phone: string, keep: boolean) => {
    setFailed(false);
    const tab = openTab();
    setBusy(true);
    void (async () => {
      if (keep) await save(phone);
      try {
        const link = await api.shareWebsite(site.id);
        // The server says whether the version the link shows has demo software.
        const url = whatsappUrl(
          phone,
          shareMessage({ ownerName: name, businessName, link, demo: link.demoUrl ?? null }),
        );
        if (tab && !tab.closed) tab.location.href = url;
        else onBlocked(url);
        onClose();
      } catch {
        tab?.close();
        setFailed(true);
        setBusy(false);
      }
    })();
  };

  return (
    <form className="share-form" onSubmit={send} noValidate>
      <Field label={t.share.owner}>
        <input value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </Field>
      <label className="field">
        <span>{t.share.number}</span>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="98250 12345"
          value={number}
          aria-invalid={invalid || undefined}
          ref={numberField}
          aria-describedby={flagged ? noteId : undefined}
          onChange={(e) => {
            setNumber(e.target.value);
            setInvalid(false);
          }}
        />
      </label>
      {flagged && (
        <small id={noteId} className="share-note">
          {t.share.unsure}
        </small>
      )}
      {invalid && (
        <p className="lost" role="alert">
          {t.share.invalid}
        </p>
      )}
      <Field label={t.share.company}>
        <input value={businessName ?? ''} readOnly />
      </Field>
      <div className="share-preview">
        <span>{t.share.message}</span>
        <p aria-label={t.share.message}>{preview}</p>
      </div>
      {direct && !sent && <p className="muted small">{t.share.from(direct.senderDisplay ?? null)}</p>}
      {failed && (
        <p className="lost" role="alert">
          {t.share.failed}
        </p>
      )}
      {refused && (
        <div className="share-refused" role="alert">
          <p className="lost">
            {refused.error instanceof ApiError && refused.error.code.startsWith('WHATSAPP_')
              ? errorText(refused.error, t)
              : t.share.sendFailed}
          </p>
          <button
            type="button"
            onClick={() => {
              const phone = checked();
              if (phone) openWhatsApp(phone, false);
            }}
          >
            <WhatsAppIcon /> {t.share.instead}
          </button>
        </div>
      )}
      {status ? (
        <div className="actions">
          <p className={status.status === 'failed' ? 'lost' : 'share-sent'} role="status">
            {statusText(status, t)}
          </p>
          <button type="button" className="quiet" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      ) : (
        <div className="actions">
          <button
            type="submit"
            className="wa-send"
            disabled={busy}
            aria-busy={busy || undefined}
            ref={sendField}
          >
            {busy ? <Mark tone="busy" /> : <WhatsAppIcon color="currentColor" />}
            {t.share.send}
          </button>
          <button type="button" className="quiet" disabled={busy} onClick={onClose}>
            {t.common.cancel}
          </button>
        </div>
      )}
    </form>
  );
}
