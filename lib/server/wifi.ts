import qrcode from "qrcode-generator";
import type { WifiCode } from "../types";
import type { WifiConfig } from "./config";

// Names and passwords can hold any character; phones expect UTF-8
qrcode.stringToBytes = (s) => [...new TextEncoder().encode(s)];

const escape = (s: string) => s.replace(/([\\;,":])/g, "\\$1");

/** The code phones scan to join, as one drawable shape. Only this reaches the TVs, not the password as text. */
export function wifiCode(w: WifiConfig): WifiCode | null {
  if (!w.show || !w.name || (!w.password && !w.open)) return null;
  const qr = qrcode(0, "M");
  qr.addData(w.open ? `WIFI:T:nopass;S:${escape(w.name)};;` : `WIFI:T:WPA;S:${escape(w.name)};P:${escape(w.password)};;`, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!qr.isDark(y, x)) continue;
      let run = 1;
      while (x + run < size && qr.isDark(y, x + run)) run++;
      path += `M${x} ${y}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return { name: w.name, size, path };
}
