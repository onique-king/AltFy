import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ArrowRight, Check, Send, Shield } from "lucide-react";
import { useLanguage } from "../i18n/translations";
import type { DpiStrategy } from "../pages/DpiPage";
import TgProxyPage from "../pages/TgProxyPage";
import AltFyWordmark from "./AltFyWordmark";
import "./FirstRun.css";

const key = "altfy-first-run";
export function needsSetup() {
  try {
    const status = localStorage.getItem(key);
    // Older versions saved settings on startup, before this wizard existed.
    return status === "pending" || (!status && !localStorage.getItem("altfy-settings"));
  } catch { return false; }
}

export function saveSetup(value: "pending" | "done") {
  try { localStorage.setItem(key, value); } catch { /* Continue without persistence. */ }
}

type Result = { name: string; id: string; avg_ping_ms: number; services_ok: number };
type Props = {
  onFinish: () => void;
  onScan: (items: DpiStrategy[], id: string) => void;
  tgEnabled: boolean;
  tgPending: boolean;
  onTg: (enabled: boolean) => Promise<boolean>;
  onPort: (port: number) => void;
};

export default function FirstRun({ onFinish, onScan, tgEnabled, tgPending, onTg, onPort }: Props) {
  const { t } = useLanguage();
  const [step, setStep] = useState(0);
  const [progress, setProgress] = useState<{ name: string; progress: number } | null>(null);
  const [best, setBest] = useState<Result>();
  const [error, setError] = useState("");
  const [canceling, setCanceling] = useState(false);
  const cancelScan = async () => {
    setCanceling(true);
    try { await invoke("cancel_dpi_scan"); } catch { try { await invoke("stop_dpi"); } catch { /* Continue to the next step. */ } }
    setProgress(null);
    setStep(2);
  };
  const scan = async () => {
    setCanceling(false);
    setError("");
    setProgress({ name: t("Подготовка компонентов", "Preparing components"), progress: 0 });
    let stop: (() => void) | undefined;
    try {
      stop = await listen<{ name: string; progress: number }>("dpi-scan-progress", event => setProgress(event.payload));
      const { best, results } = await invoke<{ best: Result | null; results: Result[] }>("scan_dpi_strategies");
      const state = await invoke<{ zapret_running: boolean; preset: string }>("get_dpi_state");
      if (!best?.services_ok) {
        if (state.zapret_running) await invoke("stop_dpi");
        setError(t("Сервисы не ответили. Проверьте подключение и повторите тест.", "No services responded. Check your connection and retry."));
      } else if (!state.zapret_running || state.preset !== best.name) {
        setError(t("Не удалось запустить стратегию. Повторите тест или продолжите без DPI.", "Could not start the preset. Retry or continue without DPI."));
      } else {
        onScan(results.map(item => ({
          id: item.id, name: item.name, engine: "Zapret", args: "",
          ping: item.avg_ping_ms, services: item.services_ok,
        })), best.id);
        setBest(best);
      }
    } catch (reason) {
      setError(String(reason));
    } finally {
      stop?.();
      setProgress(null);
    }
  };
  const Icon = step === 1 ? Shield : Send;
  return <section className="setup-stage">
    <div key={step} className="setup-panel">
      {step > 0 && <div className="setup-top">
        <AltFyWordmark />
        <span>{step} / 2 <i/><i className={step === 2 ? "complete" : ""}/></span>
      </div>}
      <div className={`setup-symbol ${step === 0 ? "setup-brand-symbol" : ""}`}>
        {step === 0 ? <AltFyWordmark /> : <Icon size={28} strokeWidth={1.7}/>}
      </div>
      {step === 0 && <>
        <h1>{t("Добро пожаловать", "Welcome")}</h1>
        <p>{t("Подберём стратегию DPI для вашей сети и настроим Telegram. Любой шаг можно пропустить.", "Find a DPI preset for your network and set up Telegram. You can skip either step.")}</p>
        <button className="setup-primary" onClick={() => setStep(1)}>{t("Первичная настройка", "Initial setup")}<ArrowRight size={17}/></button>
        <button className="setup-skip" onClick={onFinish}>{t("Пропустить", "Skip")}</button>
      </>}
      {step === 1 && <>
        <h1>{t("Подбор стратегии DPI", "DPI preset selection")}</h1>
        <p>{t("AltFy проверит доступность сервисов и задержку, затем включит лучшую стратегию Zapret. Это может занять несколько минут.", "AltFy will check availability and latency, then enable the best Zapret preset. This may take a few minutes.")}</p>
        {progress && <div className="setup-box" role="status">
          <div className="flex justify-between gap-2"><span className="truncate">{progress.name}</span>{progress.progress}%</div>
          <progress value={progress.progress} max={100}/>
          <button className="setup-skip" disabled={canceling} onClick={() => void cancelScan()}>{canceling ? t("Останавливаем…", "Stopping…") : t("Пропустить подбор", "Skip selection")}</button>
        </div>}
        {error && <div className="setup-error" role="alert">{error}</div>}
        {best && <div className="setup-box" role="status">
          <strong><Check size={16}/> {t("Запущена", "Running")} · {best.name}</strong>
          <span>{t("Доступно сервисов", "Services reached")} · {best.services_ok}{best.avg_ping_ms > 0 && ` · ${best.avg_ping_ms} ms`}</span>
        </div>}
        {!progress && (best ?
          <button className="setup-primary" onClick={() => setStep(2)}>{t("Далее", "Next")}<ArrowRight size={17}/></button> :
          <>
            <button className="setup-primary" onClick={scan}>{error ? t("Повторить", "Retry") : t("Подобрать и включить", "Find and enable")}</button>
            <button className="setup-skip" onClick={() => setStep(2)}>{t("Пропустить шаг", "Skip step")}</button>
          </>)}
      </>}
      {step === 2 && <>
        <h1>{t("Telegram через TG-WS", "Telegram via TG-WS")}</h1>
        <p>{t("Нажмите «Добавить в Telegram» и подтвердите подключение в Telegram Desktop. Для работы прокси оставьте AltFy в трее.", "Click Add to Telegram and confirm in Telegram Desktop. Keep AltFy in the tray to use the proxy.")}</p>
        <TgProxyPage setup enabled={tgEnabled} pending={tgPending} onEnabledChange={onTg} onPortChange={onPort}/>
        <button className="setup-skip" disabled={tgPending} onClick={onFinish}>{tgEnabled ? t("Готово", "Done") : t("Пропустить шаг", "Skip step")}</button>
      </>}
    </div>
  </section>;
}
