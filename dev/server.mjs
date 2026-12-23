#!/usr/bin/env node
// Zero-dependency dev server for previewing the card without Home Assistant.
// Run from the card repo:  npm run dev   (or: node dev/server.mjs --port 8090)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CARD_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(CARD_ROOT, "..", "..");

function readArg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  const eq = process.argv.find((arg) => arg.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  return fallback;
}

const PORT = Number(readArg("--port", process.env.PORT || 8090));
const HOST = readArg("--host", process.env.HOST || "127.0.0.1");
const MODELS_DIR = path.resolve(
  readArg("--models", process.env.HOME_DT_HA_DIR || path.join(REPO_ROOT, "models", "ha"))
);

const CARD_SOURCE = path.join(CARD_ROOT, "src", "Home-Assistant-3D-Floorplan.js");
const THREE_BUNDLE = path.join(CARD_ROOT, "dist", "three.bundle.min.js");
const DEV_DIR = __dirname;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    ...headers,
  });
  res.end(body);
}

function sendFile(req, res, filePath, extraHeaders = {}) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    send(res, 404, `Not found: ${path.basename(filePath)}`, { "Content-Type": "text/plain; charset=utf-8" });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    ...extraHeaders,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function safeBasename(value) {
  const name = path.basename(String(value || ""));
  return name && name === value ? name : "";
}

const server = http.createServer((req, res) => {
  if (!req.url) return send(res, 400, "Bad request");
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return send(res, 400, "Bad URL");
  }

  // Demo page + harness
  if (pathname === "/" || pathname === "/index.html") {
    return sendFile(req, res, path.join(DEV_DIR, "index.html"));
  }
  if (pathname === "/dev/demo.js") {
    return sendFile(req, res, path.join(DEV_DIR, "demo.js"));
  }

  // Card module is served from src/ so edits show up on browser refresh without a build step.
  if (pathname === "/local/Home-Assistant-3D-Floorplan.js") {
    return sendFile(req, res, CARD_SOURCE);
  }
  if (pathname === "/local/three.bundle.min.js") {
    return sendFile(req, res, THREE_BUNDLE);
  }

  // Model files: /local/floorplans/home.glb and home_full.glb from home-dt/models/ha
  const match = /^\/local\/floorplans\/([^/]+\.(?:glb|gltf))$/i.exec(pathname);
  if (match) {
    const name = safeBasename(match[1]);
    if (!name) return send(res, 400, "Bad model name");
    const modelPath = path.join(MODELS_DIR, name);
    if (!fs.existsSync(modelPath)) {
      return send(
        res,
        404,
        `Model not found: ${modelPath}\nUse --models <dir> or HOME_DT_HA_DIR if your GLBs are elsewhere.`,
        { "Content-Type": "text/plain; charset=utf-8" }
      );
    }
    return sendFile(req, res, modelPath);
  }

  // Optional favicon fallback
  if (pathname === "/favicon.ico") {
    res.writeHead(204);
    res.end();
    return;
  }

  send(res, 404, `Not found: ${pathname}`, { "Content-Type": "text/plain; charset=utf-8" });
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Try: npm run dev -- --port ${PORT + 1}`);
  } else {
    console.error("Dev server error:", error.message || error);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("  Home Assistant 3D Floorplan - dev preview");
  console.log(`  Open:   http://localhost:${PORT}/`);
  console.log(`  Card:   ${CARD_SOURCE}`);
  console.log(`  Models: ${MODELS_DIR}`);
  if (!fs.existsSync(path.join(MODELS_DIR, "home_full.glb"))) {
    console.log("  WARNING: home_full.glb not found in models dir (use --models <dir> or HOME_DT_HA_DIR)");
  }
  if (!fs.existsSync(THREE_BUNDLE)) {
    console.log("  WARNING: dist/three.bundle.min.js missing (run npm run build after npm install)");
  }
  console.log("  Tip: add ?model=home to preview the cutaway home.glb");
  console.log("  Press Ctrl+C to stop.");
  console.log("");
});
