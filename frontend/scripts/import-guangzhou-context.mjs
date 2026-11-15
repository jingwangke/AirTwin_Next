// Import a local research cache without copying the original platform or publishing its data.
import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const source = process.argv[2]
assert.ok(source, 'Pass the original web/public/models/guangzhou_exact directory')
const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'))
assert.equal(manifest.version, 2)
assert.equal(manifest.city, 'Guangzhou')
const tiles = manifest.tiles.filter(tile => /^(17|18|19|20|21)_(30|31|32|33|34|35)$/.test(tile.id))
assert.equal(tiles.length, 30, 'The Wushan and nearby Guangzhou tiles are incomplete')
for (const tile of tiles) {
    assert.equal(tile.url, 'tiles/' + tile.id + '.bin')
    assert.equal((await stat(join(source, tile.url))).size, tile.bytes)
}
const dest = fileURLToPath(new URL('../public/models/guangzhou-context/', import.meta.url))
await mkdir(join(dest, 'tiles'), { recursive: true })
await Promise.all(tiles.map(tile => copyFile(join(source, tile.url), join(dest, tile.url))))
const { origin_wgs84, meters_per_longitude_degree, meters_per_latitude_degree, dataset, license_note } = manifest
await writeFile(join(dest, 'manifest.json'), JSON.stringify({
    version: 2, origin_wgs84, meters_per_longitude_degree, meters_per_latitude_degree, dataset, license_note,
    tiles: tiles.map(({id, bounds_m}) => ({id, bounds_m})),
}, null, 2) + '\n')
console.log('Imported ' + tiles.length + ' Guangzhou context tiles (' +
    tiles.reduce((sum, tile) => sum + tile.building_count, 0) + ' source buildings).')
