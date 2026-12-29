import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useLanguage } from "../i18n/translations";
import type { AppSettings } from "../settings";

type Result = { target: string; label: string; ok: boolean; latencyMs: number };
type Props = {
  flush: () => Promise<void>;
  restore: (settings: AppSettings) => Promise<void>;
  recover: () => Promise<void>;
};

function notify(detail: string) {
  window.dispatchEvent(new CustomEvent("altfy-toast", { detail }));
}

export function Backup({ flush, restore }: Pick<Props, "flush" | "restore">) {
  const { t } = useLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function run(file?: File) {
    setBusy(true);
    try {
      await flush();
      if (file) {
        if (file.size > 2_000_000) throw Error(t("Файл слишком большой", "File too large"));
        const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
        const next = await invoke<AppSettings>("read_backup", { bytes });
        if (!window.confirm(t("Заменить настройки, включая автозапуск и доступ из LAN?", "Replace settings, including startup and LAN access?"))) return;
        await restore(next);
        notify(t("Настройки восстановлены", "Settings restored"));
      } else {
        const data = new Uint8Array(await invoke<number[]>("backup_settings"));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([data]));
        a.download = "AltFy-" + new Date().toISOString().slice(0, 10) + ".altfy";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch (e) { notify(String(e)); }
    finally { setBusy(false); }
  }
  return <div className="settings-row">
    <div className="settings-copy">
      <span>{t("Копия настроек", "Settings backup")}</span>
      <small>{t("Только для этого профиля Windows. Без подписок.", "For this Windows profile only. Excludes subscriptions.")}</small>
    </div>
    <div className="flex gap-2 shrink-0">
      <button className="secondary-action" disabled={busy} onClick={() => run()}>{t("Экспорт", "Export")}</button>
      <button className="secondary-action" disabled={busy} onClick={() => input.current?.click()}>{t("Импорт", "Import")}</button>
      <input hidden ref={input} type="file" accept=".altfy" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void run(file);
      }} />
    </div>
  </div>;
}

export function AdminSession({ flush }: Pick<Props, "flush">) {
  const { t } = useLanguage();
  const [elevated, setElevated] = useState<boolean>();
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    void invoke<boolean>("is_elevated").then(setElevated).catch(error => notify(String(error)));
  }, []);

  const endSession = async () => {
    if (!window.confirm(t(
      "Закрыть AltFy и завершить сеанс администратора? Все соединения прервутся. Откройте AltFy снова обычным способом.",
      "Close AltFy and end the administrator session? All connections will stop. Open AltFy normally afterwards."
    ))) return;
    setClosing(true);
    try {
      await flush();
      await invoke("tray_action", { action: "exit" });
    } catch (error) {
      notify(String(error));
      setClosing(false);
    }
  };

  if (elevated === undefined) return null;
  return <div className="settings-row">
    <div className="settings-copy">
      <span>{t("Права администратора", "Administrator access")}</span>
      <small>{elevated
        ? t("Действуют до выхода из AltFy.", "Active until AltFy exits.")
        : t("AltFy запущен с обычными правами.", "AltFy is running as a standard user.")}</small>
    </div>
    {elevated && <button type="button" className="secondary-action" disabled={closing} onClick={endSession}>
      {t("Завершить сеанс", "End session")}
    </button>}
  </div>;
}

export function NetworkTools({ flush, recover }: Pick<Props, "flush" | "recover">) {
  const { t } = useLanguage();
  const [admin, setAdmin] = useState<boolean>();
  const [busy, setBusy] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  useEffect(() => { void invoke<boolean>("is_elevated").then(setAdmin).catch(() => {}); }, []);
  async function run(action: string) {
    setBusy(action);
    try {
      await flush();
      if (action === "diagnose") {
        setResults([]);
        setResults(await invoke<Result[]>("check_network_diagnostics"));
      } else if (action === "repair") {
        if (!window.confirm(t("Отключить VPN, DPI и Kill Switch и вернуть сохранённые прокси и DNS? Трафик пойдёт напрямую.",
          "Disconnect VPN and DPI, release Kill Switch and restore saved proxy and DNS? Traffic will go directly."))) return;
        setResults([]);
        await recover();
        notify(t("Восстановление завершено", "Recovery complete"));
      } else if (window.confirm(t("Перезапустить AltFy с правами администратора? Соединения прервутся.", "Restart AltFy as administrator? Connections will stop."))) {
        await invoke("restart_elevated");
      }
    } catch (e) { notify(String(e)); }
    finally { setBusy(""); }
  }
  return <>
    <div className="settings-row">
      <div className="settings-copy">
        <span>{t("Диагностика подключения", "Connection diagnostics")}</span>
        <small>Cloudflare · Telegram · YouTube · Discord</small>
      </div>
      <button disabled={!!busy} className="secondary-action" onClick={() => run("diagnose")}>
        {busy === "diagnose" ? t("Проверка…", "Checking…") : t("Проверить", "Check")}
      </button>
    </div>
    {results.length > 0 && <div className="settings-block" role="status">
      {results.map(r => <div key={r.target} className="flex justify-between gap-2 text-xs">
        <span>{r.label}</span>
        <span className="tabular-nums">{r.target.startsWith("process:")
          ? r.ok ? t("Запущен", "Running") : t("Остановлен", "Stopped")
          : r.ok ? r.latencyMs + " ms" : t("Недоступен", "Unreachable")}</span>
      </div>)}
      <button className="secondary-action" onClick={() => navigator.clipboard.writeText(
        results.map(r => r.label + " " + (r.ok ? "OK " + r.latencyMs + " ms" : "off")).join("\n")
      ).then(() => notify(t("Скопировано", "Copied"))).catch(e => notify(String(e)))}>
        {t("Копировать отчёт", "Copy report")}
      </button>
    </div>}
    <div className="settings-row">
      <div className="settings-copy">
        <span>{t("Восстановление сети", "Network recovery")}</span>
        <small>{t("Вернуть прокси и DNS, изменённые AltFy.", "Restore proxy and DNS changed by AltFy.")}</small>
      </div>
      <button disabled={!!busy} className="secondary-action" onClick={() => run("repair")}>{t("Восстановить", "Restore")}</button>
    </div>
    {admin === false && <div className="settings-row">
      <div className="settings-copy">
        <span>{t("Права администратора", "Administrator access")}</span>
        <small>{t("Для TUN, Kill Switch, DNS и WinDivert.", "For TUN, Kill Switch, DNS and WinDivert.")}</small>
      </div>
      <button className="secondary-action" disabled={!!busy} onClick={() => run("admin")}>{t("Перезапустить", "Restart")}</button>
    </div>}
  </>;
}
