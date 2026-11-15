import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync } from 'three/addons/libs/fflate.module.js'

const [context, geometry, destination] = process.argv.slice(2)
assert.ok(context && geometry && destination,
  'Usage: node frontend/scripts/build-guangzhou-map.mjs <guangzhou-context dir> <Wushan GeoJSON> <output.zip>')
const manifest=JSON.parse(await readFile(join(context,'manifest.json'),'utf8'))
assert.equal(manifest.version,2)
assert.equal(manifest.tiles.length,30)
const files={'regions/wushan.geojson':await readFile(geometry)}
assert.equal(JSON.parse(files['regions/wushan.geojson'].toString('utf8')).type,'FeatureCollection')
for(const {id} of manifest.tiles) {
  assert.match(id,/^(17|18|19|20|21)_(30|31|32|33|34|35)$/)
  const key='tiles/'+id+'.bin'
  assert.ok(!Object.hasOwn(files,key),'Duplicate tile '+id)
  files[key]=await readFile(join(context,key))
  assert.equal(files[key].subarray(0,7).toString('ascii'),'ATPNRM1')
}
files['manifest.json']=Buffer.from(JSON.stringify({
  ...manifest,format:'airtwin-city-map-v1',mapName:'广州地图（五山周边）',
  regions:[{id:'wushan',name:'五山校区'}],
},null,2)+'\n')
files['NOTICE.md']=Buffer.from([
  '# 广州地图：五山校区及周边',
  '',
  '此包用于 AirTwin 的「导入地图 / 选择区域」。包内建筑与瓦片保留原坐标；地图并不覆盖全市。',
  '外围建筑源自 GlobalBuildingAtlas（Zhu 等）：https://github.com/zhu-xlab/GlobalBuildingAtlas',
  'GBA.LoD1 / GBA.Polygon 为 CC BY-NC 4.0；GBA.ODbLPolygon 为 ODbL。保留源数据署名及说明，按相应许可使用和分发。',
  '五山校区仿真建筑原件另受其数据权利约束。',
  ''
].join('\n'))
const archive=zipSync(files,{level:6})
assert.ok(archive.length<=5_000_000,'Map archive exceeds the upload limit')
await writeFile(destination,archive,{flag:'wx'})
console.log(`Created Guangzhou map: ${manifest.tiles.length} tiles and one Wushan region; ${archive.length} bytes.`)
