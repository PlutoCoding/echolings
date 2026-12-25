// Local preview server: node tools/serve.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const files = { 'index.html': 'text/html', 'style.css': 'text/css', 'core.js': 'text/javascript', 'app.js': 'text/javascript', 'icon.png': 'image/png', 'manifest.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (!Object.hasOwn(files, name)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': files[name] });
  res.end(fs.readFileSync(path.join(root, name)));
}).listen(5760, '127.0.0.1', () => console.log('http://localhost:5760'));
