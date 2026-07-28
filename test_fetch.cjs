async function test() {
  try {
    console.log('Testing fetch to WindsurfAPI...');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    const resp = await fetch('http://localhost:3003/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer 5c88cecda5ffbc92644065823d3df4ab' },
      body: JSON.stringify({
        model: 'glm-5.2',
        messages: [{ role: 'user', content: 'Say hello' }],
        max_tokens: 50,
        stream: false,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    console.log('Status:', resp.status);
    const text = await resp.text();
    console.log('Response:', text.slice(0, 500));
  } catch (err) {
    console.error('Error:', err.message);
    console.error('Cause:', err.cause?.message || 'none');
    console.error('Code:', err.cause?.code || 'none');
  }
}
test();
