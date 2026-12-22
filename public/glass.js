{
  const svgNamespace = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNamespace, 'svg')
  svg.classList.add('glass-defs')
  svg.setAttribute('aria-hidden', 'true')
  document.body.prepend(svg)

  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  const scale = 64

  function bend(image, left, top, width, height, radius, depth) {
    const rim = Math.min(17, radius)
    for (let y = 0; y < height; y++) {
      const dy = y + .5 - Math.max(radius, Math.min(height - radius, y + .5))
      for (let x = 0; x < width; x++) {
        const dx = x + .5 - Math.max(radius, Math.min(width - radius, x + .5))
        const distance = Math.hypot(dx, dy)
        if (distance <= radius - rim || distance > radius) continue
        const edge = (distance - radius + rim) / rim
        const amount = -depth * edge ** 1.5 * 255 / (distance * scale)
        const offset = ((y + top) * image.width + x + left) * 4
        image.data[offset] += dx * amount
        image.data[offset + 1] += dy * amount
      }
    }
  }

  function createMap(width, height) {
    const image = context.createImageData(width, height)
    image.data.fill(128)
    for (let index = 3; index < image.data.length; index += 4) image.data[index] = 255
    return image
  }

  function createFilter(surface, name) {
    const filter = document.createElementNS(svgNamespace, 'filter')
    filter.id = 'refraction-' + name
    filter.setAttribute('filterUnits', 'userSpaceOnUse')
    filter.setAttribute('color-interpolation-filters', 'sRGB')
    filter.setAttribute('x', '0')
    filter.setAttribute('y', '0')
    filter.innerHTML = `
      <feImage x="0" y="0" preserveAspectRatio="none" result="bend"/>
      <feDisplacementMap in="SourceGraphic" in2="bend" scale="${scale}"
        xChannelSelector="R" yChannelSelector="G"/>
    `
    const map = filter.firstElementChild
    svg.append(filter)
    surface.style.setProperty('--refraction-' + name, `url("#${filter.id}")`)

    return image => {
      for (const node of [map, filter]) {
        node.setAttribute('width', image.width)
        node.setAttribute('height', image.height)
      }
      canvas.width = image.width
      canvas.height = image.height
      context.putImageData(image, 0, 0)
      map.setAttribute('href', canvas.toDataURL('image/png'))
    }
  }

  for (const surface of document.querySelectorAll('[data-glass]')) {
    const name = surface.dataset.glass
    if (!context || !CSS.supports('backdrop-filter', 'url("#refraction-dock")')) continue

    const updateFilter = createFilter(surface, name)
    const selection = surface.parentElement.querySelector('.dock-selection')
    const activeFilters = selection && [
      createFilter(surface, 'home'),
      createFilter(surface, 'workbench'),
    ]
    let previousSize

    new ResizeObserver(() => {
      const width = surface.offsetWidth
      const height = surface.offsetHeight
      const declaredRadius = parseFloat(getComputedStyle(surface).borderTopLeftRadius)
      const radius = Math.min(declaredRadius, width / 2, height / 2)
      const size = `${width}x${height}/${radius}`
      if (!radius || size === previousSize) return
      previousSize = size

      const image = createMap(width, height)
      bend(image, 0, 0, width, height, radius, selection ? 20 : 10)
      updateFilter(image)
      if (!selection) return

      // Both rims sample the same backdrop before any tab text is painted.
      const pillWidth = selection.offsetWidth
      const pillHeight = selection.offsetHeight
      const pillRadius = Math.min(pillWidth, pillHeight) / 2
      activeFilters.forEach((update, index) => {
        const combined = new ImageData(new Uint8ClampedArray(image.data), width, height)
        bend(combined, selection.offsetLeft + index * pillWidth, selection.offsetTop, pillWidth, pillHeight, pillRadius, 13)
        update(combined)
      })
    }).observe(surface, { box: 'border-box' })
  }
}
