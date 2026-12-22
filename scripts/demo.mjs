import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../', import.meta.url));
const data = join(app, 'data');
const repo = join(data, 'demo-repo');
const snackFile = join(repo, 'snack.txt');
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
  git('config', '--local', 'user.email', 'james@ship-pet.invalid');
  git('config', '--local', 'commit.gpgsign', 'false');
  git('config', '--local', 'core.autocrlf', 'false');
  writeFileSync(snackFile, 'Ship Pet demo project\n', { flag: 'wx' });
  git('add', '--', 'snack.txt');
  git('commit', '--quiet', '-m', 'Start the demo project');
}

try {
  if (mode === '--feed') {
    if (!existsSync(join(repo, '.git'))) throw new Error('Run npm start first.');
    const message = args.join(' ').trim() || 'Ship a tiny change';
    appendFileSync(snackFile, `${new Date().toISOString()} ${message}\n`);
    git('add', '--', 'snack.txt');
    git('commit', '-m', message, '--only', '--', 'snack.txt');
  } else {
    if (mode !== undefined) throw new Error('Usage: npm start or npm run feed -- "Commit message"');
    prepareRepo();
    const server = spawn(process.execPath, [
      join(app, 'server.mjs'), '--repo', repo, '--state', join(data, 'pet-state.json'),
    ], { stdio: 'inherit' });
    process.on('SIGINT', () => server.kill());
    process.on('SIGTERM', () => server.kill());
    server.on('error', (error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
    server.on('exit', (code) => { process.exitCode = code ?? 0; });
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
