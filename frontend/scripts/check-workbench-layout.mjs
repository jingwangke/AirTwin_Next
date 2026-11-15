// Isolated Chromium layout check against the production CSS; no live service or account.
// Run after vite build: node scripts/check-workbench-layout.mjs <chrome-or-edge-path>
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const executable=process.argv[2]
assert.ok(executable,'Pass the Chromium executable path')
const assets=new URL('../dist/assets/',import.meta.url)
const assetFiles=await readdir(assets)
const file=assetFiles.find(name=>/^index-.*\.css$/.test(name))
assert.ok(file,'Build the frontend before running this check')
const css=await readFile(new URL(file,assets),'utf8')
const sizes=[[1366,768],[1440,900],[1920,1080],[2560,1440],[1200,768],[390,844]]
const fixture=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><div class="live-theme">
  <div class="app-shell live-shell"><header class="topbar"><div class="brand"><b class="brand-name">AirTwin</b><span class="brand-caption">低空数字孪生系统</span></div>
    <div class="workbench-header"><nav class="top-context"><span>研究项目</span><span>五山校区</span><span>任务配置</span></nav><div class="top-work-actions">
    <button class="btn secondary resource-trigger">资源</button><button class="btn secondary context-trigger">摘要</button>
    <button class="btn primary" aria-haspopup="dialog">新建计算</button>
    </div></div><button class="btn secondary">退出</button></header>
    <div class="workspace" data-mode="browse" data-drawer="none">
      <aside class="sidebar live-scroll">资源<div id="calculation-records" class="queue" style="overflow-y:scroll">
        <article class="queue-card job-record on"><button class="task-select"><span class="job-record-heading"><b>航线规划</b><span class="job-record-state" data-state="SUCCEEDED">已完成</span></span><small>五山校区 · v1</small></button>
          <div class="job-record-actions"><button class="record-icon-action" aria-label="复制任务编号"></button><button class="record-icon-action record-delete" aria-label="删除记录"></button></div>
        </article></div></aside>
      <main class="center"><header class="canvas-toolbar">区域工作空间</header><section class="map-panel">地图</section></main>
      <aside id="workbench-context" class="inspector live-scroll"><header class="context-heading context-navigation">
        <nav class="workbench-tabs" aria-label="右栏面板"><button aria-pressed="false"><svg width="15" height="15"></svg><span>场景数据</span></button>
          <button aria-pressed="false"><svg width="15" height="15"></svg><span>任务配置</span></button>
          <button aria-pressed="true"><svg width="15" height="15"></svg><span>结果摘要</span></button></nav>
        <button class="drawer-close" aria-label="收起右栏">×</button></header>
        <div class="fleet-result-tabs" role="group" aria-label="航迹结果内容">
          <button class="btn secondary" aria-pressed="true">机队监控</button><button class="btn secondary" aria-pressed="false">任务分配</button>
        </div>
        <div class="workbench-task-setup"><label>规划网格（米）<input type="number" value="25"/></label>
          <dl class="result-facts"><dt>最低 SINR</dt><dd>−15 dB</dd></dl>
          <div class="setup-heading"><h2>任务配置</h2><span>区域 v1</span></div>
          <form class="task-setup fleet-setup">
            <details class="fleet-setup-section fleet-setup-disclosure" open><summary>任务分配<span class="fleet-setup-count">15 个巡检点</span></summary>
              <div class="fleet-setup-actions"><button type="button" class="btn secondary">导入巡检点</button><button type="button" class="btn secondary">添加巡检点</button><button type="button" class="btn secondary fleet-setup-import">导入完整任务</button></div>
            </details>
            <details class="fleet-setup-section fleet-setup-disclosure" open><summary>机队设置</summary>
              <div class="fleet-setup-grid fleet-setup-grid--two"><label>无人机数量<select><option>5 架</option></select></label>
                <label>起降方式<select><option>分别设置起终点</option></select></label></div>
            </details>
            <details class="fleet-setup-section fleet-setup-disclosure"><summary>安全与通信约束</summary></details>
          </form>
          ${'<p>任务配置测试字段</p>'.repeat(40)}<button class="btn primary" id="rerun">重新计算</button></div></aside>
      <dialog class="app-dialog new-calculation-dialog"><header><h2>新建计算</h2></header>
        <div class="new-calculation-body"><label>任务类型<select><option>多机航迹规划</option></select></label>
          <div class="new-calculation-parameters">${'<p>规划参数</p>'.repeat(100)}<button class="btn primary" id="submit">生成航线</button></div></div>
        <footer><button class="btn secondary">取消</button></footer>
      </dialog>
    </div><footer class="statusbar">AirTwin 仿真平台</footer>
  </div></div>`
const entry=`<!doctype html><meta charset="utf-8"><body data-report="waiting">
  ${sizes.map(([w,h])=>`<iframe width="${w}" height="${h}" src="/fixture"></iframe>`).join('')}
  <script>window.addEventListener('load',async()=>{
    const frames=Array.from(document.querySelectorAll('iframe'));
    await Promise.all(frames.map(frame=>frame.contentDocument.fonts.ready));
    const results=frames.map(frame=>{
      const w=frame.contentWindow,d=frame.contentDocument;
      const area=d.querySelector('.workspace'),left=d.querySelector('.sidebar'),right=d.querySelector('.inspector'),center=d.querySelector('.center');
      const submit=d.querySelector('#submit'),shown=e=>w.getComputedStyle(e).display!=='none';
      const width=w.innerWidth,height=w.innerHeight;
      const browse=shown(center)&&shown(left)===(width>=1440)&&shown(right)===(width>=1440);
      const mapWidth=center.getBoundingClientRect().width;
      const mapSpace=width>=1440
        ?mapWidth>=800&&mapWidth>=width*.58&&left.offsetWidth>=240&&right.offsetWidth>=350
        :mapWidth>=width-4;
      area.dataset.mode='result';area.dataset.drawer='context';
      const result=shown(center)&&shown(right)&&shown(left)===(width>=1440);
      const tabs=Array.from(d.querySelectorAll('.workbench-tabs>button'));
      const rects=tabs.map(button=>button.getBoundingClientRect());
      const separated=rects.every((box,i)=>box.height>=44&&box.width>=55&&(i===0||box.left-rects[i-1].right>=4))
        &&rects[2].right<=right.getBoundingClientRect().right;
      const activeDistinct=()=>w.getComputedStyle(tabs[0]).backgroundColor!==w.getComputedStyle(tabs[2]).backgroundColor
        &&w.getComputedStyle(tabs[0]).color!==w.getComputedStyle(tabs[2]).color;
      const fleetTabs=Array.from(d.querySelectorAll('.fleet-result-tabs>.btn'));
      const fleetActiveDistinct=()=>['backgroundColor','color','borderColor'].every(prop=>w.getComputedStyle(fleetTabs[0])[prop]!==w.getComputedStyle(fleetTabs[1])[prop]);
      const light=activeDistinct()&&fleetActiveDistinct();
      const theme=d.querySelector('.live-theme');theme.dataset.theme='dark';
      const dark=activeDistinct()&&fleetActiveDistinct();delete theme.dataset.theme;
      area.dataset.drawer='resources';
      const card=left.querySelector('.job-record'),title=card.querySelector('b').getBoundingClientRect(),
        chip=card.querySelector('.job-record-state').getBoundingClientRect(),actions=card.querySelector('.job-record-actions'),
        tools=actions.getBoundingClientRect(),metadata=card.querySelector('small').getBoundingClientRect();
      const recordLayout=title.width>0&&chip.left>=title.right&&Math.abs(chip.top-title.top)<=3&&tools.left>=chip.right&&tools.bottom<=metadata.top
        &&w.getComputedStyle(actions).opacity==='1'&&w.getComputedStyle(actions).pointerEvents!=='none';
      area.dataset.drawer='context';
      tabs[1].setAttribute('aria-pressed','true');tabs[2].setAttribute('aria-pressed','false');
      const setup=shown(right)&&shown(center)&&center.getBoundingClientRect().width===mapWidth
        &&shown(d.querySelector('[aria-haspopup=dialog]'))&&right.clientHeight>=area.clientHeight-3;
      const px=e=>parseFloat(w.getComputedStyle(e).fontSize);
      const sizesActual=[px(card.querySelector('b')),px(card.querySelector('small')),px(right.querySelector('label')),px(right.querySelector('input')),px(right.querySelector('.result-facts')),px(tabs[0])];
      const fleet=right.querySelector('.fleet-setup'),fleetTitle=px(fleet.querySelector('summary'));
      const [pointImport,addPoint,missionImport]=Array.from(fleet.querySelectorAll('.fleet-setup-actions button'),e=>e.getBoundingClientRect());
      const importAlign=Math.abs(pointImport.left-missionImport.left)<1&&Math.abs(addPoint.right-missionImport.right)<1
        &&Math.abs(pointImport.height-missionImport.height)<1&&missionImport.top>=pointImport.bottom+4;
      const fleetTypography=px(right.querySelector('.setup-heading h2'))>fleetTitle
        &&fleetTitle>px(fleet.querySelector('label'))&&fleetTitle>px(fleet.querySelector('select'))
        &&fleetTitle===px(fleet.querySelector('.fleet-setup-section:last-child summary'))&&fleet.scrollWidth<=fleet.clientWidth+1;
      const typography=sizesActual.every((size,i)=>size>=[15,13,15,15,14,14][i])&&right.scrollWidth<=right.clientWidth+1&&fleetTypography&&importAlign;
      right.scrollTop=right.scrollHeight;
      const reach=d.querySelector('#rerun').getBoundingClientRect().bottom<=right.getBoundingClientRect().bottom;
      const dialog=d.querySelector('dialog');
      dialog.showModal();
      const body=dialog.querySelector('.new-calculation-body'),box=dialog.getBoundingClientRect();
      body.scrollTop=body.scrollHeight;
      const modal=shown(center)&&box.left>=15&&box.top>=15&&box.right<=width-15&&box.bottom<=height-15
        &&Math.abs((box.left+box.right)-width)<=1&&Math.abs((box.top+box.bottom)-height)<=1
        &&body.scrollHeight>body.clientHeight&&submit.getBoundingClientRect().bottom<=body.getBoundingClientRect().bottom
        &&dialog.querySelector('footer button').getBoundingClientRect().bottom<box.bottom;
      return [width,height,browse,result,setup,reach,modal,separated,light,dark,recordLayout||{title,chip,tools,metadata},mapSpace||mapWidth,typography||sizesActual];
    });
    document.body.dataset.report=JSON.stringify(results);
  });</script></body>`
const server=createServer(async(req,res)=>{
  if(req.url==='/style.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);return}
  const font=req.url?.match(/^\/assets\/([^/]+\.woff2?)$/)?.[1]
  if(font&&assetFiles.includes(font)){res.writeHead(200,{'Content-Type':font.endsWith('.woff2')?'font/woff2':'font/woff'});res.end(await readFile(new URL(font,assets)));return}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(req.url==='/fixture'?fixture:entry)
})
const temporaryRoot=await realpath(tmpdir())
const profile=await mkdtemp(join(temporaryRoot,'airtwin-layout-'))
try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const url=`http://127.0.0.1:${server.address().port}/`
  const html=await new Promise((resolve,reject)=>{
    const child=spawn(executable,['--headless','--disable-gpu','--disable-background-networking','--no-first-run','--virtual-time-budget=5000',
      `--user-data-dir=${profile}`,'--dump-dom',url],{windowsHide:true,timeout:25000})
    let out='',error=''
    child.stdout.on('data',chunk=>{out+=chunk})
    child.stderr.on('data',chunk=>{error+=chunk})
    child.on('error',reject)
    child.on('close',code=>code===0?resolve(out):reject(Error(error||`Chromium exited: ${code}`)))
  })
  const encoded=html.match(/data-report="([^"]+)"/)?.[1]
  assert.ok(encoded&&encoded!=='waiting','Browser did not finish the layout checks')
  const results=JSON.parse(encoded.replaceAll('&quot;','"'))
  assert.deepEqual(results,sizes.map(([w,h])=>[w,h,true,true,true,true,true,true,true,true,true,true,true]))
  for(const [w,h] of sizes)console.log(`${w}×${h}: typography, map width, panels, record actions and new calculation dialog passed`)
}finally{
  server.close()
  if(dirname(profile)===temporaryRoot&&basename(profile).startsWith('airtwin-layout-')){
    await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200})
  }
}
