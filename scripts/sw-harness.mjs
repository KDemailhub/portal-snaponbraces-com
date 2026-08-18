#!/usr/bin/env node
/**
 * Service-worker verification harness.
 *
 * WHY THIS EXISTS
 * The app's worker refuses to register in dev and inside the Lovable preview
 * iframe (src/lib/pwa.ts), so offline behaviour used to be verifiable only by
 * hand on a published host with a real phone. This harness serves the
 * PRODUCTION build from the same Cloudflare worker runtime the deploy uses, on
 * plain http://localhost in a top-level page — the one local context where the
 * service worker is allowed to register.
 *
 * It also fronts that server with a TOGGLEABLE PROXY, because Chromium's
 * offline emulation does NOT apply to requests made from inside a service
 * worker: emulated offline lets a NetworkOnly route keep succeeding, which
 * would prove nothing. Flipping the proxy is a real connection failure for the
 * page and the worker alike.
 *
 *   node scripts/sw-harness.mjs                 # build if needed + serve :8788
 *   node scripts/sw-harness.mjs --rebuild
 *   node scripts/sw-harness.mjs --port 9000
 *
 *   curl -X POST 'http://127.0.0.1:8788/__harness/net?state=off'    # cut the wire
 *   curl -X POST 'http://127.0.0.1:8788/__harness/net?state=hang'   # hang requests
 *   curl -X POST 'http://127.0.0.1:8788/__harness/net?state=on'    # restore
 *
 * Still device-only (not simulable here): iOS cache eviction, the 7-day unused
 * -site clearance, real cellular latency, and an airplane-mode cold start from
 * the home-screen icon.
 */
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";

const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1]) || 8788;
const upstreamPort = port + 1;
const rebuild = args.includes("--rebuild");
const WORKER_CONFIG = path.resolve("dist/server/wrangler.json");

function run(cmd, cmdArgs) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))));
    child.on("error", reject);
  });
}

if (rebuild || !existsSync(WORKER_CONFIG)) {
  console.log("[sw-harness] building production bundle…");
  await run("bun", ["run", "build"]);
}
if (!existsSync(WORKER_CONFIG)) {
  console.error(`[sw-harness] missing ${WORKER_CONFIG} — the build emitted no worker.`);
  process.exit(1);
}

const worker = spawn(
  "bunx",
  ["wrangler", "dev", "--config", WORKER_CONFIG, "--port", String(upstreamPort), "--ip", "127.0.0.1", "--local"],
  { stdio: ["ignore", "inherit", "inherit"] },
);
process.on("exit", () => worker.kill("SIGKILL"));
process.on("SIGINT", () => { worker.kill("SIGKILL"); process.exit(0); });

async function waitForUpstream() {
  for (let i = 0; i < 90; i += 1) {
    try {
      await fetch(`http://127.0.0.1:${upstreamPort}/`, { method: "HEAD" });
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return false;
}

let networkUp = true;

const proxy = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);

  if (url.pathname === "/__harness/net") {
    const state = url.searchParams.get("state");
    if (state === "off") networkUp = false;
    if (state === "on") networkUp = true;
    if (state === "hang") networkUp = "hang"; // accept the socket, answer never
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ network: networkUp === "hang" ? "hang" : networkUp ? "up" : "down" }));
    return;
  }

  if (networkUp === "hang") {
    // Signal present, nothing moving — the operatory case the hard timeout exists for.
    return; // no response, socket held open
  }

  if (!networkUp) {
    // Hard socket destroy — indistinguishable from a dead network for both the
    // page and the service worker.
    req.socket.destroy();
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    const upstream = await fetch(`http://127.0.0.1:${upstreamPort}${req.url}`, {
      method: req.method,
      headers: { ...req.headers, host: `127.0.0.1:${upstreamPort}` },
      body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
      redirect: "manual",
    });
    const headers = Object.fromEntries(upstream.headers.entries());
    delete headers["content-encoding"];
    delete headers["content-length"];
    res.writeHead(upstream.status, headers);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    res.writeHead(502, { "content-type": "text/plain" });
    res.end(`harness upstream error: ${error.message}`);
  }
});

if (!(await waitForUpstream())) {
  console.error("[sw-harness] worker runtime never came up.");
  process.exit(1);
}

proxy.listen(port, "127.0.0.1", () => {
  console.log(`[sw-harness] production build on http://127.0.0.1:${port} (worker runtime on ${upstreamPort})`);
  console.log(`[sw-harness] cut the wire:  curl -X POST 'http://127.0.0.1:${port}/__harness/net?state=off'`);
});
