{
  const svgNamespace = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.classList.add('glass-defs')
  svg.setAttribute('aria-hidden', 'true')
  document.body.prepend(svg)

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const scale = 46

  function renderBendMap(width, height, radius, depth) {
    canvas.width = width
    canvas.height = height
    const image = context.createImageData(width, height)
    const rim = Math.min(17, radius)
    for (let y = 0; y < height; y++) {
      const dy = y + .5 - Math.max(radius, Math.min(height - radius, y + .5))
      for (let x = 0; x < width; x++) {
        const dx = x + .5 - Math.max(radius, Math.min(width - radius, x + .5))
        const distance = Math.hypot(dx, dy)
        const edge = Math.max(0, Math.min(1, (distance - radius + rim) / rim))
        // A clear center with increasing inward sampling at the curved rim.
        const bend = distance ? -depth * edge ** 1.5 / distance : 0
        const offset = (y * width + x) * 4
        image.data[offset] = (0.5 + dx * bend / scale) * 255
        image.data[offset + 1] = (0.5 + dy * bend / scale) * 255
        image.data[offset + 3] = 255
      }
    }
    context.putImageData(image, 0, 0)
    return canvas.toDataURL('image/png')
  }

  for (const surface of document.querySelectorAll('[data-glass]')) {
    const id = 'refraction-' + surface.dataset.glass
    const reference = `url("#${id}")`
    const depth = surface.dataset.glass === 'composer' ? 10 : 20
    if (!context || !CSS.supports('backdrop-filter', reference)) continue

    const filter = document.createElementNS(svgNamespace, 'filter')
    filter.id = id
    filter.setAttribute('filterUnits', 'userSpaceOnUse')
    filter.setAttribute('color-interpolation-filters', 'sRGB')
    filter.innerHTML = `
      <feImage x="0" y="0" preserveAspectRatio="none" result="bend"/>
      <feDisplacementMap in="SourceGraphic" in2="bend" scale="${scale}"
        xChannelSelector="R" yChannelSelector="G"/>
    `
    const map = filter.firstElementChild
    svg.append(filter)

    new ResizeObserver(() => {
      const width = surface.offsetWidth
      const height = surface.offsetHeight
      const declaredRadius = parseFloat(getComputedStyle(surface).borderTopLeftRadius)
      const radius = Math.min(declaredRadius, width / 2, height / 2)
      if (!radius) return

      for (const node of [map, filter]) {
        node.setAttribute('width', width)
        node.setAttribute('height', height)
      }
      filter.setAttribute('x', '0')
      filter.setAttribute('y', '0')
      map.setAttribute('href', renderBendMap(width, height, radius, depth))
      surface.style.setProperty('--refraction', reference)
    }).observe(surface, { box: 'border-box' })
  }
}
