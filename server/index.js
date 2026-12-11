import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, relative, resolve, sep } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import {
  createSession, createUser, deleteSession, findUserByEmail, findUserById,
  findUserBySession, listUsers, saveUser, usesSupabase,
} from './storage.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sessions = new Map();
const languageNames = {
  en: 'English',
  uz: 'Uzbek',
  ru: 'Russian',
  es: 'Spanish',
  de: 'German',
  fr: 'French',
  tr: 'Turkish',
  ar: 'Arabic',
  hi: 'Hindi',
  pt: 'Portuguese',
  ko: 'Korean',
  ja: 'Japanese',
};

if (existsSync(resolve(root, '.env'))) {
  for (const line of readFileSync(resolve(root, '.env'), 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (match && !Object.hasOwn(process.env, match[1])) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

function respond(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(payload));
}

async function readBody(request, maximumBytes = 14 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maximumBytes) throw Object.assign(new Error('Request is too large'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON'), { status: 400 });
  }
}

function tokenFor(request) {
  const authorization = request.headers.authorization || '';
  return authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
}

async function getUser(request) {
  const token = tokenFor(request);
  if (!token) return undefined;
  const digest = tokenDigest(token);
  if (usesSupabase()) return findUserBySession(digest);
  const userId = sessions.get(digest);
  return userId ? findUserById(userId) : undefined;
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    ...user.profile,
    registeredAt: user.registeredAt,
    lastSignInAt: user.lastSignInAt,
  };
}

function tokenDigest(token) {
  return createHash('sha256').update(token).digest('hex');
}

function safeEqual(first, second) {
  const a = Buffer.from(first);
  const b = Buffer.from(second);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function issueSession(user) {
  const token = randomBytes(32).toString('hex');
  const digest = tokenDigest(token);
  if (usesSupabase()) await createSession(digest, user.id);
  else sessions.set(digest, user.id);
  return token;
}

function parseGeminiResult(text, grams) {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const result = JSON.parse(cleaned);
  const number = (value, field, maximum) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) {
      throw new Error(`Invalid ${field} in Gemini response`);
    }
    return Math.round(value * 10) / 10;
  };
  const name = typeof result.name === 'string' ? result.name.trim() : '';
  if (!name) throw new Error('Missing food name in Gemini response');
  const protein = number(result.protein, 'protein', grams);
  const fat = number(result.fat, 'fat', grams);
  const carbs = number(result.carbs, 'carbs', grams);
  if (protein + fat + carbs > grams + 5) throw new Error('Nutrition values exceed the portion weight');
  if (!Array.isArray(result.vitamins) || !['beneficial', 'balanced', 'limit'].includes(result.rating)) {
    throw new Error('Invalid nutrition details in Gemini response');
  }
  for (const field of ['pros', 'cons', 'recommendation']) {
    if (typeof result[field] !== 'string') throw new Error(`Invalid ${field} in Gemini response`);
  }
  return {
    name: name.slice(0, 100),
    calories: number(result.calories, 'calories', grams * 9 + 50),
    protein,
    fat,
    carbs,
    vitamins: [...new Set(result.vitamins.filter((vitamin) => typeof vitamin === 'string').map((vitamin) => vitamin.trim()).filter(Boolean))].slice(0, 8),
    rating: result.rating,
    pros: result.pros.slice(0, 500),
    cons: result.cons.slice(0, 500),
    recommendation: result.recommendation.slice(0, 600),
  };
}

function serveWebApp(request, response, pathname) {
  if (!['GET', 'HEAD'].includes(request.method || '') || pathname === '/api' || pathname.startsWith('/api/')) return false;
  const outputDirectory = resolve(root, 'dist');
  if (!existsSync(outputDirectory)) return false;
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  const candidate = resolve(outputDirectory, `.${decodedPath}`);
  const pathFromOutput = relative(outputDirectory, candidate);
  if (pathFromOutput.startsWith(`..${sep}`) || pathFromOutput === '..') return false;
  const filePath = existsSync(candidate) && statSync(candidate).isFile()
    ? candidate
    : resolve(outputDirectory, 'index.html');
  if (!existsSync(filePath)) return false;
  const contentTypes = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
  };
  response.writeHead(200, {
    'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': filePath.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'HEAD') response.end();
  else createReadStream(filePath).pipe(response);
  return true;
}

const retryableGeminiStatuses = new Set([408, 429, 500, 502, 503, 504]);

