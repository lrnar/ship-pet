const $ = selector => document.querySelector(selector)
const stage = $('#stage')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const form = $('#commit-form')
const workshopLink = $('#workshop-link')
const messageInput = $('#commit-message')
const inputSurface = $('.input-surface')
const feedButton = $('#feed-button')
const feedback = $('#start-feedback')
const habitat = $('.habitat')
const petActor = $('.pet-actor')
const dock = $('.dock')
const selection = $('.dock-selection')
const homeTab = $('#home-tab')
const workshopTab = $('#workshop-tab')
const moves = new WeakMap()
const composerTiming = { duration: 290, easing: 'cubic-bezier(.32, .72, 0, 1)' }
const tabTiming = { duration: 320, easing: 'cubic-bezier(.645, .045, .355, 1)' }
let cursor, previewVersion, meals = [], queue = [], busy = false
let canFeed = false, sending = false, pendingMeal, mealTimeout
let pointerFrame, pointerX, pointerY

// The server owns both timestamps and the dead flag. Interpolate between
// snapshots to animate smoothly, including on wake from laptop sleep.
const modeSwitch = $('#demo-toggle')
const adoptButton = $('#adopt')
let pet, observedAt, commandPending = false, generation = 0
let pollTimer, reading = false, readAgain = false, actionVersion = 0

function drawClock() {
  if (!pet) return
  const ms = Math.max(0, pet.remainingMs - Math.max(0, Date.now() - observedAt))
  const seconds = Math.ceil(ms / 1000)
  const label = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
  if ($('#countdown').textContent !== label) $('#countdown').textContent = label
  $('#remaining').value = ms / pet.durationMs
  const danger = ms < pet.durationMs / 4
  stage.dataset.life = pet.dead ? 'dead' : danger ? 'worried' : 'safe'
  if (pet.dead || sending || busy || pendingMeal) return
  const idle = danger ? 'worried' : pet.lastMeal ? 'healthy' : 'hungry'
  if (stage.dataset.petState !== idle) state(idle)
}

function renderPet(next) {
  const changed = pet && (pet.adoptedAt !== next.adoptedAt || pet.dead !== next.dead)
  const lost = !pet?.dead && next.dead
  pet = next
  observedAt = Date.now()
  $('.survival').hidden = false
  modeSwitch.setAttribute('aria-checked', String(pet.demoMode))
  $('#demo-badge').hidden = !pet.demoMode
  $('#memorial').hidden = !pet.dead
  if (changed) {
    ++generation
    busy = false
    queue = []
    messageInput.value = ''
    finishDemoMeal()
  }
  if (lost) {
    const meal = pet.lastMeal
    $('#last-message').textContent = meal ? quotedMessage(meal) : 'No meals yet'
    const time = $('#last-time')
    time.hidden = !meal
    time.dateTime = meal?.fedAt ?? ''
    time.textContent = meal ? new Date(meal.fedAt).toLocaleString() : ''
    $('#announce').textContent = 'Time’s up. Adopt a new kitten to play again.'
  }
  messageInput.disabled = pet.dead
  drawClock()
  updateFeedButton()
  return changed
}

async function changePet(action) {
  if (commandPending) return
  commandPending = true
  ++actionVersion
  modeSwitch.disabled = adoptButton.disabled = true
  $('#life-error').textContent = ''
  try {
    const response = await fetch('/' + action, { method: 'POST', signal: AbortSignal.timeout(8000) })
    if (response.ok) renderPet(await response.json())
    else if (response.status !== 409) throw Error()
  } catch {
    $('#life-error').textContent = 'Check the connection and try again.'
  } finally {
    modeSwitch.disabled = adoptButton.disabled = false
    commandPending = false
    ++actionVersion
    poll()
  }
}
modeSwitch.addEventListener('click', () => changePet(pet.demoMode ? 'demo-off' : 'demo-on'))
adoptButton.addEventListener('click', () => changePet('adopt'))
setInterval(drawClock, 150)
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll() })

function stopMove(element) {
  moves.get(element)?.cancel()
  moves.delete(element)
  delete element.dataset.moving
}

function playMove(element, keyframes, timing) {
  element.dataset.moving = ''
  const motion = element.animate(keyframes, timing)
  moves.set(element, motion)
  motion.finished.then(() => {
    if (moves.get(element) === motion) stopMove(element)
  }, () => {})
}

