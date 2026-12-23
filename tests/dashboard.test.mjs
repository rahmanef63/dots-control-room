// Run both served UI scripts in isolation. No storage, network or browser required.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { setImmediate as settle } from 'node:timers/promises';
import worker from '../dist/server/index.js';

const html = await (await worker.fetch(new Request('https://example.invalid/', {headers:{'oai-authenticated-user-id':'fixture-owner'}}), {OWNER_SITE_USER_ID:'fixture-owner'})).text();
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m => new vm.Script(m[1]));
assert.equal(scripts.length, 2);
const observed_at = '2026-06-17T17:09:08Z';
const localTime = value => new Intl.DateTimeFormat('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(value));
const states = ['running', 'idle', 'done', 'blocked', 'queued', 'done'];
const snapshot = {
  observed_at, coordinator: 'idle',
  agents: states.map((state, i) => ({
    state, slot: i + 1, task: 'fixture-task-' + (i + 1),
    report: {
      summary: 'fixture-summary-' + i, next_step: 'fixture-next-' + i,
      ...(i < 2 && { steps: [{ label: 'fixture-step', state: 'running' }] }),
      ...(i === 2 && { completed_at: '2026-06-17T16:40:17Z' }),
      ...(i === 5 && { completion_observed_at: '2026-06-17T16:50:19Z' }),
    },
  })),
  work: [{ title: 'fixture-work', note: 'fixture-note', state: 'blocked' }],
};
const record = { id: 'fixture-item', version: 'v1', title: 'fixture-title', note: 'fixture-draft', state: 'queued' };
const run = { id: 'fixture-run', title: 'fixture-session', created_at: observed_at, slots: snapshot.agents };
const event = { ...snapshot.agents[0], received_at: observed_at, seq: 1 };
const success = body => ({ ok: true, status: 200, json: async () => structuredClone(body) });

// Only the DOM operations used by dashboard rendering and button handlers.
// Read static controls from the page so missing IDs can't silently pass.
function dashboardDOM() {
  class Element extends EventTarget {
    constructor(tag) {
      super();
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.attrs = {};
      this.dataset = {};
      this.style = { setProperty() {} };
      this.value = this.text = '';
      this.open = this.hidden = this.disabled = false;
      this.scrollLeft = this.scrollTop = 0;
    }
    get textContent() { return this.text + this.children.map(n => n.textContent).join(''); }
    set textContent(s) { this.replaceChildren(); this.text = String(s); }
    get options() { return this.children; }
    get firstElementChild() { return this.children[0]; }
    get lastChild() { return this.children.at(-1); }
    get isConnected() { return root.contains(this); }
    append(...nodes) { for (const n of nodes) { n.parentElement = this; this.children.push(n); } }
    replaceChildren(...nodes) {
      for (const n of this.children) n.parentElement = null;
      this.children = [];
      this.text = '';
      if (this.tagName === 'SELECT') this.value = '';
      this.append(...nodes);
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    contains(n) { return !!n && (n === this || this.contains(n.parentElement)); }
    closest(selector) {
      if (selector === '[hidden]' && this.hidden || selector === '.screen' && this.className === 'screen') return this;
      return this.parentElement?.closest(selector);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    querySelectorAll(selector) {
      return descendants(this).filter(n => {
        if (selector === '[role=tab]') return n.attrs.role === 'tab';
        if (selector.includes('[data-trigger]')) return n.dataset.trigger || n.dataset.detailName;
        return n.tagName === selector.toUpperCase();
      });
    }
    focus() { doc.activeElement = this; }
    click() { this.onclick?.(); this.dispatchEvent(new Event('click')); }
    showModal() { this.open = true; }
    close() { this.open = false; setImmediate(() => this.dispatchEvent(new Event('close'))); }
    reset() { for (const n of descendants(this)) if (['INPUT', 'TEXTAREA'].includes(n.tagName)) n.value = ''; }
  }
  const root = new Element('html'), ids = {};
  let parent = root;
  const markup = html.slice(Math.max(html.lastIndexOf('</style>') + 8, html.lastIndexOf('<body>')), html.lastIndexOf('<script'));
  for (const [, close, tag, attrs] of markup.matchAll(/<(\/?)([\w-]+)([^>]*)>/g)) {
    if (close) { parent = parent.parentElement; continue; }
    const n = new Element(tag);
    for (const [, k, v] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) n.setAttribute(k, v);
    if (n.attrs.id) ids[n.id = n.attrs.id] = n;
    n.className = n.attrs.class;
    n.hidden = /\bhidden\b/.test(attrs);
    if (tag === 'option' && !parent.children.length) parent.value = n.attrs.value;
    parent.append(n);
    if (!['input', 'br', 'hr', 'img'].includes(tag)) parent = n;
  }
  const doc = Object.assign(new EventTarget(), {
    documentElement: root, getElementById: id => ids[id], createElement: tag => new Element(tag),
    querySelectorAll: s => root.querySelectorAll(s), querySelector: () => ({}),
  });
  return { doc, ids, root };
}
function descendants(node) { return node.children.flatMap(n => [n, ...descendants(n)]); }
function trigger(node, key) {
  const found = descendants(node).find(n => n.dataset.trigger === key);
  assert.ok(found, 'missing trigger ' + key);
  return found;
}

async function dashboard(storage = new Map(), data = snapshot, browserDefaults = false, streamTesting = false) {
  // The original regression suite asserts Indonesian labels. Test the English default separately.
  if(!browserDefaults&&!storage.has('dots.control-room.language'))storage.set('dots.control-room.language','id');
  const { doc, ids, root } = dashboardDOM();
  const clock = { now: Date.parse(observed_at) + 120000 };
  const routes = {
    '/api/status': success(data),
    '/api/history': success({ items: data ? [data] : [], cursor: null }),
    '/api/work': success({ items: [record] }),
    '/api/agent-runs': success({ runs: [run] }),
    '/api/agent-runs/fixture-run': success({ run, events: [event] }),
    '/api/agent-runs/tasks/1': success({ tasks: [{ ...run, task: 'fixture-assignment', event }] }),
  };
  const channels=[],timers=new Map();let serial=0;
  class FakeEventSource extends EventTarget {
    constructor(url){super();assert.equal(url,'/api/live');channels.push(this);}
    close(){this.closed=true;}
    send(type,data){this.dispatchEvent(Object.assign(new Event(type),{data:JSON.stringify(data)}));}
  }
  const advance=ms=>{
    clock.now+=ms;
    for(const [key,timer] of [...timers])if(timer.at<=clock.now){timers.delete(key);timer.callback();}
  };
  const window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget(), ...(streamTesting?{EventSource:FakeEventSource}:{}) });
  const ctx = vm.createContext({
    window, document: doc, navigator: { onLine: true }, AbortSignal, queueMicrotask,
    setInterval() {}, EventSource: FakeEventSource,
    clearTimeout:streamTesting?(key=>timers.delete(key)):clearTimeout,
    setTimeout:streamTesting?((callback,ms)=>{const key=++serial;timers.set(key,{callback,at:clock.now+ms});return key;}):setTimeout,
    Date: class extends Date { static now() { return clock.now; } },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    fetch: async (path, { method = 'GET' } = {}) => {
      assert.equal(method, 'GET');
      assert.ok(Object.hasOwn(routes, path), 'unexpected read ' + path);
      return routes[path];
    },
  });
  for (const script of scripts) script.runInContext(ctx);
  await settle();
  return { ids, root, routes, clock, doc, channels, advance, evaluate: source => vm.runInContext(source, ctx) };
}

test('Table and Kanban share slots, local timestamps, and the saved view', async () => {
  const prefs = new Map();
  const { ids } = await dashboard(prefs);
  const checkView = (ui, board) => {
    assert.equal(ui.agentTableView.hidden, board);
    assert.equal(ui.agentBoard.hidden, !board);
    assert.equal(ui.viewKanban.getAttribute('aria-pressed'), String(board));
    assert.equal(ui.viewTable.getAttribute('aria-pressed'), String(!board));
  };
  checkView(ids, false);
  ids.viewKanban.click();
  checkView((await dashboard(prefs)).ids, true);
  ids.viewTable.click();
  checkView((await dashboard(prefs)).ids, false);
  for (let slot = 0; slot <= 6; slot++) {
    const row = trigger(ids.agents, 'agent:' + slot).parentElement.parentElement;
    const card = trigger(ids.agentBoard, 'kanban:' + slot);
    assert.equal(row.dataset.state, card.dataset.state);
    for (const item of [row, card]) {
      if (slot) assert.ok(item.textContent.includes('fixture-task-' + slot));
      assert.ok(item.textContent.includes(localTime(observed_at)));
      if (slot === 3) assert.ok(item.textContent.includes(localTime(snapshot.agents[2].report.completed_at)));
      if (slot === 6) assert.ok(item.textContent.includes('Teramati '+localTime(snapshot.agents[5].report.completion_observed_at)));
    }
  }
});

test('an idle agent cannot have an active count from a previous step', async () => {
  const { ids } = await dashboard();
  assert.match(trigger(ids.agentBoard, 'kanban:1').textContent, /1\s+Aktif/i);
  assert.doesNotMatch(trigger(ids.agentBoard, 'kanban:2').textContent, /\d+\s+Aktif/i);
});

test('crossing the two-minute limit marks all steps as historical', async () => {
  const { ids, evaluate, clock } = await dashboard();
  ids.viewKanban.click();
  trigger(ids.agentBoard, 'kanban:1').click();
  await settle();
  assert.match(ids.sheetBody.textContent, /fixture-assignment/);
  clock.now++;
  evaluate('draw()');
  const card = trigger(ids.agentBoard, 'kanban:1');
  assert.equal(card.dataset.state, 'unknown');
  assert.match(card.textContent, /Terakhir:?\s+Bekerja/i);
  assert.equal(card.textContent.match(/Terakhir:/gi)?.length, 1);
  for (const section of [ids.agentBoard, ids.agents, ids.sheetBody]) {
    assert.doesNotMatch(section.textContent, /\d+\s+Aktif/i);
    assert.ok(!descendants(section).some(n => n.getAttribute('aria-current') === 'step'));
  }
});

for (const mode of ['expired', 'unknown']) {
  test(mode + ' snapshot shows a single populated unknown column', async () => {
    const data = structuredClone(snapshot);
    if (mode === 'unknown') {
      data.coordinator = 'unknown';
      for (const agent of data.agents) agent.state = 'unknown';
    }
    const { ids, evaluate, clock } = await dashboard(new Map(), data);
    if (mode === 'expired') {
      ids.agentBoard.scrollLeft = 220;
      clock.now++;
      evaluate('draw()');
    }
    const columns = ids.agentBoard.children;
    assert.match(columns[0].getAttribute('aria-label'), /^Belum diketahui/);
    assert.equal(columns.length, 1);
    assert.equal(ids.agentBoard.scrollLeft, 0);
    assert.equal(descendants(columns[0]).filter(n => n.dataset.state === 'unknown').length, 7);
  });
}

// Look at all attached nodes including hidden panels, form fields and attributes.
function assertCleared({ ids, root, evaluate }) {
  const leaked = new Set();
  for (const n of descendants(root)) {
    if (!JSON.stringify([n.text, n.value, n.title, n.attrs, n.dataset]).includes('fixture-')) continue;
    let parent = n;
    while (parent.parentElement && !parent.id) parent = parent.parentElement;
    leaked.add(parent.id || n.tagName);
  }
  assert.deepEqual([...leaked], [], 'private content remains in the listed elements');
  assert.equal(evaluate('opener == null && last == null && !logs.size && editing == null'), true);
  assert.equal(ids.sheet.open, false);
  assert.equal(ids.workEditor.open, false);
  if (ids.archiveDialog) assert.equal(ids.archiveDialog.open, false);
  assert.equal(ids.agents.children.length, 0);
  assert.ok(!descendants(ids.agentBoard).some(n => n.dataset.trigger));
}

async function populated() {
  const app = await dashboard();
  const { ids } = app;
  ids['tab-logs'].click();
  await settle();
  assert.match(ids['direct-events'].textContent, /fixture-task/);
  assert.ok(ids.history.children.length);
  ids['tab-work'].click();
  await settle();
  trigger(ids.managedWork, 'managed-edit:fixture-item').click();
  assert.equal(ids.workNote.value, record.note);
  ids.cancelWork.click();
  assert.match(ids.attentionItems.textContent, /fixture-/);
  return app;
}

test('status denial clears work details, opener, attention, forms and hidden lists', async () => {
  const app = await populated();
  trigger(app.ids.work, 'work:fixture-work:0').click();
  assert.match(app.ids.sheetTitle.textContent, /fixture-work/);
  assert.match(app.ids.sheetBody.textContent, /fixture-note/);
  app.routes['/api/status'] = { status: 403 };
  await app.evaluate('refresh(true)');
  assertCleared(app);
});

test('a redirected history request clears the open archive confirmation', async () => {
  const app = await populated();
  trigger(app.ids.managedWork, 'managed-archive:fixture-item').click();
  assert.match((app.ids.archiveDialog || app.ids.workFeedback).textContent, /fixture-title/);
  app.routes['/api/history'] = { redirected: true };
  await app.evaluate('history()');
  assertCleared(app);
});

for (const [path, action] of [['/api/work', 'loadWork(true)'], ['/api/agent-runs', 'directDisplay()']]) {
  test(path + ' denial also clears the open editor and other tabs', async () => {
    const app = await populated();
    if (path === '/api/agent-runs') {
      app.ids['tab-logs'].click();
      await settle();
    } else {
      trigger(app.ids.managedWork, 'managed-edit:fixture-item').click();
    }
    app.routes[path] = { status: 401 };
    await app.evaluate(action);
    assertCleared(app);
  });
}

test('older status, work, direct and assignment responses cannot undo a denial', async () => {
  const app = await dashboard();
  const { ids, routes, evaluate } = app;
  const release = [];
  for (const path of ['/api/status', '/api/work', '/api/agent-runs', '/api/agent-runs/tasks/1']) {
    const saved = routes[path];
    routes[path] = new Promise(resolve => release.push(() => resolve(saved)));
  }
  const pending = evaluate('refresh(true)');
  ids['tab-work'].click();
  ids['tab-logs'].click();
  ids['tab-agents'].click();
  trigger(ids.agents, 'agent:1').click();
  await settle();
  const history = routes['/api/history'];
  routes['/api/history'] = { status: 401 };
  await evaluate('history()');
  routes['/api/history'] = history; // A second denial could mask a stale status repaint.
  for (const resume of release) resume();
  await pending;
  await settle();
  assertCleared(app);
  // A deliberate retry is allowed. It must not revive the previous sheet.
  routes['/api/status'] = success(snapshot);
  ids.refresh.click();
  await settle();
  assert.match(ids.agentBoard.textContent, /fixture-task/);
  assert.equal(ids.sheet.open, false);
  assert.doesNotMatch(ids.sheetBody.textContent, /fixture-/);
});

test('a failed archive filter never offers active work actions, and retry clears the error', async () => {
  const { ids, routes, evaluate } = await dashboard();
  ids['tab-work'].click();
  await settle();
  assert.match(ids.managedWork.textContent, /fixture-title/);
  const path = '/api/work?archived=1';
  routes[path] = { status: 503 };
  ids.showArchived.checked = true;
  ids.showArchived.onchange();
  assert.doesNotMatch(ids.managedWork.textContent, /fixture-title|Arsipkan/);
  await settle();
  assert.match(ids.workFeedback.textContent, /belum bisa dimuat/);
  routes[path] = success({ items: [{ ...record, title: 'Archived item', archived_at: observed_at }] });
  await evaluate('loadWork()');
  assert.match(ids.managedWork.textContent, /Archived item.*Pulihkan/);
  assert.doesNotMatch(ids.workFeedback.textContent, /belum bisa dimuat/);
});

test('changing sessions clears earlier events and ignores late results', async () => {
  const { ids, routes, evaluate } = await dashboard();
  const other = { ...run, id: 'other', title: 'Other session', slots: [{ slot: 1, task: 'Other task' }] };
  routes['/api/agent-runs'] = success({ runs: [run, other] });
  ids['tab-logs'].click();
  await settle();
  const list = ids['direct-events'], select = ids['direct-run-select'];
  assert.match(list.textContent, /fixture-task/);
  const choose = id => { select.value = id; select.dispatchEvent(new Event('change')); };
  routes['/api/agent-runs/other'] = { status: 503 };
  choose('other');
  assert.equal(list.children.length, 0);
  await settle();
  assert.equal(list.children.length, 0);
  assert.match(ids['direct-note'].textContent, /belum bisa dimuat/);
  routes['/api/agent-runs/other'] = success({ run: other, events: [event] });
  await evaluate('directDisplay()');
  assert.match(list.textContent, /Other task/);
  let release;
  routes['/api/agent-runs/fixture-run'] = new Promise(resolve => { release = resolve; });
  choose(run.id);
  await settle();
  choose('other');
  await settle();
  assert.match(list.textContent, /Other task/);
  release(success({ run, events: [event] }));
  await settle();
  assert.match(list.textContent, /Other task/);
  assert.doesNotMatch(list.textContent, /fixture-task/);
});

test('missing first snapshot preserves row order when the coordinator reports', async () => {
  const { ids, routes, evaluate } = await dashboard(new Map(), null);
  assert.doesNotMatch(ids.agentBoard.textContent, /\d+\s+Aktif/i);
  routes['/api/status'] = success(snapshot);
  await evaluate('refresh(true)');
  const order = descendants(ids.agents).map(n => n.dataset.trigger).filter(Boolean);
  assert.deepEqual(order, Array.from({ length: 7 }, (_, i) => 'agent:' + i));
});

test('Arrow/Home navigation and Escape recover the newly rendered card', async () => {
  const { ids, clock, evaluate } = await dashboard();
  assert.equal(ids['screen-chat'].hidden, false);
  ids['tab-agents'].click();
  await settle();
  const key = (node, value) => node.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: value }));
  key(ids.viewTable, 'ArrowRight');
  assert.equal(ids.agentBoard.hidden, false);
  trigger(ids.agentBoard, 'kanban:1').click();
  await settle();
  clock.now++;
  evaluate('draw()');
  ids.sheet.dispatchEvent(new Event('cancel', { cancelable: true }));
  await settle();
  assert.equal(ids.sheet.open, false);
  assert.equal(evaluate('document.activeElement.dataset.trigger'), 'kanban:1');
  key(ids.viewKanban, 'Home');
  assert.equal(ids.agentTableView.hidden, false);
  key(ids['tab-agents'], 'End');
  assert.equal(ids['screen-logs'].hidden, false);
  key(ids['tab-logs'], 'Home');
  assert.equal(ids['screen-chat'].hidden, false);
  assert.equal(ids['screen-agents'].hidden, true);
});

