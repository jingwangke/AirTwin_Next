// Isolated Chromium regression for production RadioOverlay and BuildingScene.
// Run: node scripts/test-radio-depth-browser.mjs <chrome-or-edge-path>
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { build } from 'vite'

const executable=process.argv[2]
assert.ok(executable,'Pass the Chromium executable path')
const cityMapArchive=process.argv[3]?await readFile(process.argv[3]):null
let cityMapRequests=0
const panoramaPath=process.argv[4]
const panoramaManifest=panoramaPath?JSON.parse(await readFile(join(panoramaPath,'manifest.json'),'utf8')):null
const panoramaOverview=panoramaPath?await readFile(join(panoramaPath,'overview.bin')):null
const panoramaRequests=[]
const entry='virtual:airtwin-radio-depth-test'
const source=`
  import * as THREE from 'three'
  import { Line2 } from 'three/addons/lines/Line2.js'
  import { createApp, h, nextTick, ref, shallowRef } from 'vue'
  import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
  import BuildingScene from '/src/components/BuildingScene.tsx'
  import { CityMapPreview } from '/src/components/CityMapPreview.tsx'
  import { regionFrame } from '/src/api/cityMapRegion.ts'
  import { RadioOverlay } from '/src/components/RadioOverlay.tsx'
  import { RADIO_SLICE_LIFT_M } from '/src/api/radioSliceGrid.ts'
  import { radioDepthRange } from '/src/api/radioCameraDepth.ts'
  import { fleetRadioPresentation } from '/src/api/fleetRadioPresentation.ts'
  const report=result=>{document.body.textContent=JSON.stringify(result);document.body.dataset.result='done'}
  async function run(){
    const width=1440,height=960
    const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
    renderer.setSize(width,height,false)
    const gl=renderer.getContext()
    const scene=new THREE.Scene()
    scene.background=new THREE.Color(0x666666)
    const camera=new THREE.PerspectiveCamera(45,width/height,1.5,130000)
    camera.up.set(0,0,1)
    const plane=(size,x,y,z,color)=>{
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(size,size),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}))
      mesh.position.set(x,y,z);scene.add(mesh)
    }
    plane(3000,1500,1500,-.1,0x666666)
    plane(330,750,750,10,0x0055b0)
    plane(330,2250,2250,10.35,0x0055b0)
    const layer={heightM:10,cellCenters:[[750,750,10],[2250,750,10],[750,2250,10],[2250,2250,10]],
      rssDbm:[-40,-40,null,-40],sinrDb:[10,10,null,10]}
    const runtime={scene,camera,canvas:renderer.domElement,invalidate:()=>{}}
    const opacity=ref(.65)
    const result=shallowRef({layers:[layer],gridResolutionM:1500})
    const app=createApp({render:()=>h(RadioOverlay,{runtime,width:3000,length:3000,value:result.value,shape:'slice',selectedMetric:'rssDbm',opacity:opacity.value})})
    app.mount(document.createElement('div'))
    await nextTick()
    const pixel=new Uint8Array(4)
    const read=(x,y,z)=>{
      const ndc=new THREE.Vector3(x,y,z).project(camera)
      gl.readPixels(Math.floor((ndc.x*.5+.5)*width),Math.floor((ndc.y*.5+.5)*height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      return [...pixel.slice(0,3)]
    }
    const failures=[]
    for(const complete of [false,true]){
      if(complete){
        result.value={...result.value,layers:[{...layer,rssDbm:[-40,-40,-40,-40]}]}
        await nextTick()
      }
      const map=scene.children.find(mesh=>mesh.material?.map)?.material.map
      if(map?.generateMipmaps!==complete||map?.minFilter!==(complete?THREE.LinearMipmapLinearFilter:THREE.NearestFilter))
        failures.push({complete,error:'Incorrect slice texture filtering'})
      for(const alpha of [.65,1]){
      opacity.value=alpha
      await nextTick()
      for(const elevation of [2.5,12,35])for(const azimuth of [0,45,100,160,220,280,335]){
        const a=azimuth*Math.PI/180,b=elevation*Math.PI/180,d=5000
        camera.position.set(1500+d*Math.cos(b)*Math.cos(a),1500+d*Math.cos(b)*Math.sin(a),d*Math.sin(b)+10)
        camera.lookAt(1500,1500,10)
        const {near,far}=radioDepthRange(camera.position,camera.getWorldDirection(new THREE.Vector3()),0,0,3000,3000,950)
        camera.near=near;camera.far=far;camera.updateProjectionMatrix()
        renderer.render(scene,camera)
        const equal=read(750,750,10+RADIO_SLICE_LIFT_M),higher=read(2250,2250,10.35),hole=read(750,2250,10+RADIO_SLICE_LIFT_M)
        const lastCellCorrect=complete?hole[0]>hole[2]+12:Math.max(...hole)-Math.min(...hole)<3
        if(!(equal[0]>equal[2]+12&&higher[2]>higher[0]+30&&lastCellCorrect))
          failures.push({complete,alpha,elevation,azimuth,equal,higher,hole})
      }
      }
    }
    app.unmount();renderer.dispose()
    await checkCampus()
    if(${!!cityMapArchive})await checkCityOverview()
    if(${!!panoramaManifest})await checkPanorama()
    report(failures)
  }
  async function checkPanorama(){
    const nativeFrame=window.requestAnimationFrame,nativeCancel=window.cancelAnimationFrame
    window.requestAnimationFrame=callback=>setTimeout(()=>callback(performance.now()),16)
    window.cancelAnimationFrame=id=>clearTimeout(id)
    const mount=document.createElement('div');document.body.appendChild(mount)
    const before=THREE.Mesh.prototype.onBeforeRender
    let rendered=false
    THREE.Mesh.prototype.onBeforeRender=function(...args){
      if(this.material?.isMeshLambertMaterial&&this.geometry.attributes.position?.count===${panoramaOverview?.readUInt32LE(8)??0})rendered=true
      return before.apply(this,args)
    }
    const app=createApp({render:()=>h(CityMapPreview,{project:'fixture',assetId:'panorama'})})
    app.use(VueQueryPlugin,{queryClient:new QueryClient()})
    try {
      app.mount(mount)
      for(let i=0;i<65&&!rendered;i++)await new Promise(resolve=>requestAnimationFrame(resolve))
      if(!rendered||!mount.querySelector('.campus-context-credit'))throw Error('Full panorama overview did not render')
    }finally{
      THREE.Mesh.prototype.onBeforeRender=before
      app.unmount();mount.remove()
      window.requestAnimationFrame=nativeFrame;window.cancelAnimationFrame=nativeCancel
    }
  }
  async function checkCityOverview(){
    const nativeFrame=window.requestAnimationFrame,nativeCancel=window.cancelAnimationFrame
    window.requestAnimationFrame=callback=>setTimeout(()=>callback(performance.now()),16)
    window.cancelAnimationFrame=id=>clearTimeout(id)
    const mount=document.createElement('div')
    document.body.appendChild(mount)
    const drawn=new Set()
    const before=THREE.Mesh.prototype.onBeforeRender
    const beforeLine=Line2.prototype.onBeforeRender
    let boundary
    Line2.prototype.onBeforeRender=function(renderer,scene,camera,geometry,...rest){
      if(this.parent?.name==='simulation-region-boundary'&&this.material.linewidth===2){
        const start=geometry.getAttribute('instanceStart')
        const corners=Array.from({length:start.count},(_,i)=>new THREE.Vector3().fromBufferAttribute(start,i))
        boundary={corners,screen:corners.map(point=>point.clone().project(camera))}
      }
      return beforeLine.call(this,renderer,scene,camera,geometry,...rest)
    }
    THREE.Mesh.prototype.onBeforeRender=function(...args){
      if(this.material?.isMeshLambertMaterial&&this.geometry.attributes.position?.count>100)drawn.add(this.id)
      return before.apply(this,args)
    }
    const picking=ref(false),pickStation=ref(false),selectedFrame=shallowRef(),stationDrafts=shallowRef([])
    let range
    const placed=[]
    const app=createApp({render:()=>h(CityMapPreview,{project:'fixture',assetId:'guangzhou',picking:picking.value,onDraw:value=>{range=value;},
      pickingStation:pickStation.value,regionFrame:selectedFrame.value,stationDrafts:stationDrafts.value,onStationPlace:point=>{placed.push(point);}})})
    app.use(VueQueryPlugin,{queryClient:new QueryClient()})
    try {
      app.mount(mount)
      for(let i=0;i<55&&drawn.size<20;i++)
        await new Promise(resolve=>requestAnimationFrame(resolve))
      if(drawn.size<20||!mount.querySelector('.campus-context-credit')||mount.querySelector('.station-label'))
        throw Error('City overview did not draw the imported map independently of a simulation region and stations: '+drawn.size)
      if(mount.textContent.includes('尚未关联建筑文件'))throw Error('City overview must not report an unlinked building')
      if(boundary)throw Error('A city preview without a selected frame must not draw an outline')
      picking.value=true
      await nextTick()
      const box=mount.querySelector('.city-region-picking')
      const canvasElement=mount.querySelector('canvas'),canvas=canvasElement.getBoundingClientRect()
      if(!box)throw Error('Region selection overlay not mounted')
      box.setPointerCapture=()=>{}
      const pointer=(target,event,x,y,buttons)=>target.dispatchEvent(new PointerEvent(event,{
        isPrimary:true,pointerId:5,pointerType:'mouse',button:0,buttons,
        clientX:canvas.left+canvas.width*x,clientY:canvas.top+canvas.height*y,bubbles:true,
      }))
      pointer(box,'pointerdown',.40,.45,1);pointer(box,'pointermove',.56,.69,1);pointer(box,'pointerup',.56,.69,0)
      if(!range||!(range.west<range.east&&range.south<range.north)||range.west<113.28||range.east>113.39)
        throw Error('Drag must produce a nonempty geographic region inside the imported map')
      const frame=regionFrame(range)
      picking.value=false;pickStation.value=true;selectedFrame.value=frame
      await nextTick()
      const pointOverlay=mount.querySelector('.station-position-picking')
      if(!pointOverlay||mount.querySelector('.city-region-picking'))throw Error('The city preview did not switch from box selection to station selection')
      pointOverlay.setPointerCapture=()=>{}
      // The start of the rectangle is a corner in the same local frame.
      pointer(pointOverlay,'pointerdown',.40,.45,1);pointer(pointOverlay,'pointerup',.40,.45,0)
      pointer(pointOverlay,'pointerdown',.56,.69,1);pointer(pointOverlay,'pointerup',.56,.69,0)
      const nearEdge=(value,max)=>Math.min(Math.abs(value),Math.abs(max-value))<.001
      if(placed.length!==2||placed.some(station=>!nearEdge(station.xM,frame.widthM)||!nearEdge(station.yM,frame.lengthM)))
        throw Error('Consecutive city preview hits must be projected into the same selected region coordinate frame')
      stationDrafts.value=placed.map((station,i)=>({...station,id:'BS'+(i+1),heightM:30}))
      pickStation.value=false
      await nextTick()
      if(mount.querySelector('.station-position-picking'))throw Error('The city preview remained in station selection mode')
      const draftLabels=()=>Array.from(mount.querySelectorAll('.station-label--draft'),label=>label.textContent).join(',')
      const draw=async()=>{await nextTick();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}
      await draw()
      if(draftLabels()!=='BS1,BS2')throw Error('Both unsaved station labels must be drawn')
      if(!boundary||boundary.corners.length!==4)throw Error('A selected range must show four persistent edges after box selection')
      const original=boundary
      boundary=undefined
      canvasElement.dispatchEvent(new WheelEvent('wheel',{deltaY:-70,clientX:canvas.left+canvas.width/2,clientY:canvas.top+canvas.height/2,bubbles:true,cancelable:true}))
      await draw()
      if(!boundary||!boundary.corners[0].equals(original.corners[0])||boundary.screen[0].distanceTo(original.screen[0])<.0001)
        throw Error('The selected boundary must move with the camera and stay fixed on the map')
      boundary=undefined;selectedFrame.value={...frame,widthM:frame.widthM/2}
      await draw()
      if(!boundary||mount.querySelector('canvas')!==canvasElement||!boundary.corners[0].equals(original.corners[0])||
         Math.abs((boundary.corners[1].x-boundary.corners[0].x)*2-(original.corners[1].x-original.corners[0].x))>.01)
        throw Error('Changing the selected frame must resize its outline without resetting the map')
      stationDrafts.value=stationDrafts.value.slice(1)
      await draw()
      if(draftLabels()!=='BS2')throw Error('Removing a draft station must only remove its own marker')
      boundary=undefined;selectedFrame.value=undefined
      await draw()
      if(boundary)throw Error('A deselected range must remove its outline')
    } finally {
      THREE.Mesh.prototype.onBeforeRender=before
      Line2.prototype.onBeforeRender=beforeLine
      app.unmount();mount.remove()
      window.requestAnimationFrame=nativeFrame;window.cancelAnimationFrame=nativeCancel
    }
  }
  async function checkCampus(){
    const check=(condition,error)=>{if(!condition)throw Error(error)}
    // Drive render frames with timers under Chromium's headless virtual clock.
    const nativeFrame=window.requestAnimationFrame,nativeCancel=window.cancelAnimationFrame
    window.requestAnimationFrame=callback=>setTimeout(()=>callback(performance.now()),16)
    window.cancelAnimationFrame=id=>clearTimeout(id)
    const mount=document.createElement('div')
    document.body.appendChild(mount)
    const bounds={widthM:1000,lengthM:1200,maxAltitudeM:200,originLongitude:113.326,originLatitude:23.137}
    const scene={name:'Fixture',bounds,buildingAssetId:'campus',baseStations:[{id:'BS1',name:'BS1',xM:580,yM:500,heightM:30,sectors:[]}]}
    const client=new QueryClient()
    client.setQueryData(['building-geometry','fixture','campus',undefined,1,undefined,bounds],{map:null,buildings:[
      {height:90,rings:[[[450,450],[550,450],[550,550],[450,550],[450,450]]]},
    ]})
    const fleet=shallowRef()
    const overlay=shallowRef()
    const framing=shallowRef()
    const pickingStation=ref(false)
    const stationSelections=[],stationPlacements=[]
    const app=createApp({render:()=>h(BuildingScene,{project:'fixture',document:scene,version:1,fleetResult:fleet.value,
      radioOverlay:overlay.value,flightFraming:framing.value,pickingStation:pickingStation.value,
      onStationSelect:id=>stationSelections.push(id),onStationPlace:point=>stationPlacements.push(point)})})
    app.use(VueQueryPlugin,{queryClient:client})
    app.mount(mount)
    const frame=async()=>{await nextTick();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}
    const meshBefore=THREE.Mesh.prototype.onBeforeRender,lineBefore=THREE.Line.prototype.onBeforeRender
    try {
      await frame()
      const [overview,close,pan]=mount.querySelectorAll('.campus-view-controls button')
      check(overview?.textContent==='总览'&&close?.textContent==='近景'&&overview.getAttribute('aria-pressed')==='true','Expected overview first and active')
      const canvas=mount.querySelector('canvas')
      const station=mount.querySelector('.station-label')
      const orientation=mount.querySelector('.map-orientation')
      check(canvas&&station&&!station.hidden&&orientation,'Expected rendered campus and station')
      canvas.setPointerCapture=()=>{}
      canvas.releasePointerCapture=()=>{}
      const pointer=(type,x,buttons,button=0,shiftKey=false)=>
        canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,pointerType:'mouse',isPrimary:true,clientX:x,clientY:300,buttons,button,shiftKey,bubbles:true}))
      const drag=(shiftKey,button=0)=>{
        const mask=button===2?2:1
        pointer('pointerdown',440,mask,button,shiftKey)
        pointer('pointermove',495,mask,button,shiftKey)
        pointer('pointerup',495,0,button,shiftKey)
      }
      const before=()=>[station.style.transform,Number.parseFloat(orientation.style.getPropertyValue('--north-angle'))]
      const closeEnough=(a,b)=>Math.abs(a-b)<1e-7
      let [position,angle]=before()
      drag(true);await frame()
      check(position!==before()[0]&&closeEnough(angle,before()[1]),'Shift + left drag must pan without rotating')
      ;[position,angle]=before()
      drag(false,2);await frame()
      check(position!==before()[0]&&closeEnough(angle,before()[1]),'Right drag should use the original pan behavior')
      pan.click();await frame()
      check(pan.getAttribute('aria-pressed')==='true','Pan control should reflect selected state')
      ;[position,angle]=before()
      drag(false);await frame()
      check(position!==before()[0]&&closeEnough(angle,before()[1]),'Left drag should pan with pan mode active')
      pan.click();await frame()
      ;[,angle]=before()
      drag(false);await frame()
      check(!closeEnough(angle,before()[1]),'Left drag should orbit with pan mode off')
      close.click();await frame()
      pointer('pointerdown',440,2,2)
      window.dispatchEvent(new Event('blur')) // A gesture or window change may swallow pointerup.
      ;[,angle]=before()
      pointer('pointermove',570,0)
      await frame()
      check(closeEnough(angle,before()[1]),'Aborted drag must not move the camera on hover')
      drag(false);await frame()
      check(!closeEnough(angle,before()[1]),'Left drag should resume normally after pointer loss')
      close.click();await frame()
      ;[,angle]=before()
      pointer('pointerdown',440,2,2) // No release, blur or lost capture is delivered.
      drag(false);await frame()
      check(!closeEnough(angle,before()[1]),'New press must recover an unreported mouse release')
      close.click();await frame()
      check(close.getAttribute('aria-pressed')==='true','Close view should be selectable')
      ;[position,angle]=before()
      const wheel=new WheelEvent('wheel',{deltaY:-90,bubbles:true,cancelable:true})
      canvas.dispatchEvent(wheel);await frame()
      check(wheel.defaultPrevented&&position!==before()[0]&&closeEnough(angle,before()[1]),'Wheel zoom should stay centered and prevent page scrolling')
      station.click()
      check(stationSelections[0]==='BS1','Existing station label should select the station editor')
      pickingStation.value=true;await frame()
      const pick=mount.querySelector('.station-position-picking')
      check(pick,'Station point picker must mount')
      pick.setPointerCapture=()=>{}
      const area=canvas.getBoundingClientRect()
      const place=(event,dx,buttons)=>pick.dispatchEvent(new PointerEvent(event,{pointerId:10,isPrimary:true,pointerType:'mouse',
        button:0,buttons,clientX:area.left+area.width*.5+dx,clientY:area.top+area.height*.5,bubbles:true}))
      place('pointerdown',0,1);place('pointerup',35,0)
      check(!stationPlacements.length,'A swipe is not a station placement')
      place('pointerdown',0,1);place('pointerup',0,0)
      const point=stationPlacements[0]
      check(point&&point.xM>0&&point.xM<bounds.widthM&&point.yM>0&&point.yM<bounds.lengthM,'Ground click must report in-bounds ENU coordinates')
      pickingStation.value=false;await frame()
      fleet.value={paths:[{uavId:'UAV1',points:[[500,500,70],[600,600,70]],timesSeconds:[0,10]}]}
      await frame()
      check(overview.getAttribute('aria-pressed')==='true','Opening a fleet result should restore the overview preset')
      const timeline=mount.querySelector('input[aria-label="三维轨迹时间"]')
      check(timeline,'Fleet playback timeline should remain available')
      timeline.value='4'
      timeline.dispatchEvent(new Event('input'))
      const rendered=[]
      let surfaceLow,surfaceHigh,routeLift,routeCameraPose
      THREE.Mesh.prototype.onBeforeRender=function(...args){
        if(this.renderOrder===-3&&this.material?.isMeshBasicMaterial){
          check(this.material.opacity===.45&&!this.material.depthWrite,'Planning layer keeps tracks legible')
          if(this.material.map?.isDataTexture){
            rendered.push('slice')
            check(this.material.map.image.data[15]===0,'A missing planning sample stays transparent')
          }else{
            rendered.push('surface')
            const attribute=this.geometry.getAttribute('position')
            surfaceLow=Infinity;surfaceHigh=-Infinity
            for(let i=0;i<attribute.count;i++){
              surfaceLow=Math.min(surfaceLow,attribute.getZ(i));surfaceHigh=Math.max(surfaceHigh,attribute.getZ(i))
              check(attribute.getX(i)<=575.01||attribute.getY(i)<=575.01,'A missing planning sample stays out of the surface mesh')
            }
          }
        }
        return meshBefore.apply(this,args)
      }
      THREE.Line.prototype.onBeforeRender=function(...args){
        if(this.material?.isLineBasicMaterial&&this.material.transparent&&this.geometry.attributes.position?.count===2){
          rendered.push('route')
          check(this.geometry.attributes.position.getZ(0)===70,'Keep original track altitude')
          routeLift=this.matrixWorld.elements[14]
          const camera=args[2]
          routeCameraPose=[...camera.position.toArray(),...camera.quaternion.toArray()]
        }
        return lineBefore.apply(this,args)
      }
      const layer={heightM:70,cellCenters:[[562.5,562.5,70],[587.5,562.5,70],[562.5,587.5,70],[587.5,587.5,70]],
         rssDbm:[-50,-66,-87,null],sinrDb:[8,7,5,null],sampleSource:[1,1,1,5]}
      const showHeatmap=shape=>{
        overlay.value={shape,metric:'rssDbm',opacity:.45,planningBackdrop:true,value:{gridResolutionM:25,radioLayerSchemaVersion:5,layers:[layer]}}
        framing.value=fleetRadioPresentation(layer,'rssDbm',shape,1000,1200,25,{min:70,max:70})
      }
      await frame()
      const viewBefore=routeCameraPose
      check(viewBefore,'Read the camera pose before turning on the overlay')
      rendered.length=0
      showHeatmap('surface')
      await frame()
      const heatmapIndex=rendered.indexOf('surface')
      check(heatmapIndex>=0&&rendered.indexOf('route',heatmapIndex+1)>heatmapIndex,'Render the heatmap and flight route together in the correct order')
      check(surfaceHigh-surfaceLow>5&&70+routeLift>surfaceHigh,'Render a pronounced surface with the route separated above its peak')
      const surfaceLift=routeLift
      rendered.length=0
      showHeatmap('slice')
      await frame()
      check(rendered.includes('slice')&&routeLift>RADIO_SLICE_LIFT_M&&routeLift<surfaceLift,'Switch back to a slice with less clearance')
      check(mount.querySelector('canvas')===canvas&&timeline.value==='4','Keep the canvas and replay time when changing the overlay')
      check(viewBefore.every((value,i)=>closeEnough(value,routeCameraPose[i])),'Keep the camera pose when changing the overlay')
      rendered.length=0
      overlay.value=undefined
      framing.value=undefined
      await frame()
      check(rendered.includes('route')&&!rendered.includes('slice')&&!rendered.includes('surface')&&routeLift===0,
        'Turn off the heatmap and restore true route height')
    } finally {
      THREE.Mesh.prototype.onBeforeRender=meshBefore;THREE.Line.prototype.onBeforeRender=lineBefore
      app.unmount();mount.remove()
      window.requestAnimationFrame=nativeFrame;window.cancelAnimationFrame=nativeCancel
    }
  }
  run().catch(error=>report([{error:String(error)}]))
`
const buildResult=await build({logLevel:'error',plugins:[{name:'radio-depth-test',resolveId:id=>id===entry?'\0'+entry:null,
  load:id=>id==='\0'+entry?source:null}],build:{write:false,minify:false,rollupOptions:{input:entry}}})