export async function analyzeFoodText(body, user) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw Object.assign(new Error('AI scanning is not configured. Set GEMINI_API_KEY in the server environment.'), { status: 503 });
  const name = String(body.name || '').trim().slice(0, 100);
  const grams = Number(body.grams);
  if (!name || !Number.isInteger(grams) || grams < 1 || grams > 3000) {
    throw Object.assign(new Error('Food weight must be between 1 and 3000 grams.'), { status: 400 });
  }
  const requestedLanguage = Object.hasOwn(languageNames, String(body.language)) ? String(body.language) : 'en';
  const responseLanguage = languageNames[requestedLanguage];
  const goal = ['lose', 'gain', 'maintain'].includes(body.goal) ? body.goal : user.profile.goal;
  const dailyTarget = Number(body.dailyTarget) > 0 ? Math.round(Number(body.dailyTarget)) : 'not set';
  const prompt = `Estimate the complete nutrition for exactly ${grams} grams of "${name}". Calculate portion totals, never per 100 grams. Use standard values and return calories rounded to the nearest 5 kcal and macros in whole grams. Macro grams must be physically plausible and consistent with calories. Vitamins may be listed only when reasonably supported. The user's goal is ${goal} and daily calorie target is ${dailyTarget} kcal. The goal may shape the recommendation only, not the estimate. Respond in ${responseLanguage}. Return only JSON matching the supplied schema. Recommendations must be practical, brief, and non-medical.`;
  const model = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
  const requestUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const requestBody = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          calories: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
          vitamins: { type: 'ARRAY', items: { type: 'STRING' } },
          rating: { type: 'STRING', enum: ['beneficial', 'balanced', 'limit'] },
          pros: { type: 'STRING' },
          cons: { type: 'STRING' },
          recommendation: { type: 'STRING' },
        },
        required: ['name', 'calories', 'protein', 'fat', 'carbs', 'vitamins', 'rating', 'pros', 'cons', 'recommendation'],
      },
      temperature: 0,
      topP: 0.1,
      candidateCount: 1,
    },
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(requestUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(40000),
      });
      if (!response.ok) {
        if (attempt === 0 && retryableGeminiStatuses.has(response.status)) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          continue;
        }
        throw Object.assign(new Error('Food analysis failed. Please try again.'), { status: 502 });
      }
      const responseData = await response.json();
      const resultText = responseData?.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
      if (!resultText) throw Object.assign(new Error('The AI returned no food analysis.'), { status: 502 });
      return parseGeminiResult(resultText, grams);
    } catch (error) {
      if (attempt === 0) continue;
      throw error instanceof Error && Object.hasOwn(error, 'status')
        ? error
        : Object.assign(new Error('Food analysis failed. Please try again.'), { status: 502 });
    }
  }
  throw Object.assign(new Error('Food analysis failed. Please try again.'), { status: 502 });
}

