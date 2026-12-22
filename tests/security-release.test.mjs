import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { fixtureDB, fixtureSnapshot } from './sqlite-fixture.mjs';

// Local Worker + in-memory SQLite only. These markers are synthetic, never credentials.
const omitted = 'SYNTHETIC-OMITTED-EXTRA-FIELD';
const allowed = 'Synthetic contact: rehearsal@example.invalid';
const logHeader = { 'x-control-room-log': '1' };

function fixture(t) {
  const DB = fixtureDB();
  t.after(() => DB.close());
  const owner = 'release-fixture-owner';
  function call(path, { body, headers, method = body === undefined ? 'GET' : 'POST' } = {}) {
    const h = new Headers(headers);
    h.set('oai-authenticated-user-id', owner);
    if (body !== undefined) h.set('content-type', 'application/json');
    return worker.fetch(new Request('https://example.invalid' + path, {
      method, headers: h, body: body === undefined ? undefined : JSON.stringify(body),
    }), { DB, OWNER_SITE_USER_ID: owner });
  }
  return { DB, call };
}

test('only supported report fields are stored; permitted free text is not redacted', async t => {
  const { DB, call } = fixture(t);
  const snap = fixtureSnapshot('2020-01-01T00:00:00.000Z');
  snap.coordinator_report = { summary: allowed, raw_payload: omitted };
  snap.agents[0].report = { next_step: allowed, raw_payload: omitted,
    steps: [{ label: 'Check', state: 'done', result: allowed, unknown_detail: omitted }] };
  snap.work[0].note = allowed;
  snap.work[0].raw_payload = omitted;
  const saved = await call('/api/status', {
    body: snap, headers: { 'x-control-room-update': 'checkpoint' },
  });
  assert.equal(saved.status, 200);
  for (const path of ['/api/status', '/api/history']) {
    const response = await call(path);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.equal(body.includes(allowed), true);
    assert.equal(body.includes(omitted), false);
  }
  const stored = await DB.batch([
    DB.prepare('SELECT coordinator_report FROM snapshots'),
    DB.prepare('SELECT report_json FROM snapshot_agents'),
    DB.prepare('SELECT note FROM snapshot_work'),
  ]);
  for (const group of stored) {
    assert.equal(JSON.stringify(group.results).includes(allowed), true);
    assert.equal(JSON.stringify(group.results).includes(omitted), false);
  }
});

test('ticket expiry stops new reports without erasing previously stored evidence', async t => {
  const { DB, call } = fixture(t);
  const creation = await call('/api/agent-runs', {
    headers: logHeader, body: { title: 'Release drill', tasks: ['Review example'] },
  });
  assert.equal(creation.status, 201);
  const { run, tickets } = await creation.json();
  const runPath = '/api/agent-runs/' + run.id;
  const headers = { ...logHeader, 'x-control-room-agent-ticket': tickets[0].ticket };
  const body = { slot: 1, seq: 1, state: 'done',
    report: { summary: allowed, raw_payload: omitted } };
  assert.equal((await call(runPath + '/reports', { headers, body })).status, 201);

  // Only the ephemeral SQLite fixture is advanced to an expired state.
  await DB.prepare('UPDATE runs SET expires_at=? WHERE id=?')
    .bind('2000-01-01T00:00:00.000Z', run.id).run();
  assert.equal((await call(runPath + '/reports', {
    headers, body: { ...body, seq: 2 },
  })).status, 410);
  const detail = await call(runPath);
  assert.equal(detail.status, 200);
  const value = await detail.json();
  assert.equal(value.events.length, 1);
  assert.equal(value.events[0].report.summary, allowed);
  assert.equal(JSON.stringify(value).includes(omitted), false);
  assert.equal(JSON.stringify(value).includes(tickets[0].ticket), false);
});
