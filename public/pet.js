const $ = selector => document.querySelector(selector)
const stage = $('#stage')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let cursor, previewVersion, meals = [], queue = [], busy = false, mood = 'hungry', start = 0

function diary(fresh = false) {
  const list = $('#meals')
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
    for (const key of ['message','line']) {
      const field = row.querySelector('.'+key)
      field.textContent = field.title = meal[key]
    }
    if (fresh && !list.children.length) row.className = 'fresh'
    list.append(row)
  }
}

function state(next, text, hint) {
  stage.dataset.petState = mood = next
  start = performance.now()
  $('#mood').textContent = next[0].toUpperCase()+next.slice(1)
  $('#bubble').textContent = text
  $('#hint').textContent = hint
}
const delay = ms => new Promise(resolve => setTimeout(resolve,ms))
async function feed() {
  if (busy || !queue.length) return
  busy = true
  while (queue.length) {
    const meal = queue.shift()
    state('eating','Nom nom nom!', 'Munching on '+meal.hash.slice(0,7))
    await delay(850)
    meals = [meal,...meals].slice(0,5)
    diary(true)
    $('#announce').textContent = 'Ate '+meal.message+'. '+meal.line
    await delay(850)
    state('happy','Yum! ♥','Thanks for the commit!')
    await delay(queue.length ? 1200 : 2850)
  }
  state('hungry','Got a commit?','Commit to feed me')
  busy = false
}
async function poll() {
  try {
    const result = await fetch('/pet-state'+(cursor == null ? '' : '?after='+cursor), {cache:'no-store',signal:AbortSignal.timeout(6000)})
    if (!result.ok) throw Error()
    const data = await result.json()
    const previewChanged = previewVersion && data.previewVersion && previewVersion !== data.previewVersion
    if (previewChanged && !busy) {
      location.reload()
      return
    }
    if (!previewChanged) previewVersion = data.previewVersion
    $('#repo').classList.toggle('live',data.connected)
    $('#name').textContent = data.connected ? data.repoName : 'Waiting for Git'
    if (cursor == null || data.revision < cursor) {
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
  } finally {
    setTimeout(poll,1000)
  }
}
poll()

const ctx = $('canvas').getContext('2d')
const ink='#332339', gold='#ffae4e', cream='#fff1cb', shade='#e47741', pink='#ff8c80'
function gradient(x1, y1, x2, y2, stops) {
  const fill = ctx.createLinearGradient(x1, y1, x2, y2)
  for (const [at, color] of stops) fill.addColorStop(at, color)
  return fill
}

function rect(x,y,w,h,c=ink) {
  ctx.fillStyle=c
  ctx.fillRect(Math.round(x),Math.round(y),w,h)
}
function shape(color, path) {
  ctx.fillStyle=color
  ctx.fill(new Path2D(path))
}
function mirror(fn) {
  fn()
  ctx.save()
  ctx.scale(-1,1)
  fn()
  ctx.restore()
}
function cloud(x,y) {
  const dark='#d261ec', light='#f99de0'
  rect(x,y,40,3,dark)
  rect(x+3,y-4,34,5,light)
  rect(x+7,y-8,25,5,light)
  rect(x+15,y-12,14,5,light)
  rect(x+18,y-14,7,3,light)
}
function heart(x,y,s) {
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(s,s)
  shape(ink,'M1 0h3v1h1V0h3v1h1v4H8v1H7v1H6v1H5v1H4V8H3V7H2V6H1V5H0V1h1z')
  shape('#ff6076','M1 1h3v1h1V1h3v4H7v1H6v1H5v1H4V7H3V6H2V5H1z')
  rect(2,2,1,1,'white')
  ctx.restore()
}
function meadow(t) {
  const sky = gradient(28,0,156,110,[[0,'#140653'],[.36,'#480acb'],[.65,'#ba16e2'],[.83,'#ff398e'],[1,'#ff8d53']])
  rect(0,0,200,160,sky)
  for (let i=0;i<32;i++) {
    const x=i*57%197+1, y=i*29%70+5
    rect(x,y,i%5?1:2,1,i%3?'#eddbff94':'#fff4d7db')
  }
  for (const [x,y] of [[30,21],[169,29],[56,45],[189,60]]) {
    rect(x,y-2,1,5,'#fff5f7')
    rect(x-2,y,5,1,'#fff5f7')
  }
  const sun = gradient(0,39,0,91,[[0,'#fff0a2'],[.45,'#ffab59'],[1,'#ff4474']])
  shape(sun,'M143 40h18v3h6v4h5v5h3v6h2v15h-2v7h-4v5h-6v4h-9v2h-11v-2h-8v-4h-6v-5h-4v-7h-2V58h2v-6h3v-5h5v-4h8z')
  for (let y=67;y<92;y+=5) rect(126,y,50,1,'#ff5e9e88')
  const drift=Math.round(4*Math.sin(t/4200))
  cloud(-14+drift,37)
  cloud(11+drift,67)
  cloud(173+drift,50)
  rect(0,87,200,2,'#ffb686b0')
  rect(0,93,200,2,'#f770bfb0')

  const farHills = gradient(0,83,200,119,[[0,'#361d8d'],[.55,'#4034aa'],[1,'#260c6c']])
  const nearHills = gradient(0,94,190,123,[[0,'#064e78'],[.5,'#166987'],[1,'#162989']])
  for(let x=0;x<200;x+=3){
    const y=Math.round(90+9*Math.sin(x*.08-2)+4*Math.sin(x*.14))
    rect(x,y,3,33,farHills)
    rect(x,y,3,1,'#ff75db66')
  }
  for(let x=-8;x<210;x+=12){
    const y=Math.round(97+6*Math.sin(x*.12))
    rect(x,y,10,18,nearHills)
    rect(x-3,y+3,16,18,nearHills)
    rect(x-4,y+7,17,17,'#0e4c6a')
  }
  const grass = gradient(35,107,112,161,[[0,'#34e8ae'],[.2,'#18bdab'],[.58,'#158699'],[1,'#1b3a83']])
  rect(0,109,200,51,grass)
  rect(0,109,200,2,'#8affc5a3')
  for(let i=0;i<60;i++) {
    const x=i*71%200,y=112+i*19%47
    const c=i%3?'#89ffca48':'#aeffe8a0'
    rect(x,y,4,1,c)
    rect(x+1,y-1,1,1,c)
  }
  for(const [x,y,c] of [[15,123,'#ffd4f4'],[34,143,'#ff60c8'],[51,137,'#c6fff6'],[178,131,'#f9d6ff'],[160,149,'#f57aff'],[192,116,'#ffee91'],[11,152,'#ffee91']]){
    rect(x,y,2,6,'#0b566e')
    rect(x-3,y+3,3,2,'#0b566e')
    rect(x-1,y-4,4,8,c)
    rect(x-3,y-2,8,4,c)
    rect(x,y-1,2,2,'#ffb35c')
  }
  rect(65,124,70,8,'#15396380')
  rect(75,122,50,12,'#15396350')
}
function cat(t,elapsed) {
  const happy=mood==='happy', eating=mood==='eating'
  const bite=eating && elapsed>650 && elapsed<1460
  const bounce = happy ? Math.max(0, Math.sin(elapsed / 187)) * Math.exp(-elapsed / 770) : 0
  const anticipation = eating && elapsed < 650 ? Math.sin(elapsed / 650 * Math.PI) * .07 : 0
  const chomp = bite ? Math.sin((elapsed - 650) / 65) * .055 : 0
  const offset = happy ? -18 * bounce : 1.4 * Math.sin(t / 500)
  ctx.save()
  ctx.translate(100,Math.round(127+offset))
  ctx.scale(2 * (1 + anticipation + chomp - bounce * .04), 2 * (1 - anticipation - chomp + bounce * .06))
  const fur = gradient(0,-32,0,0,[[0,'#ffd27a'],[.54,'#ffb14d'],[1,'#fd8a44']])
  // Curled tail
  ctx.save()
  ctx.translate(11,-3)
  ctx.rotate(Math.sin(t/320)*.12)
  shape(ink,'M0 0v-6h5v-2H4v-6h1v-1h5v1h1v2h1v8h-1v2H9v2H7v1H0z')
  shape(gold,'M1 -1v-4h5v-4H5v-5h5v2h1v8h-1v2H8v1z')
  rect(5,-14,5,4,cream)
  rect(6,-8,5,2,shade)
  ctx.restore()
  mirror(()=>{
    shape(ink,'M0 -26v-3h5v-1h2v-2h2v-1h5v1h1v2h1v10h1v3h1v8h-1v3h-2v2h-2v4h-2v1H6V0H0z')
    shape(fur,'M0 -26v-2h5v1h1v-2h2v-2h2v-1h3v1h1v2h1v10h1v3h1v6h-1v3h-2v2h-2v4H0z')
    shape(shade,'M0 -1v-2h11v-2h3v-2h2v2h-1v1h-2v3h-1v1H6v-1z')
    shape(pink,'M9 -26v-2h2v-2h2v6h-2v-2z')
    rect(13,-20,3,2,shade)
    rect(14,-17,3,1,shade)
    rect(3,-28,2,4,shade)
    shape(cream,'M0 -15h3v1h2v2h2v2h2v3h1v4H0z')
    shape(ink,'M5 0v-5h1v-1h5v1h1v5z')
    rect(6,-5,5,5,cream)
    rect(6,-5,5,2,gold)
    rect(9,-2,1,2,'#e7ba91')
    rect(9,-13,5,2,pink)
    if(happy || bite) {
      rect(5,-17,5,2)
      rect(6,-18,3,1)
      rect(5,-15,1,1)
      rect(9,-15,1,1)
    } else if(t%3900>3750) rect(5,-16,5,1)
    else {
      rect(5,-19,5,5)
      rect(6,-20,3,7)
      rect(6,-19,2,2,'white')
      rect(8,-15,1,1,'#a88993')
    }
  })
  rect(-1,-28,2,6,shade)
  if(happy || eating) {
    const height=bite && Math.sin(elapsed/55)>0 ? 2 : 6
    rect(-4,-13,8,height)
    rect(-3,-13+height,6,1)
    if(height>2) rect(-2,-9,4,2,pink)
  } else {
    rect(-1,-13,2,2)
    rect(-3,-11,2,1)
    rect(1,-11,2,1)
  }
  // Sprout
  shape(ink,'M-1 -28v-4h-5v-1h-2v-2h-1v-4h6v1h2v2h2v-2h2v-2h7v5H9v2H7v1H2v4z')
  shape('#8de45c','M-8 -38h5v1h1v2h1v2h-5v-1h-1v-2h-1zM1 -33v-3h1v-1h2v-2h5v4H7v2z')
  rect(0,-35,1,6,'#54b85c')
  rect(4,-38,4,1,'#e6ffa0')
  ctx.restore()
  if(happy){
    heart(45,66+offset,2)
    heart(141,51-offset,2)
    heart(151,82+offset,1)
  }
  if(eating && elapsed<870) {
    ctx.save()
    ctx.translate(100,Math.round(47+58*Math.min(1,(elapsed/760)**2)))
    const size=elapsed<760?2:1
    ctx.scale(size,size)
    mirror(()=>{
      shape(ink,'M0 -8h4v1h2v2h2v10H6v2H4v1H0z')
      shape('#e68c46','M0 -7h4v1h1v2h2v8H5v2H3v1H0z')
      rect(0,-5,5,9,'#ffce70')
    })
    for(const [x,y] of [[-4,-4],[1,-5],[3,0],[-2,-1],[-4,3],[1,4]]) rect(x,y,2,2,'#804036')
    ctx.restore()
  } else if(bite){
    for(let j=0;j<8;j++) {
      const d=(elapsed+j*41)%320/320
      rect(100+(j%2?1:-1)*(6+25*d),103-10*Math.sin(d*Math.PI)+12*d,3,3,j%3?'#ffdc73':ink)
    }
  }
}
let last = -100
function draw(now) {
  requestAnimationFrame(draw)
  if(now-last < 50) return
  last=now
  const t=reduced.matches?0:now
  ctx.setTransform(3,0,0,3,0,0)
  meadow(t)
  cat(t,reduced.matches ? (now-start<850?570:1020) : now-start)
}
requestAnimationFrame(draw)
