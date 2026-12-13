const axios = require('axios');

// Sends one picture or PDF to the vision model and returns the model's text answer.
// The model name and key come from the caller (Settings and .env); nothing about a hotel is in this file.
const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

const describeImage = async ({ buffer, mime, model, apiKey, prompt }) => {
  const isPdf = mime === 'application/pdf';
  const data = buffer.toString('base64');
  const block = isPdf
    ? { type: 'document', source: { type: 'base64', media_type: mime, data } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data } };
  const response = await axios.post(API_URL, {
    model,
    max_tokens: 500,
    messages: [{ role: 'user', content: [block, { type: 'text', text: prompt }] }],
  }, { headers: { 'x-api-key': apiKey, 'anthropic-version': API_VERSION, 'content-type': 'application/json' }, timeout: 30000 });
  return (response.data.content || []).map((part) => part.text || '').join('');
};

module.exports = { describeImage };