test('a live clear takes precedence over an earlier in-flight status poll', async () => {
  const { ids, routes, evaluate } = await dashboard();
  let release;
  routes['/api/status'] = new Promise(resolve => { release = resolve; });
  const loading = evaluate('refresh()');
  evaluate('apply(null);draw()');
  release(success(snapshot));
  await loading;
  assert.doesNotMatch(ids.agentBoard.textContent, /fixture-task|\d+\s+Aktif/);
  assert.equal(evaluate('last'), null);
});

test('automatic work polling cannot starve a slow current read', async () => {
  const { ids, routes, evaluate } = await dashboard();
  let release, reads = 0;
  const delayed = new Promise(resolve => { release = resolve; });
  Object.defineProperty(routes, '/api/work', { get() { reads++; return delayed; } });
  ids['tab-work'].click();
  const pending = [evaluate('loadWork()'), evaluate('loadWork()')];
  release(success({ items: [record] }));
  await Promise.all(pending);
  await settle();
  assert.equal(reads, 1);
  assert.match(ids.managedWork.textContent, /fixture-title/);
});

test('a backgrounded tab ages its cards immediately on return, before network recovery', async () => {
  const { ids, routes, clock, doc } = await dashboard();
  ids.viewKanban.click();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  clock.now += 900000;
  let release;
  routes['/api/status'] = new Promise(resolve => { release = resolve; });
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.doesNotMatch(ids.agentBoard.textContent, /\d+\s+Aktif/);
  assert.equal(ids.agentBoard.children.length, 1);
  release(success(snapshot));
  await settle();
});

