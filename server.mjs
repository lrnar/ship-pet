import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { watch as watchDirectory } from 'node:fs'
import { mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname, extname, join, relative, resolve, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'

const here = dirname(fileURLToPath(import.meta.url))
const web = await realpath(join(here, 'public'))
const run = promisify(execFile)
const hashPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const options = Object.fromEntries(['repo', 'state', 'lines', 'port'].map(key => [key, { type: 'string' }]))
options.demo = { type: 'boolean' }

// Don't inherit a Git directory from a calling hook or let Git invoke a pager,
// hook, signature checker, or network fetch while reading local history.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)))
Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_ALLOW_PROTOCOL: '' })

function reader(repo) {
  async function git(...args) {
    const { stdout } = await run('git', [
      '--no-pager', '--no-replace-objects', '--no-lazy-fetch',
      '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false',
      '-c', 'log.showSignature=false', '-C', repo, ...args
    ], { env: { ...env, GIT_CEILING_DIRECTORIES: dirname(repo) },
      windowsHide: true, timeout: 30000, maxBuffer: 128 * 1024 * 1024 })
    return stdout.replace(/\r?\n$/, '')
  }

  async function head() {
    try {
      const id = await git('rev-parse', '--quiet', '--verify', 'HEAD')
      if (!hashPattern.test(id)) throw Error('Invalid HEAD')
      return id
    } catch (error) {
      if (error.code !== 1) throw error
      // An unborn branch is a valid starting point. Never treat a failed
      // history read as proof that we have already seeded an empty repo.
      const ref = await git('symbolic-ref', 'HEAD')
      if (ref.startsWith('refs/heads/')) {
        try { await git('show-ref', '--verify', '--quiet', ref) }
        catch (check) { if (check.code === 1) return null }
      }
      throw error
    }
  }

  async function commits(id, previous) {
    const range = [id]
    if (previous) {
      try {
        await git('cat-file', '-e', previous)
        range.push('^' + previous)
      } catch {
        // After garbage collection, fall back to filtering all reachable
        // hashes against the persistent set.
      }
    }
    const output = await git('log', '--reverse', '--topo-order', '--no-show-signature',
      '--no-notes', '--encoding=UTF-8', '-z', '--format=%H%x00%ct%x00%s', ...range, '--')
    if (!output) return []
    const fields = output.split('\0')
    if (fields.pop() !== '' || fields.length % 3) throw Error('Incomplete history')
    const result = []
    for (let i = 0; i < fields.length; i += 3) {
      if (!hashPattern.test(fields[i])) throw Error('Invalid commit hash')
      const committedAt = Number(fields[i+1]) * 1000
      if (!Number.isSafeInteger(committedAt)) throw Error('Invalid commit time')
      result.push({ hash: fields[i], committedAt, message: fields[i+2] || '(no subject)' })
    }
    // Process offline meals in event time. Keep Git's ordering for ties.
    return result.sort((a, b) => a.committedAt - b.committedAt)
  }
  return { git, head, commits }
}

async function createDemoMeal(repo, message) {
  const { git, head } = reader(repo)
  const previous = await head()
  if (!previous) throw Error('The demo repository has no starting commit')
  const tree = await git('rev-parse', `${previous}^{tree}`)
  // An empty commit leaves the demo worktree and any staged changes alone.
  const hash = await git('-c', 'commit.gpgSign=false', 'commit-tree', tree, '-p', previous, '-m', message)
  await git('update-ref', 'HEAD', hash, previous)
  return hash
}

async function demoMessage(req) {
  if (req.headers['content-type'] !== 'application/json') return null
  const chunks = []
  let length = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length
    if (length > 4096) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  try {
    const { message } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const trimmed = typeof message === 'string' ? message.trim() : ''
    return trimmed.length && trimmed.length <= 80 && !/[\p{Cc}\u2028\u2029]/u.test(trimmed) ? trimmed : null
  } catch {
    return null
  }
}

async function save(file, state) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, JSON.stringify(state), { flag: 'wx', mode: 0o600, flush: true })
    await rename(temp, file)
  } finally {
    await unlink(temp).catch(() => {})
  }
}

// Survival Lite. All anchors are wall-clock timestamps. Polls and page
// reloads only observe the clock. Only an explicit adoption clears death.
function adopt(now, demoMode = false) {
  return { adoptedAt: new Date(now).toISOString(), lastMeal: null,
    demoMode, demoStartedAt: null, dead: false, diedAt: null }
}

function clock(pet, now) {
  const durationMs = pet.demoMode ? 25_000 : 3_600_000
  const last = Date.parse(pet.lastMeal?.fedAt ?? pet.adoptedAt)
  const start = pet.demoMode && pet.demoStartedAt ? Math.max(last, Date.parse(pet.demoStartedAt)) : last
  const deadline = start + durationMs
  const remainingMs = pet.dead ? 0 : Math.max(0, Math.min(durationMs, deadline - now))
  return { ...pet, durationMs, remainingMs, deadline }
}

function expire(pet, at) {
  if (pet.dead) return
  const { deadline } = clock(pet, at)
  if (at >= deadline) {
    pet.dead = true
    pet.diedAt = new Date(deadline).toISOString()
  }
}

