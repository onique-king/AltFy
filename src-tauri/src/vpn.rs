use base64::{engine::general_purpose, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, net::{SocketAddr, TcpStream, ToSocketAddrs}, path::PathBuf, process::{Child, Command, Stdio}, sync::{Mutex, OnceLock}, time::{Duration, Instant, SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Emitter, Manager};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

const CHROME_WINDOWS_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_MACOS_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const SAFARI_IOS_UA: &str = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const FIREFOX_WINDOWS_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const CHROME_ANDROID_UA: &str = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

fn browser_user_agent(value: Option<&str>) -> &'static str {
    match value.unwrap_or("chrome_windows") {
        "safari_macos" => SAFARI_MACOS_UA,
        "safari_ios" => SAFARI_IOS_UA,
        "firefox_windows" => FIREFOX_WINDOWS_UA,
        "chrome_android" => CHROME_ANDROID_UA,
        _ => CHROME_WINDOWS_UA,
    }
}

fn diagnostic_probe(url: &str) -> (bool, u64) {
    let started = Instant::now();
    let mut command = Command::new("curl.exe");
    command.arg("-q");
    if let Some((_, port)) = active_proxy() {
        command.args(["--proxy", &format!("http://127.0.0.1:{port}"), "--noproxy", ""]);
    }
    command.args(["-s", "-L", "--proto", "=https", "--proto-redir", "=https",
        "-A", CHROME_WINDOWS_UA, "-o", "nul", "-w", "%{http_code}", "--max-time", "4", "--", url])
        .stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let output = command.output();
    let latency_ms = started.elapsed().as_millis() as u64;
    let status_code = output.ok().filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .and_then(|code| code.trim().parse::<u16>().ok());
    (status_code.is_some_and(|code| (200..=399).contains(&code)), latency_ms)
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server { id:String, flag:String, name:String, protocol:String, ping:i64, group:String, address:String, port:u16, key:String, #[serde(default)] public_key:Option<String>, #[serde(default)] short_id:Option<String>, source:Option<String>, config:Value }
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Subscription { id:String, name:String, source:String, upload:u64, download:u64, total:u64, expire:u64, #[serde(default)] description:String }
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State { servers:Vec<Server>, subscriptions:Vec<Subscription>, #[serde(default, rename = "selected_server_id", alias = "selectedId")] selected_id:Option<String>, #[serde(default, rename="last_connected_id")] last_connected_id:Option<String> }
static ACTIVE_PORT: std::sync::atomic::AtomicU16 = std::sync::atomic::AtomicU16::new(0);

pub(crate) fn active_proxy() -> Option<(u32,u16)> {
    let mut guard = child().lock().ok()?;
    let process = guard.as_mut()?;
    if process.try_wait().ok()?.is_some() {
        guard.take();
        let _ = reset_system_proxy();
        return None;
    }
    Some((process.id(), ACTIVE_PORT.load(std::sync::atomic::Ordering::Relaxed)))
}
static CHILD: OnceLock<Mutex<Option<Child>>> = OnceLock::new();
fn child() -> &'static Mutex<Option<Child>> { CHILD.get_or_init(|| Mutex::new(None)) }
fn state_path(app:&AppHandle)->Result<PathBuf,String>{let p=app.path().app_local_data_dir().map_err(|e|e.to_string())?.join("vpn-state.json");if let Some(d)=p.parent(){fs::create_dir_all(d).map_err(|e|e.to_string())?;}Ok(p)}
static STORAGE: Mutex<()> = Mutex::new(());
fn load(app: &AppHandle) -> Result<State, String> {
    let _guard = STORAGE.lock().map_err(|e| e.to_string())?;
    let path = state_path(app)?;
    if !path.try_exists().map_err(|e| e.to_string())? { return Ok(State::default()); }
    let (bytes, legacy) = crate::security::read(&path)?;
    let state: State = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    if legacy { crate::security::store(&path, &bytes)?; }
    Ok(state)
}
fn save(app: &AppHandle, state: &State) -> Result<(), String> {
    let _guard = STORAGE.lock().map_err(|e| e.to_string())?;
    crate::security::store(&state_path(app)?, &serde_json::to_vec(state).map_err(|e|e.to_string())?)
}
fn uid()->String{format!("vpn-{}",SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis())}
pub(crate) fn device_hwid(app:&AppHandle)->String{
 #[cfg(windows)]
 let identity=Command::new("reg.exe").creation_flags(0x08000000).args(["query","HKLM\\SOFTWARE\\Microsoft\\Cryptography","/v","MachineGuid"]).output().ok().and_then(|o|String::from_utf8(o.stdout).ok()).and_then(|output|output.lines().find(|line|line.contains("MachineGuid")).and_then(|line|line.split_whitespace().last().map(str::to_owned)));
 #[cfg(not(windows))]
 let identity=None;
 let fallback=app.path().app_local_data_dir().map(|path|path.to_string_lossy().into_owned()).unwrap_or_else(|_|std::env::var("COMPUTERNAME").or_else(|_|std::env::var("HOSTNAME")).unwrap_or_default());
 format!("{:x}",sha2::Sha256::digest(identity.unwrap_or(fallback).as_bytes()))
}
fn dec(s:&str)->String{urlencoding::decode(s).map(|x|x.into_owned()).unwrap_or_else(|_|s.into())}
fn profile_title(value:&str,fallback:&str)->String{let value=value.trim();if value.get(..7).is_some_and(|prefix|prefix.eq_ignore_ascii_case("base64:")){let encoded=&value[7..];return general_purpose::STANDARD.decode(encoded).or_else(|_|general_purpose::STANDARD_NO_PAD.decode(encoded)).ok().and_then(|bytes|String::from_utf8(bytes).ok()).map(|title|title.trim().to_owned()).filter(|title|!title.is_empty()).unwrap_or_else(||fallback.into())}value.into()}
fn decode_base64_text(value:&str)->Option<String>{let encoded=value.trim().strip_prefix('\u{feff}').unwrap_or(value).chars().filter(|character|!character.is_whitespace()).collect::<String>();if encoded.is_empty(){return None}let decoded=general_purpose::STANDARD.decode(&encoded).or_else(|_|general_purpose::STANDARD_NO_PAD.decode(&encoded)).or_else(|_|general_purpose::URL_SAFE.decode(&encoded)).or_else(|_|general_purpose::URL_SAFE_NO_PAD.decode(&encoded)).ok().and_then(|bytes|String::from_utf8(bytes).ok()).map(|text|text.trim().to_owned()).filter(|text|!text.is_empty());decoded.filter(|text|text.contains("://")||text.trim_start().starts_with('{')||text.trim_start().starts_with('[')||text.contains("proxies:"))}
fn announce_description(value:&str)->String{let value=value.trim();if value.get(..7).is_some_and(|prefix|prefix.eq_ignore_ascii_case("base64:")){decode_base64_text(&value[7..]).unwrap_or_default()}else{value.to_owned()}}
fn is_auto(value: &Value) -> bool {
    matches!(value["type"].as_str(), Some("urltest" | "selector"))
}

fn usable_address(address: &str) -> bool {
    !matches!(address.trim(), "" | "0.0.0.0" | "127.0.0.1")
}

fn singbox_server(value: &Value, group: &str) -> Option<Server> {
    let protocol = value["type"].as_str()?.to_ascii_lowercase();
    if matches!(protocol.as_str(), "direct" | "block" | "dns" | "dns-out") { return None }
    let mut config = value.clone();
    config["type"] = json!(protocol);
    let (address, port) = if is_auto(&config) {
        if config["outbounds"].as_array()?.is_empty() { return None }
        (String::new(), 0)
    } else {
        let address = value["server"].as_str()?.trim().to_owned();
        if !usable_address(&address) { return None }
        let port = value["server_port"].as_u64()
            .or_else(|| value["server_port"].as_str()?.parse().ok())
            .and_then(|n| u16::try_from(n).ok()).unwrap_or(0);
        if port != 0 {
            config["server_port"] = json!(port);
        } else if value["server_ports"].as_array().is_none_or(Vec::is_empty) {
            return None
        }
        (address, port)
    };
    let name = value["tag"].as_str().filter(|s| !s.is_empty()).unwrap_or(&address).to_owned();
    let (public_key, short_id) = reality_keys(&config);
    Some(Server { id:uid(), flag:country_flag(&name), name, protocol:protocol.to_uppercase(),
        ping:0, group:group.into(), address, port, key:value.to_string(), public_key, short_id,
        source:None, config })
}

fn append_outbounds(items: &[Value], group: &str, servers: &mut Vec<Server>) {
    let mut nodes: Vec<_> = items.iter().filter_map(|v| singbox_server(v, group)).collect();
    let mut outbounds: Vec<_> = nodes.iter().map(|s| s.config.clone()).collect();
    outbounds.extend(items.iter().filter(|v| v["type"] == "direct").cloned());
    // Drop references to placeholders, including groups left empty by their removal.
    loop {
        let tags: std::collections::HashSet<_> = outbounds.iter()
            .filter_map(|v| v["tag"].as_str().map(str::to_owned)).collect();
        let before = outbounds.len();
        outbounds.retain_mut(|v| {
            if !is_auto(v) { return true }
            let members = v["outbounds"].as_array_mut().unwrap();
            members.retain(|m| m.as_str().is_some_and(|tag| tags.contains(tag)));
            if members.is_empty() { return false }
            if v.get("default").is_some_and(|d| !v["outbounds"].as_array().unwrap().contains(d)) {
                v.as_object_mut().unwrap().remove("default");
            }
            true
        });
        if before == outbounds.len() { break }
    }
    nodes.retain_mut(|node| {
        if is_auto(&node.config) || node.config["detour"].is_string() {
            if !outbounds.iter().any(|v| v["tag"] == node.name) { return false }
            node.config = json!({"selected":node.name,"outbounds":outbounds});
        }
        true
    });
    servers.extend(nodes);
}
fn xray_outbound(outbound: &Value, tag: &str) -> Option<Value> {
    let protocol = outbound["protocol"].as_str()?.to_ascii_lowercase();
    let settings = &outbound["settings"];
    let stream = &outbound["streamSettings"];
    if matches!(protocol.as_str(), "hysteria" | "hysteria2") {
        let hy = &stream["hysteriaSettings"];
        if protocol == "hysteria" && ![&settings["version"], &hy["version"]].iter()
            .any(|v| **v == 2 || **v == "2") { return None }
        let tls = &stream["tlsSettings"];
        let mut config = json!({"type":"hysteria2", "tag":tag, "server":settings["address"],
            "server_port":settings["port"],"password":hy["auth"].as_str().or(settings["password"].as_str())?,
            "tls":{"enabled":true,"insecure":tls["allowInsecure"] == true}});
        if let Some(name) = tls["serverName"].as_str() { config["tls"]["server_name"] = json!(name); }
        if tls["alpn"].is_array() { config["tls"]["alpn"] = tls["alpn"].clone(); }
        return Some(config)
    }
    let peer=outbound["settings"]["vnext"].as_array().and_then(|peers|peers.first()).or_else(||outbound["settings"]["servers"].as_array().and_then(|peers|peers.first()))?;
    let address=peer["address"].as_str()?.to_owned();
    let port=peer["port"].as_u64().or_else(||peer["port"].as_str().and_then(|value|value.parse().ok())).and_then(|value|u16::try_from(value).ok())?;if !usable_address(&address)||port==0{return None}let user=peer["users"].as_array().and_then(|users|users.first()).unwrap_or(&Value::Null);
    let security=stream["security"].as_str().unwrap_or("none");
    let tls_settings=if security=="reality"{&stream["realitySettings"]}else{&stream["tlsSettings"]};
    let mut tls=if security=="none"{json!({"enabled":false})}else{json!({"enabled":true,"server_name":tls_settings["serverName"],"insecure":tls_settings["allowInsecure"]==true})};if security=="reality"{tls["reality"]=json!({"enabled":true,"public_key":tls_settings["publicKey"],"short_id":tls_settings["shortId"]});}if let Some(fingerprint)=tls_settings["fingerprint"].as_str(){tls["utls"]=json!({"enabled":true,"fingerprint":fingerprint});}if security!="reality" {if let Some(alpn)=tls_settings["alpn"].as_array(){tls["alpn"]=json!(alpn);}}let transport=match stream["network"].as_str().unwrap_or("tcp"){"ws"=>json!({"type":"ws","path":stream["wsSettings"]["path"],"headers":stream["wsSettings"]["headers"]}),"grpc"=>json!({"type":"grpc","service_name":stream["grpcSettings"]["serviceName"]}),_=>Value::Null};return Some(match protocol.as_str(){"vless"=>json!({"type":"vless","tag":tag,"server":address,"server_port":port,"uuid":user["id"],"flow":user["flow"],"tls":tls,"transport":transport}),"vmess"=>json!({"type":"vmess","tag":tag,"server":address,"server_port":port,"uuid":user["id"],"security":user["security"].as_str().unwrap_or("auto"),"alter_id":user["alterId"].as_u64().unwrap_or(0),"tls":tls,"transport":transport}),"trojan"=>json!({"type":"trojan","tag":tag,"server":address,"server_port":port,"password":user["password"],"tls":tls,"transport":transport}),"shadowsocks"=>json!({"type":"shadowsocks","tag":tag,"server":address,"server_port":port,"method":user["method"],"password":user["password"]}),_=>return None})
}

fn append_xray(profile: &Value, items: &[Value], group: &str, servers: &mut Vec<Server>) {
    let name = profile["remarks"].as_str().filter(|s| !s.is_empty()).unwrap_or("Xray server");
    let mut proxies: Vec<_> = items.iter().enumerate().filter_map(|(i, item)| {
        let tag = format!("member-{i}");
        let config = xray_outbound(item, &tag)?;
        Some(singbox_server(&config, group)?.config)
    }).collect();
    if proxies.is_empty() { return }
    // A provider's balanced Xray profile represents one selectable server.
    if profile["routing"]["balancers"].as_array().is_some_and(|b| !b.is_empty()) {
        let tags: Vec<_> = proxies.iter().map(|p| p["tag"].clone()).collect();
        let mut auto = json!({"type":"urltest","tag":name,"outbounds":tags});
        if let Some(url) = profile["observatory"]["probeURL"].as_str().filter(|s| !s.is_empty()) {
            auto["url"] = json!(url);
        }
        let Some(mut server) = singbox_server(&auto,group) else { return };
        proxies.push(auto);
        server.config = json!({"selected":name,"outbounds":proxies});
        server.key = profile.to_string();
        servers.push(server);
    } else {
        for mut config in proxies {
            config["tag"] = json!(name);
            if let Some(mut server) = singbox_server(&config,group) {
                server.key = profile.to_string();
                servers.push(server);
            }
        }
    }
}

fn append_profile(value: &Value, group: &str, servers: &mut Vec<Server>) {
    if let Some(items) = value.as_array() {
        let mut raw = Vec::new();
        for item in items {
            if item["type"].is_string() && (is_auto(item) || !item["outbounds"].is_array()) {
                raw.push(item.clone());
            } else { append_profile(item, group, servers); }
        }
        append_outbounds(&raw, group, servers);
    } else if let Some(link) = value.as_str() {
        servers.extend(parse_link(link, group).ok());
    } else if let Some(items) = value["outbounds"].as_array() {
        if items.iter().any(|o| o["protocol"].is_string()) {
            append_xray(value, items, group, servers);
        } else {
            append_profile(&value["outbounds"], group, servers);
        }
    } else if let Some(map) = value["outbounds"].as_object() {
        if map.contains_key("outbounds") {
            append_profile(&value["outbounds"], group, servers);
        } else {
            let mut raw = Vec::new();
            for (tag, item) in map {
                if item.is_object() {
                    let mut node = item.clone();
                    if !node["tag"].is_string() { node["tag"] = json!(tag); }
                    raw.push(node);
                }
            }
            append_outbounds(&raw, group, servers);
        }
    } else if let Some(map) = value.as_object() {
        for nested in map.values().filter(|v| v.is_array() || v.is_object()) {
            append_profile(nested, group, servers);
        }
    }
}

fn subscription_servers(content: &str, group: &str) -> Vec<Server> {
    let mut servers = Vec::new();
    let mut raw = Vec::new();
    let mut rest = content;
    while !rest.is_empty() {
        rest = rest.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
        if rest.starts_with(['{','[']) {
            let mut stream = serde_json::Deserializer::from_str(rest).into_iter::<Value>();
            if let Some(Ok(value)) = stream.next() {
                if value["type"].is_string() { raw.push(value); }
                else { append_profile(&value, group, &mut servers); }
                rest = &rest[stream.byte_offset()..];
                continue;
            }
        }
        let (line, tail) = rest.split_once('\n').unwrap_or((rest, ""));
        rest = tail;
        let line = line.trim().trim_matches(['\'','"']);
        if !line.starts_with(['#','/']) && line.contains("://") {
            servers.extend(parse_link(line, group).ok());
        }
    }
    append_outbounds(&raw, group, &mut servers);
    if !servers.is_empty() { return servers }
    let mut in_proxies=false;let mut proxy=serde_json::Map::new();let mut proxies=Vec::new();for line in content.lines(){let trimmed=line.trim();if trimmed=="proxies:"{in_proxies=true;continue}if !in_proxies{continue}if !line.starts_with(' ')&&!line.starts_with('\t'){break}if let Some(item)=trimmed.strip_prefix("- "){if !proxy.is_empty(){proxies.push(Value::Object(std::mem::take(&mut proxy)));}if let Some((key,value))=item.split_once(':'){proxy.insert(key.trim().into(),json!(value.trim().trim_matches(['\'','"'])));}}else if let Some((key,value))=trimmed.split_once(':'){let value=value.trim().trim_matches(['\'','"']);if !value.is_empty(){proxy.insert(key.trim().into(),json!(value));}}}if !proxy.is_empty(){proxies.push(Value::Object(proxy));}proxies.into_iter().filter_map(|mut proxy|{let protocol=proxy.get("type")?.as_str()?.to_ascii_lowercase();let name=proxy.get("name").and_then(Value::as_str).unwrap_or("Proxy").to_owned();proxy["tag"]=json!(name);let port=proxy.get("port").cloned().unwrap_or(Value::Null);let singbox_protocol=match protocol.as_str(){"ss"=>"shadowsocks","hy2"=>"hysteria2",_=>protocol.as_str()};let server=proxy.get("server").cloned().unwrap_or(Value::Null);proxy.as_object_mut()?.insert("server_port".into(),port);proxy.as_object_mut()?.insert("type".into(),json!(singbox_protocol));proxy.as_object_mut()?.insert("server".into(),server);singbox_server(&proxy,group)}).collect()}
fn query(url:&url::Url)->std::collections::HashMap<String,String>{url.query_pairs().map(|(k,v)|(k.into_owned(),v.into_owned())).collect()}
fn reality_keys(value:&Value)->(Option<String>,Option<String>){let reality=&value["tls"]["reality"];let public_key=reality["public_key"].as_str().or_else(||value["public_key"].as_str()).filter(|value|!value.is_empty()).map(str::to_owned);let short_id=reality["short_id"].as_str().or_else(||value["short_id"].as_str()).filter(|value|!value.is_empty()).map(str::to_owned);(public_key,short_id)}
fn link_tls(protocol:&str,address:&str,q:&std::collections::HashMap<String,String>)->Value{let security=q.get("security").map(String::as_str).unwrap_or(if protocol=="ss"||protocol=="wireguard"||protocol=="wg"{"none"}else{"tls"});if security=="none"{return json!({"enabled":false})}let mut tls=json!({"enabled":true,"server_name":q.get("sni").or(q.get("serverName")).cloned().filter(|value|!value.is_empty()).unwrap_or_else(||address.to_owned()),"insecure":q.get("allowInsecure").is_some_and(|value|value=="1")});if security=="reality"{tls["reality"]=json!({"enabled":true,"public_key":q.get("pbk").or(q.get("publicKey")).cloned().unwrap_or_default(),"short_id":q.get("sid").cloned().unwrap_or_default()});}if security=="tls"||security=="reality"{tls["utls"]=json!({"enabled":true,"fingerprint":q.get("fp").filter(|value|!value.is_empty()).cloned().unwrap_or_else(||"chrome".into())});}if security!="reality" {if let Some(alpn)=q.get("alpn"){tls["alpn"]=json!(alpn.split(',').collect::<Vec<_>>());}}tls}
fn hopping_ports(spec: &str) -> Result<Vec<String>, String> {
    let parse = |s: &str| s.trim().parse::<u16>().ok().filter(|n| *n > 0)
        .ok_or_else(|| "Некорректный порт Hysteria2".to_owned());
    spec.split(',').map(|range| {
        let (lo, hi) = range.split_once(['-', ':']).unwrap_or((range, range));
        let (lo, hi) = (parse(lo)?, parse(hi)?);
        if hi < lo { return Err("Некорректный диапазон Hysteria2".into()) }
        Ok(format!("{lo}:{hi}"))
    }).collect()
}

fn certificate_pin(pin: &str) -> Result<String, String> {
    let hex = pin.replace([':', '-'], "");
    if hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        let bytes: Vec<_> = (0..64).step_by(2)
            .map(|i| u8::from_str_radix(&hex[i..i+2],16).unwrap()).collect();
        return Ok(general_purpose::STANDARD.encode(bytes))
    }
    let encoded = pin.trim_end_matches('=').replace(' ', "+");
    general_purpose::STANDARD_NO_PAD.decode(&encoded)
        .or_else(|_| general_purpose::URL_SAFE_NO_PAD.decode(&encoded))
        .ok().filter(|bytes| bytes.len() == 32)
        .map(|bytes| general_purpose::STANDARD.encode(bytes))
        .ok_or_else(|| "Некорректный pinSHA256 Hysteria2".into())
}

fn hysteria_link(rest: &str) -> Result<(String,u16,String,Value),String> {
    // URL parsers only accept a single numeric port in the authority.
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..end];
    let mut normalized = format!("hy2://{rest}");
    let mut hopping = None;
    if let Some((host, spec)) = authority.rsplit_once(':') {
        if !spec.contains(['@',']']) && spec.contains(['-',',']) {
            let ranges = hopping_ports(spec)?;
            let first = ranges[0].split_once(':').unwrap().0;
            normalized = format!("hy2://{host}:{first}{}", &rest[end..]);
            hopping = Some(ranges);
        }
    }
    let u = url::Url::parse(&normalized).map_err(|e| e.to_string())?;
    let q = query(&u);
    let address = u.host_str().unwrap_or("").trim_matches(['[',']']).to_owned();
    let port = u.port().or_else(|| q.get("port")?.parse().ok()).unwrap_or(443);
    let user = dec(u.username());
    let password = dec(u.password().unwrap_or(""));
     let auth = match u.password() {
         Some(_) if !user.is_empty() => format!("{user}:{password}"),
         Some(_) => password,
         None => user,
     };
     let insecure = q.get("insecure").or(q.get("allowInsecure"))
         .is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"));
    let sni = q.get("sni").or(q.get("serverName")).filter(|v| !v.is_empty()).unwrap_or(&address);
    let mut out = json!({"type":"hysteria2","tag":"proxy","server":address,
        "password":auth,"tls":{"enabled":true,"server_name":sni,"insecure":insecure}});
    if let Some(spec) = q.get("mport").filter(|s| !s.is_empty()) {
        hopping = Some(hopping_ports(spec)?);
    }
    if let Some(ranges) = hopping {
        out["server_ports"] = json!(ranges);
    } else {
        out["server_port"] = json!(port);
    }
    if let Some(pin) = q.get("pinSHA256").or(q.get("pinsha256")).filter(|s| !s.is_empty()) {
        out["tls"]["certificate_sha256"] = json!([certificate_pin(pin)?]);
        out["tls"]["insecure"] = json!(false);
    }
     if let Some(kind) = q.get("obfs").filter(|s| !s.is_empty() && *s != "none") {
         out["obfs"] = json!({"type":kind,"password":q.get("obfs-password").map_or("",String::as_str)});
     }
     for (key, field) in [("upmbps","up_mbps"),("downmbps","down_mbps")] {
         if let Some(rate) = q.get(key).and_then(|v| v.parse::<u32>().ok()) {
             out[field] = json!(rate);
         }
     }
    Ok((address,port,dec(u.fragment().unwrap_or("")),out))
}

fn parse_link(line:&str,group:&str)->Result<Server,String>{
 let (scheme,rest)=line.split_once("://").ok_or("Некорректная ссылка")?;let protocol=scheme.to_ascii_lowercase();let address:String;let port:u16;let config:Value;let mut name:String;
 if protocol=="vmess" {let encoded=rest.trim();let b=general_purpose::STANDARD.decode(encoded).or_else(|_|general_purpose::STANDARD_NO_PAD.decode(encoded)).or_else(|_|general_purpose::URL_SAFE.decode(encoded)).or_else(|_|general_purpose::URL_SAFE_NO_PAD.decode(encoded)).map_err(|_|"Некорректный VMess Base64")?;let v:Value=serde_json::from_slice(&b).map_err(|e|e.to_string())?;address=v["add"].as_str().unwrap_or("").into();port=v["port"].as_str().and_then(|x|x.parse().ok()).or(v["port"].as_u64().map(|x|x as u16)).unwrap_or(443);name=v["ps"].as_str().unwrap_or("VMess").into();config=json!({"type":"vmess","tag":"proxy","server":address,"server_port":port,"uuid":v["id"],"security":v["scy"].as_str().unwrap_or("auto"),"alter_id":v["aid"].as_str().and_then(|x|x.parse::<u32>().ok()).unwrap_or(0),"tls":if v["tls"].as_str()==Some("tls"){json!({"enabled":true,"server_name":v["sni"]})}else{json!({"enabled":false})},"transport":transport(v["net"].as_str().unwrap_or(""),v["path"].as_str().unwrap_or(""),v["host"].as_str().unwrap_or(""))}); }
 else if matches!(protocol.as_str(),"hy2"|"hysteria2") {
     (address,port,name,config) = hysteria_link(rest)?;
 }
 else {let u=url::Url::parse(line).map_err(|e|e.to_string())?;address=u.host_str().unwrap_or("").trim_matches(['[',']']).to_string();port=u.port().unwrap_or(match protocol.as_str(){"ss"=>8388,"wireguard"|"wg"=>51820,_=>443});name=dec(u.fragment().unwrap_or(""));let q=query(&u);let user=dec(u.username());let password=dec(u.password().unwrap_or(""));let tls=link_tls(&protocol,&address,&q);let transport_kind=q.get("type").map(String::as_str).unwrap_or("");let tr=if transport_kind=="tcp"{q.get("headerType").filter(|kind|kind.as_str()=="http").map(|_|json!({"type":"http","host":q.get("host").map(|host|host.split(',').collect::<Vec<_>>()).unwrap_or_default()})).unwrap_or(Value::Null)}else{transport(transport_kind,q.get("path").map(String::as_str).unwrap_or(""),q.get("host").map(String::as_str).unwrap_or(""))};
 config=match protocol.as_str(){"vless"=>json!({"type":"vless","tag":"proxy","server":address,"server_port":port,"uuid":user,"flow":q.get("flow").cloned().unwrap_or_default(),"tls":if tls["enabled"]==true{tls}else{json!({"enabled":false})},"transport":if tr.is_null(){Value::Null}else{tr}}),"trojan"=>json!({"type":"trojan","tag":"proxy","server":address,"server_port":port,"password":if password.is_empty(){&user}else{&password},"tls":tls,"transport":tr}),"ss"=>{let credential=if !user.is_empty(){user.clone()}else{rest.split('@').next().unwrap_or("").to_string()};let decoded=general_purpose::STANDARD.decode(&credential).or_else(|_|general_purpose::STANDARD_NO_PAD.decode(&credential)).or_else(|_|general_purpose::URL_SAFE.decode(&credential)).or_else(|_|general_purpose::URL_SAFE_NO_PAD.decode(&credential)).ok().and_then(|x|String::from_utf8(x).ok()).unwrap_or(credential);let (method,pw)=decoded.split_once(':').unwrap_or(("chacha20-ietf-poly1305",decoded.as_str()));json!({"type":"shadowsocks","tag":"proxy","server":address,"server_port":port,"method":method,"password":pw})},"wireguard"|"wg"=>json!({"type":"wireguard","tag":"proxy","server":address,"server_port":port,"private_key":password,"peer_public_key":q.get("publickey"),"local_address":["172.16.0.2/32"],"mtu":1280}),_=>return Err("Неподдерживаемый протокол".into())};}
 if !usable_address(&address)||port==0{return Err("В ссылке отсутствует адрес или порт".into())}if name.is_empty(){name=format!("{} · {}",protocol.to_uppercase(),address)}let flag=country_flag(&name);Ok(Server{id:uid(),flag,name,protocol:protocol.to_uppercase(),ping:0,group:group.into(),address,port,key:line.into(),public_key:reality_keys(&config).0,short_id:reality_keys(&config).1,source:None,config})
}
fn transport(kind:&str,path:&str,host:&str)->Value{match kind{"ws"=>{let mut value=json!({"type":"ws","path":path});if !host.is_empty(){value["headers"]=json!({"Host":host});}value},"grpc"=>json!({"type":"grpc","service_name":path.trim_start_matches('/') }),"httpupgrade"=>{let mut value=json!({"type":"httpupgrade","path":path});if !host.is_empty(){value["host"]=json!(host);}value},_=>Value::Null}}
fn country_flag(n:&str)->String{for (key,flag) in [("Netherlands","nl"),("Нидерланд","nl"),("Germany","de"),("Герман","de"),("Finland","fi"),("Финлян","fi"),("United States","us"),("США","us"),("Japan","jp"),("Япони","jp"),("UK","gb"),("Switzerland","ch")]{if n.to_lowercase().contains(&key.to_lowercase()){return flag.into()}}"🌐".into()}
const HAPP_CRYPT: &str = "Ссылка использует шифрование Happ Crypt и работает только в приложении Happ";

fn page_url(s: &str) -> Option<url::Url> {
    let (scheme, rest) = s.split_once("://")?;
    if !(scheme.eq_ignore_ascii_case("https") || scheme.eq_ignore_ascii_case("http"))
        || rest.starts_with(['/', '?', '#']) || s.contains('\\')
        || s.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return None;
    }
    let url = url::Url::parse(s).ok()?;
    (url.has_host() && url.username().is_empty() && url.password().is_none()).then_some(url)
}

fn redirect_url(base: &url::Url, next: &str) -> Option<url::Url> {
    if next.is_empty() || next.contains('\\') || next.chars().any(char::is_control) { return None }
    let resolved = base.join(next).ok()?;
    page_url(resolved.as_str())
}

fn link_token(text: &str) -> &str {
    text.split(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '\\' | '\x60')).next().unwrap_or("")
}

