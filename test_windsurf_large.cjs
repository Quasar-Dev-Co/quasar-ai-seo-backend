const http = require('http');

const systemPrompt = `You are an expert SEO content writer generating ready-to-publish WordPress content. Generate high-quality, SEO-optimized content based on the user's prompt.

## Output Format:
Return ONLY valid JSON with this exact structure (no markdown fences, no extra text):
{
  "title": "SEO-optimized catchy title (max 60 chars)",
  "metaDescription": "Meta description (max 160 chars)",
  "slug": "url-slug-with-dashes",
  "headings": ["H2 heading 1", "H2 heading 2"],
  "body": "Full HTML content ready for WordPress publishing. Use <h2>, <h3>, <p>, <ul>, <ol>, <li>, <table>, <thead>, <tbody>, <tr>, <th>, <td>, <blockquote>, <strong>, <em>, <a href=...> tags. Do NOT include <h1>. Do NOT include image prompts or <!-- IMAGE: ... --> comments in the body. The body must be clean, publish-ready HTML.",
  "imagePrompts": [
    { "placement": "featured", "prompt": "Detailed image generation prompt for the featured/hero image" },
    { "placement": "after-section-1", "prompt": "Detailed image generation prompt" }
  ]
}

## Critical Rules:
1. Write directly in the language specified by the skill or prompt
2. Follow the skill's structure, writing rules, and banned patterns checklist
3. Include all required sections from the skill (tables, FAQ, CTA, schema, etc.)
4. Use proper HTML tags in the body — this is going directly into WordPress
5. The body must be CLEAN publish-ready HTML: no markdown, no code fences, no image prompt comments, no placeholder text
6. Put ALL image generation prompts in the separate imagePrompts array, NOT in the body
7. Each imagePrompts entry must have a "placement" and a "prompt"
8. Include FAQ schema markup as a <script type="application/ld+json"> tag at the end of the body if the skill requires it
9. Include internal links to cluster pages using <a href="#slug"> format
10. Return ONLY the JSON object, no markdown fences`;

const userPrompt = `Write a pillar page for CodeMyPixel focused on AI automation. Canonical Entity: AI Automation Agency Page Title: AI Automation Agency — n8n, Make & AI Agents | CodeMyPixel Search Intent: Navigational/Trust, Solution-aware Cluster pages: - n8n Workflow Automation - Make (Integromat) Automation - AI Agent Integration - Custom API Integration - Data Pipeline Automation Mandatory entities: n8n, Make, AI agents, LangChain, CrewAI, ETL pipelines, CRM sync Brand context: CodeMyPixel builds AI-first automation systems where every workflow includes an AI reasoning layer, not just triggers and conditions. Self-hosted n8n for data-sensitive businesses. Hybrid systems where AI agents handle complex decisions between workflow steps. CTA: Get your free automation audit`;

const data = JSON.stringify({
  model: 'glm-5.2',
  messages: [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ],
  max_tokens: 16000,
  stream: false,
});

console.log('System prompt size:', systemPrompt.length, 'chars');
console.log('User prompt size:', userPrompt.length, 'chars');
console.log('Total request size:', data.length, 'chars');
console.log('Sending test request to WindsurfAPI...');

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
  timeout: 300000,
};

const startTime = Date.now();

const req = http.request(options, (res) => {
  let body = '';
  res.on('data', (chunk) => body += chunk);
  res.on('end', () => {
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\nStatus: ${res.statusCode} (${elapsed}s)`);
    try {
      const parsed = JSON.parse(body);
      if (parsed.choices && parsed.choices[0]) {
        console.log('Content length:', parsed.choices[0].message.content?.length || 0);
        console.log('Content preview:', (parsed.choices[0].message.content || '').slice(0, 500));
      } else if (parsed.error) {
        console.log('Error:', JSON.stringify(parsed.error));
      } else {
        console.log('Response:', body.slice(0, 1000));
      }
    } catch(e) {
      console.log('Raw response:', body.slice(0, 1000));
    }
  });
});

req.on('error', (e) => {
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.error(`Request error after ${elapsed}s:`, e.message);
});

req.on('timeout', () => {
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.error(`Request timed out after ${elapsed}s`);
  req.destroy();
});

req.write(data);
req.end();
