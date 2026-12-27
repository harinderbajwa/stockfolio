// Makes the pictures of the home page film from film.html and puts everything together. make.sh runs all of it.
//
//   node scripts/home-film/render.mjs stills /tmp/film plan         (a few moments of one scene, to look at; or seconds: 3 12 40)
//   node scripts/home-film/render.mjs film /tmp/film                (the whole film, without sound: film.mp4)
//   node scripts/home-film/render.mjs mix /tmp/film                 (pictures, voice, music and captions: public/film)
//
// Needs playwright, ffmpeg and a build of the site (it borrows the two fonts from .next).
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(join(process.env.NODE_PATH ?? process.cwd(), "x.js"))("playwright");
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, "../.."), FPS = 30, PARTS = 3;
const [mode, dir, ...at] = process.argv.slice(2);
const { scenes: SCENES } = JSON.parse(readFileSync(join(HERE, "scenes.json"), "utf8"));
/** When each scene starts, in seconds. */
const START = SCENES.map((_, i) => SCENES.slice(0, i).reduce((t, s) => t + s.seconds, 0)), total = START.at(-1) + SCENES.at(-1).seconds;
mkdirSync(dir, { recursive: true });
mkdirSync(join(ROOT, "public/film"), { recursive: true });

const data = (p, type) => `data:${type};base64,${readFileSync(p).toString("base64")}`;
/** The Latin part of one of the site's fonts, as next/font put it in the build. */
function font(name) {
  const css = join(ROOT, ".next/static/chunks"), all = readdirSync(css).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(css, f), "utf8")).join("");
  const face = all.match(/@font-face\s*{[^}]*}/g).find((f) => f.includes(name) && /U\+0?0?00-00FF|U\+\?\?|U\+0-FF/i.test(f));
  return data(join(ROOT, ".next/static/media", face.match(/media\/([^)"']+)/)[1]), "font/woff2");
}
const html = readFileSync(join(HERE, "film.html"), "utf8").replace("SCENE_LIST", JSON.stringify(SCENES.map(({ name, seconds }) => ({ name, seconds })))).replace("LANDSCAPE", data(join(ROOT, "src/app/home/landscape.webp"), "image/webp"))
  .replace("<style>", `<style>@font-face { font-family: Wide; font-weight: 200 900; src: url(${font("Unbounded")}); } @font-face { font-family: Text; font-weight: 100 900; src: url(${font("Hanken Grotesk")}); }`);

async function open() {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => { throw e; });
  await page.setContent(html);
  await page.evaluate(() => Promise.all([document.fonts.load("300 40px Wide"), document.fonts.load("400 40px Wide"), document.fonts.load("400 30px Text"), document.fonts.load("600 30px Text"), document.querySelector("img").decode()]));
  return { browser, page };
}
const shot = async (page, t) => { await page.evaluate((s) => window.seek(s), t); return page.screenshot({ type: "jpeg", quality: 92 }); };
const run = async (args, feed) => { const f = spawn("ffmpeg", ["-y", "-loglevel", "error", ...args], { stdio: ["pipe", "inherit", "inherit"] }), end = once(f, "close"); await feed?.(f.stdin); f.stdin.end(); if ((await end)[0]) throw new Error("ffmpeg failed"); };

if (mode === "mix") {
  const starts = SCENES.map((s, i) => Math.round(1000 * (START[i] + s.speakAt)));
  const voices = starts.map((ms, i) => `[${i + 2}:a]aresample=48000,aformat=channel_layouts=stereo,adelay=${ms}:all=1[v${i}]`).join(";");
  const clock = (s) => new Date(s * 1000).toISOString().slice(14, 23);
  const cues = JSON.parse(readFileSync(join(dir, "voice.json"), "utf8")).flatMap((lines, i) => lines.map(([text, a, b]) => `${clock(starts[i] / 1000 + a)} --> ${clock(starts[i] / 1000 + b + .3)} line:84%\n${text}\n`));
  writeFileSync(join(ROOT, "public/film/home.vtt"), `WEBVTT\n\n${cues.join("\n")}`);
  await run(["-i", join(dir, "film.mp4"), "-i", join(dir, "music.wav"), ...starts.flatMap((_, i) => ["-i", join(dir, `voice-${i + 1}.wav`)]), "-filter_complex",
    `${voices};${starts.map((_, i) => `[v${i}]`).join("")}amix=inputs=${starts.length}:normalize=0,apad=whole_dur=${total},highpass=f=70,loudnorm=I=-17:TP=-2:LRA=9,aresample=48000,asplit[say][key];`
    + `[1:a]aresample=48000,volume=-9dB[low];[low][key]sidechaincompress=threshold=0.02:ratio=5:attack=60:release=700[soft];[say][soft]amix=inputs=2:normalize=0,alimiter=limit=0.75:level=false,afade=t=out:st=${total - 1.6}:d=1.6[a]`,
    "-map", "0:v", "-map", "[a]", "-t", String(total), "-vf", "scale=1920:-2:in_color_matrix=bt601:out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-movflags", "+faststart", join(ROOT, "public/film/home.mp4")]);
} else if (mode === "stills") {
  const { browser, page } = await open();
  const some = at.flatMap((x) => { const i = SCENES.findIndex((s) => s.name === x); return i < 0 ? [Number(x)] : [.1, .3, .5, .7, .95].map((v) => START[i] + v * SCENES[i].seconds); });
  for (const t of some.map((x) => x.toFixed(1))) writeFileSync(join(dir, `still-${String(t).padStart(5, "0")}.jpg`), await shot(page, Number(t)));
  await browser.close();
} else {
  await Promise.all(Array.from({ length: PARTS }, async (_, k) => {
    const { browser, page } = await open(), frames = Math.round(total * FPS), from = Math.floor((frames * k) / PARTS), to = Math.floor((frames * (k + 1)) / PARTS);
    await run(["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", join(dir, `part-${k}.mp4`)], async (to_) => {
      for (let i = from; i < to; i++) if (!to_.write(await shot(page, i / FPS))) await once(to_, "drain");
    });
    await browser.close();
  }));
  writeFileSync(join(dir, "parts.txt"), Array.from({ length: PARTS }, (_, k) => `file 'part-${k}.mp4'`).join("\n"));
  await run(["-f", "concat", "-safe", "0", "-i", join(dir, "parts.txt"), "-c", "copy", join(dir, "film.mp4")]);
}