function validPet(pet) {
  const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value))
  return pet && date(pet.adoptedAt) && typeof pet.demoMode === 'boolean' &&
    (pet.demoStartedAt === null || date(pet.demoStartedAt)) &&
    typeof pet.dead === 'boolean' && (pet.dead ? date(pet.diedAt) : pet.diedAt === null) &&
    (pet.lastMeal === null || (date(pet.lastMeal?.fedAt) && typeof pet.lastMeal.message === 'string' &&
      hashPattern.test(pet.lastMeal.hash)))
}

async function load(file, repo) {
  let raw
  try { raw = await readFile(file, 'utf8') }
  catch (error) { if (error.code === 'ENOENT') return null; throw error }
  const state = JSON.parse(raw)
  if (state.repo !== repo) throw Error('State file belongs to another repository')
  if (![1, 2].includes(state.version) || (state.version === 2 && !validPet(state.pet)) || !(state.head === null || hashPattern.test(state.head)) ||
      !Array.isArray(state.seen) || !state.seen.every(id => hashPattern.test(id)) ||
      !Array.isArray(state.meals) || !state.meals.every((meal, i) =>
        meal.revision === i + 1 && hashPattern.test(meal.hash) &&
        ['message', 'line', 'fedAt'].every(key => typeof meal[key] === 'string'))) {
    throw Error('Invalid state file. Refusing to overwrite it.')
  }
  return state
}

async function lines(file) {
  try {
    const values = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
    if (Array.isArray(values) && values.length && values.every(s => typeof s === 'string' && s.trim())) return values
  } catch {}
  return ['Crunch!', 'One more bite!', 'Tastes like progress.']
}

