// lib/dropbox.ts
const { DROPBOX_APP_KEY, DROPBOX_APP_SECRET, DROPBOX_REFRESH_TOKEN } =
  process.env;

/* ---------- Autentikasi ---------- */

let cached: { token: string; exp: number } | null = null;

// Tukar refresh token -> access token (di-cache sampai hampir kedaluwarsa)
export async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;

  const res = await fetch("https://api.dropbox.com/oauth2/token", {
    method: "POST",
    headers: {
      Authorization:
        "Basic " +
        Buffer.from(`${DROPBOX_APP_KEY}:${DROPBOX_APP_SECRET}`).toString(
          "base64"
        ),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: DROPBOX_REFRESH_TOKEN ?? "",
    }),
  });
  if (!res.ok) throw new Error("Dropbox token: " + (await res.text()));

  const data = await res.json();
  cached = {
    token: data.access_token,
    exp: Date.now() + data.expires_in * 1000,
  };
  return cached.token;
}

/* ---------- Helper ---------- */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Nama file aman untuk path Dropbox
const safeName = (s: string) =>
  s.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, " ").trim() || "file";

/* ---------- save_url: Dropbox mengunduh sendiri dari URL ---------- */

export type SaveItem = { url: string; name: string };
export type SaveSummary = { ok: number; failed: string[]; pending: string[] };

type JobState = "complete" | "failed" | "timeout";

// Pantau satu job sampai selesai, gagal, atau batas waktu habis
async function waitJob(
  headers: Record<string, string>,
  jobId: string,
  deadline: number
): Promise<JobState> {
  while (Date.now() < deadline) {
    await sleep(3000);
    const res = await fetch(
      "https://api.dropboxapi.com/2/files/save_url/check_job_status",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ async_job_id: jobId }),
      }
    );
    if (!res.ok) {
      console.error("check_job_status:", await res.text());
      continue;
    }
    const s = await res.json();
    if (s[".tag"] === "complete") return "complete";
    if (s[".tag"] === "failed") {
      console.error("save_url gagal:", JSON.stringify(s.failed));
      return "failed";
    }
    // "in_progress" -> lanjut menunggu
  }
  return "timeout";
}

/**
 * Simpan banyak file dari URL ke folder Dropbox.
 * File diproses satu per satu karena job save_url paralel sering gagal acak.
 * budgetMs: total waktu menunggu, harus lebih kecil dari maxDuration route.
 */
export async function saveFilesToDropbox(
  items: SaveItem[],
  folder: string,
  { retries = 2, budgetMs = 240_000 } = {}
): Promise<SaveSummary> {
  const token = await accessToken();
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const deadline = Date.now() + budgetMs;
  const summary: SaveSummary = { ok: 0, failed: [], pending: [] };

  for (const item of items) {
    const path = `${folder}/${safeName(item.name)}`;
    let state: JobState = Date.now() >= deadline ? "timeout" : "failed";

    for (let attempt = 0; attempt <= retries && Date.now() < deadline; attempt++) {
      const start = await fetch("https://api.dropboxapi.com/2/files/save_url", {
        method: "POST",
        headers,
        body: JSON.stringify({ path, url: item.url }),
      });
      if (!start.ok) {
        console.error("save_url:", await start.text());
        await sleep(2000);
        continue;
      }

      const first = await start.json();
      if (first[".tag"] === "complete") {
        state = "complete";
        break;
      }

      state = await waitJob(headers, first.async_job_id, deadline);
      if (state !== "failed") break; // complete atau timeout: jangan diulang
      await sleep(2000); // failed: coba dari awal
    }

    if (state === "complete") summary.ok++;
    else if (state === "timeout") summary.pending.push(item.name);
    else summary.failed.push(item.name);
  }

  return summary;
}