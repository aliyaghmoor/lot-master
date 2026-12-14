// End-to-end test: runs the real Worker in wrangler's local runtime against a fake Claude API.
// Needs Node 22+. Costs nothing. "node test.mjs --serve" keeps it running with the page on :8797.
import http from 'node:http';
import fs from 'node:fs';
import { spawn, execSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

import { parseCars } from './src/inventory.js';
import { findCars, findCarsTool, hasFeature, listText, matchText } from './src/search.js';

const CARS = fs.readFileSync('../cars.js', 'utf8');
const stock = CARS.match(/"stock": ?"([^"]+)"/)[1];
const { cars } = parseCars(CARS);

// The search itself: compare with plain filters written separately, and prove that no car disappears.
{
  const ids = l => l.map(c => c.stock).sort().join();
  const same = (input, plain) => assert.equal(ids(findCars(cars, input).cars), ids(cars.filter(plain)), JSON.stringify(input));
  same({}, () => true);
  same({ makes: ['Toyota', 'Lexus'] }, c => c.make === 'Toyota' || c.make === 'Lexus');
  same({ bodies: ['SUV'], carfax: ['clean'], max_price: 40000 }, c => /SUV|Crossover/.test(c.body) && c.status === 'clean' && c.price && c.price <= 40000);
  same({ exterior: ['gray'] }, c => /gr[ae]y/i.test(c.ext));
  same({ min_claim: 10000 }, c => (c.cf?.maxAmount ?? 0) >= 10000);
  same({ max_km: '40000', one_owner: 'true' }, c => c.km > 0 && c.km <= 40000 && c.cf && (c.cf.oneOwnerBadge || c.cf.owners === 1));
  same({ text: ['burmester'] }, c => /burmester/i.test([c.title, ...c.features.filter(f => !/optional|not available/i.test(f))].join()));
  const raw = c => [c.title, ...c.features.filter(f => !/not available/i.test(f))].join(' | ');
  const massage = findCars(cars, { features: ['massage seats'] });
  for (const c of cars.filter(c => /massag/i.test(raw(c)))) assert.ok([...massage.cars, ...massage.maybe].includes(c), 'massage seats missed #' + c.stock);
  // Each choice of a filter, plus "not sure", must add up to the whole lot.
  for (const [k, p] of Object.entries(findCarsTool(cars).input_schema.properties)) {
    if (!p.items?.enum || k === 'features' || k === 'past_use') continue;
    const r = findCars(cars, { [k]: p.items.enum });
    assert.equal(r.total + r.maybe.length, cars.length, k + ' loses cars');
  }
  const car = (features, more = {}) => ({ stock: 'T1', title: 'Test', body: 'SUV', seats: '5', features, ...more });
  assert.equal(hasFeature(car(['Heated Leather Steering Wheel']), 'heated steering wheel'), true);
  assert.equal(hasFeature(car(['14-Way Power Heated Massaging Front Seats']), 'massage seats'), true);
  assert.equal(hasFeature(car(['Wireless Charging - Optional']), 'wireless charging'), null);
  assert.equal(hasFeature(car(['Night Vision - Not Available']), 'night vision'), false);
  assert.equal(hasFeature(car(['Power Rear Windows and Fixed 3rd Row Windows']), 'third row'), false);
  assert.equal(hasFeature(car(['3rd Row Seating']), 'third row'), null);
  assert.equal(hasFeature(car([], { seats: '7' }), 'third row'), true);
  assert.equal(matchText([{ name: 'Bumester High-End Sound' }], 'burmester'), null);
  const porsche = findCars(cars, { makes: ['Porsche'], sort: 'price_low', limit: 1 });
  assert.equal(porsche.cars[0].price, Math.min(...cars.filter(c => c.make === 'Porsche' && c.price).map(c => c.price)));
  assert.ok(findCars(cars, { makes: ['Tesla'] }).error && findCars(cars, { color: 'red' }).error && findCars(cars, { limit: 3 }).error);
  for (const c of massage.cars) assert.ok(listText(massage, 'Text').includes('#' + c.stock));
  assert.equal(listText(massage, [...massage.cars, ...massage.maybe].map(c => '#' + c.stock).join(' ')), '');
}
const seen = [];
const sse = (res, events) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
};
const start = { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } };
const text = (i, t) => [
  { type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } },
  ...t.match(/.{1,7}/gs).map(x => ({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: x } })),
  { type: 'content_block_stop', index: i },
];
const end = r => [{ type: 'message_delta', delta: { stop_reason: r, stop_sequence: null }, usage: { output_tokens: 9 } }, { type: 'message_stop' }];
http.createServer(async (req, res) => {
  if (req.url.startsWith('/cars.js')) return res.end(CARS);
  let b = '';
  for await (const c of req) b += c;
  const body = JSON.parse(b);
  seen.push({ body, headers: req.headers });
  const last = body.messages.at(-1).content;
  const reply = ev => { sse(res, [start, ...ev]); res.end(); };
  const fail = (s, type, message) => {
    res.writeHead(s, { 'content-type': 'application/json', 'x-should-retry': 'false' });
    res.end(JSON.stringify({ type: 'error', error: { type, message } }));
  };
  const search = (i, json) => [
    { type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: 't1', name: 'find_cars', input: {} } },
    { type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: json.slice(0, 9) } },
    { type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: json.slice(9) } },
    { type: 'content_block_stop', index: i }, ...end('tool_use')];
  if (body.tool_choice.type === 'tool') return reply(search(0, '{"makes":["Porsche"]}'));
  if (last === 'lazy') return reply([...text(0, 'Two: ' + cars.filter(c => c.make === 'Porsche').slice(0, 2).map(c => '#' + c.stock).join(' ')), ...end('end_turn')]);
  if (Array.isArray(last)) return reply([...text(0, 'Found some.'), ...end('end_turn')]);
  if (last === 'badkey') return fail(401, 'authentication_error', 'invalid x-api-key');
  if (last === 'nocredit') return fail(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.');
  if (last === 'refuse') return reply(end('refusal'));
  if (last === 'drop') { sse(res, [start, ...text(0, 'Half an ans').slice(0, 2)]); return setTimeout(() => res.destroy(), 200); }
  if (last.startsWith('tool')) return reply([
    ...text(0, 'Checking.'),
    ...search(1, '{"features":["massage seats"]}')]);
  reply([...text(0, `Echo: ${last} #${stock}\n- one\n- two <img src=x onerror=alert(1)>`), ...end('end_turn')]);
}).listen(8798);