test('drawer, side sheet and motion preferences use the same accessible close path', async () => {
  for (const [mobile, reduced, paused] of [[true,false,false],[false,false,false],[true,true,false],[false,false,true]]) {
    const storage = new Map([['dots.control-room.pause-motion', paused ? '1' : '0']]);
    const { ids, evaluate } = await dashboard(storage);
    ids['tab-agents'].click();
    await settle();
    evaluate('reducedMotion.matches=' + reduced);
    evaluate('window.matchMedia=()=>({matches:' + mobile + '})');
    const frames = [];
    ids.sheet.animate = (keyframes) => {
      frames.push(keyframes);
      const animation = { cancel() {} };
      queueMicrotask(() => animation.onfinish());
      return animation;
    };
    trigger(ids.agents, 'agent:1').click();
    await settle();
    assert.ok(ids.sheet.open);
    ids.closeSheet.click();
    await Promise.resolve(); // Finish the animated close before the queued native close event.
    await settle();
    assert.equal(ids.sheet.open, false);
    assert.equal(evaluate('document.activeElement.dataset.trigger'), 'agent:1');
    if (reduced || paused) assert.equal(frames.length, 0);
    else {
      assert.equal(frames.length, 2);
      assert.equal(frames[0][0].transform, mobile ? 'translateY(100%)' : 'translateX(100%)');
      assert.equal(frames[1].at(-1).transform, frames[0][0].transform);
    }
  }
});

