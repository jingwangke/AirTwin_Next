import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readCityMapArchive, cityMapOverviewBounds } from '../src/api/cityMapArchive.ts'
import { parseRegionFile, containsRegion, regionFrame } from '../src/api/cityMapRegion.ts'
import { buildingGeometry } from '../src/api/buildingGeometry.ts'

assert.ok(process.argv[2],'Pass the generated Guangzhou city map ZIP')
const zip=await readFile(process.argv[2])
const bounds={originLongitude:113.32941128122144,originLatitude:23.14719811097557,widthM:2471,lengthM:3071,maxAltitudeM:500}
const city=readCityMapArchive(new Uint8Array(zip).buffer)
const mapBounds=cityMapOverviewBounds(city.manifest)
assert.ok(mapBounds.widthM>9_000 && mapBounds.lengthM>11_000)
const custom=parseRegionFile('{"bbox":[113.332,23.151,113.346,23.163],"name":"自定义"}')
assert.equal(custom.name,'自定义')
assert.equal(containsRegion({west:113.28,south:23.09,east:113.39,north:23.21},custom.range),true)
assert.ok(regionFrame(custom.range).widthM>1000)
assert.throws(()=>parseRegionFile('{"type":"Polygon","coordinates":[[[113,23],[114,23],[113,24],[113,23]]]}'))
assert.equal(city.manifest.tiles.length,30)
assert.equal(new Set(city.manifest.tiles.map(t=>t.id)).size,30)
for(const {id} of city.manifest.tiles){
  const tile=city.tile(id)
  assert.ok(tile&&tile.byteLength>16)
  assert.equal(new TextDecoder().decode(tile.slice(0,7)),'ATPNRM1')
}
const id=city.manifest.tiles[0].id
new Uint8Array(city.tile(id))[0]=0
assert.equal(new Uint8Array(city.tile(id))[0],65,'Render projection must not mutate the cached map')
assert.throws(()=>city.region('../not-a-region'))
const geometry=JSON.parse(new TextDecoder().decode(city.region('wushan')))
assert.ok(buildingGeometry(geometry,{name:'Wushan',bounds,geometrySettings:{heightField:'Height',inputCoordinates:'WGS84'},baseStations:[]}).length>0)
if(process.argv[3])assert.deepEqual(Buffer.from(city.region('wushan')),await readFile(process.argv[3]))
console.log('City map: 30 tiles and the original Wushan simulation geometry; existing local coordinate frame retained.')