fn page_target(text: &str) -> Option<String> {
    let text = text.replace("\\/", "/").replace("\\u0026", "&").replace("&amp;", "&").replace("&#38;", "&");
    let lower = text.to_ascii_lowercase();
    for prefix in ["happ://add", "happ://sub", "incy://add", "incy://import", "hiddify://import", "streisand://import",
                   "v2rayng://install-config", "v2rayng://install-sub"] {
        for (i, _) in lower.match_indices(prefix) {
            let tail = text[i + prefix.len()..].split(|c: char| c.is_whitespace()
                || matches!(c, '"' | '\'' | '<' | '>' | '\\' | '#' | '\x60')).next().unwrap_or("");
            let raw = if let Some(q) = tail.trim_start_matches('/').strip_prefix('?') {
                q.split('&').filter_map(|p| p.split_once('='))
                    .find(|(k, _)| k.eq_ignore_ascii_case("url")).map(|(_, v)| v).unwrap_or("")
            } else if let Some(path) = tail.strip_prefix('/') {
                if page_url(path).is_some() { path } else { path.split(['?', '&']).next().unwrap_or("") }
            } else { continue };
            let mut target = raw.to_owned();
            for _ in 0..3 {
                if page_url(&target).is_some() || !target.contains('%') { break }
                target = dec(&target);
            }
            target.truncate(target.find('#').unwrap_or(target.len()));
            if page_url(&target).is_none() { continue }
            if raw == target {
                if let Some((base, query)) = target.split_once('?') {
                    let params = query.split('&').filter(|p| !matches!(
                        p.split('=').next().unwrap_or("").to_ascii_lowercase().as_str(),
                        "name" | "remark" | "remarks" | "profilename" | "title"
                    )).collect::<Vec<_>>().join("&");
                    target = if params.is_empty() { base.into() } else { format!("{base}?{params}") };
                }
            }
            return Some(target);
        }
    }
    lower.find("happ://crypt").map(|i| link_token(&text[i..]).to_owned())
}

