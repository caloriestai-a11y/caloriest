import assert from 'node:assert/strict';
import test from 'node:test';

process.env.GEMINI_API_KEY = 'test-key';
const { analyzeFood } = await import('./index.js');

const user = {
  id: 'test-user',
  profile: {
    goal: 'lose',
    dailyTarget: 1800,
    language: 'uz',
  },
};

const body = {
  image: { data: 'aGVsbG8=', mimeType: 'image/jpeg' },
  grams: 200,
  language: 'uz',
};

const validModelResult = {
  name: 'Oatmeal with berries',
  calories: 390,
  protein: 25,
  fat: 10,
  carbs: 50,
  vitamins: ['iron'],
  rating: 'balanced',
  pros: 'Contains fiber.',
  cons: 'Estimate depends on preparation.',
  recommendation: 'Fits a balanced meal.',
};

test('retries one transient Gemini failure and requests stable structured nutrition', async () => {
  const originalFetch = globalThis.fetch;
  let requests = 0;
  let generationConfig;
  let prompt;
  globalThis.fetch = async (_url, options) => {
    requests += 1;
    const request = JSON.parse(options.body);
    generationConfig = request.generationConfig;
    prompt = request.contents[0].parts[0].text;
    if (requests === 1) {
      return new Response(JSON.stringify({ error: { message: 'Temporary upstream failure' } }), { status: 503 });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(validModelResult) }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const analysis = await analyzeFood(body, user);
    assert.equal(requests, 2);
    assert.equal(analysis.name, validModelResult.name);
    assert.equal(analysis.calories, validModelResult.calories);
    assert.equal(generationConfig.temperature, 0);
    assert.equal(generationConfig.responseSchema.properties.calories.type, 'NUMBER');
    assert.match(prompt, /200 grams/);
    assert.match(prompt, /1800 kcal/);
    assert.doesNotMatch(prompt, /test-user/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retries an implausible model result before returning an error', async () => {
  const originalFetch = globalThis.fetch;
  const implausibleResult = { ...validModelResult, protein: 170, fat: 50 };
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    const result = requests === 1 ? implausibleResult : validModelResult;
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const analysis = await analyzeFood(body, user);
    assert.equal(requests, 2);
    assert.equal(analysis.protein, validModelResult.protein);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects nutrition values that cannot fit the measured portion', async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const implausibleResult = { ...validModelResult, protein: 170, fat: 50 };
  let requests = 0;
  console.error = () => {};
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(implausibleResult) }] } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    await assert.rejects(analyzeFood(body, user), {
      message: 'The AI response could not be read. Please try again.',
      status: 502,
    });
    assert.equal(requests, 2);
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});