test('only a current running agent can have a running step, and evidence is plain text', async () => {
  const data = structuredClone(snapshot);
  const marker = '<img src=x onerror="fixture-marker">';
  for (const item of data.agents) {
    item.report.summary = '';
    item.report.steps = [
      { label:'Check', state:'done', result:marker },
      { label:'Run', state:'running' },
      { label:'Wait', state:'queued' },
      { label:'Review', state:'blocked' },
    ];
  }
  const { ids } = await dashboard(new Map(), data);
  for (const { slot, state } of data.agents) {
    const card = trigger(ids.agentBoard, 'kanban:' + slot);
    assert.ok(card.textContent.includes(marker));
    assert.equal(/1\s+Aktif/.test(card.textContent), state === 'running');
    for (const label of ['1 Selesai','1 Menunggu','1 Terhambat']) assert.ok(card.textContent.includes(label));
    assert.equal(card.querySelectorAll('img').length, 0);
  }
  assert.ok(ids.agents.textContent.includes(marker));
});


// Reported metadata and the sanitized debug view use only synthetic fixtures.
test('model, effort and MCP lists come from distinct, explicit report fields', async () => {
  const { evaluate } = await dashboard();
  const meta = r => structuredClone(evaluate('reportMeta(' + JSON.stringify(r) + ')'));
  const absent = 'Belum dilaporkan';
  const used = { label: 'MCP digunakan', state: 'done', result: 'GitHub, Sites' };
  const available = { label: 'MCP tersedia', state: 'done', result: 'Library' };
  assert.deepEqual(meta({ model: 'GPT-6.3 Astra', reasoning_effort: 'max', steps: [available, used] }), {
    model: 'GPT-6.3 Astra', effort: 'max', used: 'GitHub, Sites', available: 'Library',
  });
  assert.equal(meta({ steps: [available] }).used, absent);
  assert.equal(meta({ steps: [used] }).available, absent);
  for (const r of [
    {},
    { model: 'fixture@example.invalid', reasoning_effort: 'fixture-effort' },
    { summary: 'GPT-6.3 Astra max. MCP digunakan: GitHub', next_step: 'MCP tersedia: Library', tools: ['Sites'] },
    { steps: [{ ...used, label: 'MCP digunakan nanti' }, { ...available, label: 'Bukan MCP tersedia' }] },
    { steps: [{ ...used, state: 'running' }, { ...available, state: 'blocked' }] },
    { steps: [{ ...used, result: 'fixture-private-tool' }, { ...available, result: 'fixture@example.invalid' }] },
  ]) {
    assert.deepEqual(meta(r), { model: absent, effort: absent, used: absent, available: absent });
  }
});

