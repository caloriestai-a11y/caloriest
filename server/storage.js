import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataPath = resolve(root, 'server', 'data.json');
const databaseRequiredMessage = 'Database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.';

function storageMode() {
  const url = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (Boolean(url) !== Boolean(serviceKey)) {
    throw Object.assign(new Error(databaseRequiredMessage), { status: 503 });
  }
  if (url && serviceKey) return 'supabase';
  if (process.env.CALORIEST_SERVERLESS || process.env.VERCEL || process.env.NETLIFY) {
    throw Object.assign(new Error(databaseRequiredMessage), { status: 503 });
  }
  return 'file';
}

export function usesSupabase() {
  return storageMode() === 'supabase';
}

function readLocalDatabase() {
  if (!existsSync(dataPath)) return { users: [] };
  try {
    const database = JSON.parse(readFileSync(dataPath, 'utf8'));
    if (!Array.isArray(database.users)) throw new Error('Invalid database format');
    return database;
  } catch (error) {
    console.error('Unable to read server/data.json:', error);
    throw Object.assign(new Error('User data could not be loaded'), { status: 500 });
  }
}

function writeLocalDatabase(database) {
  mkdirSync(dirname(dataPath), { recursive: true });
  const temporaryPath = `${dataPath}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(database, null, 2), { mode: 0o600 });
  renameSync(temporaryPath, dataPath);
}

async function supabaseRequest(path, { method = 'GET', body, prefer } = {}) {
  const baseUrl = process.env.SUPABASE_URL.trim().replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  let response;
  try {
    response = await fetch(`${baseUrl}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(prefer ? { Prefer: prefer } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    console.error('Supabase request failed:', error);
    throw Object.assign(new Error('User data could not be loaded'), { status: 503 });
  }

  const text = await response.text();
  let result;
  try {
    result = text ? JSON.parse(text) : null;
  } catch (error) {
    console.error('Supabase returned invalid JSON:', error);
    throw Object.assign(new Error('User data could not be loaded'), { status: 503 });
  }
  if (!response.ok) {
    console.error('Supabase request failed:', response.status, result?.code || 'unknown', result?.message || 'Unknown error');
    throw Object.assign(new Error('User data could not be loaded'), {
      status: response.status >= 500 ? 503 : response.status,
      code: result?.code,
    });
  }
  return result;
}

function fromSupabaseRow(row) {
  if (!row) return undefined;
  return {
    id: row.id,
    email: row.email,
    salt: row.salt,
    passwordHash: row.password_hash,
    registeredAt: row.registered_at,
    lastSignInAt: row.last_sign_in_at,
    profile: row.profile,
  };
}

function toSupabaseRow(user) {
  return {
    id: user.id,
    email: user.email,
    salt: user.salt,
    password_hash: user.passwordHash,
    registered_at: user.registeredAt,
    last_sign_in_at: user.lastSignInAt,
    profile: user.profile,
  };
}

export async function findUserByEmail(email) {
  if (storageMode() === 'file') {
    return readLocalDatabase().users.find((user) => user.email === email);
  }
  const query = new URLSearchParams({ select: '*', email: `eq.${email}`, limit: '1' });
  const rows = await supabaseRequest(`caloriest_users?${query}`);
  return fromSupabaseRow(rows[0]);
}

export async function findUserById(id) {
  if (storageMode() === 'file') {
    return readLocalDatabase().users.find((user) => user.id === id);
  }
  const query = new URLSearchParams({ select: '*', id: `eq.${id}`, limit: '1' });
  const rows = await supabaseRequest(`caloriest_users?${query}`);
  return fromSupabaseRow(rows[0]);
}

export async function createUser(user) {
  if (storageMode() === 'file') {
    const database = readLocalDatabase();
    if (database.users.some((entry) => entry.email === user.email)) {
      throw Object.assign(new Error('An account with this email already exists.'), { status: 409 });
    }
    database.users.push(user);
    writeLocalDatabase(database);
    return;
  }
  try {
    await supabaseRequest('caloriest_users', {
      method: 'POST',
      body: toSupabaseRow(user),
      prefer: 'return=minimal',
    });
  } catch (error) {
    if (error?.code === '23505' || error?.status === 409) {
      throw Object.assign(new Error('An account with this email already exists.'), { status: 409 });
    }
    throw error;
  }
}

export async function saveUser(user) {
  if (storageMode() === 'file') {
    const database = readLocalDatabase();
    const index = database.users.findIndex((entry) => entry.id === user.id);
    if (index < 0) throw Object.assign(new Error('User data could not be loaded'), { status: 404 });
    database.users[index] = user;
    writeLocalDatabase(database);
    return;
  }
  const query = new URLSearchParams({ id: `eq.${user.id}` });
  await supabaseRequest(`caloriest_users?${query}`, {
    method: 'PATCH',
    body: { last_sign_in_at: user.lastSignInAt, profile: user.profile },
    prefer: 'return=minimal',
  });
}

export async function listUsers() {
  if (storageMode() === 'file') return readLocalDatabase().users;
  const query = new URLSearchParams({ select: '*', order: 'registered_at.desc', limit: '1000' });
  const rows = await supabaseRequest(`caloriest_users?${query}`);
  return rows.map(fromSupabaseRow);
}

export async function createSession(tokenHash, userId) {
  if (storageMode() !== 'supabase') return;
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await supabaseRequest('caloriest_sessions', {
    method: 'POST',
    body: { token_hash: tokenHash, user_id: userId, expires_at: expiresAt },
    prefer: 'return=minimal',
  });
}

export async function findUserBySession(tokenHash) {
  const query = new URLSearchParams({
    select: 'user_id',
    token_hash: `eq.${tokenHash}`,
    expires_at: `gt.${new Date().toISOString()}`,
    limit: '1',
  });
  const sessions = await supabaseRequest(`caloriest_sessions?${query}`);
  return sessions.length ? findUserById(sessions[0].user_id) : undefined;
}

export async function deleteSession(tokenHash) {
  if (storageMode() !== 'supabase') return;
  const query = new URLSearchParams({ token_hash: `eq.${tokenHash}` });
  await supabaseRequest(`caloriest_sessions?${query}`, { method: 'DELETE', prefer: 'return=minimal' });
}
