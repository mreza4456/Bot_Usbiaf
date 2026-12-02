// lib/folder.ts
import { propToText } from "@/lib/notion";

// Bersihkan satu bagian path: buang karakter terlarang, spasi jadi "-"
export const segment = (s: string) =>
  s
    .replace(/^@+/, "")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 60);

/**
 * Bangun path folder dari template.
 * Placeholder: {id} {id8} {tahun} {bulan} {tanggal} {title}
 * ditambah nama kolom Notion apa pun, misalnya {Order Name} atau {Artist PIC}.
 */
export function buildFolder(template: string, page: any, extra: Record<string, string> = {}) {
  // Tanggal WIB: "2026-12-02"
  const [tahun, bulan, tanggal] = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(new Date())
    .split("-");

  const id = String(page.id ?? "").replace(/-/g, "");
  const values: Record<string, string> = {
    id,
    id8: id.slice(0, 8),
    tahun,
    bulan,
    tanggal,
    ...extra,
  };

  // Semua kolom yang terkirim di payload
  for (const [name, prop] of Object.entries<any>(page.properties ?? {})) {
    const v = propToText(prop);
    if (v) values[name] = v;
  }

  return (
    "/" +
    template
      .split("/")
      .map((part) =>
        part.replace(/\{([^}]+)\}/g, (_, k) => segment(values[k] ?? "kosong"))
      )
      .map((p) => p.trim())
      .filter(Boolean)
      .join("/")
  );
}