fn preview_target(text: &str) -> Option<String> {
    page_target(text).or_else(|| {
        let i = text.to_ascii_lowercase().find("happ%3a%2f%2f")?;
        page_target(&dec(link_token(&text[i..]).split('&').next()?))
    })
}

// The handoff page builds its public Happ fallback at runtime from the page query.
fn handoff_target(page: &url::Url, html: &str) -> Option<String> {
    if page.scheme() != "https" || page.path() == "/api/sub"
        || !html.contains("${window.location.origin}/api/sub?")
        || !html.contains("happ://add/${subscriptionUrl}") {
        return None;
    }
    let param = |name: &str| page.query_pairs()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value.into_owned()).filter(|value| !value.is_empty());
    let (key, value) = param("token").map(|v| ("token", v))
        .or_else(|| param("id").map(|v| ("id", v)))?;
    let mut path = format!("/api/sub?{key}={}", urlencoding::encode(&value));
    for name in ["socks_port", "http_port"] {
        if let Some(port) = param(name).filter(|v| v.parse::<u16>().is_ok_and(|p| p > 0)) {
            path.push_str(&format!("&{name}={port}"));
        }
    }
    page.join(&path).ok().map(|url| url.to_string())
}

fn page_subscription(text: &str) -> Result<Option<String>, String> {
    match preview_target(text) {
        Some(link) if page_url(&link).is_none() => Err(HAPP_CRYPT.into()),
        link => Ok(link),
    }
}

