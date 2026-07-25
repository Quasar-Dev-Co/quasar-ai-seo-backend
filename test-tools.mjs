const body = {
  model: 'claude-sonnet-4-6',
  messages: [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'What is 2+2? Use the calculator tool.' }
  ],
  max_tokens: 1000,
  stream: false,
  tools: [{
    type: 'function',
    function: {
      name: 'calculator',
      description: 'Calculate a math expression',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Math expression' }
        },
        required: ['expression']
      }
    }
  }]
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
  console.log('Response:', t.slice(0, 800));
  process.exit(0);
}).catch(e => {
  console.log('FETCH FAIL:', e.message, e.cause);
  process.exit(1);
});