const debugRunId = '11111111-1111-4111-8111-111111111111';
const forbiddenDebug = /fixture-|example\.invalid|private-tool|raw_reasoning|Bearer |private_input|test-secret|Untrusted Name/i;
function debugOutput(app) {
  const { debugPanel, debugRows } = app.ids;
  debugPanel.open = true;
  app.evaluate('drawDebug()');
  // Check hidden text and attributes as well as the visible row labels.
  for (const n of [debugRows, ...descendants(debugRows)]) {
    assert.doesNotMatch(JSON.stringify([n.text, n.value, n.attrs, n.dataset, n.title]), forbiddenDebug);
  }
  return debugRows.textContent;
}
async function debugFixture() {
  const data = structuredClone(snapshot);
  const item = data.agents[0];
  Object.assign(item.report, {
    model: 'Untrusted Name', input: 'private_input', raw_reasoning: 'fixture-reasoning',
    summary: 'fixture-summary@example.invalid', next_step: 'Bearer test-secret',
    steps: [{ label: 'fixture-step', state: 'done', result: 'private-tool' }],
  });
  const app = await dashboard(new Map(), data);
  const session = { ...run, id: debugRunId, slots: data.agents };
  app.routes['/api/agent-runs'] = success({ runs: [session] });
  app.routes['/api/agent-runs/' + debugRunId] = success({
    run: session, events: [{ ...event, ...item, source: 'agent_direct' }],
  });
  app.ids['tab-logs'].click();
  await settle();
  assert.match(app.ids['direct-events'].textContent, /fixture-task/);
  app.routes['/api/status'] = {
    ok: false, status: 503, statusText: 'fixture-server-error',
    json: async () => ({ error: 'fixture-error', message: 'Bearer test-secret' }),
  };
  await app.evaluate('refresh(true)');
  return app;
}

