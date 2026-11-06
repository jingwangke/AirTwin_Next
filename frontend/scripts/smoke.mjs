const base = 'http://127.0.0.1:9222'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const targets = await fetch(`${base}/json`).then((response) => response.json())
const target = targets.find((item) => item.type === 'page' && item.url.includes('4173'))
if (!target) {
  console.error('No page target found')
  process.exit(1)
}

const ws = new WebSocket(target.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map()
const exceptions = []

ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result)
  }
  if (message.method === 'Runtime.exceptionThrown') {
    exceptions.push(message.params.exceptionDetails.text)
  }
})

const opened = new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
await opened

function command(method, params = {}) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  })
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text)
  }
  return result.result.value
}

await command('Runtime.enable')
await command('Page.enable')
await command('Page.navigate', { url: 'http://127.0.0.1:4173/?smoke=1' })
await sleep(1800)

const checks = []
const check = (name, condition, detail = '') => {
  checks.push({ name, ok: Boolean(condition), detail })
  console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
}

check('page title', await evaluate('document.title'), await evaluate('document.title'))
check('workflow button', await evaluate('document.querySelector(".btn-run-top")?.textContent.includes("运行仿真")'))
check('coverage rows', await evaluate('document.querySelectorAll(".coverage-table tbody tr").length') === 6)
check('UAV callout', await evaluate('document.querySelector(".uav-pop")?.textContent.includes("UAV-02")'))

await evaluate('document.querySelector(".btn-run-top").click()')
await sleep(250)
check('run modal opens', await evaluate('document.querySelector(".modal")?.textContent.includes("运行新仿真")'))
await evaluate('document.querySelector(".modal .btn.primary").click()')
await sleep(1400)
check('run mutation/toast', await evaluate('document.querySelector(".toast")?.textContent.includes("已创建")'))

await evaluate('document.querySelectorAll(".rtab")[1].click()')
await sleep(150)
check('link tab switches', await evaluate('document.querySelector(".data-table")?.textContent.includes("路径损耗")'))

await evaluate('document.querySelectorAll(".itab")[1].click()')
await sleep(150)
check('object tab switches', await evaluate('document.querySelector(".object-name")?.textContent.includes("UAV-02")'))

await evaluate('document.querySelectorAll(".layer-chip")[1].click()')
await sleep(100)
check('coverage layer toggles', await evaluate('document.querySelectorAll(".layer-chip")[1].getAttribute("aria-pressed")') === 'false')

await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }))')
await sleep(300)
check('command palette opens', await evaluate('document.querySelector(".command-palette") !== null'))

check('runtime exceptions', exceptions.length === 0, exceptions.join(' | '))
ws.close()
const failed = checks.filter((item) => !item.ok)
process.exit(failed.length ? 1 : 0)
