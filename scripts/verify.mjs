import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { appendFile, copyFile, cp, readFile, mkdtemp, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const temp = await mkdtemp(join(tmpdir(), 'push-or-perish-verify-'));
const app = join(temp, 'app');
const web = join(app, 'public');
const serverPath = join(app, 'server.mjs');
const repo = join(app, 'data', 'demo-repo');
const statePath = join(temp, 'pet-state.json');
const hooks = join(temp, 'empty-hooks');
const timeout = 10_000;
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
gitEnv.GIT_CONFIG_NOSYSTEM = '1';
gitEnv.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
let instance;

function git(...args) {
  return execFileSync('git', ['-c', `core.hooksPath=${hooks}`, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: gitEnv,
  }).trim();
}

function commit(message) {
  git('-c', 'user.name=Push or Perish Verify', '-c', 'user.email=push-or-perish@example.invalid',
    'commit', '--quiet', '--allow-empty', '--no-gpg-sign', '-m', message);
  return { hash: git('rev-parse', 'HEAD'), message };
}

async function getPort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return port;
}

async function launch(demo = false, now) {
  const port = await getPort();
  const args = [serverPath, '--repo', repo, '--state', statePath, '--port', String(port)];
  if (demo) args.push('--demo');
  // Advance only this disposable server's clock. Git timestamps below come
  // from real commits. The app and the host clock have no test overrides.
  if (now !== undefined) {
    assert.ok(Number.isSafeInteger(now));
    args.unshift('--import', 'data:text/javascript,' + encodeURIComponent('Date.now = () => ' + now));
  }
  const child = spawn(process.execPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  instance = { child, port, output: '', settled: false };
  const current = instance;
  current.closed = new Promise(resolve => {
    child.once('error', error => { current.output += error.message; });
    child.once('close', () => {
      current.settled = true;
      resolve();
    });
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', data => { current.output = (current.output + data).slice(-8_000); });
  }
  return waitFor('a connected server', state => state.connected === true);
}

async function stop() {
  if (!instance) return;
  const { child, closed } = instance;
  child.kill();
  await closed;
  instance = undefined;
}

async function readState(after, allowStarting = false) {
  const query = after === undefined ? '' : `?after=${after}`;
  const response = await fetch(`http://127.0.0.1:${instance.port}/pet-state${query}`, {
    signal: AbortSignal.timeout(1_000),
  });
  if (response.status === 503 && allowStarting) {
    await response.body.cancel();
    return null;
  }
  assert.equal(response.status, 200);
  return response.json();
}

async function waitFor(description, predicate, after) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline && !instance.settled) {
    try {
      last = await readState(after, true);
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED' && error.name !== 'TimeoutError') throw error;
      await delay(100);
      continue;
    }
    if (last && predicate(last)) return last;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}. Last response: ${JSON.stringify(last)}\n${instance.output}`);
}

function checkState(state, revision, meals, events) {
  assert.equal(state.connected, true);
  assert.equal(state.repoName, 'demo-repo');
  assert.equal(state.revision, revision);
  assert.equal(state.meals.length, meals.length, 'Diary entry count');
  assert.equal(state.events.length, events.length, 'New event count');
  const fields = ({ hash, message, revision: entryRevision }) => ({ hash, message, revision: entryRevision });
  assert.deepEqual(state.meals.map(fields), meals, 'Diary is newest-first');
  assert.deepEqual(state.events.map(fields), events, 'Events are oldest-first');
  for (const entry of [...state.meals, ...state.events]) {
    assert.equal(typeof entry.fedAt, 'string');
    assert.ok(Number.isFinite(Date.parse(entry.fedAt)), 'Each meal has a valid feeding time');
    assert.ok(typeof entry.line === 'string' && entry.line.trim(), 'Each meal has a diary line');
  }
  for (const event of state.events) {
    const meal = state.meals.find(entry => entry.revision === event.revision);
    if (meal) assert.deepEqual(event, meal, 'The event and its diary meal match');
  }
}

try {
  await mkdir(repo, { recursive: true });
  await mkdir(hooks);
  await copyFile(fileURLToPath(new URL('../server.mjs', import.meta.url)), serverPath);
  await cp(fileURLToPath(new URL('../public/', import.meta.url)), web, { recursive: true });
  git('init', '--quiet', '--template=', '--initial-branch=main');
  git('config', 'user.name', 'Push or Perish Verify');
  git('config', 'user.email', 'push-or-perish@example.invalid');
  commit('History before Push or Perish');
  commit('More existing history');

  const baseline = await launch();
  const origin = () => `http://127.0.0.1:${instance.port}`;
  const page = await (await fetch(origin() + '/')).text();
  assert.ok(page.includes('<title>Push or Perish · Ship Happens</title>'));
  assert.ok(page.includes('class="wordmark">Push or Perish</p>'));
  assert.ok(page.includes('aria-label="Push or Perish navigation"'));
  const serve = (headers, message = 'Refine the pixel workshop') => fetch(origin() + '/demo-feed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ message }),
  });
  assert.equal(baseline.demoEnabled, false);
  assert.equal((await serve({ Origin: origin() })).status, 403);
  assert.ok(Number.isInteger(baseline.revision) && baseline.revision >= 0);
  checkState(baseline, baseline.revision, [], []);
  assert.equal(typeof baseline.previewVersion, 'string');
  await appendFile(join(web, 'style.css'), '\n/* Verify a saved edit refreshes the shared preview. */\n');
  const updatedPreview = await waitFor('the live preview update', state => state.previewVersion !== baseline.previewVersion);
  checkState(updatedPreview, baseline.revision, [], []);
  assert.equal((await readState()).previewVersion, updatedPreview.previewVersion);

  const first = { ...commit('Serve the first meal'), revision: baseline.revision + 1 };
  const firstFeed = await waitFor('the first meal', state => state.revision >= first.revision, baseline.revision);
  checkState(firstFeed, first.revision, [first], [first]);
  checkState(await readState(), first.revision, [first], []);
  checkState(await readState(first.revision), first.revision, [first], []);

  await stop();
  checkState(await launch(), first.revision, [first], []);
  await delay(2_200);
  checkState(await readState(first.revision), first.revision, [first], []);

  const batch = ['Add a list view', 'Align the empty state', 'Ship the keyboard shortcut']
    .map((message, index) => ({ ...commit(message), revision: first.revision + index + 1 }));
  const [second, third, fourth] = batch;
  const batchFeed = await waitFor('all three batch meals', state => state.revision >= fourth.revision, first.revision);
  checkState(batchFeed, fourth.revision, [fourth, third, second, first], batch);
  checkState(await readState(third.revision), fourth.revision, [fourth, third, second, first], [fourth]);

  await stop();
  const offline = { ...commit('Fix a bug while Push or Perish is offline'), revision: fourth.revision + 1 };
  await launch();
  const caughtUp = await waitFor('the offline meal', state => state.revision >= offline.revision, fourth.revision);
  checkState(caughtUp, offline.revision, [offline, fourth, third, second, first], [offline]);

  const sixth = { ...commit('Polish the release notes'), revision: offline.revision + 1 };
  const lastFive = [sixth, offline, fourth, third, second];
  const finalFeed = await waitFor('the sixth meal', state => state.revision >= sixth.revision, offline.revision);
  checkState(finalFeed, sixth.revision, lastFive, [sixth]);
  checkState(await readState(), sixth.revision, lastFive, []);

  await stop();
  const demo = await launch(true);
  checkState(demo, sixth.revision, lastFive, []);
  assert.equal(demo.demoEnabled, true);
  assert.equal((await serve()).status, 403);
  assert.equal((await serve({ Origin: 'https://example.invalid' })).status, 403);
  assert.equal((await serve({ Origin: origin() }, '   ')).status, 400);
  assert.equal((await serve({ Origin: origin() }, 'x'.repeat(81))).status, 400);
  assert.equal((await serve({ Origin: origin() }, 'Line one\nLine two')).status, 400);
  const response = await serve({ Origin: origin() });
  assert.equal(response.status, 201);
  const { hash } = await response.json();
  assert.equal(git('rev-parse', 'HEAD'), hash);
  assert.equal(git('rev-parse', 'HEAD^'), sixth.hash);
  assert.equal(git('rev-parse', 'HEAD^{tree}'), git('rev-parse', sixth.hash + '^{tree}'));
  const buttonMeal = { hash, message: 'Refine the pixel workshop', revision: sixth.revision + 1 };
  const mealState = await waitFor('the browser demo meal', state => state.revision === buttonMeal.revision, sixth.revision);
  checkState(mealState, buttonMeal.revision, [buttonMeal, ...lastFive.slice(0, 4)], [buttonMeal]);

  const saved = async () => JSON.parse(await readFile(statePath, 'utf8'));
  async function act(action, expectedStatus = 200) {
    const response = await fetch(origin() + '/' + action, { method: 'POST', headers: { Origin: origin() } });
    assert.equal(response.status, expectedStatus);
    if (response.ok) return response.json();
  }
  async function restartAt(at) {
    await stop();
    return launch(true, at);
  }
  function commitAt(at, message) {
    gitEnv.GIT_COMMITTER_DATE = new Date(at).toISOString();
    try { return commit(message); }
    finally { delete gitEnv.GIT_COMMITTER_DATE; }
  }
  assert.equal(baseline.pet.durationMs, 3_600_000);
  assert.equal(baseline.pet.lastMeal, null);
  assert.ok(baseline.pet.adoptedAt);
  assert.equal(mealState.pet.lastMeal.hash, hash);
  const lastTime = Date.parse(mealState.pet.lastMeal.fedAt);
  const start = Math.floor(lastTime / 1000) * 1000 + 90_000;
  const normal = await restartAt(start);
  assert.equal(normal.pet.remainingMs, 3_600_000 - (start - lastTime));
  assert.equal((await fetch(origin() + '/demo-on', { method: 'POST' })).status, 403);
  await act('adopt', 409);
  const short = await act('demo-on');
  assert.equal(short.demoMode, true);
  assert.equal(short.remainingMs, 25_000, 'A meal older than 25s still gets a fresh demo');
  assert.equal((await restartAt(start + 5000)).pet.remainingMs, 20_000);
  assert.equal((await act('demo-on')).remainingMs, 20_000, 'A repeated setting must not refill');

  await stop();
  const one = commitAt(start + 10_000, 'Reset the clock');
  const reset = await launch(true, start + 10_000);
  assert.equal(reset.pet.lastMeal.hash, one.hash);
  assert.equal(reset.pet.remainingMs, 25_000);
  await stop();
  const two = commitAt(start + 12_000, 'Never stack meals');
  const capped = await launch(true, start + 12_000);
  assert.equal(capped.pet.remainingMs, 25_000);
  assert.equal(capped.pet.lastMeal.hash, two.hash);
  assert.equal(capped.meals.length, 5);
  assert.equal((await restartAt(start + 36_999)).pet.remainingMs, 1);
  const expired = await restartAt(start + 37_000);
  assert.equal(expired.pet.dead, true);
  assert.equal(expired.pet.remainingMs, 0);
  const persisted = (await saved()).pet;
  assert.equal(persisted.dead, true);
  assert.equal(persisted.lastMeal.message, two.message);
  assert.equal(Date.parse(persisted.lastMeal.fedAt), start + 12_000);
  assert.equal(Date.parse(persisted.diedAt), start + 37_000);
  assert.equal((await act('demo-off')).dead, true);
  assert.equal((await restartAt(start + 38_000)).pet.dead, true);
  assert.equal((await serve({ Origin: origin() })).status, 409);
  await stop();
  const ignored = commitAt(start + 39_000, 'Cannot resurrect');
  const stillDead = await launch(true, start + 40_000);
  assert.equal(stillDead.pet.dead, true);
  assert.equal(stillDead.revision, expired.revision);
  assert.deepEqual(stillDead.pet.lastMeal, persisted.lastMeal);
  assert.ok((await saved()).seen.includes(ignored.hash));
  assert.equal((await act('demo-on')).dead, true);
  const fresh = await act('adopt');
  assert.equal(fresh.dead, false);
  assert.equal(fresh.lastMeal, null);
  assert.equal(fresh.demoMode, true);
  assert.equal(fresh.remainingMs, 25_000);
  assert.equal(Date.parse(fresh.adoptedAt), start + 40_000);
  assert.equal((await readState()).meals[0].hash, two.hash);
  assert.equal((await act('demo-off')).remainingMs, 3_600_000);

  // A qualifying offline commit extends life from its Git committer time.
  await stop();
  const birth = Date.parse(fresh.adoptedAt);
  const timely = commitAt(birth + 3_599_000, 'Just in time offline');
  const resumed = await launch(true, birth + 3_700_000);
  assert.equal(resumed.pet.dead, false);
  assert.equal(resumed.pet.lastMeal.hash, timely.hash);
  assert.equal(resumed.pet.remainingMs, 3_499_000);
  assert.equal(Date.parse(resumed.pet.lastMeal.fedAt), birth + 3_599_000);
  await stop();
  const late = commitAt(birth + 7_200_000, 'One second too late offline');
  const tooLate = await launch(true, birth + 7_210_000);
  assert.equal(tooLate.pet.dead, true);
  assert.equal(tooLate.revision, resumed.revision);
  assert.equal(tooLate.pet.lastMeal.hash, timely.hash);
  assert.ok((await saved()).seen.includes(late.hash));
  assert.equal((await restartAt(birth + 7_220_000)).pet.dead, true);
  assert.equal((await act('adopt')).remainingMs, 3_600_000);
  console.log('Survival Lite passed (reset, no stacking, fresh Demo Mode, expiry, saved death, restart, adoption, offline timing).');
  console.log('Push or Perish verification passed (browser demo, history, hydration, restart, ordered batch, offline catch-up, last five).');
} finally {
  await stop();
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
