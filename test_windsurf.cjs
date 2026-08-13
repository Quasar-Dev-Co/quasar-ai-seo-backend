const http = require('http');

const data = JSON.stringify({
  model: 'glm-5.2',
  messages: [{ role: 'user', content: 'Say hello in one word' }],
  max_tokens: 50,
  stream: false,
});

const options = {
  hostname: '127.0.0.1',
  port: 3003,
  path: '/v1/chat/completions',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer 5c88cecda5ffbc92644065823d3df4ab',
    'Content-Length': Buffer.byteLength(data),
  },
  timeout: 120000,
};

console.log('Sending test request to WindsurfAPI...');
const startTime = Date.now();

const req = http.request(options, (res) => {
  let body = '';
  res.on('data', (chunk) => body += chunk);
  res.on('end', () => {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`Status: ${res.statusCode} (${elapsed}s)`);
    console.log('Response:', body.slice(0, 2000));
  });
});

req.on('error', (e) => {
  console.error('Request error:', e.message);
});

req.on('timeout', () => {
  console.error('Request timed out after 120s');
  req.destroy();
});

req.write(data);
req.end();
