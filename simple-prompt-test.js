// Simple test: show prompt in, response out
import fs from 'fs';

async function test() {
  let template = fs.readFileSync('./src/prompts/nl_query_decision.md', 'utf8');
  template = template.replace('{{question}}', 'How many total workflow rules?');
  
  console.log('PROMPT IN:');
  console.log(template);
  console.log('\n' + '='.repeat(80) + '\n');
  
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 300,
      messages: [{ role: 'user', content: template }]
    })
  });
  
  const result = await response.json();
  
  console.log('RESPONSE OUT:');
  if (result.error) {
    console.log('ERROR:', result.error);
  } else {
    console.log(result.content[0].text);
  }
}

test().catch(console.error);