test('debug displays safe timestamps, agent, state and error codes without raw payloads', async () => {
  const app = await debugFixture();
  const text = debugOutput(app);
  assert.match(text, /\d{2}[.:]\d{2}[.:]\d{2}\s*lokal/);
  assert.match(text, /Subagen 1/);
  assert.match(text, /Laporan agen|Pembaruan status|Status berubah/);
  assert.match(text, /Kiriman langsung/);
  assert.match(text, /Bekerja|running/i);
  assert.match(text, /HTTP 503/);
  assert.ok(text.includes(debugRunId), 'the direct event must carry its valid run UUID');
});

test('denial purges debug history and errors, including pending success and failure responses', async () => {
  const app = await debugFixture();
  const { routes, evaluate, ids } = app;
  assert.match(debugOutput(app), /503/);
  let finishStatus, finishWork;
  routes['/api/status'] = new Promise(resolve => { finishStatus = resolve; });
  routes['/api/work'] = new Promise(resolve => { finishWork = resolve; });
  const pending = [evaluate('refresh(true)'), evaluate('loadWork(true)')];
  routes['/api/history'] = { status: 401 };
  await evaluate('history()');
  const privateHistory = /50[23]|Subagen 1|11111111-1111-4111|\d{2}[.:]\d{2}[.:]\d{2}\s*lokal/;
  assert.doesNotMatch(ids.debugRows.textContent, privateHistory);
  finishStatus(success(snapshot));
  finishWork({ status: 502, statusText: 'fixture-late-failure' });
  await Promise.all(pending);
  await settle();
  assertCleared(app);
  assert.doesNotMatch(debugOutput(app), privateHistory);
});

