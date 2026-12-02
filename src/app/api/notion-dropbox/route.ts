import { NextRequest, NextResponse, after } from "next/server";
import { propToFiles, propToText } from "@/lib/notion";
import { saveFilesToDropbox } from "@/lib/dropbox";
import { buildFolder } from "@/lib/folder";

export const runtime = "nodejs";
export const maxDuration = 300; // Vercel Hobby maksimal 60 (ubah juga BUDGET_MS)

const BUDGET_MS = 270_000; // sedikit di bawah maxDuration
const { WEBHOOK_SECRET, DROPBOX_FOLDER = "/Laporan" } = process.env;

export async function POST(req: NextRequest) {
  if (WEBHOOK_SECRET && req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const page = body?.data;
  if (!page?.id || !page?.properties) {
    return NextResponse.json({ error: "Payload tidak valid" }, { status: 400 });
  }

  // Semua file dari properti bertipe Files
  const files = Object.values<any>(page.properties).flatMap(propToFiles);
  if (files.length === 0) {
    return NextResponse.json({ ok: true, queued: 0, note: "tidak ada file" });
  }

  // Satu folder per halaman: /Laporan/<id tanpa tanda hubung>


// judul halaman untuk placeholder {title}
const titleProp: any = Object.values<any>(page.properties).find(
  (p) => p.type === "title"
);
const title = propToText(titleProp) ?? "tanpa-judul";

const folder = buildFolder(
  process.env.DROPBOX_FOLDER_TEMPLATE ?? "/Laporan/{id}",
  page,
  { title }
);
  const stamp = new Date().toISOString().slice(0, 10);

  const items = files.map((f, i) => ({
    url: f.url,
    name: `${stamp}_${i + 1}_${f.name}`,
  }));

  // Balas Notion segera, proses berjalan di belakang
  after(async () => {
    try {
      const r = await saveFilesToDropbox(items, folder, { budgetMs: BUDGET_MS });
      console.log(
        `Dropbox ${folder}: ok=${r.ok} gagal=${r.failed.length} masih-berjalan=${r.pending.length}`,
        r.failed.length ? `GAGAL: ${r.failed.join(", ")}` : ""
      );
    } catch (e) {
      console.error("Dropbox error:", e);
    }
  });

  return NextResponse.json({ ok: true, queued: items.length });
}