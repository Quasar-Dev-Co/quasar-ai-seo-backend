const fs = require('fs');
const path = require('path');

async function test() {
  try {
    // Load the actual skill file
    const skillPath = '/root/quasar-ai-seo-backend/storage/post-skills';
    let skillContent = '';
    
    // Try to find skill files
    function findSkills(dir) {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
          findSkills(fullPath);
        } else if (item.name.endsWith('.md')) {
          const content = fs.readFileSync(fullPath, 'utf8');
          if (content.length > skillContent.length) skillContent = content;
        }
      }
    }
    
    if (fs.existsSync(skillPath)) {
      findSkills(skillPath);
    }
    
    if (!skillContent) {
      skillContent = 'You are an expert SEO content writer. Generate high-quality, SEO-optimized content.';
    }
    
    console.log('Skill content length:', skillContent.length);
    
    const systemPrompt = `You are an expert SEO content writer. Generate high-quality, SEO-optimized content based on the user's prompt.

## Skill Instructions:
Follow these skill instructions precisely:
${skillContent.slice(0, 12000)}

## Output Format:
Return ONLY valid JSON with this exact structure (no markdown fences, no extra text):
{
  "title": "SEO-optimized catchy title (max 60 chars)",
  "metaDescription": "Meta description (max 160 chars)",
  "slug": "url-slug-with-dashes",
  "headings": ["H2 heading 1", "H2 heading 2"],
  "body": "Full HTML content with <h2>, <h3>, <p>, <ul>, <li> tags."
}

## Critical Rules:
1. Write directly in the language specified by the skill or prompt
2. Follow the skill's structure, writing rules, and banned patterns checklist
3. Include all required sections from the skill
4. Use proper HTML tags in the body
5. Return ONLY the JSON object, no markdown fences`;

    const userPrompt = 'Write a pillar page for CodeMyPixel focused on AI automation. Canonical Entity: AI Automation Agency. Cluster pages: n8n Workflow Automation, Make Automation, AI Agent Integration. Mandatory entities: n8n, Make, AI agents, LangChain, CrewAI. CTA: Get your free automation audit';

    console.log('Total system prompt length:', systemPrompt.length);
    console.log('Testing fetch to WindsurfAPI with skill content...');
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120000);
    
    const startTime = Date.now();
    const resp = await fetch('http://localhost:3003/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer 5c88cecda5ffbc92644065823d3df4ab' },
      body: JSON.stringify({
        model: 'glm-5.2',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: 16000,
        stream: false,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`Status: ${resp.status} (took ${elapsed}s)`);
    
    const text = await resp.text();
    console.log('Response length:', text.length);
    console.log('Response preview:', text.slice(0, 500));
  } catch (err) {
    console.error('Error:', err.message);
    console.error('Cause:', err.cause?.message || 'none');
    console.error('Code:', err.cause?.code || 'none');
  }
}
test();