// Only follow literal destinations, never execute a provider's scripts.
fn page_redirect(html: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    for (i, _) in lower.match_indices("<meta") {
        let tag = html[i..].split('>').next()?;
        let attr = tag.to_ascii_lowercase();
        if !attr.contains("refresh") { continue }
        if let Some(pos) = attr.find("url=") {
            let value = tag[pos + 4..].trim_start().trim_start_matches(['"', '\'']);
            return Some(link_token(value).replace("&amp;", "&"));
        }
    }
    for (key, separator) in [("location.replace",'('), ("location.assign",'('), ("location.href",'='), ("location",'=')] {
        for (i, _) in lower.match_indices(key) {
            let rest = html[i + key.len()..].trim_start();
            let Some(value) = rest.strip_prefix(separator) else { continue };
            let value = value.trim_start();
            if value.starts_with(['"', '\'']) {
                let target = link_token(&value[1..]);
                if !target.is_empty() { return Some(target.replace("\\/", "/").replace("\\u0026", "&")) }
            }
        }
    }
    None
}

#[tauri::command]
pub async fn extract_subscription_from_page(url: String) -> Result<String, String> {
    let mut current = page_url(&url).filter(|u| u.scheme() == "https").ok_or("Укажите корректную ссылку HTTPS.")?;
    let client = reqwest::Client::builder().user_agent(CHROME_ANDROID_UA)
        .redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(8))
        .build().map_err(|e| e.without_url().to_string())?;
    for _ in 0..6 {
        let mut response = client.get(current.clone()).send().await.map_err(|e| e.without_url().to_string())?;
        if response.status().is_redirection() {
            if let Some(location) = response.headers().get("location").and_then(|v| v.to_str().ok()) {
                if let Some(link) = preview_target(location) { return Ok(link) }
                current = redirect_url(&current, location).filter(|u| u.scheme() == "https")
                    .ok_or("Страница перенаправляет на неподдерживаемый адрес.")?;
                continue;
            }
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.without_url().to_string())? {
            body.extend_from_slice(&chunk[..chunk.len().min(2 * 1024 * 1024 - body.len())]);
            if body.len() == 2 * 1024 * 1024 { break }
        }
        let text = String::from_utf8_lossy(&body);
        if let Some(link) = handoff_target(&current, &text).or_else(|| preview_target(&text)) {
            return Ok(link);
        }
        if text.trim_start().starts_with('<') {
            if let Some(next) = page_redirect(&text) {
                current = redirect_url(&current, &next)
                    .filter(|u| u.scheme() == "https").ok_or("Недопустимый адрес перенаправления.")?;
                continue;
            }
            return Err("На странице не найдена ссылка для Happ или другого клиента.".into());
        }
        return Ok(if response.status().is_success() { current.to_string() } else { url });
    }
    Err("Слишком много перенаправлений.".into())
}

fn secondary_agent(key: &str) -> Option<&'static str> {
    match key {
        "happ-android" => Some("Happ/2.4.0/android"),
        "happ-windows" => Some("Happ/2.4.0/windows"),
        "hiddify" => Some("HiddifyNext/2.5.7"),
        "clashmeta" => Some("ClashMeta/1.18.0"),
        "v2rayng" => Some("v2rayNG/1.9.16"),
        _ => None,
    }
}

struct SubscriptionResponse {
    imported: Vec<Server>,
    decoded: String,
    response_len: usize,
    header_name: Option<String>,
    announce: Option<String>,
    info: String,
}

