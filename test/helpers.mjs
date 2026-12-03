import { VoiceMint } from '../dist/index.js';

export const KEY = 'vm_sk_test_abc123';
export const BASE = 'https://api.example.test/api/v1';

export function json(status, body = {}, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/**
 * A fetch double: answers from a queue (the last reply is reused once the
 * queue is exhausted) and records each call as { url, method, headers, body }.
 * A reply may be a Response, an Error to throw, or a function of the call.
 */
export function mockFetch(...replies) {
  const queue = replies.length ? replies : [() => json(200, {})];
  const calls = [];
  const fetch = async (url, init) => {
    const call = {
      url: new URL(url),
      method: init.method,
      headers: Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])),
      body: init.body,
    };
    calls.push(call);
    let reply = queue.length > 1 ? queue.shift() : queue[0];
    if (typeof reply === 'function') reply = reply(call);
    if (reply instanceof Error) throw reply;
    // A Response body can be read once; hand out a copy so reuse works.
    return reply.clone();
  };
  return { fetch, calls, get last() { return calls[calls.length - 1]; } };
}

export function makeClient(replies = [], options = {}) {
  const mock = mockFetch(...replies);
  const sleeps = [];
  const client = new VoiceMint({
    apiKey: KEY,
    baseUrl: BASE,
    fetch: mock.fetch,
    sleep: async (ms) => { sleeps.push(ms); },
    ...options,
  });
  return { client, mock, sleeps };
}

/** Path below /api/v1, without the query string. */
export function path(call) {
  return call.url.pathname.slice('/api/v1'.length);
}

export function jsonBody(call) {
  return JSON.parse(call.body);
}
