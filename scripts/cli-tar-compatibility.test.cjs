const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs/promises");
const { createRequire } = require("node:module");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const eas = createRequire(require.resolve("eas-cli/package.json"));
const mobile = createRequire(path.resolve(__dirname, "../artifacts/mobile/package.json"));
const expo = createRequire(mobile.resolve("expo/package.json"));

test("EAS project archives round-trip through both installed Expo CLIs", async t => {
  const { makeProjectTarballAsync, makeProjectMetadataFileAsync } =
    eas("./build/build/utils/repository.js");
  const archive = await makeProjectTarballAsync({
    async makeShallowCopyAsync(dir) {
      await fs.mkdir(path.join(dir, "android"), { recursive: true });
      await fs.mkdir(path.join(dir, "readonly"), { mode: 0o555 });
      await fs.writeFile(path.join(dir, "android", "HelloWorld.txt"), "template");
      await fs.writeFile(path.join(dir, "gitignore"), "node_modules");
      await fs.writeFile(path.join(dir, "excluded.txt"), "omit");
    },
  });
  t.after(() => fs.rm(archive.path, { force: true }));
  const metadata = await makeProjectMetadataFileAsync(archive.path);
  t.after(() => fs.rm(metadata.path, { force: true }));
  const { archiveContent } = JSON.parse(await fs.readFile(metadata.path, "utf8"));
  assert.ok(archiveContent.includes("project/android/HelloWorld.txt"));

  let directoryMode;
  await eas("tar").list({
    file: archive.path,
    onEntry(entry) {
      if (entry.path === "project/readonly/") directoryMode = entry.mode;
    },
  });
  assert.ok(directoryMode & 0o200, "EAS must preserve owner write access to archived directories");

  const checksum = createHash("sha256").update(await fs.readFile(archive.path)).digest("hex");
  for (const resolver of [mobile, expo]) {
    const cli = createRequire(resolver.resolve("@expo/cli/package.json"));
    const { extractLocalNpmTarballAsync } = cli("./build/src/utils/npm.js");
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "flowledger-expo-"));
    t.after(() => fs.rm(cwd, { recursive: true, force: true }));
    const digest = await extractLocalNpmTarballAsync(archive.path, {
      cwd,
      name: "TestApp",
      checksumAlgorithm: "sha256",
      filter: filename => !filename.endsWith("excluded.txt"),
    });
    assert.equal(digest, checksum);
    assert.equal(await fs.readFile(path.join(cwd, ".gitignore"), "utf8"), "node_modules");
    assert.equal(await fs.readFile(path.join(cwd, "android", "testapp.txt"), "utf8"), "template");
    await assert.rejects(fs.access(path.join(cwd, "excluded.txt")), { code: "ENOENT" });
  }
});