function moveComposer(before) {
  if (!before?.width || before.bottom <= 0 || before.top >= innerHeight) return
  const after = inputSurface.getBoundingClientRect()
  if (!after.width) return

  const x = before.left - after.left
  const y = before.top - after.top
  const widthRatio = before.width / after.width
  if (Math.abs(x) + Math.abs(y) < 1 && Math.abs(before.width - after.width) < 1) return

  const lift = Math.min(9, Math.abs(x) * .06, Math.abs(y) * .06)
  const frames = [0, .25, .5, .75, 1].map(progress => ({
    transform: `translate(${x * (1 - progress)}px, ${y * (1 - progress) - lift * Math.sin(Math.PI * progress)}px)`,
  }))
  playMove(form, frames, composerTiming)
  if (Math.abs(before.width - after.width) >= 1) {
    playMove(inputSurface, [
      { transform: `scaleX(${widthRatio})` },
      { transform: 'scaleX(1)' },
    ], composerTiming)
  }
}

function showView(view, animate = true) {
  if (stage.dataset.view === view) return
  const motion = animate && !reduced.matches
  const oldInput = motion && inputSurface.getBoundingClientRect()
  const oldSelection = motion && getComputedStyle(selection).transform
  stopMove(form)
  stopMove(inputSurface)
  stopMove(selection)

  stage.dataset.view = view
  dock.dataset.active = view
  const selected = view === 'home' ? homeTab : workshopTab
  const previous = view === 'home' ? workshopTab : homeTab
  previous.removeAttribute('aria-current')
  selected.setAttribute('aria-current', 'page')
  if (view === 'home') resetPetOffset()

  moveComposer(oldInput)
  if (oldSelection) {
    // The highlight and its animation use the same transform, so a reversal starts mid-bar.
    playMove(selection, [
      { transform: oldSelection },
      { transform: view === 'home' ? 'translateX(0)' : 'translateX(100%)' },
    ], tabTiming)
  }
}

function syncView(animate) {
  showView(location.hash === '#workbench' ? 'workbench' : 'home', animate)
}

syncView(false)
window.addEventListener('popstate', () => syncView(true))

function openWorkbench() {
  if (location.hash !== '#workbench') {
    try { history.pushState({ shipWorkbench: true }, '', '#workbench') }
    catch { location.hash = 'workbench' }
    showView('workbench')
  }
}

function enterWorkbench() {
  if (messageInput.value.trim()) openWorkbench()
  updateFeedButton()
}

messageInput.addEventListener('input', event => {
  if (!event.isComposing) enterWorkbench()
})
messageInput.addEventListener('compositionend', enterWorkbench)
workshopLink.addEventListener('click', event => {
  event.preventDefault()
  openWorkbench()
})
workshopTab.addEventListener('click', event => {
  event.preventDefault()
  openWorkbench()
  if (window.scrollY > 0) window.scrollTo(0, 0)
})

homeTab.addEventListener('click', event => {
  event.preventDefault()
  if (location.hash !== '#workbench') return
  if (history.state?.shipWorkbench) {
    history.back()
  } else {
    try { history.replaceState(null, '', location.href.split('#')[0]) }
    catch { location.hash = '' }
    showView('home')
  }
})

const finePointer = matchMedia('(hover: hover) and (pointer: fine)')
function resetPetOffset() {
  cancelAnimationFrame(pointerFrame)
  pointerFrame = undefined
  petActor.style.removeProperty('translate')
}

habitat.addEventListener('pointermove', event => {
  if (stage.dataset.view !== 'workbench' || !finePointer.matches || reduced.matches) return
  pointerX = event.clientX
  pointerY = event.clientY
  if (pointerFrame != null) return
  pointerFrame = requestAnimationFrame(() => {
    pointerFrame = undefined
    const bounds = habitat.getBoundingClientRect()
    const x = (pointerX - bounds.left) / bounds.width - .5
    const y = (pointerY - bounds.top) / bounds.height - .5
    const ratio = window.devicePixelRatio
    const dx = Math.round(x * 10 * ratio) / ratio
    const dy = Math.round(y * 7 * ratio) / ratio
    const offset = `${dx}px ${dy}px`
    if (petActor.style.translate !== offset) petActor.style.translate = offset
  })
}, { passive: true })
habitat.addEventListener('pointerleave', resetPetOffset)