test('debug compares snapshots in time order and ignores unreported MCP and invalid correlation text', async () => {
 const app=await dashboard();
 const {ids, evaluate,routes}=app;
 const prior=structuredClone(snapshot);
 prior.observed_at='2026-06-17T17:04:01Z';
 prior.agents[0].state='queued';
 routes['/api/history']=success({items:[snapshot,prior],cursor:null});
 await evaluate('history()');
 ids.debugKind.value='change';
 const text=debugOutput(app);
 assert.match(text,/Status berubah dari Menunggu/);
 assert.match(text,/Bekerja/);
 assert.equal(ids.debugRows.children.length,1);
 ids.debugKind.value='issues';
 evaluate("recordIssue('/api/work?note=fixture-private-tool',502,'fixture@example.invalid')");
 assert.match(debugOutput(app),/HTTP 502/);
 assert.equal(evaluate('correlation("Bearer test-secret")'), '');
 assert.equal(evaluate('correlation("'+debugRunId+'")'),debugRunId);
});

test('an unconfigured browser starts in English and never invents a model, effort or MCP usage', async () => {
  const { ids, evaluate, doc } = await dashboard(new Map(), snapshot, true);
  assert.equal(doc.documentElement.lang,'en');
  assert.equal(ids.language.value,'en');
  assert.equal(ids.agentHealth.textContent, '1 of 6 subagents working');
  assert.match(trigger(ids.agentBoard,'kanban:1').textContent,/Working/);
  assert.equal(evaluate("reportMeta({}).model"),'Not reported');
  assert.equal(evaluate("reportMeta({}).effort"),'Not reported');
  assert.equal(evaluate("reportMeta({steps:[{label:'MCP available',state:'done',result:'Sites'}]}).used"),'Not reported');
  for(const label of ['MCP used','MCP digunakan']){
    assert.equal(evaluate("reportMeta({steps:[{label:'"+label+"',state:'done',result:'GitHub, Sites'}]}).used"),'GitHub, Sites');
  }
  ids.connectionDetail.click();
  assert.match(ids.sheetBody.textContent, /Preferred effortMax when available/);
  assert.doesNotMatch(ids.sheetBody.textContent,/GPT-|GitHub|Google Drive/);
});

test('language switching preserves view, user content and unsaved notes, including text identical to labels',async () => {
  const storage = new Map(), data=structuredClone(snapshot);
  data.agents[0].task='Catatan';
  const {ids,doc,evaluate}=await dashboard(storage,data,true);
  ids.viewKanban.click();
  ids['tab-work'].click();
  await settle();
  ids.workTitle.value='Catatan';
  ids.workNote.value='Working';
  ids.workForm.dispatchEvent(new Event('input'));
  ids.language.value='id';ids.language.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(doc.documentElement.lang,'id');
  assert.equal(storage.get('dots.control-room.language'),'id');
  assert.equal(ids.agentHealth.textContent,'1 dari 6 subagen bekerja');
  assert.equal(ids.agentBoard.hidden,false);
  assert.ok(trigger(ids.agentBoard,'kanban:1').textContent.includes('Catatan'));
  assert.equal(ids.workTitle.value,'Catatan');assert.equal(ids.workNote.value,'Working');assert.equal(evaluate('formDirty'),true);
  assert.equal((await dashboard(storage,data,true)).ids.language.value,'id');
  ids.language.value='en';ids.language.dispatchEvent(new Event('change'));await settle();
  assert.equal(doc.documentElement.lang,'en');
  assert.equal(ids.workTitle.value,'Catatan');assert.equal(ids.workNote.value,'Working');
  assert.ok(trigger(ids.agentBoard,'kanban:1').textContent.includes('Catatan'));
  assert.equal(evaluate("reportMeta({model:'GPT-6.2 Astra',reasoning_effort:'high'}).effort"),'high');
  assert.ok(!JSON.stringify([...storage]).includes('Catatan'));
});

