require('dotenv').config();

/**

 * AgriPride Anthropic proxy
 *
 * Serves POST /api/chat and forwards the request to Anthropic.
 * Put your Anthropic key in the environment variable:
 *   AGRIPRIDE_ANTHROPIC_API_KEY=your_key_here
 */

const express = require('express');
const path = require('path');
const fetchFn = require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3000;

// Serve static files (index.html, etc.) from the current directory
app.use(express.static(__dirname));
app.use(express.json({ limit: '1mb' }));

function requireAnthropicKey() {
  const key = process.env.AGRIPRIDE_ANTHROPIC_API_KEY || '';
  if (!key) {
    const err = new Error('Anthropic API key missing. Set AGRIPRIDE_ANTHROPIC_API_KEY env var.');
    err.statusCode = 500;
    throw err;
  }
  return key;
}

app.post('/api/chat', async (req, res) => {
  try {
    const anthropicKey = requireAnthropicKey();

    let { model, max_tokens, system, messages } = req.body || {};

    // 1. Force valid model if frontend sends the old/invalid one
    if (!model || model.includes('claude-sonnet-4')) {
      model = 'claude-3-5-sonnet-20240620';
    }

    if (!Array.isArray(messages)) {
      console.error('Invalid messages array:', messages);
      return res.status(400).json({ error: { message: '`messages` must be an array.' } });
    }

    // 2. Role Validation: Anthropic REQUIRES the first message to be 'user'
    // and roles to alternate. Our slice logic in the frontend might grab 
    // an 'assistant' message first if the history length is even.
    while (messages.length > 0 && messages[0].role !== 'user') {
      messages.shift();
    }

    if (messages.length === 0) {
      return res.status(400).json({ error: { message: 'Message history must start with a user message.' } });
    }

    console.log(`--- Sending to Anthropic ---`);
    console.log(`Model: ${model}`);
    console.log(`Messages Count: ${messages.length}`);
    console.log(`First Role: ${messages[0].role}`);

    const r = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'AgriPride-Proxy/1.0',
        'x-api-key': anthropicKey,
        'anthropic-version': '2023-06-01'
      },
      timeout: 30000, // 30 second timeout
      body: JSON.stringify({
        model,
        max_tokens: max_tokens || 1000,
        system: system || '',
        messages
      })
    });

    const rawBody = await r.text();
    let data = null;
    try {
      data = JSON.parse(rawBody);
    } catch (e) {
      console.error('Failed to parse Anthropic response as JSON. Raw body:', rawBody);
    }

    if (!r.ok) {
      console.error(`!!! Anthropic API Error (${r.status}) !!!`, data || rawBody);
      const message =
        (data && data.error && data.error.message) ? data.error.message :
        (data && data.message) ? data.message :
        `Request failed with status ${r.status}`;

      return res.status(r.status).json({ error: { message } });
    }

    console.log(`>>> Success: Received reply from ${model}`);
    return res.json(data);
  } catch (e) {
    const status = e.statusCode || 500;
    console.error('Proxy internal error:', e);
    return res.status(status).json({ error: { message: e.message || 'Server error' } });
  }
});

// Route to serve index.html explicitly if needed
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Basic health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`AgriPride proxy running on http://localhost:${PORT}`);
});