function quotedMessage(meal) {
  return '“' + meal.message + '”'
}

function diary(fresh = false) {
  const list = $('#meals')
  $('#empty').hidden = meals.length > 0
  list.replaceChildren()
  for (const meal of meals) {
    const row = document.createElement('li')
    row.dataset.mealHash = meal.hash
    row.innerHTML = '<div class="meta"><code></code><time></time></div><div class="message"></div><div class="line"></div>'
    const time = row.querySelector('time')
    time.dateTime = meal.fedAt
    time.textContent = new Date(meal.fedAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})
    time.title = new Date(meal.fedAt).toLocaleString()
    row.querySelector('code').textContent = meal.hash.slice(0,7)
    const message = row.querySelector('.message')
    message.textContent = message.title = quotedMessage(meal)
    const line = row.querySelector('.line')
    line.textContent = line.title = meal.line
    if (fresh && !list.children.length) row.className = 'fresh'
    list.append(row)
  }
  if (pendingMeal && meals.some(meal => meal.hash === pendingMeal)) {
    finishDemoMeal()
  }
}

function updateFeedButton() {
  feedButton.disabled = pet?.dead || !canFeed || !messageInput.value.trim() || sending || !!pendingMeal || busy
  const label = $('#feed-label')
  const next = sending ? 'Making a commit…' : pendingMeal || busy ? 'Serving a meal…' : 'Commit & feed'
  if (label.textContent !== next) label.textContent = next
}

function finishDemoMeal(message = '') {
  clearTimeout(mealTimeout)
  pendingMeal = undefined
  feedback.textContent = message
  if (message && !busy) state('hungry')
  updateFeedButton()
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (feedButton.disabled || stage.dataset.view !== 'workbench') return
  const message = messageInput.value.trim()
  sending = true
  feedback.textContent = ''
  state('waiting')
  updateFeedButton()
  try {
    const result = await fetch('/demo-feed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
      signal: AbortSignal.timeout(8000),
    })
    if (result.status === 409) { poll(); return }
    if (!result.ok) throw Error()
    const { hash } = await result.json()
    if (messageInput.value.trim() === message) messageInput.value = ''
    if (!meals.some(meal => meal.hash === hash)) {
      pendingMeal = hash
      mealTimeout = setTimeout(() => {
        finishDemoMeal('The diary is still waiting for Git. Check the connection above.')
      }, 12000)
    }
  } catch {
    feedback.textContent = 'Could not confirm the demo commit. Check the diary and try again.'
    if (!busy) state('hungry')
  } finally {
    sending = false
    updateFeedButton()
    poll()
  }
})

const moods = {
  healthy: ['Healthy', 'That hit the spot!', 'A healthy pixel kitten holding up a paw'],
  worried: ['Worried', 'Quick, ship something!', 'A worried kitten trembling with drooping ears'],
  hungry: ['Hungry', 'Got a commit for me?', 'The hungry kitten slouches with drooping ears'],
  waiting: ['Waiting for Git', 'I smell a commit.', 'The kitten perks up and leans forward'],
  eating: ['Eating', 'Chomp!', 'The kitten leans in and takes a bite with its eyes closed'],
  happy: ['Happy', 'That hit the spot!', 'The happy kitten sits upright and lifts a paw'],
}

