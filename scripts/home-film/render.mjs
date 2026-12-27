// Makes the pictures of the home page film from film.html. Not part of the site: run it by hand after a change.
//
//   npm run build                                          (it borrows the site's two fonts from .next)
//   node scripts/home-film/render.mjs stills /tmp/film 3 12 40      (some seconds, to look at)
//   node scripts/home-film/render.mjs film /tmp/film                (the whole film, without sound: film.mp4)
//   python3 …/voice.py and …/music.py                               (see there)
//   node scripts/home-film/render.mjs mix /tmp/film                 (pictures, voice, music and captions: public/film)
//
// Needs playwright and ffmpeg. LENGTHS="7,5.5,…" sets the seconds of the ten scenes.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(join(process.env.NODE_PATH ?? process.cwd(), "x.js"))("playwright");
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "../.."), FPS = 30, PARTS = 3;
const [mode, dir, ...at] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
mkdirSync(join(ROOT, "public/film"), { recursive: true });

const data = (p, type) => `data:${type};base64,${readFileSync(p).toString("base64")}`;
/** The Latin part of one of the site's fonts, as next/font put it in the build. */
function font(name) {
  const css = join(ROOT, ".next/static/chunks"), all = readdirSync(css).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(css, f), "utf8")).join("");
  const face = all.match(/@font-face\s*{[^}]*}/g).find((f) => f.includes(name) && /U\+0?0?00-00FF|U\+\?\?|U\+0-FF/i.test(f));
  return data(join(ROOT, ".next/static/media", face.match(/media\/([^)"']+)/)[1]), "font/woff2");
}
const html = readFileSync(join(HERE, "film.html"), "utf8").replace("LANDSCAPE", data(join(ROOT, "src/app/home/landscape.webp"), "image/webp"))
  .replace("<style>", `<style>@font-face { font-family: Wide; font-weight: 200 900; src: url(${font("Unbounded")}); } @font-face { font-family: Text; font-weight: 100 900; src: url(${font("Hanken Grotesk")}); }`);

async function open() {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => { throw e; });
  if (process.env.LENGTHS) await page.addInitScript(`window.LENGTHS = [${process.env.LENGTHS}]`);
  await page.setContent(html);
  await page.evaluate(() => Promise.all([document.fonts.load("300 40px Wide"), document.fonts.load("400 40px Wide"), document.fonts.load("400 30px Text"), document.fonts.load("600 30px Text"), document.querySelector("img").decode()]));
  return { browser, page };
}
const shot = async (page, t) => { await page.evaluate((s) => window.seek(s), t); return page.screenshot({ type: "jpeg", quality: 92 }); };
const run = async (args, feed) => { const f = spawn("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: ["pipe", "inherit", "inherit"] }), end = once(f, "close"); await feed?.(f.stdin); f.stdin.end(); if ((await end)[0]) throw new Error("ffmpeg failed"); };

if (mode === "mix") {
  // When the voice starts in each scene, in seconds, so that it meets the pictures.
  const LENGTHS = (process.env.LENGTHS ?? "7.6,5.6,7.6,6,9,8,12.2,8.3,13.6,6.8").split(",").map(Number), FROM = [2.9, 1.1, .8, .8, .9, .6, .7, .7, .8, 1];
  const starts = FROM.map((s, i) => Math.round(1000 * (s + LENGTHS.slice(0, i).reduce((a, b) => a + b, 0)))), total = LENGTHS.reduce((a, b) => a + b, 0);
  const voices = starts.map((ms, i) => `[${i + 2}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}:all=1[v${i}]`).join(";");
  const clock = (s) => new Date(s * 1000).toISOString().slice(14, 23);
  const cues = JSON.parse(readFileSync(join(dir, "voice.json"), "utf8")).flatMap((lines, i) => lines.map(([text, a, b]) => `${clock(starts[i] / 1000 + a)} --> ${clock(starts[i] / 1000 + b + .3)}\n${text}\n`));
  writeFileSync(join(ROOT, "public/film/home.vtt"), `WEBVTT\n\n${cues.join("\n")}`);
  await run(["-i", join(dir, "film.mp4"), "-i", join(dir, "music.wav"), ...starts.flatMap((_, i) => ["-i", join(dir, `voice-${i + 1}.wav`)]), "-filter_complex",
    `${voices};${starts.map((_, i) => `[v${i}]`).join("")}amix=inputs=${starts.length}:normalize=0,apad=whole_dur=${total},highpass=f=70,loudnorm=I=-17:TP=-2:LRA=9,aresample=48000,asplit[say][key];`
    + `[1:a]aresample=48000,volume=-9dB[low];[low][key]sidechaincompress=threshold=0.02:ratio=5:attack=60:release=700[soft];[say][soft]amix=inputs=2:normalize=0,alimiter=limit=0.75:level=false,afade=t=out:st=${total - 1.6}:d=1.6[a]`,
    "-map", "0:v", "-map", "[a]", "-t", String(total), "-vf", "scale=1600:-2", "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", join(ROOT, "public/film/home.mp4")]);
} else if (mode === "stills") {
  const { browser, page } = await open();
  for (const t of at) writeFileSync(join(dir, `still-${String(t).padStart(5, "0")}.jpg`), await shot(page, Number(t)));
  await browser.close();
} else {
  await Promise.all(Array.from({ length: PARTS }, async (_, k) => {
    const { browser, page } = await open(), frames = Math.round((await page.evaluate(() => window.total())) * FPS), from = Math.floor((frames * k) / PARTS), to = Math.floor((frames * (k + 1)) / PARTS);
    await run(["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", join(dir, `part-${k}.mp4`)], async (to_) => {
      for (let i = from; i < to; i++) if (!to_.write(await shot(page, i / FPS))) await once(to_, "drain");
    });
    await browser.close();
  }));
  writeFileSync(join(dir, "parts.txt"), Array.from({ length: PARTS }, (_, k) => `file 'part-${k}.mp4'`).join("\n"));
  await run(["-f", "concat", "-safe", "0", "-i", join(dir, "parts.txt"), "-c", "copy", join(dir, "film.mp4")]);
}
