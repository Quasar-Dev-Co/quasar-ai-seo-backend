const body = {
  model: 'claude-sonnet-4-6',
  messages: [{ role: 'user', content: 'Say hello in one word' }],
  max_tokens: 100,
  stream: false
};

fetch('http://localhost:3003/v1/chat/completions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer 5c88cecda5ffbc92644065823d3df4ab'
  },
  body: JSON.stringify(body)
}).then(r => {
  console.log('Status:', r.status);
  return r.text();
}).then(t => {
  console.log('Response:', t.slice(0, 500));
  process.exit(0);
}).catch(e => {
  console.log('FETCH FAIL:', e.message, e.cause);
  process.exit(1);
});