test('changing language after access denial cannot restore a report from an earlier session',async () => {
  const app=await debugFixture();
  app.routes['/api/status']={status:403};
  await app.evaluate('refresh(true)');
  app.ids.language.value='en';app.ids.language.dispatchEvent(new Event('change'));
  await settle();
  assert.equal(app.ids.agentHealth.textContent,'Access restricted');
  assert.equal(app.ids.debugRows.children.length,0);
  assert.equal(app.ids.agentBoard.children.length,0);
  assert.equal(app.ids.sheetBody.textContent,'');
  assert.equal(app.ids.sheetTitle.textContent,'Details');
  assert.equal(app.ids.debugPanel.hidden,true);
});

test('short Astra identifiers are accepted without treating the name as evidence of effort', async () => {
  const {evaluate}=await dashboard(new Map(),snapshot,true);
  assert.equal(evaluate("reportMeta({model:'Astra 6.2'}).model"),'Astra 6.2');
  assert.equal(evaluate("reportMeta({model:'Astra 6.2'}).effort"),'Not reported');
  assert.equal(evaluate("reportMeta({model:'Astra 6.2 private'}).model"),'Not reported');
  assert.equal(evaluate("reportMeta({model:'Astra 6.2',reasoning_effort:'max'}).effort"),'max');
  assert.equal(evaluate("reportMeta({model:'Astra-6.3',reasoning_effort:'medium'}).model"),'Astra-6.3');
});

// Simulated transport; the actual Worker/DOM scripts run, but no network or wait.
test('silent stream expires, polls and reconnects once; a late channel cannot overwrite state', async () => {
  const app=await dashboard(new Map(), snapshot, false, true);
  const {ids, routes, evaluate, clock, channels, advance}=app;
  const fresh={...snapshot,observed_at:new Date(clock.now).toISOString()};
  const first=channels[0];assert.ok(first);
  first.send('pulse',{});assert.equal(evaluate('connected'),false);
  first.send('snapshot',fresh);assert.equal(evaluate('connected'),true);
  const draft='unfinished draft';ids.cmdInput.value=draft;
  let reads=0,release;
  Object.defineProperty(routes,'/api/status',{configurable:true,get(){reads++;return new Promise(ok=>{release=ok})}});
  advance(20000);
  assert.equal(first.closed,true);assert.equal(evaluate('connected'),false);
  assert.equal(evaluate('fail'),true);assert.equal(reads,1);
  assert.equal(trigger(ids.agentBoard,'kanban:1').dataset.state,'unknown');
  assert.equal(evaluate('last.observed_at'),fresh.observed_at);
  first.send('snapshot',{...fresh,observed_at:new Date(clock.now).toISOString(),coordinator:'done'});
  assert.equal(evaluate('last.coordinator'),'idle');
  release(success(fresh));await settle();
  assert.equal(evaluate('fail'),false);
  assert.equal(ids.cmdInput.value,draft);
  advance(15000);
  assert.equal(channels.length,2);
  channels[1].send('snapshot',fresh);
  assert.equal(evaluate('connected'),true);
  // Stop the synthetic timers.
  evaluate('stopStream()');
});

test('malformed nested snapshots never poison a valid feed, status poll or history', async () => {
  const app=await dashboard(new Map(),snapshot,false,true);
  const {ids,routes,evaluate,clock,channels}=app;
  const current={...snapshot,observed_at:new Date(clock.now).toISOString()};
  channels[0].send('snapshot',current);
  await settle();
  const malformed=structuredClone(current);
  malformed.observed_at=new Date(clock.now+1).toISOString();
  malformed.agents[0].report.steps=[null];
  routes['/api/status']=success(malformed);
  channels[0].send('snapshot',malformed);
  await settle();
  assert.equal(channels[0].closed,true);
  assert.equal(evaluate('last.observed_at'),current.observed_at);
  assert.equal(evaluate('last.agents[0].report.steps[0].label'),'fixture-step');
  assert.equal(trigger(ids.agentBoard,'kanban:1').dataset.state,'unknown');
  routes['/api/history']=success({items:[malformed],cursor:null});
  await evaluate('history()');
  assert.equal(evaluate('logs.has('+JSON.stringify(malformed.observed_at)+')'),false);
  assert.equal(evaluate('historyError'),true);
  evaluate('stopStream()');
});

test('pulse without first snapshot cannot prevent fallback; denial stops retries', async () => {
 const {channels,evaluate,routes,advance}=await dashboard(new Map(),snapshot,false,true);
 routes['/api/status']={status:403};
 channels[0].send('pulse',{});advance(10000);
 channels[0].send('pulse',{});advance(10000);
 await settle();
 assert.equal(channels[0].closed,true);assert.equal(evaluate('denied'),true);
 assert.equal(evaluate('last'),null);advance(60000);
 assert.equal(channels.length,1);
});
