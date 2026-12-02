import { readdir, stat } from "node:fs/promises";
import { watch } from "node:fs";
import path from "node:path";
import { marked } from "marked";

// Usage: bun run server.ts [dir] [port]
// Example: bun run server.ts ../fazle-rabbi-dev 3000

const rootDir = path.resolve(process.argv[2] ?? ".");
const port = Number(process.argv[3] ?? 5078);

marked.setOptions({ breaks: true, gfm: true });

// Track live-reload clients: filePath being viewed -> Set<WebSocket>
const clients = new Set<any>();

// Relative dir path for building links, or "" at root.
function relDirOrEmpty(fsPath: string): string {
  const rel = path.relative(rootDir, fsPath);
  return rel ? "/" + rel.replaceAll("\\", "/") : "";
}

function isPathSafe(requestPath: string): string | null {
  const decoded = decodeURIComponent(requestPath.split("?")[0]);
  const joined = path.normalize(path.join(rootDir, decoded));
  if (!joined.startsWith(rootDir)) return null;
  return joined;
}

function liveReloadScript(wsPath: string): string {
  return `<script>
    const ws = new WebSocket("ws://" + location.host + "${wsPath}");
    ws.onmessage = (e) => { if (e.data === "reload") location.reload(); };
    ws.onclose = () => setTimeout(() => location.reload(), 1000);
  </script>`;
}

const css = `
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; max-width: 860px; margin: 0 auto; padding: 2rem 1.5rem 4rem; line-height: 1.6; color: #1f2328; background: #fff; }
  pre { background: #f6f8fa; padding: 16px; overflow: auto; border-radius: 6px; }
  code { background: #f6f8fa; padding: 0.2em 0.4em; border-radius: 6px; font-size: 90%; } pre code { background: none; padding: 0; font-size: 100%; }
  blockquote { border-left: 4px solid #d0d7de; margin: 0; padding: 0 1em; color: #656d76; }
  table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #d0d7de; padding: 6px 13px; } tr:nth-child(2n) { background: #f6f8fa; }
  img { max-width: 100%; } a { color: #0969da; }
  .file-list { list-style: none; padding: 0; } .file-list li { padding: 8px 12px; border-bottom: 1px solid #eee; } .md-badge { background: #0969da; color: #fff; font-size: 11px; padding: 2px 6px; border-radius: 4px; margin-left: 8px; }
  nav.top { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; font-size: 14px; color: #656d76; }
  nav.top .live { color: #10b981; font-weight: 700; }
  @media (prefers-color-scheme: dark) { nav.top .live { color: #34d399; } }
  @media (prefers-color-scheme: dark) { body { background: #0d1117; color: #e6edf3; } pre, code { background: #161b22; } blockquote { border-color: #30363d; color: #8b949e; } th, td { border-color: #30363d; } tr:nth-child(2n) { background: #161b22; } a { color: #58a6ff; } .file-list li { border-color: #21262d; } }
`;

function renderMarkdownPage(
  title: string,
  md: string,
  relPath: string,
  sidebar = ""
): string {
  const html = marked.parse(md) as string;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${title}</title><style>${css}</style></head>
<body><nav class="top"><span><a href="/">⌂ index</a> / ${relPath}</span><span class="live">● live</span></nav>
<aside>${sidebar}</aside>
<article>${html}</article>${liveReloadScript("/__reload")}</body></html>`;
}

function renderDirPage(relDir: string, entries: { name: string; isDir: boolean; isMd: boolean }[]): string {
  const rows = entries
    .map((e) => {
      const href = path.posix.join("/" + relDir.replaceAll("\\", "/"), e.name).replaceAll("//", "/") + (e.isDir ? "/" : "");
      const icon = e.isDir ? "📁" : e.isMd ? "📝" : "📄";
      const badge = e.isMd ? `<span class="md-badge">md</span>` : "";
      return `<li>${icon} <a href="${href}">${e.name}</a>${badge}</li>`;
    })
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Index of /${relDir}</title><style>${css}</style></head>
<body><h1>Index of /${relDir}</h1>
<p>Serving <code>${rootDir}</code> — click a <code>.md</code> file for live preview.</p>
<ul class="file-list">${rows || "<li><i>empty</i></li>"}</ul>
${liveReloadScript("/__reload")}</body></html>`;
}