function state(next, hint = '') {
  const [title, line, description] = moods[next]
  stage.dataset.petState = next
  $('#mood').textContent = title
  $('#pet-line').textContent = line
  $('.pet-sprite').setAttribute('aria-label', description)
  $('#hint').textContent = hint
  playReaction(next)
}
const delay = ms => new Promise(resolve => setTimeout(resolve,ms))
async function feed() {
  if (busy || !queue.length) return
  busy = true
  const run = generation
  openWorkbench()
  updateFeedButton()
  while (queue.length) {
    const meal = queue.shift()
    state('eating', 'Commit ' + meal.hash.slice(0, 7))
    await delay(850)
    if (generation !== run) return
    meals = [meal,...meals].slice(0,5)
    diary(true)
    $('#announce').textContent = 'Ate '+meal.message+'. '+meal.line
    await delay(850)
    if (generation !== run) return
    state('happy')
    await delay(queue.length ? 1200 : 2850)
    if (generation !== run) return
  }
  busy = false
  drawClock()
  updateFeedButton()
}
async function poll() {
  if (reading) { readAgain = true; return }
  clearTimeout(pollTimer)
  reading = true
  const version = actionVersion
  try {
    const result = await fetch('/pet-state'+(cursor == null ? '' : '?after='+cursor), {cache:'no-store',signal:AbortSignal.timeout(6000)})
    if (!result.ok) throw Error()
    const data = await result.json()
    if (version !== actionVersion || commandPending) return
    const previewChanged = previewVersion && data.previewVersion && previewVersion !== data.previewVersion
    if (previewChanged && !busy && !sending && !pendingMeal) {
      location.reload()
      return
    }
    if (!previewChanged) previewVersion = data.previewVersion
    $('#repo').classList.toggle('live',data.connected)
    const repoName = $('#name')
    const name = data.connected ? data.repoName : 'Waiting for Git'
    if (repoName.textContent !== name) repoName.textContent = name
    canFeed = data.connected && data.demoEnabled
    form.hidden = !data.demoEnabled
    workshopLink.hidden = data.demoEnabled
    if (!data.demoEnabled) {
      const copy = $('#start-copy')
      const instruction = 'Make a Git commit in ' + data.repoName + ' to feed the kitten.'
      if (copy.textContent !== instruction) copy.textContent = instruction
    }
    const changed = renderPet(data.pet)
    if (changed || pet.dead || cursor == null || data.revision < cursor) {
      meals = data.meals.slice(0,5)
      diary()
    } else {
      queue.push(...data.events.filter(m => m.revision > cursor))
      feed()
    }
    cursor = data.revision
  } catch {
    $('#repo').classList.remove('live')
    $('#name').textContent = 'Reconnecting…'
    canFeed = false
    updateFeedButton()
  } finally {
    reading = false
    pollTimer = setTimeout(poll, readAgain ? 0 : pet?.demoMode && !pet.dead ? 300 : 1000)
    readAgain = false
  }
}
poll()

const canvas = $('canvas')
const ctx = canvas.getContext('2d')
const muzzle = { x: 59, y: 136 }
let reactionFrame

function spark(x, y, radius) {
  ctx.fillRect(x - radius, y - 1, radius * 2, 2)
  ctx.fillRect(x - 1, y - radius, 2, radius * 2)
}

function drawCommit(x, y, size) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(size, size)
  ctx.fillStyle = '#11364f'
  ctx.fillRect(-12, -9, 24, 18)
  ctx.fillRect(-9, -12, 18, 24)
  ctx.fillStyle = '#85cffe'
  ctx.fillRect(-9, -8, 18, 16)
  ctx.fillRect(-7, -10, 14, 20)
  ctx.fillStyle = '#176090'
  ctx.fillRect(-7, -1, 14, 2)
  ctx.fillRect(-2, -4, 4, 8)
  ctx.fillRect(-4, -2, 8, 4)
  ctx.restore()
}

function playReaction(next) {
  cancelAnimationFrame(reactionFrame)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  if (next !== 'happy' && next !== 'eating') return

  if (reduced.matches) {
    if (next === 'eating') drawCommit(muzzle.x, muzzle.y + 20, .75)
    return
  }

  const started = performance.now()
  function frame(now) {
    const elapsed = now - started
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (elapsed >= 1200) return

    if (next === 'eating' && elapsed < 640) {
      const progress = elapsed / 640
      drawCommit(muzzle.x + 44 * (1 - progress), muzzle.y - 77 * (1 - progress ** 2), 1 - .46 * progress)
    } else {
      const progress = next === 'eating' ? (elapsed - 640) / 560 : elapsed / 1200
      ctx.globalAlpha = 1 - progress
      const spread = 12 + progress * 30
      ctx.fillStyle = '#85cffe'
      spark(muzzle.x - spread, muzzle.y - spread * .64, 3)
      spark(muzzle.x + spread, muzzle.y - spread * .95, 4)
      ctx.fillStyle = '#ffd4a6'
      spark(muzzle.x + spread * .7, muzzle.y + spread * .45, 2)
      ctx.globalAlpha = 1
    }

    reactionFrame = requestAnimationFrame(frame)
  }

  reactionFrame = requestAnimationFrame(frame)
}
