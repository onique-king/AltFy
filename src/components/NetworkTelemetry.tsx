/// <reference lib="es2021.intl" />
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ArrowDown, ArrowUp, RefreshCw, Eye, EyeOff, ShieldCheck, ShieldOff } from "lucide-react";
import { useLanguage } from "../i18n/translations";

type Props = {
  active: boolean;
  mode: "tun" | "proxy";
  connected: boolean;
  pending: boolean;
  serverId?: string;
};
function SpeedTest({ enabled }: { enabled: boolean }) {
  const { t } = useLanguage();
  const [speed, setSpeed] = useState<[number,number] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error,setError] = useState("");
  const request = useRef(0);
  const run = async (manual: boolean) => {
    const id = ++request.current;
    setBusy(true);
    setError("");
    setSpeed(null);
    try {
      const result = await invoke<[number,number] | null>("vpn_speed_test", { manual });
      if (id === request.current) setSpeed(result);
    } catch (e) {
      if (id === request.current) setError(String(e));
    } finally {
      if (id === request.current) setBusy(false);
    }
  };
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => void run(false), 350);
    return () => { window.clearTimeout(timer); request.current++; };
  }, [enabled]);
  const format = (n?:number) => n === undefined ? "—" : n.toFixed(n >= 100 ? 0 : 1);
  return <div className="traffic-meter">
    <div className="traffic-rates">
      <div><span className="metric-label"><ArrowDown size={13} />{t("Вход", "Down")}</span><strong>{format(speed?.[0])}</strong></div>
      <div><span className="metric-label"><ArrowUp size={13} />{t("Исход", "Up")}</span><strong>{format(speed?.[1])}</strong></div>
    </div>
    <div className="metric-label">
      {enabled && <button disabled={busy} onClick={() => void run(true)} aria-label={t("Спидтест", "Speed test")}
        title={error || t("Повторить спидтест через VPN", "Retest via VPN")}><RefreshCw size={13} className={busy ? "animate-spin" : ""}/></button>}
      <span className="truncate" title={error || undefined}>{busy ? t("Замер…","Testing…") : error ? t("Ошибка","Error") : speed ? t("Мбит/с","Mbps") : t("Спидтест","Speed test")}</span>
    </div>
  </div>;
}

function ExternalAddress({ proxy, pending }: { proxy: boolean; pending: boolean }) {
  const { language, t } = useLanguage();
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem("altfy-hide-ip") !== "true"; }
    catch { return false; }
  });
  const toggleVisibility = () => {
    try { localStorage.setItem("altfy-hide-ip", String(visible)); } catch { /* Storage unavailable. */ }
    setVisible(!visible);
  };
  const [address, setAddress] = useState<[string, string] | null>();
  useEffect(() => {
    if (pending) return;
    let stopped = false, timer = 0;
    const refresh = async () => {
      const result = await invoke<[string, string] | null>("external_address", { proxy }).catch(() => null);
      if (stopped) return;
      setAddress(result);
      timer = window.setTimeout(refresh, result ? 120000 : 30000);
    };
    timer = window.setTimeout(refresh, 600);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [proxy, pending]);

  const country = address?.[1] ? new Intl.DisplayNames(language, { type: "region" }).of(address[1]) : undefined;
  const label = visible ? t("Скрыть IP", "Hide IP") : t("Показать IP", "Show IP");
  return <div>
    <div className="metric-label">{t("Внешний IP", "Public IP")}
      <button onClick={toggleVisibility} aria-label={label} title={label}>
        {visible ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
    <strong className="truncate" title={visible && address ? address[0] : undefined}>
      {address ? visible ? address[0] : "•••.•••.•••.•••" : address === undefined ? "…" : "—"}
    </strong>
    <span className="truncate" title={country ?? undefined}>{country || "—"}</span>
  </div>;
}

export default function NetworkTelemetry({ active, connected, pending, mode, serverId }: Props) {
  const { t } = useLanguage();
  const protectedVpn = connected && !pending;
  const Shield = protectedVpn ? ShieldCheck : ShieldOff;
  return <article className="card telemetry">
    <ExternalAddress key={connected ? serverId : "direct"}
      proxy={protectedVpn} pending={!active || pending} />
    <SpeedTest key={connected ? serverId : "off"} enabled={active && protectedVpn} />
    <div>
      <span className="metric-label">{t("Стек", "Stack")}</span>
      <strong>{mode === "tun" ? "TUN" : "Proxy"}</strong>
      <span className={`protection ${protectedVpn ? "active" : ""}`}><Shield size={14} />
        {pending ? "…" : protectedVpn ? t("Защищено", "Protected") : t("Без защиты", "Off")}
      </span>
    </div>
  </article>;
}