let server;
try {
  server = Bun.serve({
    port,
    websocket: {
      message() {},
      open(ws) {
        clients.add(ws);
      },
      close(ws) {
        clients.delete(ws);
      },
    },
    async fetch(req, srv) {
    const url = new URL(req.url);

    if (url.pathname === "/__reload") {
      if (srv.upgrade(req)) return undefined;
      return new Response("websocket only", { status: 400 });
    }

    const fsPath = isPathSafe(url.pathname);
    if (!fsPath) return new Response("Forbidden", { status: 403 });

    // Normalize double slashes (and any repeated separators) so paths like
    // "dir//file.md" work instead of 404-ing.
    const normalized = fsPath.replace(/\\\\+/g, "\\").replace(/\/\/+/g, "/");
    if (normalized !== fsPath) {
      const rel = path.relative(rootDir, normalized);
      return Response.redirect(url.origin + "/" + rel.replaceAll("\\", "/"), 301);
    }

    try {
      const st = await stat(normalized);

      if (st.isDirectory()) {
        // Prefer README.md / index.md like GitHub
        for (const candidate of ["README.md", "readme.md", "index.md"]) {
          const idx = path.join(normalized, candidate);
          try {
            const f = Bun.file(idx);
            if (await f.exists()) {
              const md = await f.text();
              const rel = path.relative(rootDir, idx) || candidate;
              // List sibling .md files so the reader can open other pages.
              const names = await readdir(normalized);
              const mdFiles = names
                .filter((n) => n.toLowerCase().endsWith(".md"))
                .filter((n) => n.toLowerCase() !== candidate.toLowerCase())
                .sort();
              const links = mdFiles
                .map(
                  (n) =>
                    `<li><a href="${path.posix.join("/", relDirOrEmpty(normalized), n)}">${n}</a></li>`
                )
                .join("");
              const sidebar = links
                ? `<details><summary>Other pages</summary><ul class="file-list">${links}</ul></details>`
                : "";
              return new Response(renderMarkdownPage(candidate, md, rel, sidebar), {
                headers: { "Content-Type": "text/html; charset=utf-8" },
              });
            }
          } catch {}
        }
        // Otherwise directory listing
        const names = await readdir(normalized);
        const entries = await Promise.all(
          names.map(async (name) => {
            try {
              const s = await stat(path.join(normalized, name));
              return { name, isDir: s.isDirectory(), isMd: name.toLowerCase().endsWith(".md") };
            } catch {
              return { name, isDir: false, isMd: false };
            }
          })
        );
        entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
        const relDir = path.relative(rootDir, normalized);
        return new Response(renderDirPage(relDir, entries), {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }

      // File: render markdown, else serve statically
      if (normalized.toLowerCase().endsWith(".md") || normalized.toLowerCase().endsWith(".markdown")) {
        const md = await Bun.file(normalized).text();
        const rel = path.relative(rootDir, normalized);
        return new Response(renderMarkdownPage(path.basename(normalized), md, rel), {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      }

      return new Response(Bun.file(normalized));
    } catch {
      return new Response("Not found", { status: 404 });
    }
  },
});
} catch (err: any) {
  if (err.code === "EADDRINUSE") {
    console.error(`\n❌ Port ${port} is already in use.`);
    console.error(`   Another process is running on http://localhost:${port}.`);
    console.error(`   Either stop it or pick a different port:`);
    console.error(`     mdlive <dir> <port>`);
    console.error(`   Example: mdlive . 5079\n`);
  } else {
    console.error(`\n❌ Failed to start server: ${err.message}\n`);
  }
  process.exit(1);
}

// Live reload: watch root recursively, broadcast on change.
try {
  const watcher = watch(rootDir, { recursive: true }, (_event, filename) => {
    if (filename && !filename.toString().endsWith(".md")) {
      // Still reload for css/images linked from markdown
    }
    for (const ws of clients) {
      try {
        ws.send("reload");
      } catch {}
    }
  });
  watcher.on("error", () => {});
} catch {
  console.warn("File watching not supported for this dir, reload on save may not work.");
}

if (server) {
  console.log(`\n📝 Markdown live-server running`);
  console.log(`   Root: ${rootDir}`);
  console.log(`   URL:  http://localhost:${server.port}\n`);
}
