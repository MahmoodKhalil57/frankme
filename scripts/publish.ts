/**
 * FrankMe → Google Play publisher (Bun-native).
 *
 * Talks to the Google Play Android Publisher API v3 directly over Bun's fetch,
 * signing a service-account JWT with node:crypto. (We deliberately avoid the
 * `googleapis` SDK: its gaxios transport fails to connect under Bun, while
 * Bun's native fetch reaches the API fine.)  Driven entirely by .env:
 *
 *   edits.insert → bundles.upload → tracks.update → validate → commit
 *
 * One-time prerequisites this script can't do (in the Play Console UI):
 *   • create the app + complete data-safety / content-rating / target-audience
 *   • make the app's FIRST release manually (Google registers the package that
 *     way; the API can't create the very first release)
 *   • create a service account, grant it release access, download its JSON key
 * After that, this handles every release.
 *
 * Usage:  bun run scripts/publish.ts            (reads .env)
 *         bun run scripts/publish.ts --dry-run  (auth + upload + validate, no commit)
 */
import { createSign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const DRY_RUN = process.argv.includes("--dry-run");
const API = "https://androidpublisher.googleapis.com/androidpublisher/v3";
const UPLOAD = "https://androidpublisher.googleapis.com/upload/androidpublisher/v3";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function env(key: string, fallback?: string): string {
  const v = process.env[key] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing required env var: ${key} (see .env.example)`);
  return v;
}

function loadServiceAccount(): ServiceAccount {
  const path = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_KEY;
  const b64 = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64;
  try {
    if (path) return JSON.parse(readFileSync(path, "utf8"));
    if (b64) return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch (e) {
    throw new Error(`Could not read/parse the service-account key: ${(e as Error).message}`);
  }
  throw new Error(
    "No service-account key. Set GOOGLE_PLAY_SERVICE_ACCOUNT_KEY (path) or GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64.",
  );
}

function releaseNotes(): { language: string; text: string }[] {
  const language = process.env.FRANKME_RELEASE_NOTES_LANG ?? "en-US";
  let text = process.env.FRANKME_RELEASE_NOTES ?? "";
  if (!text) {
    try {
      text = readFileSync(`android/release-notes/${language}.txt`, "utf8").trim();
    } catch {
      text = "Bug fixes and improvements.";
    }
  }
  return [{ language, text }];
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

/** Mint a Google OAuth access token from the service account (JWT-bearer grant). */
async function getAccessToken(sa: ServiceAccount): Promise<string> {
  const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claim}`);
  signer.end();
  const jwt = `${header}.${claim}.${b64url(signer.sign(sa.private_key))}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const json = (await res.json()) as { access_token?: string; error_description?: string; error?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(`Token exchange failed (${res.status}): ${json.error_description ?? json.error ?? "unknown"}`);
  }
  return json.access_token;
}

interface ApiError extends Error {
  code?: number;
  reason?: string;
}

/** One JSON call against the Publisher API; throws an annotated error on failure. */
async function api(token: string, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = new Error(json?.error?.message ?? text ?? res.statusText) as ApiError;
    err.code = res.status;
    err.reason = json?.error?.errors?.[0]?.reason;
    throw err;
  }
  return json;
}

async function main() {
  const packageName = env("FRANKME_PACKAGE", "com.frankme.ime");
  const track = env("FRANKME_TRACK", "internal");
  const aabPath = env("FRANKME_AAB", "android/app/build/outputs/bundle/release/app-release.aab");
  const rolloutRaw = process.env.FRANKME_ROLLOUT_FRACTION?.trim();
  const userFraction = rolloutRaw ? Number(rolloutRaw) : undefined;
  if (userFraction !== undefined && (Number.isNaN(userFraction) || userFraction <= 0 || userFraction >= 1)) {
    throw new Error(`FRANKME_ROLLOUT_FRACTION must be between 0 and 1 (exclusive); got "${rolloutRaw}"`);
  }

  if (!existsSync(aabPath)) throw new Error(`Bundle not found: ${aabPath}\n  → Build it first:  bun run play:build`);
  const aab = readFileSync(aabPath);
  console.log(`• Bundle: ${aabPath} (${(aab.length / 1_048_576).toFixed(2)} MiB)`);

  const sa = loadServiceAccount();
  const token = await getAccessToken(sa);
  console.log(`• Authenticated as ${sa.client_email}`);
  console.log(`• Target: ${packageName} → track "${track}"${userFraction ? ` (staged ${userFraction * 100}%)` : ""}`);

  const edit = await api(token, "POST", `/applications/${packageName}/edits`);
  const editId = edit.id as string;
  console.log(`• Opened edit ${editId}`);

  try {
    // Upload the bundle via the media endpoint (raw octet-stream body).
    const upRes = await fetch(
      `${UPLOAD}/applications/${packageName}/edits/${editId}/bundles?uploadType=media`,
      { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" }, body: aab },
    );
    const upText = await upRes.text();
    const upJson = upText ? JSON.parse(upText) : {};
    if (!upRes.ok) {
      const e = new Error(upJson?.error?.message ?? upText) as ApiError;
      e.code = upRes.status;
      e.reason = upJson?.error?.errors?.[0]?.reason;
      throw e;
    }
    const versionCode = upJson.versionCode as number;
    console.log(`• Uploaded bundle, versionCode ${versionCode}`);

    const status = userFraction ? "inProgress" : "completed";
    await api(token, "PUT", `/applications/${packageName}/edits/${editId}/tracks/${track}`, {
      track,
      releases: [{ status, versionCodes: [String(versionCode)], ...(userFraction ? { userFraction } : {}), releaseNotes: releaseNotes() }],
    });
    console.log(`• Set track "${track}" release → ${status}`);

    if (DRY_RUN) {
      await api(token, "POST", `/applications/${packageName}/edits/${editId}:validate`);
      await api(token, "DELETE", `/applications/${packageName}/edits/${editId}`).catch(() => {});
      console.log("✓ Dry run validated (edit discarded, nothing published).");
      return;
    }
    const committed = await api(token, "POST", `/applications/${packageName}/edits/${editId}:commit`);
    console.log(`✓ Published. Edit ${committed.id} committed; versionCode ${versionCode} is live on "${track}".`);
  } catch (err) {
    explain(err as ApiError);
    await api(token, "DELETE", `/applications/${packageName}/edits/${editId}`).catch(() => {});
    process.exitCode = 1;
  }
}

/** Turn the common Play API failures into actionable guidance. */
function explain(e: ApiError) {
  const msg = e.message ?? String(e);
  console.error(`\n✗ Play API error${e.code ? ` (${e.code})` : ""}: ${msg}`);
  if (e.code === 401 || e.reason === "unauthorized") {
    console.error("  → The service account isn't authorized. In Play Console → Users and permissions,");
    console.error("    invite the service-account email and grant it release access to FrankMe.");
  } else if (e.code === 403 || /not been|first|permission/i.test(msg)) {
    console.error("  → Either missing permission, or Google still wants the app's FIRST release made");
    console.error("    manually in the Console. Roll out one build via the UI once; then this works.");
  } else if (e.code === 404 || /not found/i.test(msg)) {
    console.error(`  → App "${process.env.FRANKME_PACKAGE}" not found, or no bundle yet. Confirm the`);
    console.error("    package name matches and the app exists in the Play Console.");
  }
}

main().catch((e) => {
  console.error(`\n✗ ${(e as Error).message}`);
  process.exitCode = 1;
});