export async function analyzeFood(body, user) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw Object.assign(new Error('AI scanning is not configured. Set GEMINI_API_KEY in the server environment.'), { status: 503 });
  if (!body.image || typeof body.image.data !== 'string' || typeof body.image.mimeType !== 'string') {
    throw Object.assign(new Error('Choose a food photo to analyze.'), { status: 400 });
  }
  if (!/^image\/(jpeg|png|webp|heic)$/.test(body.image.mimeType)) {
    throw Object.assign(new Error('Use a JPG, PNG, WebP, or HEIC image.'), { status: 400 });
  }
  const grams = Number(body.grams);
  if (!Number.isInteger(grams) || grams < 1 || grams > 3000) {
    throw Object.assign(new Error('Food weight must be between 1 and 3000 grams.'), { status: 400 });
  }
  const data = body.image.data.replace(/^data:image\/[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > 12 * 1024 * 1024) {
    throw Object.assign(new Error('The image data is invalid or too large.'), { status: 400 });
  }
  const activityGoal = ['lose', 'gain', 'maintain'].includes(user.profile.goal) ? user.profile.goal : 'maintain';
  const requestedLanguage = String(body.language || user.profile.language || 'en');
  const responseLanguage = Object.hasOwn(languageNames, requestedLanguage) ? languageNames[requestedLanguage] : 'English';
  const dailyTarget = Number.isFinite(user.profile.dailyTarget) && user.profile.dailyTarget > 0
    ? Math.round(user.profile.dailyTarget)
    : 'not set';
  const prompt = `Estimate nutrition for the food visible in this image. The user has measured the whole portion at exactly ${grams} grams; calculate totals for this portion, never per 100 grams, and never infer or change its weight from the image. Identify only foods and ingredients that are visibly supported; if the exact dish or preparation is unclear, use a broad name and state the uncertainty rather than inventing ingredients. Estimate calories and macros conservatively using standard nutrition values; round calories to the nearest 5 kcal and macros to whole grams. Ensure the macros are physically plausible for a ${grams}-gram portion and broadly consistent with the calorie total. List vitamins only when reasonably supported; do not guess micronutrients. The user's goal is ${activityGoal} and daily calorie target is ${dailyTarget} kcal. Their goal may shape the recommendation only; it must not change the food's calorie or macro estimate. Respond in ${responseLanguage}. Return only JSON matching the supplied schema. Recommendations must be practical, brief, and non-medical.`;
  const model = process.env.GEMINI_MODEL || 'gemini-3-flash-preview';
  const requestUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const requestBody = JSON.stringify({
    contents: [{
      parts: [
        { text: prompt },
        { inline_data: { mime_type: body.image.mimeType, data } },
      ],
    }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          calories: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
          vitamins: { type: 'ARRAY', items: { type: 'STRING' } },
          rating: { type: 'STRING', enum: ['beneficial', 'balanced', 'limit'] },
          pros: { type: 'STRING' },
          cons: { type: 'STRING' },
          recommendation: { type: 'STRING' },
        },
        required: ['name', 'calories', 'protein', 'fat', 'carbs', 'vitamins', 'rating', 'pros', 'cons', 'recommendation'],
      },
      temperature: 0,
      topP: 0.1,
      candidateCount: 1,
    },
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    try {
      response = await fetch(requestUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
        signal: AbortSignal.timeout(40000),
      });
    } catch (error) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      console.error('Gemini request failed:', error);
      throw Object.assign(new Error('Food analysis failed. Please try again.'), { status: 502 });
    }
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      const providerMessage = errorBody?.error?.message || 'Unknown error';
      if (attempt === 0 && retryableGeminiStatuses.has(response.status)) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      console.error('Gemini request failed:', response.status, providerMessage);
      throw Object.assign(new Error('Food analysis failed. Please try again.'), { status: 502 });
    }
    let responseData;
    try {
      responseData = await response.json();
    } catch (error) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      console.error('Gemini returned invalid JSON:', error);
      throw Object.assign(new Error('The AI response could not be read. Please try again.'), { status: 502 });
    }
    const resultText = responseData?.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('');
    if (!resultText) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      throw Object.assign(new Error('The AI returned no food analysis.'), { status: 502 });
    }
    try {
      return parseGeminiResult(resultText, grams);
    } catch (error) {
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      console.error('Unable to parse Gemini response:', error);
      throw Object.assign(new Error('The AI response could not be read. Please try again.'), { status: 502 });
    }
  }
  throw Object.assign(new Error('Food analysis failed. Please try again.'), { status: 502 });
}

