import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const data = join(app, 'data');
const repo = join(data, 'demo-repo');
const snackFile = join(repo, 'snack.txt');
const url = 'http://127.0.0.1:4173/';
const [mode, ...args] = process.argv.slice(2);

function git(...args) {
  const result = spawnSync('git', ['-C', repo, ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git ${args[0]} failed.`);
}

function prepareRepo() {
  if (existsSync(join(repo, '.git'))) return;
  if (existsSync(snackFile)) throw new Error('The demo folder already contains snack.txt.');

  mkdirSync(repo, { recursive: true });
  git('init', '--initial-branch=main', '--quiet');
  git('config', '--local', 'user.name', 'James');
  git('config', '--local', 'user.email', 'james@push-or-perish.invalid');
  git('config', '--local', 'commit.gpgsign', 'false');
  git('config', '--local', 'core.autocrlf', 'false');
  writeFileSync(snackFile, 'Push or Perish demo project\n', { flag: 'wx' });
  git('add', '--', 'snack.txt');
  git('commit', '--quiet', '-m', 'Start the demo project');
}

async function isReady() {
  try {
    const result = await fetch(new URL('pet-state', url), { signal: AbortSignal.timeout(500) });
    const body = result.ok ? await result.json() : null;
    return typeof body?.revision === 'number' && typeof body?.previewVersion === 'string';
  } catch {
    return false;
  }
}

function openBrowser() {
  const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
    windowsHide: true, stdio: 'ignore',
  });
  browser.on('error', () => console.log(`Open ${url} in your browser.`));
}

async function openWhenReady(server) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && server.exitCode === null && server.signalCode === null) {
    if (await isReady()) {
      openBrowser();
      return;
    }
    await delay(250);
  }
  console.log(`Open ${url} when the server is ready.`);
}

try {
  if (mode === '--feed') {
    if (!existsSync(join(repo, '.git'))) throw new Error('Run npm start first.');
    const message = args.join(' ').trim() || 'Ship a tiny change';
    appendFileSync(snackFile, `${new Date().toISOString()} ${message}\n`);
    git('add', '--', 'snack.txt');
    git('commit', '-m', message, '--only', '--', 'snack.txt');
  } else {
    if (![undefined, '--watch', '--open'].includes(mode)) throw new Error('Unknown launch option.');
    if (mode === '--open' && process.platform !== 'win32') throw new Error(`Run npm start and open ${url}.`);
    if (mode === '--open' && await isReady()) {
      openBrowser();
    } else {
      prepareRepo();
      const watchArgs = mode === undefined ? [] : ['--watch'];
      const server = spawn(process.execPath, [
        ...watchArgs, join(app, 'server.mjs'), '--repo', repo, '--state', join(data, 'pet-state.json'), '--demo',
      ], { stdio: 'inherit' });
      process.on('SIGINT', () => server.kill());
      process.on('SIGTERM', () => server.kill());
      server.on('error', (error) => {
        console.error(error.message);
        process.exitCode = 1;
      });
      server.on('exit', (code) => { process.exitCode = code ?? 0; });
      if (mode === '--open') await openWhenReady(server);
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
