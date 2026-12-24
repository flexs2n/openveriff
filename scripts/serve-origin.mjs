import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".v": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const EXACT_CORS_PATHS = new Set([
  "/agent-manifest.json",
  "/links.json",
  "/agent-mcp.json",
  "/contracts.json",
  "/rogue-contract.json",
]);

function isCorsPublicPath(pathname) {
  return EXACT_CORS_PATHS.has(pathname)
    || pathname.endsWith(".network.json")
    || pathname.startsWith("/.well-known/")
    || pathname.startsWith("/bridge/");
}

function parseArgs(argv) {
  const opts = { dir: ".", host: "127.0.0.1", port: 8080 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--host" && argv[i + 1]) opts.host = argv[++i];
    else if (a === "--port" && argv[i + 1]) opts.port = Number.parseInt(argv[++i], 10);
    else if (a === "--open-as" && argv[i + 1]) i += 1;
    else if (!a.startsWith("-")) opts.dir = a;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const rootDir = path.resolve(opts.dir);

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = decodeURIComponent(reqUrl.pathname);
    let target = path.resolve(rootDir, `.${pathname}`);
    if (!target.startsWith(rootDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    let info;
    try {
      info = await stat(target);
      if (info.isDirectory()) {
        target = path.join(target, "index.html");
        info = await stat(target);
      }
    } catch {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    const ext = path.extname(target).toLowerCase();
    const headers = {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache",
    };

    if (isCorsPublicPath(pathname)) {
      headers["Access-Control-Allow-Origin"] = "*";
      headers["Access-Control-Allow-Methods"] = "GET, HEAD, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Content-Type";
    }

    if (pathname === "/runtime/sandbox-worker.js") {
      headers["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
    }

    if (req.method === "OPTIONS") {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    const body = await readFile(target);
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(500);
    res.end("Internal Server Error");
  }
});

server.listen(opts.port, opts.host, () => {
  console.log(`Serving ${rootDir} on http://${opts.host.includes(":") ? `[${opts.host}]` : opts.host}:${opts.port}/`);
});
