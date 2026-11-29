import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { zipSync, strToU8 } from "fflate";
import {
  UpdateManager,
  compareSemver,
  parseUpdateManifest,
  resolveUpdateFeedUrl,
  validateSafeHttpsUrl,
  type FetchLike,
} from "./updater";

test("compareSemver orders major, minor, patch, and prerelease versions", () => {
  assert.ok(compareSemver("1.1.0", "1.0.0") > 0);
  assert.ok(compareSemver("2.0.0", "1.9.9") > 0);
  assert.ok(compareSemver("1.0.0", "1.0.0") === 0);
  assert.ok(compareSemver("1.2.0", "1.2.0-beta.1") > 0);
  assert.ok(compareSemver("1.0.0", "1.0.1") < 0);
});

test("validateSafeHttpsUrl enforces HTTPS and blocks SSRF loopback/private targets", () => {
  const valid = validateSafeHttpsUrl("https://releases.mexpol.example/latest.json");
  assert.equal(valid.hostname, "releases.mexpol.example");

  assert.throws(() => validateSafeHttpsUrl("http://releases.mexpol.example/latest.json"), /HTTPS/);
  assert.throws(() => validateSafeHttpsUrl("https://localhost/latest.json"), /blocked/);
  assert.throws(() => validateSafeHttpsUrl("https://127.0.0.1/latest.json"), /blocked/);
  assert.throws(() => validateSafeHttpsUrl("https://169.254.169.254/latest.json"), /blocked/);
  assert.throws(() => validateSafeHttpsUrl("https://10.1.2.3/latest.json"), /blocked/);
  assert.throws(() => validateSafeHttpsUrl("https://192.168.1.50/latest.json"), /blocked/);
  assert.throws(() => validateSafeHttpsUrl("https://user:pass@releases.mexpol.example/a"), /credentials/);
});

test("resolveUpdateFeedUrl maps GitHub repository links to the Releases API", () => {
  assert.equal(
    resolveUpdateFeedUrl("https://github.com/mexpol/mexpol-ai").toString(),
    "https://api.github.com/repos/mexpol/mexpol-ai/releases/latest"
  );
  assert.equal(
    resolveUpdateFeedUrl("https://github.com/mexpol/mexpol-ai/releases/latest").toString(),
    "https://api.github.com/repos/mexpol/mexpol-ai/releases/latest"
  );
  assert.equal(
    resolveUpdateFeedUrl("https://github.com/mexpol/mexpol-ai/releases/latest/download/latest.json").toString(),
    "https://github.com/mexpol/mexpol-ai/releases/latest/download/latest.json"
  );
});

test("parseUpdateManifest validates checksum and required fields", () => {
  const dummySha = "a".repeat(64);
  const parsed = parseUpdateManifest({
    version: "v1.2.0",
    notes: "Improved TBA cycle tolerances.",
    url: "https://releases.mexpol.example/mexpol-1.2.0.zip",
    sha256: dummySha,
  });
  assert.equal(parsed.version, "1.2.0");
  assert.equal(parsed.packageType, "zip");

  assert.throws(
    () =>
      parseUpdateManifest({
        version: "1.2.0",
        url: "https://releases.mexpol.example/mexpol-1.2.0.zip",
        sha256: "bad",
      }),
    /SHA-256/
  );
});

