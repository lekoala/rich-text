import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT || 4174);
const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
]);
const IMPORT_MAP = `<script type="importmap">${JSON.stringify({
  imports: {
    "squire-rte": "/node_modules/squire-rte/dist/squire.mjs",
    dompurify: "/node_modules/dompurify/dist/purify.es.mjs",
    "@lekoala/floating": "/node_modules/@lekoala/floating/src/floating.js",
  },
})}</script>`;

const uploads = new Map();

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function parseMultipartFile(body, contentType) {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary) return null;
  const marker = `--${boundary}`;
  const latin = body.toString("latin1");
  const start = latin.indexOf(marker);
  if (start < 0) return null;
  const headerEnd = latin.indexOf("\r\n\r\n", start);
  if (headerEnd < 0) return null;
  const headers = Buffer.from(latin.slice(start, headerEnd), "latin1").toString("utf8");
  const filename = /filename="([^"]*)"/i.exec(headers)?.[1];
  const type = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim() || "application/octet-stream";
  const contentStart = headerEnd + 4;
  const contentEnd = latin.indexOf(`\r\n${marker}`, contentStart);
  if (!filename || contentEnd < 0) return null;
  return {
    filename: path.basename(filename.replaceAll("\\", "/")),
    type,
    data: Buffer.from(latin.slice(contentStart, contentEnd), "latin1"),
  };
}

createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  // Redirect rather than serve in place, so the demo's relative imports resolve from /demo/.
  if (url.pathname === "/" || url.pathname === "/demo" || url.pathname === "/demo/") {
    return response.writeHead(302, { Location: "/demo/index.html" }).end();
  }
  if (url.pathname === "/demo-upload" && request.method === "POST") {
    let body;
    try {
      body = await readBody(request);
    } catch {
      // The client aborted the upload, so there is no response to send.
      return;
    }
    const file = parseMultipartFile(body, request.headers["content-type"] ?? "");
    if (!file)
      return response
        .writeHead(400, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: "Missing upload" }));
    const delay = Math.min(Number(url.searchParams.get("delay") || 0), 1000);
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const id = randomUUID();
    uploads.set(id, file);
    return response.writeHead(201, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        url: `/demo-upload/${id}/${encodeURIComponent(file.filename)}`,
        filename: file.filename,
        size: file.data.length,
      }),
    );
  }
  const uploadMatch = /^\/demo-upload\/([0-9a-f-]{36})\//.exec(url.pathname);
  if (uploadMatch && request.method === "GET") {
    const file = uploads.get(uploadMatch[1]);
    if (!file) return response.writeHead(404).end("Not found");
    return response
      .writeHead(200, { "Content-Type": file.type, "Content-Length": file.data.length })
      .end(file.data);
  }

  const pathname = url.pathname;
  const file = path.resolve(root, `.${pathname}`);
  if (!file.startsWith(root + path.sep)) return response.writeHead(403).end("Forbidden");

  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error("Not a file");
    response.writeHead(200, { "Content-Type": types.get(path.extname(file)) || "application/octet-stream" });
    if (path.extname(file) === ".html") {
      const html = await readFile(file, "utf8");
      response.end(html.replace(/<head>/i, `<head>${IMPORT_MAP}`));
    } else {
      createReadStream(file).pipe(response);
    }
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Test server on http://127.0.0.1:${port}`);
});
