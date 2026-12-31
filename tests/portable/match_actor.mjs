import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Create a separate source rig and clip names in a disposable test project.
 * Keep GLB chunk boundaries intact and leave all binary animation keys unchanged.
 */
export async function makeRunner(folder){
    const buffer=await readFile(new URL('../../samples/library/characters/Courier_L1.glb',import.meta.url))
    const length=buffer.readUInt32LE(12)
    const text=buffer.toString('utf8',20,20+length)
    const changed=text.replaceAll('"Root"','"Base"').replaceAll('"FootL"','"Ankle"').replaceAll('"Run"','"Jog"')
    const model=JSON.parse(changed)
    assert.equal(model.nodes[0].name,'Base')
    assert.equal(model.nodes[29].name,'Ankle')
    assert.equal(model.animations[2].name,'Jog')
    assert.equal(Buffer.byteLength(changed),length)
    buffer.write(changed,20,length,'utf8')
    const doc={version:1,model:'Runner.glb',root:'Base',bones:['Ankle','FootR','Hips'],samples:[.25,.65],
        clips:[{clip:'Jog',name:'疾跑',velocity:[0,6],playRate:1.25}]}
    const link={name:'Runner',source:'Runner.match.json',transfer:{bones:{FootL:'Ankle'}}}
    const file=join(folder,doc.model)
    await writeFile(file,buffer,{flag:'wx'})
    await writeFile(join(folder,link.source),JSON.stringify(doc,null,2)+'\n',{flag:'wx'})
    return {buffer,doc,file,link}
}
