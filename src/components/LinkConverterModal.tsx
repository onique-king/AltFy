import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Check, Copy, LockKeyhole } from "lucide-react";
import { useLanguage } from "../i18n/translations";
import "./LinkConverterModal.css";

export const isClientLink = (value: string) => /^(happ|incy|v2rayng|hiddify|streisand):\/\//i.test(value.trim());

export function extractSubscription(input: string): string {
  const raw = input.trim();
  const direct = /^https?:\/\//i;
  const decode = (s: string) => {
    for (let i = 0; i < 3 && !direct.test(s); i++) {
      const next = decodeURIComponent(s);
      if (next === s) break;
      s = next;
    }
    return s;
  };
  try {
    let url = raw;
    if (isClientLink(raw)) {
      const path = raw.match(/^(?:happ:\/\/(?:add|sub|crypt[^/?#]*)|incy:\/\/(?:add|import)|(?:hiddify|streisand):\/\/import)\/(.+)$/i)?.[1];
      if (path && !path.startsWith("?")) {
        if (direct.test(path)) {
          const [base, query] = path.split("#", 1)[0].split(/\?(.*)/s);
          const parts = query?.split("&").filter(p => !/^(?:name|remarks?|profileName|title)=/i.test(p));
          url = parts?.length ? base + "?" + parts.join("&") : base;
        } else {
          url = decode(path.split(/[?#&]/, 1)[0]);
        }
      } else if (/^(?:v2rayng:\/\/install-(?:config|sub)|happ:\/\/(?:add|sub|crypt[^/?#]*)|incy:\/\/(?:add|import)|(?:hiddify|streisand):\/\/import)\/?\?/i.test(raw)) {
        // Decode only the wrapper, preserving signed query parameters and literal plus signs.
        const target = raw.split("#", 1)[0].match(/[?&]url=([^&]*)/i)?.[1];
        url = decode(target || "");
      } else return "";
    }
    if (!/^https?:\/\/[^/?#]/i.test(url) || /[\s\\]/.test(url)) return "";
    const parsed = new URL(url);
    return parsed.hostname ? url.split("#", 1)[0] : "";
  } catch { return ""; }
}

type Props = { initial?: string; onClose: () => void; onAdd: (url: string) => Promise<void> };

export default function LinkConverterModal({ initial = "", onClose, onAdd }: Props) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(initial);
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lookup = useRef<Promise<string> | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const source = extractSubscription(value);
  const web = /^https:\/\//i.test(value.trim()) && !!source;
  const url = preview ?? (source || (/^happ:\/\/crypt/i.test(value.trim()) ? value.trim() : ""));
  const crypt = /^happ:\/\/crypt/i.test(url);
  const resolvePage = () => {
    if (!web) return Promise.resolve(source);
    if (!lookup.current) {
      const request = invoke<string>("extract_subscription_from_page", { url: source });
      lookup.current = request;
      request.then(link => {
        if (lookup.current === request) setPreview(link);
      }, reason => {
        if (lookup.current === request) {
          setPreview("");
          setError(String(reason));
        }
      }).finally(() => {
        if (lookup.current === request) setChecking(false);
      });
    }
    return lookup.current;
  };
  useEffect(() => {
    if (!web) return;
    setChecking(true);
    const timer = window.setTimeout(resolvePage, 350);
    return () => window.clearTimeout(timer);
  }, [value]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => { lookup.current = null; el.close(); };
  }, []);

  const add = async () => {
    if (!source || busy || crypt) return;
    setBusy(true);
    setError("");
    try {
      const link = await resolvePage().catch(() => source);
      if (/^happ:\/\/crypt/i.test(link)) return;
      await onAdd(link);
      onClose();
    }
    catch (e) {
      setError(String(e) === "HWID_REQUIRED"
        ? t("Сервер требует HWID. Проверьте настройки передачи HWID.", "This server requires HWID. Check your HWID settings.")
        : String(e));
    } finally { setBusy(false); }
  };

  return <dialog ref={dialog} className="link-converter" aria-labelledby="converter-title"
    onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
    onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
    <h2 id="converter-title"><LockKeyhole size={19}/>{t("Преобразование закрытой ссылки", "Convert a client link")}</h2>
    <p>{t("Извлечение прямой ссылки подписки из диплинков Happ, v2rayNG, Hiddify и других клиентов", "Extract a subscription URL from Happ, v2rayNG, Hiddify and other client links.")}</p>
    <label>{t("Исходная ссылка", "Source link")}
      <textarea rows={3} spellCheck={false} disabled={busy} value={value} placeholder="happ://add/…"
        onChange={e => {
          lookup.current = null;
          setPreview(null); setChecking(false);
          setValue(e.target.value); setCopied(""); setError("");
        }}/>
    </label>
    <label>{t("Прямая ссылка", "Subscription URL")}
      <output aria-live="polite">{checking ? t("Проверка ссылки…", "Checking link…") : url || "https://…"}</output>
    </label>
    {(crypt || (value.trim() && !source)) && <p role="alert">{crypt
      ? t("Ссылка использует шифрование Happ Crypt и работает только в приложении Happ. Её можно скопировать.", "This encrypted link only works in Happ. You can copy it.")
      : t("Не удалось найти прямую ссылку HTTP или HTTPS.", "No HTTP or HTTPS URL found.")}</p>}
    {error && <p role="alert">{error}</p>}
    <footer>
      <button disabled={busy} onClick={onClose}>{t("Назад", "Back")}</button>
      <button disabled={!url || busy || checking} onClick={async () => {
        try { await navigator.clipboard.writeText(url); setCopied(url); setError(""); }
        catch { setError(t("Не удалось скопировать ссылку.", "Could not copy the URL.")); }
      }}>{url && copied === url ? <><Check size={14}/>{t("Скопировано", "Copied")}</> : <><Copy size={14}/>{t("Копировать", "Copy")}</>}</button>
      <button disabled={!source || busy || crypt} onClick={add}>{busy ? t("Добавление…", "Adding…") : t("Добавить в подписки", "Add to subscriptions")}</button>
    </footer>
  </dialog>;
}
