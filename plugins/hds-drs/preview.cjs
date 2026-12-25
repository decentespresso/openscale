const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const types = { '.js':'text/javascript', '.html':'text/html', '.css':'text/css',
  '.woff2':'font/woff2', '.webp':'image/webp', '.svg':'image/svg+xml' };

function preview() {
  const files = new Map([['/', 'external/index.html']]);
  for (const name of fs.readdirSync(path.join(__dirname, 'external'))) {
    if (types[path.extname(name)]) files.set('/' + name, 'external/' + name);
  }
  for (const name of ['recording','history','trace-file','recipes','ghost','drs-targets','flow-practice']) {
    files.set('/assets/' + name + '.js', 'assets/' + name + '.js');
  }
  return http.createServer((request, response) => {
    const file = files.get(request.url.split('?')[0]);
    if (request.method !== 'GET' || !file) return response.writeHead(404).end();
    fs.readFile(path.join(__dirname, file), (error, bytes) => {
      if (error) return response.writeHead(404).end();
      response.writeHead(200, {
        'Content-Type': types[path.extname(file)] + (file.endsWith('.html') ? '; charset=utf-8' : ''),
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'"
      });
      response.end(bytes);
    });
  });
}
module.exports = preview;
if (require.main === module) preview().listen(8306, '127.0.0.1');
