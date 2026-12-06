// Render each scene in scenes.html to a still, at 1920x1080.
//   node render.mjs            -> submission/images/shot-1.png ... shot-3.png
//
// Same approach that produced the Clearance demo video: the design lives in
// HTML/CSS, this only shows one scene at a time and screenshots it.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";

const br = await puppeteer.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: "new",
  args: ["--allow-file-access-from-files", "--hide-scrollbars", "--force-color-profile=srgb"],
});
const p = await br.newPage();
await p.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 2 });
p.on("pageerror", (e) => console.error("PAGEERR", e.message));

await p.goto("file://" + process.cwd() + "/submission/scenes.html", { waitUntil: "networkidle0" });
// wait for the webfonts, otherwise the first shot renders in a fallback face
await p.evaluate(() => document.fonts.ready);
await new Promise((r) => setTimeout(r, 1200));

mkdirSync("submission/images", { recursive: true });

const scenes = [
  ["s1", "submission/images/shot-1-finding.png"],
  ["s2", "submission/images/shot-2-no-compiler.png"],
  ["s3", "submission/images/shot-3-gate-on-base.png"],
];

for (const [id, out] of scenes) {
  await p.evaluate((id) => {
    document.querySelectorAll(".scene").forEach((s) => {
      s.style.display = s.id === id ? "block" : "none";
    });
  }, id);
  await new Promise((r) => setTimeout(r, 250));

  // A panel that overflows clips its last element, and a clipped element is a lie
  // about what the tool does. Measure it rather than trusting the eye.
  const overflow = await p.evaluate(() => {
    const bad = [];
    document.querySelectorAll(".panel").forEach((el, i) => {
      // hidden scenes report zero rects, so only the visible one is meaningful
      if (el.offsetParent === null) return;
      const over = el.scrollHeight - el.clientHeight;
      if (over > 2) bad.push(`panel${i}: content overflows by ${over}px`);
      const last = el.lastElementChild;
      if (last) {
        const lr = last.getBoundingClientRect(), pr = el.getBoundingClientRect();
        if (lr.bottom > pr.bottom - 4) bad.push(`panel${i}: last child sits past the bottom edge`);
      }
    });
    return bad;
  });
  if (overflow.length) console.error("OVERFLOW", id, overflow.join("; "));
  else console.log("fits", id);

  await p.screenshot({ path: out, type: "png" });
  console.log("wrote", out);
}

await br.close();
