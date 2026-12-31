/** Pass authored resources through the editor's actual language-dependent validators. */
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {basename,join} from 'node:path'

const [language,output]=process.argv.slice(2)
assert.ok(['en','zh'].includes(language))
globalThis.location={search:'?lang='+language}
const source=name=>import('../../editor/ide/web/'+name+'.js')
const physics=await source('physics-data')
const match=await source('match-data')
const rig=await source('rig-data')
const fx=await source('fx-data')
const land=await source('land-data')
const film=await source('timeline-format')
const surface=await source('surface-asset')
assert.equal(physics.shapes.box,language==='en'?'Box':'盒体')
assert.equal(film.tracks.camera[0],language==='en'?'Camera':'镜头')

mkdirSync(output)
function check(decode,encode,...fixtures){
    for(const path of fixtures){
        const text=readFileSync(new URL('../../'+path,import.meta.url),'utf8')
        const doc=decode(text)
        const saved=encode(doc)
        assert.deepEqual(decode(saved),doc,path)
        assert.deepEqual(JSON.parse(saved),JSON.parse(text),path)
        writeFileSync(join(output,basename(path)),saved,{flag:'wx'})
    }
}

check(physics.readPhysics,physics.encodePhysics,'samples/library/physics/Gantry.physics.json',
    'templates/motion/Courier.physics.json')
check(match.readMatch,match.encodeMatch,'templates/motion/Courier.match.json')
check(rig.readRig,rig.encodeRig,'templates/motion/Balance.rig.json','templates/motion/Courier.rig.json')
check(fx.readEffect,fx.encodeEffect,'samples/library/effects/Arc.tnfx')
check(land.readTerrain,land.encodeTerrain,'samples/library/landscape/Beacon.terrain.json')
check(film.decode,film.encode,'templates/motion/Rehearsal.film.json','samples/meridian/assets/Atrium.film.json',
    ...['BlueHour','Voyage','Watch'].map(name=>'samples/timelines/'+name+'.json'))
const material='samples/levels/Celadon.material.json'
check(text=>surface.readAsset(text,material),doc=>surface.encodeAsset(doc,material),material)
