import { createHash, createPrivateKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const file = join(homedir(), ".altfy-signing.pem");
const passphrase = process.env.ALTFY_SIGN_PASSWORD;
if (!passphrase) throw Error("Set ALTFY_SIGN_PASSWORD first");
if (process.argv[2] === "init") {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(file, privateKey.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase }),
    { flag: "wx", mode: 0o600 });
  console.log(publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("base64"));
} else {
  const key = createPrivateKey({ key: readFileSync(file), passphrase });
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const bytes = readFileSync(process.argv[2]);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const message = Buffer.from("AltFy/windows-x64/" + version + "/" + hash);
  const signature = sign(null, message, key);
  const pub = Buffer.from(process.env.ALTFY_UPDATE_PUBLIC_KEY ?? "", "base64");
  if (pub.length !== 32 || !verify(null, message, {
    key: { kty: "OKP", crv: "Ed25519", x: pub.toString("base64url") }, format: "jwk",
  }, signature)) throw Error("Wrong update public key");
  const output = join(process.argv[3] ?? ".", "AltFy-x64-setup.exe");
  writeFileSync(output, bytes, { flag: "wx" });
  writeFileSync(output + ".sig", signature, { flag: "wx" });
}
