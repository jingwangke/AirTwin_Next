import assert from 'node:assert/strict'
import { Window } from 'happy-dom'
import { createServer } from 'vite'

const window = new Window({ url: 'http://localhost/' })
for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'SVGElement', 'Node', 'Event', 'File']) {
  Object.defineProperty(globalThis, name, { value: name === 'window' ? window : window[name], configurable: true })
}
const { createApp, h, shallowRef, nextTick, ssrContextKey } = await import('vue')
const server = await createServer({ server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' })
try {
  const { FilePicker } = await server.ssrLoadModule('/src/components/FilePicker.tsx')
  const file = shallowRef(null)
  const disabled = shallowRef(false)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(FilePicker, {
    label: '建筑', hint: 'GeoJSON', accept: '.geojson', file: file.value,
    disabled: disabled.value, onChange: value => { file.value = value },
  }) })
  app.provide(ssrContextKey, { modules: new Set() })
  app.mount(host)
  assert.match(host.textContent, /选择文件/)
  file.value = new File(['{}'], 'campus.geojson')
  disabled.value = true
  await nextTick()
  assert.match(host.textContent, /campus.geojson/)
  assert.equal(host.querySelector('input').disabled, true)
  assert.equal(host.querySelector('label').htmlFor, host.querySelector('input').id)
  app.unmount()

  const { TaskId } = await server.ssrLoadModule('/src/components/TaskId.tsx')
  const id = shallowRef('job-one')
  const app2 = createApp({ render: () => h(TaskId, { id: id.value }) })
  app2.provide(ssrContextKey, { modules: new Set() })
  app2.mount(host)
  assert.equal(host.querySelector('input').value, 'job-one')
  id.value = 'job-two'
  await nextTick()
  assert.equal(host.querySelector('input').value, 'job-two')
  host.querySelector('button').click()
  await new Promise(resolve => setTimeout(resolve, 20))
  await nextTick()
  assert.match(host.querySelector('[role=status]').textContent, /已复制|已选中/)
  app2.unmount()
  assert.equal(host.childElementCount, 0)
  const { AppDialog, confirmDialog } = await server.ssrLoadModule('/src/components/AppDialog.tsx')
  const app3=createApp(AppDialog)
  app3.provide(ssrContextKey,{modules:new Set()})
  app3.mount(host)
  const pending=confirmDialog('确认删除测试记录？')
  await nextTick()
  assert.ok(host.querySelector('[role=alertdialog]'))
  assert.equal(host.querySelector('input'),null)
  host.querySelector('[data-cancel]').click()
  assert.equal(await pending,false)
  const accepted=confirmDialog('确认操作')
  await nextTick()
  host.querySelector('footer .primary').click()
  assert.equal(await accepted,true)
  app3.unmount()
  const {JobOutcome}=await server.ssrLoadModule('/src/components/JobOutcome.tsx')
  const job=shallowRef({kind:'VALIDATE_SCENE',state:'SUCCEEDED',result:{valid:true,buildingCount:0,stationCount:7,warnings:['投影警告']}})
  const app4=createApp({render:()=>h(JobOutcome,{job:job.value,value:job.value.result})})
  app4.provide(ssrContextKey,{modules:new Set()})
  app4.mount(host)
  assert.match(host.textContent,/区域校验报告/)
  assert.match(host.textContent,/基站：7/)
  assert.match(host.textContent,/投影警告/)
  job.value={kind:'VALIDATE_SCENE',state:'FAILED',error_message:'建筑坐标无效'}
  await nextTick()
  assert.match(host.textContent,/区域校验失败/)
  assert.match(host.textContent,/建筑坐标无效/)
  job.value={kind:'RADIO_MAP',state:'QUEUED'}
  await nextTick()
  assert.match(host.textContent,/等待计算服务/)
  app4.unmount()
  console.log('Vue DOM regression checks passed: reactive props, file picker, task ID, copy, dialog confirmation/cancellation, unmount')
} finally {
  await server.close()
  await window.happyDOM.close()
}
