// Scores key pages against a production build on this machine, using the median of three runs. Fails below 95.
import { spawn } from "node:child_process";
import { launch } from "chrome-launcher";
import lighthouse from "lighthouse";

const port = "3200", base = `http://localhost:${port}`;
const server = spawn(process.execPath, ["scripts/local-dev.mjs", "start"], { env: { ...process.env, PORT: port, SITE_LIVE: "true" }, stdio: "ignore" });
let failed = false;
try {
  for (let i = 0; ; i++) {
    try { await fetch(base); break; } catch { if (i > 60) throw new Error("Server did not start"); await new Promise((r) => setTimeout(r, 500)); }
  }
  const chrome = await launch({ chromePath: process.env.CHROMIUM_PATH, chromeFlags: ["--headless=new", "--no-sandbox"] });
  for (const path of ["/", "/product/medication-management", "/industries/adult-family-homes", "/pricing", "/resources/evacuation-drills-washington", "/start-trial"]) {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push((await lighthouse(base + path, { port: chrome.port, onlyCategories: ["performance", "accessibility", "best-practices", "seo"] })).lhr);
    const lhr = runs.sort((a, b) => a.categories.performance.score - b.categories.performance.score)[1];
    const s = Object.values(lhr.categories).map((c) => Math.round(c.score * 100));
    console.log(path.padEnd(44), "perf/access/practices/seo", s.join(" "));
    if (Math.min(...s) < 95) {
      failed = true;
      for (const c of Object.values(lhr.categories)) for (const r of c.auditRefs) { const a = lhr.audits[r.id]; if (r.weight && a.score !== null && a.score < 0.9) console.log("   ", a.id, a.displayValue ?? "", JSON.stringify(a.details?.items?.[0] ?? "").slice(0, 200)); }
    }
  }
  await chrome.kill();
} finally { server.kill("SIGTERM"); }
process.exit(failed ? 1 : 0);
