/**
 * SkyView UAS – Local Web Server
 * --------------------------------
 * Serves the static website and accepts intake form submissions.
 * Submissions are saved as JSON files in ./submissions/
 *
 * Requirements: Node.js 18+  (no external dependencies)
 *
 * Usage:
 *   node server.js
 *   node server.js --port 8080
 */

const http = require('http');
const fs   = require('fs');
const path = require('path');

// ── Configuration ──────────────────────────────────────────
const PORT         = process.argv.includes('--port')
  ? parseInt(process.argv[process.argv.indexOf('--port') + 1], 10)
  : 3000;
const PUBLIC_DIR   = path.join(__dirname, 'public');
const SUBMIT_DIR   = path.join(__dirname, 'submissions');

// Ensure submissions directory exists
if (!fs.existsSync(SUBMIT_DIR)) fs.mkdirSync(SUBMIT_DIR, { recursive: true });

// ── MIME types ─────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css',
  '.js':   'text/javascript',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.woff2':'font/woff2',
  '.woff': 'font/woff',
};

// ── Helper: serve a static file ────────────────────────────
function serveFile(res, filePath) {
  const ext      = path.extname(filePath).toLowerCase();
  const mimeType = MIME[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mimeType });
    res.end(data);
  });
}

// ── Helper: read JSON body ──────────────────────────────────
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 1_000_000) reject(new Error('Payload too large'));
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

// ── Request handler ────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const method = req.method.toUpperCase();
  const url    = req.url.split('?')[0]; // strip query string

  // ── POST /submit – intake form submission
  if (method === 'POST' && url === '/submit') {
    try {
      const payload = await readBody(req);

      // Basic sanitisation: ensure it's a plain object
      if (typeof payload !== 'object' || Array.isArray(payload)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid payload' }));
        return;
      }

      // Build a safe filename from timestamp + client name
      const ts     = new Date().toISOString().replace(/[:.]/g, '-');
      const client = (payload.clientName || 'unknown').replace(/[^a-z0-9_-]/gi, '_').slice(0, 40);
      const fname  = `${ts}_${client}.json`;
      const fpath  = path.join(SUBMIT_DIR, fname);

      fs.writeFile(fpath, JSON.stringify(payload, null, 2), err => {
        if (err) {
          console.error('[submit] Write error:', err.message);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Could not save submission' }));
          return;
        }
        console.log(`[submit] Saved → ${fname}`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, file: fname }));
      });
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ── GET static files ──────────────────────────────────────
  if (method === 'GET') {
    // Map "/" to "/index.html"
    let filePath = url === '/' ? '/index.html' : url;

    // Security: block path traversal
    const resolved = path.resolve(PUBLIC_DIR, '.' + filePath);
    if (!resolved.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('403 Forbidden');
      return;
    }

    // If the resolved path is a directory, serve index.html from it
    if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
      serveFile(res, path.join(resolved, 'index.html'));
      return;
    }

    serveFile(res, resolved);
    return;
  }

  // ── Anything else ─────────────────────────────────────────
  res.writeHead(405, { 'Content-Type': 'text/plain' });
  res.end('405 Method Not Allowed');
});

server.listen(PORT, () => {
  console.log('─────────────────────────────────────────');
  console.log('  SkyView UAS – Server running');
  console.log(`  Local:  http://localhost:${PORT}`);
  console.log(`  Network: http://<your-ip>:${PORT}`);
  console.log('  Submissions saved to: ./submissions/');
  console.log('  Press Ctrl+C to stop.');
  console.log('─────────────────────────────────────────');
});