const files=new Map(buildResult.output.map(item=>[item.fileName,item.type==='chunk'?item.code:item.source]))
const main=buildResult.output.find(item=>item.type==='chunk'&&item.isEntry)
assert.ok(main)
const server=createServer((req,res)=>{
  const path=(req.url??'').slice(1)
  if(cityMapArchive&&path==='spring/airtwin/projects/fixture/assets/guangzhou/content'){
    cityMapRequests++
    res.setHeader('Content-Type','application/octet-stream');res.end(cityMapArchive);return
  }
  const panoramaPrefix='spring/airtwin/projects/fixture/assets/panorama/'
  if(panoramaManifest&&path.startsWith(panoramaPrefix)){
    const resource=path.slice(panoramaPrefix.length);panoramaRequests.push(resource)
    if(resource==='map/manifest'){
      const {version,origin_wgs84,meters_per_longitude_degree,meters_per_latitude_degree,overview_url,tiles}=panoramaManifest
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({code:200,data:{version,origin_wgs84,
        meters_per_longitude_degree,meters_per_latitude_degree,overview_url,tiles:tiles.map(({id,bounds_m})=>({id,bounds_m}))}}));return
    }
    if(resource==='map/overview'){
      res.setHeader('Content-Type','application/octet-stream');res.end(panoramaOverview);return
    }
  }
  if(!path){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`<!doctype html><style>.building-map-stage{position:relative;width:900px;height:600px}.building-canvas{position:absolute;inset:0}</style><body><script type="module" src="/${main.fileName}"></script></body>`);return}
  if(!files.has(path)){res.writeHead(404).end();return}
  res.setHeader('Content-Type','text/javascript');res.end(files.get(path))
})
const temporaryRoot=await realpath(tmpdir())
const profile=await mkdtemp(join(temporaryRoot,'airtwin-radio-depth-'))
try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const html=await new Promise((resolve,reject)=>{
    const child=spawn(executable,['--headless','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-background-networking',
      '--no-first-run',`--user-data-dir=${profile}`,'--virtual-time-budget=9000','--dump-dom',`http://127.0.0.1:${server.address().port}/`],{windowsHide:true,timeout:30000})
    let out='',error=''
    child.stdout.on('data',chunk=>{out+=chunk});child.stderr.on('data',chunk=>{error+=chunk})
    child.on('error',reject);child.on('close',code=>code===0?resolve(out):reject(Error(error||`Chromium exited: ${code}`)))
  })
  const result=html.match(/data-result="done">([^<]*)</)?.[1]
  assert.ok(result,`Browser did not finish the WebGL checks: ${html.slice(-700)}`)
  assert.deepEqual(JSON.parse(result),[])
  console.log('Radio slice depth passed 84 camera/opacity/grid combinations with real WebGL readback.')
  console.log('Campus navigation, fleet playback and planning heatmap/route composition passed in Chromium.')
  console.log('Station labels and ground position picking passed in Chromium.')
  if(cityMapArchive){
    assert.equal(cityMapRequests,1)
    console.log('City overview, persistent selected-region outline, and station placement passed in Chromium.')
  }
  if(panoramaManifest){
    assert.deepEqual(panoramaRequests,['map/manifest','map/overview'])
    console.log('Guangzhou full panorama rendered the original overview without downloading 1,754 detail tiles.')
  }
}finally{
  server.close()
  if(dirname(profile)===temporaryRoot&&basename(profile).startsWith('airtwin-radio-depth-'))
    await rm(profile,{recursive:true,force:true,maxRetries:4,retryDelay:200})
}
