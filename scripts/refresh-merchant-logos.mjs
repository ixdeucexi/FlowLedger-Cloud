// Check the public artwork without looking at any customer records. Pass --write
// to stage updated PNGs for visual review before committing the next release.
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const directory = new URL("../artifacts/mobile/assets/merchants/", import.meta.url);
const sources = JSON.parse(await readFile(new URL("sources.json", directory), "utf8"));
const write = process.argv.includes("--write");
const maxBytes = 96 * 1024;

async function check(id, source) {
  const url = new URL(source);
  if (!/^[a-z0-9]+$/.test(id) || url.protocol !== "https:") throw Error("Invalid catalog entry");
  const file = new URL(id + ".png", directory);
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok || !response.body) throw Error("Source returned HTTP " + response.status);

  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw Error("Icon exceeds the size limit");
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  if (data.equals(await readFile(file))) return;
  const image = sharp(data, { limitInputPixels: 512 * 512 });
  const meta = await image.metadata();
  if (meta.format !== "png" || meta.width !== meta.height || meta.width < 32 || (meta.pages ?? 1) > 1) {
    throw Error("Expected a square, single-frame PNG");
  }
  await image.stats(); // Reject corrupt downloads before replacing the local file.
  if (write) await writeFile(file, data);
  console.log(id, write ? "updated, please review" : "new artwork available");
}

const entries = Object.entries(sources);
for (let index = 0; index < entries.length; index += 5) {
  await Promise.all(entries.slice(index, index + 5).map(async ([id, source]) => {
    try {
      await check(id, source);
    } catch (error) {
      console.error(id, error.message);
      process.exitCode = 1;
    }
  }));
}
console.log("Checked", entries.length, "logo sources");