export async function handler(request, response) {
  try {
    const url = new URL(request.url || '/', 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/api/config') {
      respond(response, 200, { apkReleaseUrl: process.env.APK_RELEASE_URL || '' });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/register') {
      const body = await readBody(request);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Object.assign(new Error('Enter a valid email address.'), { status: 400 });
      if (password.length < 8) throw Object.assign(new Error('Password must be at least 8 characters.'), { status: 400 });
      if (await findUserByEmail(email)) throw Object.assign(new Error('An account with this email already exists.'), { status: 409 });
      const salt = randomBytes(16).toString('hex');
      const user = {
        id: randomBytes(16).toString('hex'),
        email,
        salt,
        passwordHash: scryptSync(password, salt, 64).toString('hex'),
        registeredAt: new Date().toISOString(),
        lastSignInAt: new Date().toISOString(),
        profile: {
          firstName: String(body.firstName || '').trim().slice(0, 60),
          lastName: String(body.lastName || '').trim().slice(0, 60),
          phone: String(body.phone || '').trim().slice(0, 40),
          country: String(body.country || '').trim().slice(0, 80),
          height: Number(body.height) || 0,
          age: 0,
          currentWeight: 0,
          targetWeight: 0,
          goal: 'maintain',
          goalWeeks: 12,
          mealsPerDay: 3,
          activity: 'moderate',
          dailyTarget: 0,
          meals: [],
          water: 0,
          steps: 0,
          dailyLogs: {},
          budget: 'balanced',
          currency: 'USD',
          language: Object.hasOwn(languageNames, String(body.language)) ? String(body.language) : 'en',
        },
      };
      await createUser(user);
      respond(response, 201, { token: await issueSession(user), user: publicUser(user) });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/login') {
      const body = await readBody(request);
      const email = String(body.email || '').trim().toLowerCase();
      const user = await findUserByEmail(email);
      if (!user || !safeEqual(scryptSync(String(body.password || ''), user.salt, 64).toString('hex'), user.passwordHash)) {
        throw Object.assign(new Error('Email or password is incorrect.'), { status: 401 });
      }
      user.lastSignInAt = new Date().toISOString();
      if (Object.hasOwn(languageNames, String(body.language))) user.profile.language = String(body.language);
      await saveUser(user);
      respond(response, 200, { token: await issueSession(user), user: publicUser(user) });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/logout') {
      const token = tokenFor(request);
      if (token) {
        const digest = tokenDigest(token);
        if (usesSupabase()) await deleteSession(digest);
        else sessions.delete(digest);
      }
      respond(response, 200, { ok: true });
      return;
    }
    if (url.pathname === '/api/profile' && ['GET', 'PUT'].includes(request.method || '')) {
      const user = await getUser(request);
      if (!user) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
      if (request.method === 'PUT') {
        const body = await readBody(request);
        const incoming = body.profile;
        if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
          throw Object.assign(new Error('Profile data is invalid.'), { status: 400 });
        }
        user.profile = {
          ...user.profile,
          ...incoming,
          meals: Array.isArray(incoming.meals) ? incoming.meals.slice(-1000) : user.profile.meals,
          water: Math.max(0, Math.min(20, Number(incoming.water) || 0)),
          steps: Math.max(0, Math.min(200000, Math.floor(Number(incoming.steps) || 0))),
          dailyLogs: incoming.dailyLogs && typeof incoming.dailyLogs === 'object' && !Array.isArray(incoming.dailyLogs)
            ? Object.fromEntries(Object.entries(incoming.dailyLogs).slice(-365).map(([date, activity]) => [
              date,
              {
                water: Math.max(0, Math.min(20, Number(activity?.water) || 0)),
                steps: Math.max(0, Math.min(200000, Math.floor(Number(activity?.steps) || 0))),
              },
            ]))
            : user.profile.dailyLogs || {},
        };
        await saveUser(user);
      }
      respond(response, 200, { user: publicUser(user) });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/analyze') {
      const user = await getUser(request);
      if (!user) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
      respond(response, 200, { analysis: await analyzeFood(await readBody(request), user) });
      return;
    }
    if (request.method === 'POST' && url.pathname === '/api/analyze-text') {
      const user = await getUser(request);
      if (!user) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
      respond(response, 200, { analysis: await analyzeFoodText(await readBody(request), user) });
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/admin/users') {
      const adminSecret = process.env.ADMIN_TOKEN;
      const supplied = request.headers['x-admin-token'] || '';
      if (!adminSecret) throw Object.assign(new Error('Admin access is not configured on this server.'), { status: 503 });
      if (!safeEqual(String(supplied), adminSecret)) throw Object.assign(new Error('Admin access denied.'), { status: 401 });
      respond(response, 200, {
        users: (await listUsers()).map((user) => ({
          id: user.id,
          name: `${user.profile.firstName} ${user.profile.lastName}`.trim(),
          email: user.email,
          phone: user.profile.phone,
          country: user.profile.country,
          goal: user.profile.goal,
          registeredAt: user.registeredAt,
          lastSignInAt: user.lastSignInAt,
          signInStatus: user.lastSignInAt ? 'Signed in' : 'Never signed in',
          activitySummary: `${user.profile.meals?.length || 0} meals logged · ${user.profile.steps || 0} steps today`,
        })),
      });
      return;
    }
    if (serveWebApp(request, response, url.pathname)) return;
    respond(response, 404, { error: 'Not found.' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status === 500) console.error(error);
    respond(response, status, { error: error instanceof Error ? error.message : 'Unexpected server error.' });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(handler);
  const port = Number(process.env.PORT) || 3001;
  server.listen(port, '0.0.0.0', () => console.log(`Caloriest API listening on http://localhost:${port}`));
}
