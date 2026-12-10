import { Readable } from 'node:stream';
import { handler as apiHandler } from '../../server/index.js';

process.env.CALORIEST_SERVERLESS = '1';

const functionPrefix = '/.netlify/functions/api';

export async function handler(event) {
  const rawPath = event.path || '/api';
  const functionPath = rawPath.startsWith(functionPrefix)
    ? rawPath.slice(functionPrefix.length) || '/'
    : rawPath;
  const query = event.rawQuery ? `?${event.rawQuery}` : '';
  const body = event.body
    ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')
    : Buffer.alloc(0);
  const request = Readable.from(body.length ? [body] : []);
  request.method = event.httpMethod;
  request.url = `${functionPath}${query}`;
  request.headers = Object.fromEntries(
    Object.entries(event.headers || {}).map(([name, value]) => [name.toLowerCase(), value]),
  );

  let statusCode = 200;
  let headers = {};
  let responseBody = '';
  const response = {
    writeHead(status, responseHeaders) {
      statusCode = status;
      headers = responseHeaders;
      return this;
    },
    end(value = '') {
      responseBody = Buffer.isBuffer(value) ? value.toString('utf8') : String(value);
      return this;
    },
  };

  await apiHandler(request, response);
  return { statusCode, headers, body: responseBody };
}