test("UpdateManager checks, downloads, verifies SHA-256, installs zip, and rolls back", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mexpol-updater-"));
  try {
    const zipBytes = Buffer.from(
      zipSync({
        "manifest.json": strToU8(JSON.stringify({ version: "1.1.0", notes: "New calibration pack" })),
        "dist/app.txt": strToU8("Mexpol AI v1.1.0"),
      })
    );
    const sha = crypto.createHash("sha256").update(zipBytes).digest("hex");

    const fetchMock: FetchLike = async (url) => {
      if (url.endsWith("latest.json")) {
        return new Response(
          JSON.stringify({
            version: "1.1.0",
            notes: "New calibration pack",
            pubDate: "2026-11-29T01:00:00Z",
            url: "https://releases.mexpol.example/mexpol-ai-1.1.0.zip",
            sha256: sha,
            sizeBytes: zipBytes.byteLength,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(zipBytes, {
        status: 200,
        headers: { "Content-Length": String(zipBytes.byteLength) },
      });
    };

    const mgr = new UpdateManager({
      updatesDir: tmpDir,
      baseVersion: "1.0.0",
      fetchFn: fetchMock,
    });

    const checked = await mgr.checkForUpdates("https://releases.mexpol.example/latest.json");
    assert.equal(checked.phase, "available");
    assert.equal(checked.availableUpdate?.version, "1.1.0");

    const downloaded = await mgr.downloadAvailableUpdate();
    assert.equal(downloaded.phase, "downloaded");
    assert.equal(downloaded.progressPct, 100);

    const installed = await mgr.installDownloadedUpdate();
    assert.equal(installed.phase, "installed");
    assert.equal(installed.currentVersion, "1.1.0");
    assert.equal(installed.previousVersion, "1.0.0");
    assert.equal(
      fs.readFileSync(path.join(tmpDir, "releases", "1.1.0", "dist", "app.txt"), "utf8"),
      "Mexpol AI v1.1.0"
    );

    const rolled = mgr.rollbackToPrevious();
    assert.equal(rolled.currentVersion, "1.0.0");
    assert.equal(rolled.history[0]?.source, "rollback");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("UpdateManager resolves GitHub repository Releases API with latest.json or asset SHA-256 digest", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mexpol-updater-gh-"));
  try {
    const zipBytes = Buffer.from(
      zipSync({
        "manifest.json": strToU8(JSON.stringify({ version: "1.3.0" })),
        "dist/hello.txt": strToU8("gh"),
      })
    );
    const sha = crypto.createHash("sha256").update(zipBytes).digest("hex");

    const fetchGh: FetchLike = async (url) => {
      assert.equal(url, "https://api.github.com/repos/mexpol/mexpol-ai/releases/latest");
      return new Response(
        JSON.stringify({
          tag_name: "v1.3.0",
          body: "GitHub automated release",
          published_at: "2026-11-29T01:40:00Z",
          assets: [
            {
              name: "mexpol-ai-1.3.0.zip",
              browser_download_url: "https://github.com/mexpol/mexpol-ai/releases/download/v1.3.0/mexpol-ai-1.3.0.zip",
              size: zipBytes.byteLength,
              digest: `sha256:${sha}`,
            },
          ],
        }),
        { status: 200 }
      );
    };

    const mgr = new UpdateManager({ updatesDir: tmpDir, baseVersion: "1.0.0", fetchFn: fetchGh });
    const res = await mgr.checkForUpdates("https://github.com/mexpol/mexpol-ai");
    assert.equal(res.phase, "available");
    assert.equal(res.availableUpdate?.version, "1.3.0");
    assert.equal(res.availableUpdate?.sha256, sha);

    const fetchNoDigest: FetchLike = async () =>
      new Response(
        JSON.stringify({
          tag_name: "v1.4.0",
          assets: [
            {
              name: "mexpol-ai-1.4.0.zip",
              browser_download_url: "https://github.com/mexpol/mexpol-ai/releases/download/v1.4.0/mexpol-ai-1.4.0.zip",
            },
          ],
        }),
        { status: 200 }
      );
    const mgr2 = new UpdateManager({ updatesDir: tmpDir, baseVersion: "1.0.0", fetchFn: fetchNoDigest });
    const errState = await mgr2.checkForUpdates("https://github.com/mexpol/mexpol-ai");
    assert.equal(errState.phase, "error");
    assert.match(errState.lastError ?? "", /SHA-256 digest/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("UpdateManager rejects SHA-256 mismatch and zip-slip path traversal", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mexpol-updater-sec-"));
  try {
    const badZip = Buffer.from(
      zipSync({
        "manifest.json": strToU8(JSON.stringify({ version: "1.2.0" })),
        "../../escape.txt": strToU8("pwned"),
      })
    );
    const mgr = new UpdateManager({ updatesDir: tmpDir, baseVersion: "1.0.0" });
    assert.throws(() => mgr.installOfflineBundle(badZip), /Unsafe archive entry path|Path traversal/);

    const goodBytes = Buffer.from("legit");
    const fetchTampered: FetchLike = async (url) => {
      if (url.endsWith("latest.json")) {
        return new Response(
          JSON.stringify({
            version: "1.2.0",
            notes: "Tampered test",
            url: "https://releases.mexpol.example/mexpol-1.2.0.zip",
            sha256: crypto.createHash("sha256").update(goodBytes).digest("hex"),
          }),
          { status: 200 }
        );
      }
      return new Response(Buffer.from("tampered"), { status: 200 });
    };
    const mgr2 = new UpdateManager({ updatesDir: tmpDir, baseVersion: "1.0.0", fetchFn: fetchTampered });
    await mgr2.checkForUpdates("https://releases.mexpol.example/latest.json");
    const dl = await mgr2.downloadAvailableUpdate();
    assert.equal(dl.phase, "error");
    assert.match(dl.lastError ?? "", /SHA-256 integrity mismatch/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