const ORIGIN = 'http://localhost:8797';
const U = 'http://127.0.0.1:8799/';
const dev = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', '8799', '--ip', '127.0.0.1',
  '--persist-to', fs.mkdtempSync(path.join(os.tmpdir(), 'lot-')), // short path: Windows limit
  '--var', 'ANTHROPIC_API_KEY:test-key', '--var', 'TEAM_PASSCODE:gold car', '--var', 'ANTHROPIC_BASE_URL:http://127.0.0.1:8798',
  '--var', 'CARS_URL:http://127.0.0.1:8798/cars.js', '--var', `ALLOWED_ORIGINS:${ORIGIN}`],
{ env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
let devlog = '';
dev.stdout.on('data', d => { devlog += d; });
dev.stderr.on('data', d => { devlog += d; });
const ask = (messages, h = {}) => fetch(U, { method: 'POST', headers: { Origin: ORIGIN, 'X-Team-Passcode': 'gold%20car', ...h }, body: JSON.stringify({ messages }) });
const q = t => [{ role: 'user', content: t }];
const lines = async r => {
  const l = (await r.text()).trim().split('\n').map(x => JSON.parse(x));
  return { text: l.map(x => x.t ?? '').join(''), done: l.some(x => x.done), error: l.find(x => x.error)?.error };
};
let code = 0;
try {
  for (let i = 0; ; i++) {
    try { await fetch(U); break; } catch {
      if (i > 120) throw new Error('worker did not start');
      await new Promise(r => setTimeout(r, 500));
    }
  }
  if (process.argv.includes('--serve')) {
    http.createServer((req, res) => {
      const name = req.url.split('?')[0].slice(1) || 'index.html';
      if (!['index.html', 'cars.js', 'logo.png'].includes(name)) { res.writeHead(404); return res.end(); }
      let d = fs.readFileSync('../' + name);
      if (name === 'index.html') d = d.toString().replace(/const CHAT_URL = '[^']*'/, `const CHAT_URL = '${U}'`);
      res.writeHead(200, { 'content-type': name.endsWith('html') ? 'text/html' : name.endsWith('js') ? 'text/javascript' : 'image/png' });
      res.end(d);
    }).listen(8797);
    console.log('open ' + ORIGIN);
    await new Promise(() => {});
  }
  assert.equal((await ask(q('hi'), { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await ask(q('hi'), { 'X-Team-Passcode': 'nope' })).status, 401);
  assert.equal((await ask([])).status, 400);
  assert.equal((await ask(q('x'.repeat(2001)))).status, 400);
  assert.equal(seen.length, 0, 'rejected requests must never reach the paid API');
  const r = await ask(q('hello'));
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
  const hello = await lines(r);
  assert.ok(hello.text.startsWith(`Echo: hello #${stock}`) && hello.done && !hello.error);
  assert.equal(seen[0].headers.authorization, 'Bearer test-key');
  assert.equal(seen[0].body.model, 'claude-haiku-5-5');
  assert.ok(seen[0].body.system[1].text.includes('#' + stock));
  const t = await lines(await ask(q('tool please')));
  const massage = findCars(cars, { features: ['massage seats'] });
  assert.equal(t.text, 'Checking.\n\nFound some.\n\n' + listText(massage, ''), 'the app prints every match itself');
  assert.ok(t.done);
  assert.match(seen.at(-1).body.messages.at(-1).content[0].content, new RegExp(`^${massage.total} cars match`));
  const lazy = await lines(await ask(q('lazy')));
  for (const c of cars.filter(c => c.make === 'Porsche')) assert.ok(lazy.text.includes('#' + c.stock), 'list without a search must be completed');
  assert.equal(JSON.stringify(seen[0].body.system), JSON.stringify(seen.at(-1).body.system), 'prefix must stay cacheable');
  const long = Array.from({ length: 31 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'm' + i }));
  assert.ok((await lines(await ask(long))).done);
  assert.equal(seen.at(-1).body.messages.length, 19);
  assert.equal(seen.at(-1).body.messages[0].role, 'user');
  assert.match((await lines(await ask(q('badkey')))).error, /key/);
  assert.match((await lines(await ask(q('nocredit')))).error, /out of credit/);
  assert.match((await lines(await ask(q('refuse')))).error, /another way/);
  const d = await lines(await ask(q('drop')));
  assert.ok(d.error && !d.done);
  let limited = false;
  for (let i = 0; i < 20 && !limited; i++) limited = (await ask([])).status === 429;
  assert.ok(limited, 'rate limit must kick in');
  console.log('ALL PASSED');
} catch (e) {
  code = 1;
  console.error(e, devlog.slice(-3000));
}
try {
  if (process.platform === 'win32') execSync(`taskkill /pid ${dev.pid} /T /F`, { stdio: 'ignore' });
  else dev.kill();
} catch {} // already stopped
process.exit(code);
