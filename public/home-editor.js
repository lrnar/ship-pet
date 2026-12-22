const stage = document.querySelector('#stage')
const habitat = document.querySelector('.habitat')
const scene = document.querySelector('.editor-scene')
const plane = scene.querySelector('.editor-plane')
const mount = scene.querySelector('.editor-code')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const tiltEnabled = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')

let loading, playback, pointerFrame
let visible = false

function addEditorStyles() {
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = new URL('./monaco/editor.css', import.meta.url)
  return new Promise((resolve, reject) => {
    link.onload = resolve
    link.onerror = reject
    document.head.append(link)
  })
}

async function loadEditor() {
  globalThis.MonacoEnvironment = {
    getWorker: () => new Worker(new URL('./monaco/worker.js', import.meta.url), { type: 'module' }),
  }
  const [{ editor }, response] = await Promise.all([
    import('./monaco/editor.js'),
    fetch(new URL('./pet.js', import.meta.url)),
    addEditorStyles(),
  ])
  if (!response.ok) throw new Error('Home code could not be loaded')
  const file = (await response.text()).replace(/\r\n/g, '\n')
  // Cycle complete top-level functions, keeping the original file line numbers.
  const snippets = Array.from(file.matchAll(/^function (\w+)\([^\n]*\) \{[\s\S]*?^\}/gm))
    .filter(([, name]) => ['drawClock', 'moveComposer', 'openWorkbench', 'diary',
      'updateFeedButton', 'drawCommit', 'finishDockDrag', 'playReaction'].includes(name))
    .map(match => ({
      source: match[0],
      firstLine: file.slice(0, match.index).split('\n').length,
    }))
  if (!snippets.length) throw new Error('No pet functions found')
  let current = 0
  let { source, firstLine } = snippets[current]

  editor.defineTheme('ship-pet-workshop', {
    base: 'vs-dark', inherit: true, rules: [],
    colors: {
      'editor.background': '#121b27',
      'editorGutter.background': '#121b27',
      'editorLineNumber.foreground': '#738ba1',
      'editorLineNumber.activeForeground': '#b6eaff',
      'editor.lineHighlightBackground': '#1a2939',
    },
  })
  scene.hidden = false
  const model = editor.createModel('', 'javascript')
  const view = editor.create(mount, {
    model, theme: 'ship-pet-workshop', readOnly: true, domReadOnly: true,
    automaticLayout: true, minimap: { enabled: false }, folding: false,
    lineNumbers: line => String(firstLine + line - 1),
    lineNumbersMinChars: 3, lineDecorationsWidth: 6, wordWrap: 'on',
    renderLineHighlight: 'line', renderLineHighlightOnlyWhenFocus: false,
    padding: { top: 9, bottom: 9 }, scrollBeyondLastLine: false,
    contextmenu: false, links: false, occurrencesHighlight: 'off',
    fontFamily: 'Cascadia Code, Consolas, monospace', fontSize: 12, lineHeight: 18,
    scrollbar: { horizontal: 'hidden', vertical: 'hidden', handleMouseWheel: false },
  })
  const cursor = document.createElement('span')
  cursor.className = 'workshop-caret'
  const caret = {
    getId: () => 'ship-pet-workshop-caret',
    getDomNode: () => cursor,
    getPosition: () => reduced.matches ? null : { position: view.getPosition(), preference: [editor.ContentWidgetPositionPreference.EXACT] },
  }
  view.addContentWidget(caret)

  let offset = 0
  let timer
  const isPlaying = () => visible && !document.hidden && stage.dataset.view === 'home' && !reduced.matches

  function paint(target) {
    const lineNumber = model.getLineCount()
    const column = model.getLineMaxColumn(lineNumber)
    model.applyEdits([{
      range: { startLineNumber: lineNumber, startColumn: column, endLineNumber: lineNumber, endColumn: column },
      text: source.slice(offset, target),
    }])
    offset = target
    const lastLine = model.getLineCount()
    const position = { lineNumber: lastLine, column: model.getLineMaxColumn(lastLine) }
    view.setPosition(position)
    view.layoutContentWidget(caret)
    view.revealPositionInCenterIfOutsideViewport(position, editor.ScrollType.Immediate)
  }

  function tick() {
    timer = undefined
    if (!isPlaying()) return
    if (offset === source.length) {
      current = (current + 1) % snippets.length
      source = snippets[current].source
      firstLine = snippets[current].firstLine
      model.setValue('')
      offset = 0
    }
    paint(offset ? Math.min(source.length, offset + 5) : source.indexOf('\n') + 1)
    timer = setTimeout(tick, offset === source.length ? 650 : source[offset - 1] === '\n' ? 90 : 42)
  }

  paint(reduced.matches ? source.length : source.indexOf('\n') + 1)
  playback = () => {
    if (reduced.matches) {
      paint(source.length)
      view.layoutContentWidget(caret)
    }
    if (!isPlaying()) {
      clearTimeout(timer)
      timer = undefined
    } else if (timer == null) {
      timer = setTimeout(tick, 260)
    }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    playback()
  }).observe(scene)
}

function syncEditor() {
  if (stage.dataset.view === 'home' && !loading) {
    loading = loadEditor().catch(error => {
      console.warn('Home editor could not start.', error.message)
      scene.hidden = true
    })
  }
  playback?.()
}

new MutationObserver(syncEditor).observe(stage, { attributes: true, attributeFilter: ['data-view'] })
document.addEventListener('visibilitychange', syncEditor)
reduced.addEventListener('change', syncEditor)
syncEditor()

function resetTilt() {
  cancelAnimationFrame(pointerFrame)
  pointerFrame = undefined
  delete plane.dataset.tracking
  plane.style.removeProperty('--pitch')
  plane.style.removeProperty('--yaw')
  plane.style.removeProperty('translate')
}

let lastX, lastY
habitat.addEventListener('pointermove', event => {
  if (scene.hidden || !tiltEnabled.matches || stage.dataset.view !== 'home') return
  lastX = event.clientX
  lastY = event.clientY
  if (pointerFrame != null) return
  pointerFrame = requestAnimationFrame(() => {
    pointerFrame = undefined
    const rect = scene.getBoundingClientRect()
    const x = (lastX - rect.left) / rect.width - .5
    const y = (lastY - rect.top) / rect.height - .5
    if (Math.abs(x) > .76 || Math.abs(y) > .81) { resetTilt(); return }

    plane.dataset.tracking = ''
    const tiltX = Math.max(-.5, Math.min(.5, y)) * -8
    const tiltY = Math.max(-.5, Math.min(.5, x)) * 12
    plane.style.setProperty('--pitch', tiltX + 'deg')
    plane.style.setProperty('--yaw', tiltY + 'deg')
    const snap = value => Math.round(value * devicePixelRatio) / devicePixelRatio
    plane.style.translate = snap(tiltY * 1.5) + 'px ' + snap(-tiltX * 2) + 'px'
  })
}, { passive: true })
habitat.addEventListener('pointerleave', resetTilt)
tiltEnabled.addEventListener('change', resetTilt)