async function watch(repo, file, lineFile) {
  const { git, head, commits } = reader(repo)
  if (await realpath(await git('rev-parse', '--show-toplevel')) !== repo) {
    throw Error('--repo must point to the root of a Git work tree')
  }
  let state = await load(file, repo)
  let connected = false

  async function poll() {
    const id = await head()
    const changed = state?.head !== id
    const now = Date.now()
    // A v1 diary already contains meal timestamps. Preserve them on upgrade.
    const last = state?.meals.at(-1)
    const pet = state?.pet ? { ...state.pet } :
      { ...adopt(last ? Date.parse(last.fedAt) : now), lastMeal: last ?? null }
    let next = { ...state, version: 2, repo, head: id, pet }

    if (changed) {
      const seen = new Set(state?.seen)
      const meals = state ? [...state.meals] : []
      if (!state) {
        // Register every existing ref as history, including detached HEAD.
        const history = await git('rev-list', '--all', ...(id ? [id] : []), '--')
        for (const hash of history ? history.split(/\r?\n/) : []) {
          if (!hashPattern.test(hash)) throw Error('Invalid history')
          seen.add(hash)
        }
      } else if (id) {
        const phrases = await lines(lineFile)
        for (const { hash, message, committedAt } of await commits(id, state.head)) {
          if (seen.has(hash)) continue
          // Even ignored commits must never feed a later kitten.
          seen.add(hash)
          if (pet.dead) continue
          const anchor = Date.parse(pet.lastMeal?.fedAt ?? pet.adoptedAt)
          // Git timestamps are whole seconds. A commit in the adoption
          // second is eligible, but cannot move the clock backwards.
          if (committedAt < Math.floor(anchor / 1000) * 1000) continue
          const at = Math.max(anchor, Math.min(committedAt, now))
          expire(pet, at)
          if (pet.dead) continue
          const fedAt = new Date(at).toISOString()
          pet.lastMeal = { hash, message, fedAt }
          meals.push({ revision: meals.length + 1, ...pet.lastMeal,
            line: phrases[meals.length % phrases.length] })
        }
      }
      next = { ...next, seen: [...seen], meals }
    }
    // Only check the current time AFTER replaying the unseen commits.
    expire(pet, now)
    if (changed || state?.version !== 2 || state.pet.dead !== pet.dead) {
      await save(file, next)
      state = next
    }
    connected = true
  }

  await poll()
  // A single queue prevents a pending poll from overwriting an adoption,
  // toggle or committed meal with an older snapshot.
  let tail = Promise.resolve()
  function serial(task) {
    const job = tail.then(task)
    tail = job.catch(() => {})
    return job
  }
  let pending = false
  setInterval(async () => {
    if (pending) return
    pending = true
    try { await serial(poll) }
    catch (error) {
      if (connected) console.warn('Git polling paused, retrying:', error.message)
      connected = false
    } finally { pending = false }
  }, 2000).unref()

  async function snapshot(after) {
    if (!state.pet.dead && !clock(state.pet, Date.now()).remainingMs) await serial(poll)
    return {
      revision: state.meals.length, repoName: basename(repo), connected,
      pet: clock(state.pet, Date.now()),
      meals: state.meals.slice(-5).reverse(),
      events: after === null ? [] : state.meals.slice(after)
    }
  }

  function command(action, message) {
    return serial(async () => {
      await poll()
      const now = Date.now()
      let pet = { ...state.pet }
      if (action === 'feed') {
        if (pet.dead) return null
        const hash = await createDemoMeal(repo, message)
        await poll()
        return { hash }
      }
      if (action === 'adopt') {
        if (!pet.dead) return null
        pet = adopt(now, pet.demoMode)
      } else {
        const enabled = action === 'demo-on'
        // Idempotent in case two open tabs request the same setting.
        if (pet.demoMode === enabled) return clock(pet, now)
        pet.demoMode = enabled
        pet.demoStartedAt = enabled && !pet.dead ? new Date(now).toISOString() : null
        expire(pet, now)
      }
      const next = { ...state, pet }
      await save(file, next)
      state = next
      return clock(pet, now)
    })
  }
  return { snapshot, command }
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' }

async function defaultStatePath(key) {
  const legacy = join(homedir(), '.ship-pet', key + '.json')
  try {
    await realpath(legacy)
    return legacy
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return join(homedir(), '.push-or-perish', key + '.json')
  }
}

async function start() {
  const { values } = parseArgs({ options })
  if (!values.repo) throw Error('Usage: node server.mjs --repo <work tree root> [--port 4173] [--state file] [--lines file]')
  const port = values.port ?? '4173'
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw Error('Invalid port')
  const repo = await realpath(values.repo)
  if (values.demo && repo !== join(await realpath(here), 'data', 'demo-repo')) {
    throw Error('Browser feeding is available only for the built-in demo repository')
  }
  const key = createHash('sha256').update(repo).digest('hex')
  // Keep using a pre-rename save for the same custom repo, including its death flag.
  // The built-in demo always supplies its own data/pet-state.json path.
  const file = resolve(values.state ?? await defaultStatePath(key))
  let game
  let previewVersion = randomUUID()
  let makingDemoMeal = false

  const server = createServer(async (req, res) => {
    const send = (status, body, type = 'text/plain') => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Cross-Origin-Resource-Policy': 'same-origin' })
      res.end(body)
    }
    const host = req.headers.host
    if (!['127.0.0.1', 'localhost'].some(name => host === name + ':' + server.address().port ||
        (server.address().port === 80 && host === name)) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host)) return send(403, 'Forbidden')
    if (!game) return send(503, 'Reading Git history')
    try {
      const url = new URL(req.url, 'http://' + host)
      if (req.method === 'POST' && ['/adopt', '/demo-on', '/demo-off'].includes(url.pathname)) {
        if (req.headers.origin !== 'http://' + host) return send(403, 'Forbidden')
        const pet = await game.command(url.pathname.slice(1))
        if (!pet) return send(409, 'Kitten is still alive')
        return send(200, JSON.stringify(pet), 'application/json')
      }
      if (url.pathname === '/demo-feed' && req.method === 'POST') {
        if (!values.demo || req.headers.origin !== 'http://' + host) return send(403, 'Demo feeding unavailable')
        const message = await demoMessage(req)
        if (!message) return send(400, 'Enter a single-line commit message of up to 80 characters')
        if (makingDemoMeal) return send(409, 'A demo commit is already being created')
        makingDemoMeal = true
        try {
          const meal = await game.command('feed', message)
          if (!meal) return send(409, 'Adopt a new kitten first')
          return send(201, JSON.stringify(meal), 'application/json')
        } catch (error) {
          console.warn('Could not create demo commit:', error.message)
          return send(500, 'Could not make a demo commit')
        } finally {
          makingDemoMeal = false
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed')
      if (url.pathname === '/pet-state') {
        const after = url.searchParams.get('after')
        if (after !== null && (!/^\d+$/.test(after) || !Number.isSafeInteger(Number(after)))) return send(400, 'Invalid revision')
        const pet = await game.snapshot(after === null ? null : Number(after))
        return send(200, JSON.stringify({ ...pet, previewVersion, demoEnabled: !!values.demo }), 'application/json')
      }
      const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1))
      if (!name.split('/').every(part => /^[\w-][\w.-]*$/.test(part))) return send(404, 'Not found')
      const path = await realpath(join(web, name))
      const rel = relative(web, path)
      if (isAbsolute(rel) || rel.startsWith('..') || path === file || !types[extname(path)]) return send(404, 'Not found')
      send(200, await readFile(path), types[extname(path)])
    } catch { send(404, 'Not found') }
  })
  server.listen(Number(port), '127.0.0.1')
  await once(server, 'listening')
  try {
    game = await watch(repo, file, resolve(values.lines ?? join(here, 'meal-lines.json')))
    let previewTimer
    const watcher = watchDirectory(web, { recursive: true, persistent: false }, () => {
      clearTimeout(previewTimer)
      previewTimer = setTimeout(() => { previewVersion = randomUUID() }, 80).unref()
    })
    watcher.on('error', (error) => console.warn('Preview updates paused:', error.message))
    server.once('close', () => {
      clearTimeout(previewTimer)
      watcher.close()
    })
    console.log('Push or Perish http://127.0.0.1:' + server.address().port + '/')
  } catch (error) {
    server.close()
    throw error
  }
}

start().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
