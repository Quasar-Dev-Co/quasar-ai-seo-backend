async function test() {
  const tests = [
    { name: 'Small prompt, no json format', json: false, prompt: 'Say hello in JSON format' },
    { name: 'Small prompt, with json format', json: true, prompt: 'Say hello' },
    { name: 'Large prompt, no json format', json: false, prompt: 'Write a 2000 word article about AI automation' },
    { name: 'Large prompt, with json format', json: true, prompt: 'Write a 2000 word article about AI automation. Return as JSON with title, metaDescription, slug, headings array, and body HTML.' },
  ];
  
  for (const t of tests) {
    try {
      console.log(`\n--- Test: ${t.name} ---`);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 120000);
      
      const body = {
        model: 'glm-5.2',
        messages: [
          { role: 'system', content: 'You are an expert SEO content writer.' },
          { role: 'user', content: t.prompt },
        ],
        max_tokens: 16000,
        stream: false,
      };
      if (t.json) body.response_format = { type: 'json_object' };
      
      const startTime = Date.now();
      const resp = await fetch('http://localhost:3003/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer 5c88cecda5ffbc92644065823d3df4ab' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`Status: ${resp.status} (took ${elapsed}s)`);
      
      if (!resp.ok) {
        const text = await resp.text();
        console.log('Error response:', text.slice(0, 300));
      } else {
        const data = await resp.json();
        const content = data.choices?.[0]?.message?.content || '';
        console.log('Content length:', content.length);
        console.log('Content preview:', content.slice(0, 200));
      }
    } catch (err) {
      console.error('Error:', err.message);
    }
  }
}
test();
