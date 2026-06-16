/**
 * FrankMe → Google Play publisher.
 *
 * Uploads a signed .aab and rolls it out to a track, driven entirely by .env.
 * Uses the official Google Play Android Publisher API v3 (via `googleapis`):
 *
 *   edits.insert → edits.bundles.upload → edits.tracks.update → edits.commit
 *
 * Prerequisites that this script CANNOT do for you (one-time, in the browser):
 *   1. Create the app in the Play Console and complete its store listing,
 *      data-safety, content-rating, and target-audience declarations.
 *   2. Make the app's FIRST release manually (Google rejects API uploads until
 *      a build has been published through the Console once).
 *   3. Create a service account, enable the "Google Play Android Developer API",
 *      and grant the account release access in the Play Console.
 * After that, this script handles every subsequent release.
 *
 * Usage:  bun run scripts/publish.ts            (reads .env)
 *         bun run scripts/publish.ts --dry-run  (auth + validate, no commit)
 */
import { existsSync, readFileSync } from "node:fs";
import { google } from "googleapis";

const DRY_RUN = process.argv.includes("--dry-run");

function env(key: string, fallback?: string): string {
  const v = process.env[key] ?? fallback;
  if (v === undefined || v === "") throw new Error(`Missing required env var: ${key} (see .env.example)`);
  return v;
}

function loadServiceAccount(): Record<string, unknown> {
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
  const lang = process.env.FRANKME_RELEASE_NOTES_LANG ?? "en-US";
  let text = process.env.FRANKME_RELEASE_NOTES ?? "";
  if (!text) {
    try {
      text = readFileSync(`android/release-notes/${lang}.txt`, "utf8").trim();
    } catch {
      text = "Bug fixes and improvements.";
    }
  }
  return [{ language: lang, text }];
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

  // Confirm the AAB exists before we bother authenticating.
  if (!existsSync(aabPath)) {
    throw new Error(`Bundle not found: ${aabPath}\n  → Build it first:  bun run play:build`);
  }
  const aab = readFileSync(aabPath);
  console.log(`• Bundle: ${aabPath} (${(aab.length / 1_048_576).toFixed(2)} MiB)`);

  const credentials = loadServiceAccount();
  const auth = new google.auth.GoogleAuth({
    credentials: credentials as never,
    scopes: ["https://www.googleapis.com/auth/androidpublisher"],
  });
  const publisher = google.androidpublisher({ version: "v3", auth });
  console.log(`• Authenticated as ${(credentials as { client_email?: string }).client_email ?? "service account"}`);
  console.log(`• Target: ${packageName} → track "${track}"${userFraction ? ` (staged ${userFraction * 100}%)` : ""}`);

  // 1. Open an edit.
  const edit = await publisher.edits.insert({ packageName });
  const editId = edit.data.id!;
  console.log(`• Opened edit ${editId}`);

  try {
    // 2. Upload the bundle.
    const up = await publisher.edits.bundles.upload({
      packageName,
      editId,
      media: { mimeType: "application/octet-stream", body: readFileSync(aabPath) },
    } as never);
    const versionCode = up.data.versionCode!;
    console.log(`• Uploaded bundle, versionCode ${versionCode}`);

    // 3. Assign it to the track with a release.
    const status = userFraction ? "inProgress" : "completed";
    await publisher.edits.tracks.update({
      packageName,
      editId,
      track,
      requestBody: {
        track,
        releases: [
          {
            status,
            versionCodes: [String(versionCode)],
            ...(userFraction ? { userFraction } : {}),
            releaseNotes: releaseNotes(),
          },
        ],
      },
    });
    console.log(`• Set track "${track}" release → ${status}`);

    // 4. Commit (or validate-only on dry run).
    if (DRY_RUN) {
      await publisher.edits.validate({ packageName, editId });
      console.log("✓ Dry run validated. (edit not committed)");
      return;
    }
    const committed = await publisher.edits.commit({ packageName, editId });
    console.log(`✓ Published. Edit ${committed.data.id} committed; versionCode ${versionCode} is live on "${track}".`);
  } catch (err) {
    explain(err);
    // Best-effort: abandon the edit so it doesn't linger.
    try {
      await publisher.edits.delete({ packageName, editId });
    } catch {
      /* ignore */
    }
    process.exitCode = 1;
  }
}

/** Turn the most common Play API failures into actionable guidance. */
function explain(err: unknown) {
  const e = err as { code?: number; message?: string; errors?: { reason?: string; message?: string }[] };
  const reason = e.errors?.[0]?.reason;
  const msg = e.errors?.[0]?.message ?? e.message ?? String(err);
  console.error(`\n✗ Play API error${e.code ? ` (${e.code})` : ""}: ${msg}`);
  if (e.code === 401 || reason === "unauthorized") {
    console.error("  → The service account isn't authorized. In Play Console → Users & permissions,");
    console.error("    invite the service-account email and grant it release access to this app.");
  } else if (e.code === 403 || /not been published|first/i.test(msg)) {
    console.error("  → Google requires the app's FIRST release to be made manually in the Play Console.");
    console.error("    Upload one build through the web UI once; after that this script works.");
  } else if (e.code === 404 || /application not found/i.test(msg)) {
    console.error(`  → App "${process.env.FRANKME_PACKAGE}" not found. Create it in the Play Console first,`);
    console.error("    and confirm FRANKME_PACKAGE matches the applicationId exactly.");
  }
}

main().catch((e) => {
  console.error(`\n✗ ${(e as Error).message}`);
  process.exitCode = 1;
});
