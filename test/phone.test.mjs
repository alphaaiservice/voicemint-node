import { test } from 'node:test';
import assert from 'node:assert/strict';

import { WaitTimeoutError, NotFoundError, InternalServerError } from '../dist/index.js';
import { json, jsonBody, makeClient, path } from './helpers.mjs';

const at = (call) => [call.method, path(call)];
const query = (call) => Object.fromEntries(call.url.searchParams);

// ── calls ─────────────────────────────────────────────────────────────────

test('calls.create sends only the given fields', async () => {
  const placed = { call_id: 'c1', status: 'ringing', agent_id: 'a1', to_number: '+919876543210', from_number: '+14155550100', credits_reserved: 50 };
  const { client, mock } = makeClient([json(201, placed)]);
  assert.deepEqual(await client.calls.create({ agent_id: 'a1', to: '+919876543210' }), placed);
  assert.deepEqual(at(mock.last), ['POST', '/agents/calls']);
  assert.deepEqual(jsonBody(mock.last), { agent_id: 'a1', to: '+919876543210' });

  await client.calls.create({
    agent_id: 'a1',
    to: '+919876543210',
    from_number_id: 'n1',
    variables: { name: 'Asha', order_id: 'A-77' },
  });
  assert.deepEqual(jsonBody(mock.last), {
    agent_id: 'a1',
    to: '+919876543210',
    from_number_id: 'n1',
    variables: { name: 'Asha', order_id: 'A-77' },
  });
});

test('calls.create is not retried on 5xx, but is on 429', async () => {
  const { client, mock } = makeClient([json(502, { detail: 'boom' })]);
  await assert.rejects(client.calls.create({ agent_id: 'a1', to: '+1' }), InternalServerError);
  assert.equal(mock.calls.length, 1);

  const second = makeClient([json(429, { detail: 'slow down' }, { 'retry-after': '1' }), json(201, { call_id: 'c2' })]);
  assert.equal((await second.client.calls.create({ agent_id: 'a1', to: '+1' })).call_id, 'c2');
  assert.equal(second.mock.calls.length, 2);
});

test('calls.get and calls.list', async () => {
  const { client, mock } = makeClient([json(200, { id: 'c1', status: 'ended' })]);
  assert.equal((await client.calls.get('c1')).status, 'ended');
  assert.deepEqual(at(mock.last), ['GET', '/agents/calls/c1']);

  await client.calls.list({ agent_id: 'a1', status: 'ended', date_from: '2026-12-01', limit: 10 });
  assert.deepEqual(at(mock.last), ['GET', '/agents/calls']);
  assert.deepEqual(query(mock.last), { agent_id: 'a1', status: 'ended', date_from: '2026-12-01', skip: '0', limit: '10' });
});

test('calls.wait polls until a terminal status', async () => {
  const { client, mock, sleeps } = makeClient([
    json(404, { detail: 'Call not found' }),
    json(200, { id: 'c1', status: 'ringing' }),
    json(200, { id: 'c1', status: 'in_progress' }),
    json(200, { id: 'c1', status: 'no_answer' }),
  ]);
  const call = await client.calls.wait('c1', { intervalMs: 1000 });
  assert.equal(call.status, 'no_answer');
  assert.equal(mock.calls.length, 4);
  assert.deepEqual(sleeps, [1000, 1000, 1000]);
});

test('calls.wait times out with the last record', async () => {
  const { client, sleeps } = makeClient([json(200, { id: 'c1', status: 'ringing' })]);
  await assert.rejects(client.calls.wait('c1', { timeoutMs: 3000, intervalMs: 1000 }), (err) => {
    assert.ok(err instanceof WaitTimeoutError);
    assert.equal(err.last.status, 'ringing');
    return true;
  });
  assert.deepEqual(sleeps, [1000, 1000, 1000]);
});

test('calls.wait passes other errors through', async () => {
  const { client } = makeClient([json(403, { detail: 'nope' })]);
  await assert.rejects(client.calls.wait('c1', { intervalMs: 1 }), (err) => err.status === 403);
});

// ── numbers and providers ─────────────────────────────────────────────────

test('numbers.list, search, buy, assign, release', async () => {
  const { client, mock } = makeClient([json(200, { items: [], purchase_enabled: true })]);
  await client.numbers.list();
  assert.deepEqual(at(mock.last), ['GET', '/agents/numbers']);

  await client.numbers.search({ country: 'IN', kind: 'Mobile', contains: '98', provider: 'plivo' });
  assert.deepEqual(at(mock.last), ['GET', '/agents/numbers/available']);
  assert.deepEqual(query(mock.last), { country: 'IN', kind: 'Mobile', contains: '98', provider: 'plivo' });
  await client.numbers.search();
  assert.deepEqual(query(mock.last), { country: 'US', kind: 'Local' });

  await client.numbers.buy({ number: '+14155550100', provider: 'twilio', agent_id: 'a1' });
  assert.deepEqual(at(mock.last), ['POST', '/agents/numbers']);
  assert.deepEqual(jsonBody(mock.last), { number: '+14155550100', provider: 'twilio', agent_id: 'a1' });

  await client.numbers.assign('n1', 'a2');
  assert.deepEqual(at(mock.last), ['PATCH', '/agents/numbers/n1']);
  assert.deepEqual(jsonBody(mock.last), { agent_id: 'a2' });
  await client.numbers.assign('n1', null);
  assert.deepEqual(jsonBody(mock.last), { agent_id: null });

  await client.numbers.release('n1');
  assert.deepEqual(at(mock.last), ['DELETE', '/agents/numbers/n1']);
});

