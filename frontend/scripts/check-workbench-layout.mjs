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
const legacyFile=assetFiles.find(name=>/^SimulationConsolePage-.*\.css$/.test(name))
assert.ok(legacyFile,'The prototype console must have its own stylesheet')
const copilotFile=assetFiles.find(name=>/^AgentPanel-.*\.css$/.test(name))
assert.ok(copilotFile,'Build the Copilot drawer before running this check')
const css=(await Promise.all([file,legacyFile,copilotFile].map(name=>readFile(new URL(name,assets),'utf8')))).join('\n')
const sizes=[[1366,768],[1440,900],[1920,1080],[2560,1440],[1200,768],[390,844]]
const fixture=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><div class="live-theme">
  <div class="app-shell live-shell"><header class="topbar flight-header">
    <div class="flight-identity"><div class="brand"><svg class="airtwin-emblem" width="32" height="32"></svg><b class="brand-name">AirTwin</b></div>
      <div class="workbench-header"><nav class="top-context"><span>五山校区低空电磁数字孪生研究项目</span><span aria-hidden="true">›</span><span>五山校区完整三维场景 · v203</span><span aria-hidden="true">›</span><span>无线覆盖</span></nav></div></div>
    <div class="flight-steps"><nav class="topbar-steps">${['区域建模','基站配置','无线覆盖','航迹规划'].map(label=>`<button data-complete="true"><span class="topbar-step-mark"></span>${label}</button>`).join('')}</nav></div>
    <div class="flight-actions"><div class="top-work-actions">
      <span class="top-status" data-state="RUNNING">准备无线覆盖 · 100%</span>
      <button class="btn secondary panel-toggle" aria-expanded="true"><svg width="15" height="15"></svg></button>
      <button class="btn secondary panel-toggle" aria-expanded="true"><svg width="15" height="15"></svg></button>
      <button class="btn secondary resource-trigger">资源</button><button class="btn secondary context-trigger">摘要</button>
      <button class="btn secondary ai-trigger" aria-expanded="false"><svg width="15" height="15"></svg>AI 副驾驶</button>
      <button class="btn primary" aria-haspopup="dialog"><svg width="16" height="16"></svg>新建计算</button>
      <button class="export-trigger"><svg width="14" height="14"></svg>导出</button>
    </div><button class="btn secondary theme-toggle"><svg width="16" height="16"></svg></button><button class="btn secondary signout-trigger"><svg width="15" height="15"></svg><span>退出</span></button></div></header>
    <div class="workspace" data-mode="browse" data-drawer="none" data-resources-expanded="true" data-context-expanded="true">
      <aside id="workbench-copilot" class="agent-drawer" aria-label="AI 副驾驶" data-expanded="false" hidden>
        <header class="agent-chat-header"><div class="agent-header-title"><svg width="16" height="16"></svg><h2>当前项目的低空电磁分析对话</h2></div>
          <div class="agent-header-actions"><button class="btn secondary agent-history-trigger" aria-expanded="true">对话历史</button><button class="agent-icon">＋</button><button class="agent-icon agent-width-toggle">↔</button><button class="agent-icon">×</button></div></header>
        <div class="agent-history-popover"><nav class="agent-history"><button class="agent-history-select"><span>测试对话</span></button></nav></div>
        <section class="agent-content"><div class="agent-thread"><section class="agent-proposal-card"><header><h3>无线覆盖计算</h3><span class="agent-proposal-status">等待确认 · 尚未执行</span></header>
          <dl class="agent-facts"><div><dt>高度</dt><dd>60 m</dd></div><div><dt>网格</dt><dd>25 m</dd></div></dl><footer><button class="btn primary">确认执行</button><button class="btn secondary">修改要求</button><button class="btn agent-ghost">放弃方案</button></footer></section></div></section>
        <div class="agent-composer-wrap"><ul class="agent-context-chips"><li>区域：五山校区 v1</li><li>当前选中基站：BS-03</li></ul><form class="agent-composer"><textarea aria-label="消息"></textarea></form></div>
      </aside>
      <aside class="sidebar live-scroll">资源<div id="calculation-records" class="queue" style="overflow-y:scroll">
        <article class="queue-card job-record on"><button class="task-select"><span class="job-record-heading"><b>航线规划</b><span class="job-record-state" data-state="SUCCEEDED">已完成</span></span><small>五山校区 · v1</small><small class="job-record-time"><time>2026-11-12 09:15</time></small><span class="job-source" data-source="AGENT">AI 生成</span></button>
          <div class="job-record-actions"><button class="record-icon-action" aria-label="复制任务编号"></button><button class="record-icon-action record-delete" aria-label="删除记录"></button></div>
        </article></div></aside>
      <main class="center center--fleet"><div class="canvas-actions"><button class="btn secondary canvas-scene-fallback">场景</button></div>
        <section class="map-panel"><div class="building-scene"><div class="building-map-stage">
          <div class="campus-map-tools"><div class="campus-view-controls">
            <button class="btn secondary campus-scene-button">场景</button><button class="btn secondary" aria-pressed="true">总览</button><button class="btn secondary">近景</button>
            <button class="btn secondary campus-view-tool"><svg width="14" height="14"></svg>平移</button><button class="btn secondary campus-view-tool"><svg width="14" height="14"></svg>复位</button>
            <div class="campus-layer-controls"><button class="btn secondary" aria-pressed="true">基站标签</button><button class="btn secondary" aria-pressed="true">扇区朝向</button><button class="btn secondary" aria-pressed="false">地面网格</button></div>
          </div><div class="view-switch"><button aria-pressed="true">三维回放</button><button>二维轨迹</button><button><svg width="14" height="14"></svg>热力图</button></div>
          <section class="fleet-radio-layer"><strong>规划热力图</strong><label>图层高度<select><option>120 m</option></select></label>
            <label>指标<select><option>接收功率 RSS (dBm)</option></select></label><label>形态<select><option>三维曲面</option></select></label></section>
          <div class="map-feature-detail-row"><section class="map-feature-detail">基站详情</section></div></div>
        </div><div class="mission-replay">航线回放</div></div><div class="radio-probe-popup" style="top:50%;left:44%">SINR 12.0 dB</div></section></main>
      <aside id="workbench-context" class="inspector live-scroll"><header class="context-heading context-navigation">
        <nav class="workbench-tabs" aria-label="右栏面板"><button aria-pressed="false"><svg width="15" height="15"></svg><span>场景数据</span></button>
          <button aria-pressed="false"><svg width="15" height="15"></svg><span>任务配置</span></button>
          <button aria-pressed="true"><svg width="15" height="15"></svg><span>结果摘要</span></button></nav>
        <button class="drawer-close" aria-label="收起右栏">×</button></header>
        <div class="fleet-result-tabs" role="group" aria-label="航迹结果内容">
          <button class="btn secondary" aria-pressed="true">机队监控</button><button class="btn secondary" aria-pressed="false">任务分配</button>
        </div>
        <div class="fleet-unit-list"><div class="fleet-list-columns"><span>编号</span><span>状态</span><span>速度 <small>m/s</small></span><span>SINR <small>dB</small></span></div>
          <button class="fleet-unit"><b class="fleet-unit-name"><i></i>UAV1</b><span class="fleet-phase">飞行中</span><span class="fleet-number">10.0</span><span class="fleet-number fleet-sinr" data-quality="good">−12.6</span></button></div>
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
  <script>window.addEventListener('error',event=>{
    document.body.dataset.report=JSON.stringify({error:event.message});
  });window.addEventListener('unhandledrejection',event=>{
    document.body.dataset.report=JSON.stringify({error:String(event.reason),stack:event.reason?.stack});
  });</script><script>window.addEventListener('load',async()=>{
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
      const header=d.querySelector('.flight-header'), headerActions=d.querySelector('.flight-actions');
      const onRow=(items)=>items.every((box,i)=>box.width>0&&box.left>=0&&box.right<=width&&(!i||items[i-1].right<=box.left));
      const headerLayout=()=>{
        const actionRects=Array.from(headerActions.querySelectorAll('.top-status,button')).filter(shown).map(e=>e.getBoundingClientRect());
        const sections=Array.from(header.children).filter(shown).map(e=>e.getBoundingClientRect());
        return d.documentElement.scrollWidth<=width&&onRow(actionRects)
          &&(width<1440||(header.offsetHeight===52&&onRow(sections)));
      };
      const panelLayout=()=>{
        if(width<1440)return true;
        const controls=d.querySelector('.campus-view-controls'), tools=d.querySelector('.campus-map-tools .view-switch');
        const before=controls.getBoundingClientRect().left;
        const rightBefore=tools.getBoundingClientRect().right;
        area.dataset.resourcesExpanded='false';area.dataset.contextExpanded='false';
        const immersive=shown(center)&&!shown(left)&&!shown(right)&&center.getBoundingClientRect().width===width
          &&controls.getBoundingClientRect().left<before&&tools.getBoundingClientRect().right>rightBefore;
        const scene=center.querySelector('.building-scene');scene.classList.remove('building-scene');
        const expanded=center.getBoundingClientRect().width;
        area.dataset.resourcesExpanded='true';area.dataset.contextExpanded='true';
        const normal=expanded===width&&center.getBoundingClientRect().width===width-268-376;
        scene.classList.add('building-scene');
        return immersive&&normal&&controls.getBoundingClientRect().right<=tools.getBoundingClientRect().left;
      };
      const hudLayout=()=>{
        const hud=d.querySelector('.campus-map-tools'), box=hud.getBoundingClientRect();
        const [controls,views,radio,detail]=Array.from(hud.children,e=>e.getBoundingClientRect());
        const layers=Array.from(hud.querySelectorAll('.campus-layer-controls button'),e=>e.getBoundingClientRect());
        const bounds=[controls,views,radio,detail,...layers].every(rect=>rect.width>0&&rect.left>=box.left&&rect.right<=box.right);
        const separated=(controls.right<=views.left||controls.bottom<=views.top)&&radio.top>=Math.max(controls.bottom,views.bottom)&&detail.top>=radio.bottom;
        const glass=Array.from(center.querySelectorAll('.campus-view-controls,.view-switch,.fleet-radio-layer,.mission-replay,.map-feature-detail,.radio-probe-popup')).every(e=>{
          const style=w.getComputedStyle(e);
          return style.borderTopWidth==='1px'&&style.borderRadius==='8px'&&style.backdropFilter==='blur(12px)';
        });
        return bounds&&separated&&glass;
      };
      const copilotLayout=()=>{
        const copilot=d.querySelector('.agent-drawer');
        const tracks=()=>[left,center,right].map(e=>[e.offsetLeft,e.offsetWidth]).flat().join(',');
        const previous=tracks();copilot.hidden=false;
        const initial=copilot.getBoundingClientRect();
        const fixed=w.getComputedStyle(copilot).position==='fixed'&&initial.width===(width<800?width:420)&&initial.right===width
          &&initial.top===header.getBoundingClientRect().bottom&&initial.bottom===height-26;
        copilot.dataset.expanded='true';
        const expanded=copilot.getBoundingClientRect();
        const checked=fixed&&expanded.right===width&&expanded.width===(width<800?width:640)&&tracks()===previous
          &&copilot.scrollWidth<=copilot.clientWidth+1&&copilot.querySelector('.agent-history-popover').getBoundingClientRect().right<expanded.right;
        copilot.hidden=true;copilot.dataset.expanded='false';return checked;
      };
      const light=activeDistinct()&&fleetActiveDistinct()&&headerLayout()&&panelLayout()&&hudLayout()&&copilotLayout();
      const theme=d.querySelector('.live-theme');theme.dataset.theme='dark';
      const dark=activeDistinct()&&fleetActiveDistinct()&&headerLayout()&&panelLayout()&&hudLayout()&&copilotLayout();delete theme.dataset.theme;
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
      const fleetRow=right.querySelector('.fleet-unit');
      const fleetRowTypography=px(right.querySelector('.fleet-list-columns'))===11&&px(fleetRow)===12.5&&fleetRow.offsetHeight===34
        &&w.getComputedStyle(fleetRow).fontVariantNumeric.includes('tabular-nums');
      const typography=sizesActual.every((size,i)=>size>=[15,13,15,15,14,14][i])&&right.scrollWidth<=right.clientWidth+1&&fleetTypography&&importAlign&&fleetRowTypography;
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
  for(const [w,h] of sizes)console.log(`${w}×${h}: light and dark header, scene HUD, Copilot drawer, typography, map width, panels, record actions and new calculation dialog passed`)
}finally{
  server.close()
  if(dirname(profile)===temporaryRoot&&basename(profile).startsWith('airtwin-layout-')){
    await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200})
  }
}
