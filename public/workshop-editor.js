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
  if (!response.ok) throw new Error('Workshop code could not be loaded')
  const file = (await response.text()).replace(/\r\n/g, '\n')
  const start = file.indexOf('function drawClock() {')
  const end = file.indexOf('\nfunction renderPet(', start)
  const source = start >= 0 && end > start ? file.slice(start, end).trimEnd() : file.split('\n').slice(0, 16).join('\n')
  const firstLine = start >= 0 && end > start ? file.slice(0, start).split('\n').length : 1
  const firstBeat = source.indexOf('\n') + 1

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
    lineNumbersMinChars: 3, lineDecorationsWidth: 8,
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
  const isPlaying = () => visible && !document.hidden && stage.dataset.view === 'workbench' && !reduced.matches

  function paint(target) {
    if (target < offset) {
      model.setValue('')
      offset = 0
    }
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
    view.revealLineInCenterIfOutsideViewport(position.lineNumber, editor.ScrollType.Immediate)
  }

  function tick() {
    timer = undefined
    if (!isPlaying()) return
    const next = offset === source.length ? firstBeat : Math.min(source.length, offset + 5)
    paint(next)
    timer = setTimeout(tick, offset === source.length ? 8200 : source[offset - 1] === '\n' ? 90 : 42)
  }

  paint(reduced.matches ? source.length : firstBeat)
  playback = () => {
    if (reduced.matches) {
      paint(source.length)
      view.layoutContentWidget(caret)
    }
    if (!isPlaying()) {
      clearTimeout(timer)
      timer = undefined
    } else if (timer == null) {
      timer = setTimeout(tick, offset === source.length ? 1200 : 260)
    }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    playback()
  }).observe(scene)
}

function syncEditor() {
  if (stage.dataset.view === 'workbench' && !loading) {
    loading = loadEditor().catch(error => {
      console.warn('Workshop editor could not start.', error.message)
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
  plane.style.removeProperty('transform')
}

let lastX, lastY
habitat.addEventListener('pointermove', event => {
  if (scene.hidden || !tiltEnabled.matches || stage.dataset.view !== 'workbench') return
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
    const tiltX = Math.max(-.5, Math.min(.5, y)) * -13
    const tiltY = Math.max(-.5, Math.min(.5, x)) * 17
    plane.style.transform = `perspective(850px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`
  })
}, { passive: true })
habitat.addEventListener('pointerleave', resetTilt)
tiltEnabled.addEventListener('change', resetTilt)
