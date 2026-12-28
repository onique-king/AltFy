import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useLanguage } from "../i18n/translations";

export default function UpdatePrompt({ enabled }: { enabled: boolean }) {
  const { t } = useLanguage();
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const offer = (event: Event) => setVersion((event as CustomEvent<string>).detail);
    window.addEventListener("altfy-update", offer);
    return () => window.removeEventListener("altfy-update", offer);
  }, []);
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let active = true;
    const check = async () => {
      if (!await invoke<boolean>("updates_configured")) return;
      const { app } = await invoke<{app: string}>("get_binary_status", { quick: true });
      const next = await invoke<string>("check_app_updates", { name: null });
      if (active && /^\d+\.\d+\.\d+$/.test(next) && next.localeCompare(app, "en", { numeric: true }) > 0) setVersion(next);
    };
    const poll = () => void check().catch(() => {});
    poll();
    const timer = window.setInterval(poll, 86400000);
    return () => { active = false; clearInterval(timer); };
  }, [enabled]);
  useEffect(() => {
    if (version) dialog.current?.showModal();
    else dialog.current?.close();
    setError("");
  }, [version]);
  async function install() {
    setBusy(true);
    try { await invoke("install_update", { version }); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} onCancel={event => {
    event.preventDefault();
    if (!busy) setVersion("");
  }} className="m-auto w-96 rounded-2xl p-5 backdrop:bg-black/50 bg-[var(--surface)] text-inherit">
    <h2 className="font-semibold">AltFy {version}</h2>
    <p className="my-3 text-sm">{t("Проверить подпись и запустить установщик? AltFy закроется, соединения прервутся.",
      "Verify the signature and launch setup? AltFy will close and connections will stop.")}</p>
    {error && <p className="core-error" role="alert">{error}</p>}
    <div className="flex justify-end gap-2">
      <button disabled={busy} className="secondary-action" onClick={() => setVersion("")}>{t("Позже", "Later")}</button>
      <button disabled={busy} className="primary-action" onClick={install}>
        {busy ? t("Загрузка…", "Downloading…") : t("Обновиться", "Update")}
      </button>
    </div>
  </dialog>;
}