test('telephony.providers', async () => {
  const body = { items: [{ id: 'plivo', can_buy: true }], purchase_enabled: false };
  const { client, mock } = makeClient([json(200, body)]);
  assert.deepEqual(await client.telephony.providers(), body);
  assert.deepEqual(at(mock.last), ['GET', '/agents/telephony/providers']);
});

// ── campaigns ─────────────────────────────────────────────────────────────

test('campaigns.create uploads the CSV and the settings as JSON', async () => {
  const { client, mock } = makeClient([json(201, { id: 'k1', status: 'draft' })]);
  const csv = new TextEncoder().encode('name,phone\nAsha,+919876543210\n');
  const settings = { name: 'Renewals', agent_id: 'a1', concurrency: 2, window: { start: '10:00', end: '18:00' } };
  await client.campaigns.create({ data: csv, filename: 'renewals.csv' }, settings);
  assert.deepEqual(at(mock.last), ['POST', '/agents/campaigns']);
  const form = mock.last.body;
  assert.ok(form instanceof FormData);
  assert.deepEqual(JSON.parse(form.get('settings')), settings);
  const file = form.get('file');
  assert.equal(file.name, 'renewals.csv');
  assert.equal(file.type, 'text/csv');
  assert.equal(await file.text(), 'name,phone\nAsha,+919876543210\n');
});

test('campaigns.createFromContacts / addContacts send JSON and the Idempotency-Key', async () => {
  const { client, mock } = makeClient([json(201, { id: 'k1', status: 'draft' })]);
  const contacts = [{ phone: '+919876543210', name: 'Asha', variables: { plan: 'gold' }, language: 'hi-IN' }];
  await client.campaigns.createFromContacts({ name: 'API', agent_id: 'a1' }, contacts, { idempotencyKey: 'order-77' });
  assert.deepEqual(at(mock.last), ['POST', '/agents/campaigns/json']);
  assert.equal(mock.last.headers['idempotency-key'], 'order-77');
  assert.deepEqual(jsonBody(mock.last), { name: 'API', agent_id: 'a1', contacts });

  await client.campaigns.addContacts('k1', [{ phone: '+919876543211' }], { defaultCountry: '+1' });
  assert.deepEqual(at(mock.last), ['POST', '/agents/campaigns/k1/contacts']);
  assert.equal(mock.last.headers['idempotency-key'], undefined);
  assert.deepEqual(jsonBody(mock.last), { contacts: [{ phone: '+919876543211' }], default_country: '+1' });

  await client.campaigns.abResults('k1');
  assert.deepEqual(at(mock.last), ['GET', '/agents/campaigns/k1/ab']);
  await client.campaigns.promote('k1', 'B');
  assert.deepEqual(at(mock.last), ['POST', '/agents/campaigns/k1/ab/promote']);
  assert.deepEqual(jsonBody(mock.last), { variant_id: 'B' });
});

test('campaigns.preview, get, list, action, contacts, delete', async () => {
  const { client, mock } = makeClient([json(200, { id: 'k1' })]);
  await client.campaigns.preview(new Uint8Array([1, 2]));
  assert.deepEqual(at(mock.last), ['POST', '/agents/campaigns/preview']);
  assert.equal(mock.last.body.get('file').name, 'contacts.csv');

  await client.campaigns.get('k1');
  assert.deepEqual(at(mock.last), ['GET', '/agents/campaigns/k1']);
  await client.campaigns.list({ status: 'running' });
  assert.deepEqual(query(mock.last), { status: 'running', skip: '0', limit: '50' });
  for (const action of ['start', 'pause', 'resume', 'cancel', 'skip-next']) {
    await client.campaigns.action('k1', action);
    assert.deepEqual(at(mock.last), ['POST', `/agents/campaigns/k1/${action}`]);
  }
  assert.throws(() => client.campaigns.action('k1', 'explode'), TypeError);
  await client.campaigns.contacts('k1', { status: 'failed' });
  assert.deepEqual(at(mock.last), ['GET', '/agents/campaigns/k1/contacts']);
  await client.campaigns.delete('k1');
  assert.deepEqual(at(mock.last), ['DELETE', '/agents/campaigns/k1']);
});

// ── live sessions ─────────────────────────────────────────────────────────

test('liveSessions.create mints a token, with optional variables', async () => {
  const minted = {
    ws_url: 'wss://api.example.test/api/v1/agents/a1/live',
    token: 'vm_lst_abc',
    expires_at: '2026-12-03T10:15:42Z',
    expires_in: 60,
    subprotocol: 'voicemint.live',
  };
  const { client, mock } = makeClient([json(201, minted)]);
  assert.deepEqual(await client.liveSessions.create('a1'), minted);
  assert.deepEqual(at(mock.last), ['POST', '/agents/a1/live-sessions']);
  assert.equal(mock.last.body, undefined);

  await client.liveSessions.create('a1', { variables: { name: 'Asha' } });
  assert.deepEqual(jsonBody(mock.last), { variables: { name: 'Asha' } });
});

test('liveSessions.create surfaces 404 for an unknown agent', async () => {
  const { client } = makeClient([json(404, { detail: 'Agent not found' })]);
  await assert.rejects(client.liveSessions.create('nope'), NotFoundError);
});