async fn fetch_subscription(client: &reqwest::Client, input: &str, agent: &str, hwid: Option<&str>)
    -> Result<SubscriptionResponse, String> {
    let original = page_url(input).ok_or("Некорректная ссылка подписки")?;
    let mut current = original.clone();
    let mut visited = Vec::new();
    let (status, response_headers, raw_response_len, body) = loop {
        if visited.len() >= 10 || visited.contains(&current) {
            return Err("Слишком много перенаправлений.".into());
        }
        visited.push(current.clone());
        let mut req = client.get(current.clone()).header("User-Agent", agent);
        if let Some(id) = hwid.filter(|_| current.origin() == original.origin()) {
            req = req.header("X-HWID", id)
                .header("X-Device-OS", "Windows")
                .header("X-Ver-OS", std::env::var("OS").unwrap_or_else(|_|"Windows".into()))
                .header("X-Device-Model", std::env::var("PROCESSOR_IDENTIFIER").unwrap_or_else(|_|"PC".into()))
                .header("X-Device-Type","desktop");
        }
        let mut resp = req.send().await.map_err(|e| e.without_url().to_string())?;
        let status = resp.status();
        let headers = resp.headers().clone();
        let length = resp.content_length().unwrap_or(0);
        let location = headers.get("location").and_then(|v| v.to_str().ok()).unwrap_or("");
        // Bound the decoded body even for chunked or compressed subscriptions.
        const MAX_SUBSCRIPTION: usize = 16 * 1024 * 1024;
        let mut bytes = Vec::new();
        while let Some(chunk) = resp.chunk().await.map_err(|e| e.without_url().to_string())? {
            if chunk.len() > MAX_SUBSCRIPTION - bytes.len() {
                return Err("Размер подписки превышает 16 МБ".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        let body = String::from_utf8_lossy(&bytes).into_owned();
        let html = body.trim_start_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
        let target = match page_subscription(location) {
            Ok(Some(link)) => Some(link),
            result if html.starts_with('<') => {
                if let Some(link) = handoff_target(&current, html) { Some(link) }
                else { match page_subscription(html)? { Some(link) => Some(link), None => result? } }
            }
            result => result?,
        };
        if let Some(link) = target {
            current = page_url(&link).ok_or("Некорректный адрес подписки")?;
        } else if let Some(next) = (status.is_redirection() && !location.is_empty())
            .then(|| location.to_owned())
            .or_else(|| html.starts_with('<').then(|| page_redirect(html)).flatten()) {
            current = redirect_url(&current, &next)
                .ok_or("Страница перенаправляет на неподдерживаемый адрес.")?;
        } else {
            break (status, headers, length, body);
        }
    };
    if hwid.is_none() && matches!(status.as_u16(),401|403) { return Err("HWID_REQUIRED".into()); }
    let info=response_headers.iter().find(|(k,_)|k.as_str().eq_ignore_ascii_case("subscription-userinfo")).and_then(|(_,v)|v.to_str().ok()).unwrap_or("").to_string();let announce=response_headers.iter().find(|(k,_)|k.as_str().eq_ignore_ascii_case("announce")).and_then(|(_,v)|v.to_str().ok()).map(str::to_owned);let header_name=response_headers.iter().find(|(name,_)|name.as_str().eq_ignore_ascii_case("profile-title")).and_then(|(_,value)|value.to_str().ok()).map(str::to_owned).or_else(||response_headers.get("content-disposition").and_then(|v|v.to_str().ok()).and_then(|v|v.split(';').find_map(|part|part.trim().strip_prefix("filename=").or_else(||part.trim().strip_prefix("filename*=UTF-8''")))).map(|v|v.trim_matches(|c|c=='\"'||c=='\'').to_owned()));
    let response_len = body.len().max(raw_response_len as usize);
    let decoded = decode_base64_text(&body).unwrap_or(body);
    let message = decoded.to_lowercase();
    if ["приложение не поддерживается","unsupported application","app is not supported","unsupported app"]
        .iter().any(|phrase| message.contains(phrase)) {
        return Err("Приложение не поддерживается".into());
    }
    let imported = subscription_servers(&decoded, "");
    if hwid.is_none() && requires_hwid(status.as_u16(), imported.len(), &decoded,
        &[announce.as_deref().unwrap_or(""), header_name.as_deref().unwrap_or("")]) {
        return Err("HWID_REQUIRED".into());
    }
    if !status.is_success() { return Err(format!("HTTP {status}")); }
    if imported.is_empty() { return Err("В подписке нет поддерживаемых серверов".into()); }
    Ok(SubscriptionResponse { imported, decoded, response_len, header_name, announce, info })
}

fn choose_response(primary: Result<SubscriptionResponse,String>, backup: Result<SubscriptionResponse,String>)
    -> Result<SubscriptionResponse,String> {
    match (primary, backup) {
        (Ok(a), Ok(b)) => Ok(if b.imported.len() > a.imported.len() { b } else { a }),
        (Ok(valid), _) | (_, Ok(valid)) => Ok(valid),
        (Err(a), Err(b)) => Err(if b == HAPP_CRYPT || (b == "HWID_REQUIRED" && a != HAPP_CRYPT) { b } else { a }),
    }
}

#[tauri::command]
pub async fn import_vpn_source(app:AppHandle,input:String)->Result<Value,String>{
    let input = input.trim();
    let mut s = load(&app)?;
    if input.get(..8).is_some_and(|scheme| scheme.eq_ignore_ascii_case("https://")) ||
        input.get(..7).is_some_and(|scheme| scheme.eq_ignore_ascii_case("http://")) {
        let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(45)).build().map_err(|e|e.to_string())?;
        let prefs = crate::settings::settings(&app)?;
        let hwid = (!prefs.hide_hwid).then(|| device_hwid(&app));
        let primary = fetch_subscription(&client,input,browser_user_agent(Some(&prefs.user_agent)),hwid.as_deref()).await;
        let result = if let Some(agent) = secondary_agent(&prefs.secondary_user_agent) {
            let backup = fetch_subscription(&client,input,agent,hwid.as_deref()).await;
            let _ = app.emit("engine-log",format!("VPN subscription nodes: primary={}, secondary={}",
                primary.as_ref().map_or(0,|r| r.imported.len()),backup.as_ref().map_or(0,|r| r.imported.len())));
            choose_response(primary,backup)
        } else { primary };
        let SubscriptionResponse { imported, decoded, response_len, header_name, announce, info } = result?;
        let parsed_count = imported.len();
let _=app.emit("engine-log",format!("VPN subscription response received: {response_len} bytes, {parsed_count} servers recognized"));let info=if info.is_empty(){decoded.lines().take(5).map(str::trim).find(|line|line.to_ascii_lowercase().contains("upload=")&&line.to_ascii_lowercase().contains("download=")).map(|line|line.trim_start_matches(|c|c=='#'||c==' ').to_string()).unwrap_or_default()}else{info};let fallback_name=url::Url::parse(input).ok().and_then(|u|u.host_str().map(str::to_owned)).unwrap_or_else(||"Подписка".into());let json_config=serde_json::from_str::<Value>(&decoded).ok().filter(|value|value["outbounds"].as_array().is_some());let title=header_name.filter(|v|!v.trim().is_empty()).or_else(||decoded.lines().next().and_then(|line|line.trim().strip_prefix('#')).map(str::trim).filter(|line|!line.is_empty()).map(str::to_owned));let name=title.map(|value|profile_title(&value,&fallback_name)).unwrap_or_else(||json_config.as_ref().and_then(|value|value["name"].as_str()).filter(|name|!name.trim().is_empty()).unwrap_or(&fallback_name).to_owned());let description=announce.as_deref().map(announce_description).filter(|value|!value.is_empty()).or_else(||decoded.lines().filter_map(|line|line.trim().strip_prefix('#').map(str::trim)).find(|line|!line.is_empty()&&!line.to_ascii_lowercase().contains("upload=")&&!line.to_ascii_lowercase().contains("download=")&&!line.to_ascii_lowercase().contains("expire=")).map(str::to_owned)).or_else(||json_config.as_ref().and_then(|value|value["description"].as_str()).map(str::to_owned)).unwrap_or_default();
let subscription_id=s.subscriptions.iter().find(|existing|existing.source==input).map(|existing|existing.id.clone()).unwrap_or_else(uid);let mut sub=Subscription{id:subscription_id,name,source:input.into(),upload:0,download:0,total:0,expire:0,description};s.servers.retain(|server|server.group!=sub.id);for part in info.split(';'){if let Some((k,v))=part.trim().split_once('='){let n=v.parse().unwrap_or(0);match k.to_ascii_lowercase().as_str(){"upload"=>sub.upload=n,"download"=>sub.download=n,"total"=>sub.total=n,"expire"=>sub.expire=n,_=>()}}}if imported.is_empty(){return Err("В подписке нет поддерживаемых серверов".into());}
let mut count=0;for mut server in imported{server.id=format!("{}_{}",sub.id,count);server.group=sub.id.clone();server.source=Some(input.into());s.servers.push(server);count+=1;}let _=app.emit("engine-log",format!("VPN subscription response: {response_len} bytes, {count} servers parsed and stored for {}",sub.id));if let Some(existing)=s.subscriptions.iter_mut().find(|existing|existing.source==input){let old_id=existing.id.clone();*existing=sub.clone();if old_id!=sub.id{for server in &mut s.servers{if server.group==old_id{server.group=sub.id.clone();server.id=server.id.replacen(&old_id,&sub.id,1);}}}}else{s.subscriptions.push(sub);}save(&app,&s)?;Ok(json!({"count":count,"state":s}))}else{let server=parse_link(input,"manual")?;s.servers.push(server);save(&app,&s)?;Ok(json!({"count":1,"state":s}))}}
use sha2::Digest;

fn requires_hwid(status: u16, count: usize, decoded: &str, metadata: &[&str]) -> bool {
    matches!(status, 401 | 403) || decoded.trim().is_empty() ||
        std::iter::once(decoded).chain(metadata.iter().copied()).any(|message| {
            let msg = message.to_lowercase();
            msg.contains("hwid") && (count == 0 || status >= 400 ||
                ["hwid required", "hwid is required", "missing hwid", "требуется hwid", "нужен hwid"]
                    .iter().any(|phrase| msg.contains(phrase)))
        })
}
#[tauri::command]
pub async fn update_vpn_subscription(app:AppHandle, sub_id:String) -> Result<Value,String> {
    let source = load(&app)?.subscriptions.into_iter().find(|item| item.id == sub_id)
        .ok_or("Подписка не найдена")?.source;
    import_vpn_source(app,source).await
}
#[tauri::command]
pub fn delete_vpn_item(app:AppHandle,id:String)->Result<Value,String>{let mut s=load(&app)?;let is_subscription=s.subscriptions.iter().any(|x|x.id==id);if is_subscription{s.servers.retain(|server|server.group!=id);s.subscriptions.retain(|x|x.id!=id);}else{s.servers.retain(|server|server.id!=id);}if s.selected_id.as_deref()==Some(&id)||!s.servers.iter().any(|server|Some(server.id.as_str())==s.selected_id.as_deref()){s.selected_id=None}save(&app,&s)?;Ok(json!(s))}
#[tauri::command]
pub async fn get_vpn_state(app:AppHandle)->Result<State,String>{load(&app)}

#[tauri::command]
pub async fn initial_vpn_server(app: AppHandle, auto_connect: bool, fallback: Option<String>) -> Result<Option<Value>,String> {
    let state = load(&app)?;
    let server = [state.last_connected_id.as_deref().filter(|_| auto_connect),
        state.selected_id.as_deref(),fallback.as_deref().filter(|_| !auto_connect)]
        .into_iter().flatten().find_map(|id| state.servers.iter().find(|s| s.id == id));
    Ok(server.map(|s| json!({"id":s.id,"name":s.name,"flag":s.flag,"ping":s.ping,"protocol":s.protocol})))
}
#[tauri::command]
pub fn select_vpn_server(app:AppHandle,id:String)->Result<(),String>{let mut s=load(&app)?;if !s.servers.iter().any(|x|x.id==id){return Err("Сервер не найден".into())}s.selected_id=Some(id);save(&app,&s)}
#[tauri::command]
pub async fn ping_vpn_servers(app:AppHandle, id: Option<String>)->Result<Vec<Server>,String>{
    let prefs = crate::settings::settings(&app)?;
    let mut servers = load(&app)?.servers;
    if let Some(id) = id { servers.retain(|server| server.id == id); }
    let icmp = prefs.ping_type == "icmp";
    let timeout = Duration::from_secs(prefs.ping_timeout.clamp(1,10));
    let results = if matches!(prefs.ping_type.as_str(), "get" | "head") {
        let exe = crate::downloader::ensure_binary(&app,"sing-box.exe").await?;
        let legacy = legacy_singbox(&exe)?;
        let head = prefs.ping_type == "head";
        let mut results = std::collections::HashMap::new();
        // Keep probes independent of the user's tunnel and bound the number of cores.
        for batch in servers.chunks(4) {
            let mut jobs = Vec::new();
            for server in batch {
                let config = probe_config(&prefs, server.config.clone(), legacy)?;
                let path = exe.clone();
                jobs.push((server, tokio::spawn(async move {
                    proxy_ping(path, config, head, timeout, "https://www.cloudflare.com/cdn-cgi/trace").await
                })));
            }
            for (server, job) in jobs {
                let ping = job.await.map_err(|e| e.to_string())??.unwrap_or(-1);
                results.insert((server.id.clone(),server.address.clone(),server.port),ping);
            }
        }
        results
    } else {
    tokio::task::spawn_blocking(move || {
        let mut results = std::collections::HashMap::new();
        for batch in servers.chunks(12) {
            std::thread::scope(|scope| {
                let jobs: Vec<_> = batch.iter().map(|server| scope.spawn(move || {
                    let ping = if server.address.is_empty() { 0 } else {
                        measure_ping(&server.address,server.port,icmp,timeout).unwrap_or(-1)
                    };
                    ((server.id.clone(),server.address.clone(),server.port),ping)
                })).collect();
                for job in jobs {
                    if let Ok((key,value)) = job.join() { results.insert(key,value); }
                }
            });
        }
        results
    }).await.map_err(|e|e.to_string())?
    };
    let mut state = load(&app)?;
    for server in &mut state.servers {
        if let Some(ping) = results.get(&(server.id.clone(),server.address.clone(),server.port)) {
            server.ping = *ping;
        }
    }
    save(&app,&state)?;
    Ok(state.servers)
}

fn probe_config(prefs: &crate::settings::AppSettings, outbound: Value, legacy: bool) -> Result<Value,String> {
    let selected = outbound["selected"].as_str().unwrap_or("proxy").to_owned();
    let mut cfg = build_config(prefs,outbound,legacy)?;
    cfg["inbounds"] = json!([{"type":"http","listen":"127.0.0.1","listen_port":0}]);
    cfg["route"]["rules"] = json!([]);
    cfg["route"]["final"] = json!(selected);
    cfg["dns"] = json!({"servers":[{"type":"local","tag":"local"}]});
    Ok(cfg)
}

async fn proxy_ping(exe: PathBuf, mut cfg: Value, head: bool, timeout: Duration, url: &str)
    -> Result<Option<i64>,String> {
    use tokio::io::AsyncWriteExt;
    let listener = std::net::TcpListener::bind("127.0.0.1:0").map_err(|e|e.to_string())?;
    let addr = listener.local_addr().map_err(|e|e.to_string())?;
    cfg["inbounds"][0]["listen_port"] = json!(addr.port());
    let client = reqwest::Client::builder()
        .proxy(reqwest::Proxy::all(format!("http://{addr}")).map_err(|e|e.to_string())?)
        .redirect(reqwest::redirect::Policy::none()).timeout(timeout)
        .build().map_err(|e|e.to_string())?;
    let mut cmd = tokio::process::Command::new(exe);
    cmd.args(["run","-c","stdin"]).stdin(Stdio::piped()).stdout(Stdio::null())
        .stderr(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let mut stdin = child.stdin.take().ok_or("Нет канала конфигурации sing-box")?;
    drop(listener);
    stdin.write_all(cfg.to_string().as_bytes()).await.map_err(|e|e.to_string())?;
    drop(stdin);
    let deadline = Instant::now() + Duration::from_secs(3);
    let result = async {
        loop {
            if child.try_wait().ok()?.is_some() || Instant::now() >= deadline { return None }
            if TcpStream::connect_timeout(&addr,Duration::from_millis(20)).is_ok() { break }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
        let request = if head { client.head(url) } else { client.get(url) };
        let start = Instant::now();
        let response = request.send().await.ok()?;
        if !response.status().is_success() { return None }
        if !head { response.bytes().await.ok()?; }
        Some((start.elapsed().as_millis() as i64).max(1))
    }.await;
    let _ = child.kill().await;
    Ok(result)
}

fn measure_ping(host:&str,port:u16,icmp:bool,timeout:Duration)->Option<i64>{
    let mut addresses = (host,port).to_socket_addrs().ok()?;
    if icmp {
        let ip = addresses.next()?.ip();
        let mut cmd = Command::new("ping.exe");
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let output = cmd.args(["-n","1","-w"]).arg(timeout.as_millis().to_string()).arg(ip.to_string()).output().ok()?;
        if !output.status.success() { return None }
        return icmp_latency(&String::from_utf8_lossy(&output.stdout));
    }
    let start = Instant::now();
    for addr in addresses {
        if TcpStream::connect_timeout(&addr,timeout.checked_sub(start.elapsed())?).is_ok() {
            return Some((start.elapsed().as_millis() as i64).max(1));
        }
    }
    None
}

fn icmp_latency(output: &str) -> Option<i64> {
    for line in output.lines() {
        let Some((_,reply)) = line.rsplit_once(": ") else { continue };
        let before_ttl = reply.split("TTL=").next()?;
        if before_ttl.contains("<1") { return Some(1) }
        if let Some((_,value)) = before_ttl.rsplit_once('=') {
            let digits: String = value.trim().chars().take_while(char::is_ascii_digit).collect();
            if !digits.is_empty() && (reply.contains("TTL=") || line.matches(':').count() >= 3) {
                return digits.parse::<i64>().ok().map(|n| n.max(1));
            }
        }
    }
    None
}
fn process_running(name: &str) -> bool {
    let mut command = Command::new("tasklist.exe");
    command.args(["/FI", &format!("IMAGENAME eq {name}"), "/FO", "CSV", "/NH"])
        .stdin(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command.output().ok()
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .is_some_and(|output| output.lines().any(|line| {
            line.trim_start_matches('"').split('"').next()
                .is_some_and(|image| image.eq_ignore_ascii_case(name))
        }))
}

#[tauri::command]
pub async fn check_network_diagnostics() -> Result<Vec<Value>, String> {
    let mut results = tokio::task::spawn_blocking(|| {
        [("https://cloudflare.com", "Cloudflare"), ("https://api.telegram.org", "Telegram API"), ("https://youtube.com", "YouTube"), ("https://discord.com/api/v10/gateway", "Discord")]
            .into_iter()
            .map(|(target, label)| { let (ok, latency_ms) = diagnostic_probe(target); json!({"target": target, "label": label, "ok": ok, "latencyMs": latency_ms}) })
            .collect::<Vec<_>>()
    }).await.map_err(|error| error.to_string())?;
    for name in ["winws.exe", "ciadpi.exe", "tg-ws-proxy.exe", "sing-box.exe"] {
        let running = if name == "tg-ws-proxy.exe" {
            crate::tg_proxy::get_tg_proxy_status().await
        } else {
            tokio::task::spawn_blocking(move || process_running(name) ||
                (name == "winws.exe" && process_running("winws2.exe"))).await.map_err(|error| error.to_string())?
        };
        results.push(json!({"target": format!("process:{name}"), "label": name, "ok": running, "latencyMs": 0}));
    }
    Ok(results)
}

#[cfg(windows)]
fn set_system_proxy(enabled: bool, port: u16) -> Result<(), String> {
    const INTERNET_OPTION_SETTINGS_CHANGED: u32 = 39;
    const INTERNET_OPTION_REFRESH: u32 = 37;
    #[link(name = "wininet")]
    unsafe extern "system" { fn InternetSetOptionW(handle: *mut std::ffi::c_void, option: u32, buffer: *mut std::ffi::c_void, length: u32) -> i32; }
    if !crate::proxy_settings::apply(enabled, port)? { return Ok(()); }
    unsafe {
        InternetSetOptionW(std::ptr::null_mut(), INTERNET_OPTION_SETTINGS_CHANGED, std::ptr::null_mut(), 0);
        InternetSetOptionW(std::ptr::null_mut(), INTERNET_OPTION_REFRESH, std::ptr::null_mut(), 0);
    }
    Ok(())
}

#[cfg(windows)]
pub(crate) fn reset_system_proxy() -> Result<(), String> { set_system_proxy(false, 0) }

#[cfg(not(windows))]
pub(crate) fn reset_system_proxy() -> Result<(), String> { Ok(()) }

#[cfg(not(windows))]
fn set_system_proxy(_enabled: bool, _port: u16) -> Result<(), String> { Ok(()) }

fn build_config(prefs: &crate::settings::AppSettings, mut outbound: Value, legacy: bool) -> Result<Value, String> {
    if prefs.socks_port == 0 || prefs.http_port == 0 || prefs.socks_port == prefs.http_port {
        return Err("Для SOCKS5 и HTTP нужны разные порты от 1 до 65535".into());
    }
    let listen = if prefs.lan { "0.0.0.0" } else { "127.0.0.1" };
    let mut inbounds = vec![
        json!({"type":"socks","tag":"socks-in","listen":listen,"listen_port":prefs.socks_port}),
        json!({"type":"http","tag":"http-in","listen":listen,"listen_port":prefs.http_port}),
    ];
    let locked = prefs.mode == "tun" && prefs.kill_switch;
    let strict = locked || prefs.strict_tun;
    if prefs.mode != "proxy" {
        let addresses = if strict { json!(["172.19.0.1/30","fdfe:dcba:9876::1/126"]) }
            else { json!(["172.19.0.1/30"]) };
        inbounds.push(json!({"type":"tun","tag":"tun-in","interface_name":"AltFy-TUN",
            "address":addresses,"mtu":1400,"auto_route":true,"strict_route":strict,"stack":"gvisor"}));
    }

    let selected = outbound["selected"].as_str().unwrap_or("proxy").to_owned();
    let mut outbounds = if outbound["selected"].is_string() {
        outbound["outbounds"].take().as_array().cloned().ok_or("Нет списка узлов")?
    } else {
        outbound["tag"] = json!("proxy");
        vec![outbound]
    };
    let mut direct = "direct".to_owned();
    while outbounds.iter().any(|v| v["tag"] == direct && v["type"] != "direct") {
        direct.push('_');
    }
    if !outbounds.iter().any(|v| v["tag"] == direct) {
        outbounds.push(json!({"type":"direct","tag":direct}));
    }
    let strategy = match prefs.ip_type.as_str() {
        "ipv4" => Some("prefer_ipv4"), "ipv6" => Some("prefer_ipv6"),
        "ipv4_only" => Some("ipv4_only"), _ => None,
    };
    let mut resolver = json!({"server":"local"});
    if let Some(strategy) = strategy {
        resolver["strategy"] = json!(strategy);
    }
    for outbound in &mut outbounds {
        if is_auto(outbound) || outbound["type"] == "direct" { continue }
        let fields = outbound.as_object_mut().ok_or("Некорректная конфигурация сервера")?;
        fields.remove("domain_strategy");
        fields.remove("domain_resolver");
        if let Some(strategy) = strategy {
            if legacy {
                outbound["domain_strategy"] = json!(strategy);
            } else {
                outbound["domain_resolver"] = resolver.clone();
            }
        }

        let protocol = outbound["type"].as_str().unwrap_or("").to_owned();
        if prefs.mux && matches!(protocol.as_str(),"vless"|"vmess"|"trojan"|"shadowsocks") {
            outbound["multiplex"] = json!({"enabled":true,"protocol":"h2mux","max_connections":4});
        }
        if let Some(tls) = outbound.get_mut("tls").filter(|tls| tls["enabled"] == true) {
            if matches!(protocol.as_str(),"vless"|"trojan"|"vmess") && tls.get("utls").is_none() {
                tls["utls"] = json!({"enabled":true,"fingerprint":"chrome"});
            }
            if prefs.fragmentation && matches!(protocol.as_str(),"vless"|"trojan"|"vmess") {
                tls["fragment"] = json!(true);
                if let Ok(ms) = prefs.packet_interval.parse::<u32>() {
                    tls["fragment_fallback_delay"] = json!(format!("{ms}ms"));
                }
            }
        }
    }

    let mut rules = vec![json!({"action":"sniff"}),json!({"protocol":"dns","action":"hijack-dns"})];
    // Keep diagnostic HTTP requests inside the selected tunnel even in per-app mode.
    rules.push(json!({"inbound":["http-in"],"domain":["speed.cloudflare.com","www.cloudflare.com"],"outbound":selected}));
    let mut dns_rules = Vec::new();
    if !locked && prefs.split_tunneling {
        let local = [".ru",".рф",".xn--p1ai",".su"];
        rules.push(json!({"ip_is_private":true,"outbound":direct}));
        rules.push(json!({"domain_suffix":local,"outbound":direct}));
        dns_rules.push(json!({"domain_suffix":local,"server":"local"}));
    }
    let only = !locked && prefs.routing == "vpn_apps";
    if only || (!locked && prefs.routing == "direct_apps") {
        let target = if only { &selected } else { &direct };
        let names: Vec<_> = prefs.apps.iter().filter_map(|path| path.trim().trim_matches('"')
            .rsplit(['/', '\\']).next()).filter(|name| !name.is_empty()).collect();
        if !names.is_empty() { rules.push(json!({"process_name":names,"outbound":target})); }
        if !prefs.domains.is_empty() {
            rules.push(json!({"domain_suffix":prefs.domains,"outbound":target}));
            dns_rules.push(json!({"domain_suffix":prefs.domains,"server":if only {"remote"} else {"local"}}));
        }
    }
    let mut dns = json!({"servers":[{"tag":"remote","type":"udp","server":"1.1.1.1","detour":selected},
        {"tag":"local","type":"local"}],"rules":dns_rules,"final":if only {"local"} else {"remote"}});
    if locked {
        // Bootstrap proxy hostnames from sing-box itself, without relying on the blocked Windows DNS service.
        dns["servers"][1] = json!({"tag":"local","type":"https","server":"1.1.1.1","tls":{"enabled":true,"server_name":"cloudflare-dns.com"}});
    }
    if let Some(strategy) = strategy { dns["strategy"] = json!(strategy); }
    Ok(json!({"log":{"level":"info","timestamp":true},"dns":dns,"inbounds":inbounds,
        "outbounds":outbounds,
        "route":{"auto_detect_interface":true,"default_domain_resolver":resolver,
            "rules":rules,"final":if only {direct} else {selected}}}))
}

fn legacy_singbox(exe: &std::path::Path) -> Result<bool, String> {
    let mut version = Command::new(exe);
    #[cfg(windows)]
    version.creation_flags(0x08000000);
    let version = version.arg("version").output().map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&version.stdout).split_whitespace()
        .any(|v| v.starts_with("1.12.") || v.starts_with("1.13.")))
}

#[tauri::command]
pub async fn connect_vpn(app: AppHandle, id: Option<String>) -> Result<(), String> {
    let prefs = crate::settings::settings(&app)?;
    let state = load(&app)?;
    let id = id.or(state.selected_id).ok_or("Сначала выберите VPN-сервер")?;
    let server = state.servers.into_iter().find(|s| s.id == id).ok_or("VPN-сервер не найден")?;
    if prefs.mode == "tun" && !crate::maintenance::is_elevated() {
        return Err("Для TUN запустите AltFy от администратора через настройки сети".into());
    }
    let exe = crate::downloader::ensure_binary(&app,"sing-box.exe").await?;
    if prefs.mode != "proxy" { crate::downloader::ensure_wintun(&exe).await?; }
    use std::io::Write;
    let legacy = legacy_singbox(&exe)?;
    let config = build_config(&prefs, server.config, legacy)?;
    let bytes = serde_json::to_vec(&config).map_err(|e|e.to_string())?;
    let feed = |child: &mut Child| -> Result<(),String> {
        if let Err(e) = child.stdin.take().ok_or("stdin sing-box")?.write_all(&bytes) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e.to_string());
        }
        Ok(())
    };
    let mut check = Command::new(&exe);
    #[cfg(windows)]
    check.creation_flags(0x08000000);
    let mut checking = check.args(["check","-c","stdin"]).stdin(Stdio::piped())
        .stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e|e.to_string())?;
    feed(&mut checking)?;
    let checked = checking.wait_with_output().map_err(|e|e.to_string())?;
    if !checked.status.success() { return Err(crate::security::redact(String::from_utf8_lossy(&checked.stderr).trim()).to_owned()); }

    let mut lock = child().lock().map_err(|e|e.to_string())?;
    if let Some(mut old) = lock.take() { let _ = old.kill(); let _ = old.wait(); }
    reset_system_proxy()?;
    let mut cmd = Command::new(&exe);
    cmd.args(["run","-c","stdin"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut proc = cmd.spawn().map_err(|e|e.to_string())?;
    feed(&mut proc)?;
    if let Some(reader)=proc.stdout.take(){let handle=app.clone();std::thread::spawn(move||{use std::io::{BufRead,BufReader};for line in BufReader::new(reader).lines().flatten(){let _=handle.emit("engine-log",json!({"engine":"sing-box","stream":"stdout","message":crate::security::redact(&line)}));}});}if let Some(reader)=proc.stderr.take(){let handle=app.clone();std::thread::spawn(move||{use std::io::{BufRead,BufReader};for line in BufReader::new(reader).lines().flatten(){let _=handle.emit("engine-log",json!({"engine":"sing-box","stream":"stderr","message":crate::security::redact(&line)}));}});}
    let previously_armed = crate::guard::enabled();
    let started = (|| -> Result<(), String> {
        let addr = SocketAddr::from(([127,0,0,1], prefs.http_port));
        for _ in 0..60 {
            if let Some(code) = proc.try_wait().map_err(|e|e.to_string())? {
                return Err(format!("sing-box завершился при запуске ({code})"));
            }
            if TcpStream::connect_timeout(&addr, Duration::from_millis(50)).is_ok() {
                if prefs.mode == "tun" && prefs.kill_switch {
                    crate::guard::arm(&exe)?;
                } else { crate::guard::release(); }
                if prefs.mode == "proxy" { set_system_proxy(true, prefs.http_port)?; }
                let mut state = load(&app)?;
                state.selected_id = Some(id.clone());
                state.last_connected_id = Some(id);
                return save(&app, &state);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        Err("sing-box не открыл HTTP-порт".into())
    })();
    if let Err(error) = started {
        let _ = proc.kill();
        let _ = proc.wait();
        if !previously_armed { crate::guard::release(); }
        let _ = reset_system_proxy();
        return Err(error);
    }
    ACTIVE_PORT.store(prefs.http_port, std::sync::atomic::Ordering::Relaxed);
    *lock = Some(proc);
    Ok(())
}
#[cfg(test)]
mod tests {
    #[test]
    fn subscription_redirect_chain() {
        use std::io::{BufRead, BufReader, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let encoded = urlencoding::encode(&format!("{base}/nodes")).into_owned();
        let replies = [
            format!("302 Found\r\nLocation: happ://sub/{base}/page\r\n\r\n"),
            format!("200 OK\r\n\r\n  <a href=\"v2rayng://install-config?url={encoded}\">VPN</a>"),
            "200 OK\r\nProfile-Title: Final\r\n\r\nhy2://pw@host:443".into(),
            "200 OK\r\n\r\n<html>happ://crypt5/token</html>".into(),
        ];
        let server = std::thread::spawn(move || {
            for reply in replies {
                let (mut socket, _) = listener.accept().unwrap();
                for line in BufReader::new(&socket).lines() {
                    if line.unwrap().is_empty() { break }
                }
                write!(socket, "HTTP/1.1 {reply}").unwrap();
            }
        });
        tauri::async_runtime::block_on(async {
            let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(3)).build().unwrap();
            let result = fetch_subscription(&client, &base, "test", None).await.unwrap();
            assert_eq!(result.imported.len(), 1);
            assert_eq!(result.header_name.as_deref(), Some("Final"));
            assert_eq!(fetch_subscription(&client, &base, "test", None).await.err().as_deref(), Some(HAPP_CRYPT));
        });
        server.join().unwrap();
    }

    #[test]
    fn page_handoff() {
        let html = r#"<script>
            const subscriptionUrl = `${window.location.origin}/api/sub?${happSubscriptionQueryString}`;
            return `happ://add/${subscriptionUrl}`;
        </script>"#;
        let resolve = |query: &str| {
            let page = page_url(&format!("https://clolinks.org/happ?{query}")).unwrap();
            handoff_target(&page, html)
        };
        assert_eq!(resolve("id=2&token=a%2Bb%2Fc%3D&http_port=8080&utm_source=test").as_deref(),
            Some("https://clolinks.org/api/sub?token=a%2Bb%2Fc%3D&http_port=8080"));
        assert_eq!(resolve("id=123&token=&socks_port=65536").as_deref(),
            Some("https://clolinks.org/api/sub?id=123"));
        assert_eq!(resolve("utm_source=test"), None);
        assert_eq!(preview_target("incy://add/https://example.org/sub").as_deref(), Some("https://example.org/sub"));
    }

    #[test]
    fn subscription_url_policy() {
        let base = page_url("https://example.org/sub").unwrap();
        for invalid in ["file:///tmp/config", "data:text/plain,x", "ftp://example.org",
                        "javascript:void(0)", "http://user:pass@example.org", "https://a\nb"] {
            assert!(page_url(invalid).is_none());
            assert!(redirect_url(&base, invalid).is_none());
        }
        assert!(page_url("http://[::1]:8080/sub").is_some());
        assert_eq!(redirect_url(&base, "/next").unwrap().as_str(), "https://example.org/next");
    }

    #[test]
    fn page_links() {
        assert_eq!(preview_target(r#"<a href="happ://crypt5/abc+123==#VPN">"#).as_deref(), Some("happ://crypt5/abc+123==#VPN"));
        assert_eq!(preview_target("happ%3A%2F%2Fcrypt%2Ftoken").as_deref(), Some("happ://crypt/token"));
        assert_eq!(page_redirect("<script>window.location.replace('/next')</script>").as_deref(), Some("/next"));
        assert_eq!(page_redirect(r#"<meta http-equiv="refresh" content="0; URL=/next?a=b&amp;c=d">"#).as_deref(), Some("/next?a=b&c=d"));
        for prefix in ["happ://add/", "happ://sub/", "hiddify://import/", "v2rayng://install-config?url="] {
            let html = format!(r#"<a href="{prefix}https%3A%2F%2Fexample.org%2Fs%3Ft%3DA%252FB+Z&amp;name=x">"#);
            assert_eq!(super::page_subscription(&html).unwrap().as_deref(), Some("https://example.org/s?t=A%2FB+Z"));
        }
        assert_eq!(super::page_subscription(r#"location="happ:\/\/add\/https://example.org/s?a=b&amp;c=d#tag""#).unwrap().as_deref(), Some("https://example.org/s?a=b&c=d"));
        assert!(super::page_subscription("happ://crypt5/abc").unwrap_err().contains("Happ Crypt"));
        assert_eq!(super::page_subscription("happ://sub/http://example.org").unwrap().as_deref(), Some("http://example.org"));
        assert_eq!(super::page_subscription("vless://test").unwrap(), None);
    }

    use super::*;
    use crate::settings::AppSettings;

    #[test]
    fn probe_isolates_selected_group() {
        let prefs = AppSettings { lan:true, routing:"vpn_apps".into(), ..Default::default() };
        let config = probe_config(&prefs,json!({"selected":"auto","outbounds":[
            {"type":"selector","tag":"auto","outbounds":["node"]},{"type":"direct","tag":"node"}
        ]}),false).unwrap();
        assert_eq!(config["route"]["final"],"auto");
        assert_eq!(config["route"]["rules"],json!([]));
        assert_eq!(config["inbounds"],json!([{"type":"http","listen":"127.0.0.1","listen_port":0}]));
    }

    #[test]
    #[ignore = "requires target/ping-check/sing-box.exe and loopback access"]
    fn proxy_ping_methods() {
        use std::io::{BufRead, Write};
        let exe = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/ping-check/sing-box.exe");
        let legacy = legacy_singbox(&exe).unwrap();
        for head in [false,true] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/probe",listener.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                let (mut stream,_) = listener.accept().unwrap();
                let mut reader = std::io::BufReader::new(&stream);
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                for line in reader.lines() { if line.unwrap().is_empty() { break } }
                stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n").unwrap();
                if !head { stream.write_all(b"OK").unwrap(); }
                first
            });
            let cfg = probe_config(&AppSettings::default(),json!({"type":"direct"}),legacy).unwrap();
            let latency = tauri::async_runtime::block_on(proxy_ping(exe.clone(),cfg,head,Duration::from_secs(3),&url)).unwrap();
            assert!(latency.is_some());
            let line = server.join().unwrap();
            assert!(line.starts_with(if head {"HEAD "} else {"GET "}));
        }
    }

    #[test]
    fn ping_replies() {
        assert_eq!(icmp_latency("Reply from 1.2.3.4: bytes=32 time=27ms TTL=64"), Some(27));
        assert_eq!(icmp_latency("Ответ от ::1: время<1мс"), Some(1));
        assert_eq!(icmp_latency("Reply from 1.2.3.4: Destination host unreachable."), None);
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        assert!(measure_ping("127.0.0.1",listener.local_addr().unwrap().port(),false,Duration::from_secs(1)).is_some());
    }

    #[test]
    fn hopping_and_pin() {
        let pin = "ab".repeat(32);
        let link = format!("hy2://pass@[2001:db8::1]:20000-40000?sni=site&pinSHA256={pin}#HYS2");
        let node = parse_link(&link, "").unwrap();
        assert_eq!(node.config["server_ports"], json!(["20000:40000"]));
        assert_eq!(node.config["tls"]["certificate_sha256"][0], general_purpose::STANDARD.encode([0xab;32]));
        assert!(node.config.get("server_port").is_none());
        let node = parse_link("hysteria2://pass@host:443?mport=100-200,300&insecure=true", "").unwrap();
        assert_eq!(node.config["server_ports"], json!(["100:200","300:300"]));
        assert_eq!(node.config["tls"]["insecure"],true);
    }

    #[test]
    fn provider_profiles() {
        let hy = json!({"protocol":"hysteria","settings":{"version":2,"address":"host","port":443},
            "streamSettings":{"hysteriaSettings":{"auth":"secret"},"tlsSettings":{"serverName":"site"}}});
        let profiles = json!([
            {"remarks":"HYS2","outbounds":[hy,{"protocol":"freedom"}]},
            {"remarks":"SMART-Авто","outbounds":[hy,{"protocol":"blackhole"}],"routing":{"balancers":[{}]}},
            {"data":{"outbounds":{"group":{"type":"selector","outbounds":["node"]},
                "node":{"type":"tuic","server":"host","server_port":443}}}}
        ]);
        let nodes = subscription_servers(&profiles.to_string(),"");
        assert_eq!(nodes.len(),4);
        assert_eq!(nodes[0].config["password"],"secret");
        assert_eq!(nodes[1].config["selected"],"SMART-Авто");
        assert_eq!(nodes[1].config["outbounds"][0]["type"],"hysteria2");
        assert!(nodes.iter().any(|n| n.protocol == "SELECTOR"));
    }

    #[test]
    fn subscription_selection() {
        assert_eq!(secondary_agent("none"),None);
        let prefs: AppSettings = serde_json::from_str("{}").unwrap();
        assert_eq!(secondary_agent(&prefs.secondary_user_agent),Some("Happ/2.4.0/android"));
        let response = |count, name: &str| Ok(SubscriptionResponse {
            imported: vec![parse_link("hy2://pw@host:443","").unwrap();count],
            decoded:name.into(),response_len:0,header_name:None,announce:None,info:String::new()
        });
        assert_eq!(choose_response(response(45,"a"),response(62,"b")).unwrap().decoded,"b");
        assert_eq!(choose_response(response(45,"a"),response(45,"b")).unwrap().decoded,"a");
        assert!(choose_response(Err("HWID_REQUIRED".into()),response(1,"b")).is_ok());
        assert!(choose_response(response(45,"a"),Err("HTTP 403".into())).is_ok());
    }

    #[test]
    fn mixed_subscription_and_auto_groups() {
        let mut items = vec![
            json!({"type":"selector","tag":"SMART-Авто","outbounds":["LTE-Авто","direct"],"default":"LTE-Авто"}),
            json!({"type":"urltest","tag":"LTE-Авто","outbounds":["proxy","info"],"interval":"3m"}),
            json!({"type":"direct","tag":"direct"}),
            json!({"type":"dns","tag":"dns-out"}),
            json!({"type":"block","tag":"block"}),
            json!({"type":"vless","tag":"info","server":"127.0.0.1","server_port":80}),
            json!({"type":"tuic","tag":"proxy","server":"tuic.example","server_port":443}),
        ];
        for i in 0..60 {
            items.push(json!({"type":"trojan","tag":format!("node{i}"),"server":"node.example","server_port":"443","password":"test"}));
        }
        let profile = json!({"outbounds":items});
        let input = format!("hy2://p%40ss@host:8443?sni=test&insecure=1&obfs=salamander&obfs-password=x&upmbps=5&downmbps=10#A%20B\n{profile:#}\nhysteria2://pass@host:443");
        let nodes = subscription_servers(&input,"test");
        assert_eq!(nodes.len(),65);
        assert_eq!(nodes[0].name,"A B");
        assert_eq!(nodes[0].config,json!({"type":"hysteria2","tag":"proxy","server":"host","server_port":8443,
            "password":"p@ss","tls":{"enabled":true,"server_name":"test","insecure":true},
            "obfs":{"type":"salamander","password":"x"},"up_mbps":5,"down_mbps":10}));
        assert_eq!(nodes[64].config["password"],"pass");
        for node in &nodes[1..3] {
            let cfg = build_config(&AppSettings::default(),node.config.clone(),false).unwrap();
            assert_eq!(cfg["route"]["final"],node.name);
            assert_eq!(cfg["dns"]["servers"][0]["detour"],node.name);
            assert_eq!(cfg["outbounds"][0],profile["outbounds"][0]);
            assert_eq!(cfg["outbounds"][1]["outbounds"],json!(["proxy"]));
            assert_eq!(cfg["outbounds"][2]["type"],"tuic");
            assert_eq!(cfg["outbounds"].as_array().unwrap().len(),64);
        }
    }

    #[test]
    fn strict_tunnel_overrides_split_rules() {
        let prefs = AppSettings { kill_switch: true, split_tunneling: true,
            routing: "vpn_apps".into(), ..Default::default() };
        let cfg = build_config(&prefs,json!({"type":"vmess"}),false).unwrap();
        assert_eq!(cfg["inbounds"][2]["strict_route"],true);
        assert!(cfg["inbounds"][2]["address"][1].as_str().unwrap().contains(':'));
        assert_eq!(cfg["route"]["final"],"proxy");
        assert_eq!(cfg["dns"]["final"],"remote");
        assert_eq!(cfg["dns"]["rules"],json!([]));
    }

    #[test]
    #[ignore = "requires target/ping-check/sing-box.exe"]
    fn validate_strict_config_stdin() {
        use std::io::Write;
        let exe = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/ping-check/sing-box.exe");
        let prefs = AppSettings { kill_switch: true, ..Default::default() };
        let out = parse_link("hy2://test@vpn.example.org:443", "").unwrap().config;
        let config = build_config(&prefs, out, legacy_singbox(&exe).unwrap()).unwrap();
        let mut check = Command::new(exe).args(["check","-c","stdin"]).stdin(Stdio::piped()).spawn().unwrap();
        check.stdin.take().unwrap().write_all(&serde_json::to_vec(&config).unwrap()).unwrap();
        assert!(check.wait().unwrap().success());
    }

    #[test]
    fn legacy_defaults_and_proxy() {
        let prefs: AppSettings = serde_json::from_value(json!({"hide_hwid":true,"minimize_to_tray":false})).unwrap();
        assert!(prefs.hide_hwid && !prefs.minimize_to_tray);
        assert_eq!(serde_json::to_value(&prefs).unwrap()["hideHwid"], true);
        let cfg = build_config(&prefs,json!({"type":"vmess"}),false).unwrap();
        assert_eq!(cfg["inbounds"][0]["listen_port"],2080);
        assert_eq!(cfg["inbounds"][1]["listen_port"],2081);
        assert_eq!(cfg["inbounds"][2]["type"],"tun");
        assert!(cfg["experimental"]["clash_api"].is_null());
        assert_eq!(cfg["inbounds"][0]["listen"],"127.0.0.1");
        assert_eq!(cfg["inbounds"][1]["listen"],"127.0.0.1");
        assert_eq!(cfg["route"]["final"],"proxy");
    }

    #[test]
    fn split_routing_and_tls() {
        let mut prefs = AppSettings {
            mode:"proxy".into(), lan:true, socks_port:1080, http_port:8080,
            fragmentation:true, mux:true, packet_interval:"25".into(), ip_type:"ipv4_only".into(),
            routing:"vpn_apps".into(), apps:vec![r"C:\Apps\app.exe".into()],
            domains:vec!["example.org".into()], split_tunneling:true, ..Default::default()
        };
        let out = json!({"type":"trojan","tls":{"enabled":true}});
        let cfg = build_config(&prefs,out.clone(),false).unwrap();
        assert_eq!(cfg["inbounds"].as_array().unwrap().len(),2);
        assert_eq!(cfg["inbounds"][0]["listen"],"0.0.0.0");
        assert_eq!(cfg["inbounds"][1]["listen"],"0.0.0.0");
        assert_eq!(cfg["inbounds"][1]["listen_port"],8080);
        let proxy = &cfg["outbounds"][0];
        assert_eq!(proxy["domain_resolver"]["strategy"],"ipv4_only");
        assert_eq!(proxy["tls"]["fragment"],true);
        assert_eq!(proxy["tls"]["fragment_fallback_delay"],"25ms");
        assert_eq!(proxy["multiplex"]["max_connections"],4);
        assert_eq!(cfg["route"]["final"],"direct");
        let rules = cfg["route"]["rules"].as_array().unwrap();
        assert!(rules.contains(&json!({"process_name":["app.exe"],"outbound":"proxy"})));
        assert!(rules.contains(&json!({"domain_suffix":["example.org"],"outbound":"proxy"})));
        assert!(rules.contains(&json!({"ip_is_private":true,"outbound":"direct"})));
        prefs.routing = "direct_apps".into();
        let cfg = build_config(&prefs,out,true).unwrap();
        assert_eq!(cfg["outbounds"][0]["domain_strategy"],"ipv4_only");
        assert_eq!(cfg["route"]["final"],"proxy");
        assert_eq!(cfg["route"]["rules"].as_array().unwrap().last().unwrap()["outbound"],"direct");
    }

    #[test]
    fn hwid_responses() {
        for code in [401,403] { assert!(requires_hwid(code,0,"Denied",&[])); }
        assert!(requires_hwid(200,0,"  ",&[]));
        assert!(requires_hwid(200,0,"Missing X-HWID",&[]));
        assert!(requires_hwid(200,1,"profile",&["Требуется HWID"]));
        assert!(!requires_hwid(200,1,"profile",&["HWID optional"]));
        assert!(!requires_hwid(500,0,"Unavailable",&[]));
    }
}

#[tauri::command]
pub async fn get_vpn_status()->bool {
    tauri::async_runtime::spawn_blocking(|| active_proxy().is_some()).await.unwrap_or(false)
}

pub(crate) fn reset_proxy_on_startup(app: AppHandle) {
    if let Ok(dir) = app.path().app_local_data_dir() {
        let path = dir.join("vpn").join("config.json");
        if let Ok(raw) = fs::read(&path) {
            if let Ok(previous) = serde_json::from_slice::<Value>(&raw) {
                if previous["inbounds"][0]["tag"] == "socks-in" && previous["inbounds"][1]["tag"] == "http-in" {
                    let _ = fs::remove_file(path);
                }
            }
        }
    }
    // Don't reset a proxy already configured by auto-connect.
    if let Ok(guard) = child().lock() {
        if guard.is_none() { let _ = reset_system_proxy(); }
    }
}
#[tauri::command]
pub fn disconnect_vpn() -> Result<(), String> {
    let mut guard = child().lock().map_err(|e| e.to_string())?;
    if let Some(mut p) = guard.take() { let _ = p.kill(); let _ = p.wait(); }
    crate::guard::release();
    reset_system_proxy()
}
