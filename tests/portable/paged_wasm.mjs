import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm,readdir} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {readTVG} from '../../editor/ide/web/tvg-format.js'

/** Feed identical multi-file glTF and binary GLB assets to the two encoders. */
const [app,folder]=process.argv.slice(2)
const root=resolve(folder)
const {runtime}=await import(pathToFileURL(join(root,'stage-runtime.js')).href)
const wasm=await WebAssembly.compile(await readFile(join(root,'viewport.wasm')))
const dir=await mkdtemp(join(tmpdir(),'tenon-paged-'))
const samples=fileURLToPath(new URL('../../samples/',import.meta.url))
const call=(path,...args)=>execFileSync(app,['cluster',path,...args],{encoding:'utf8',timeout:80000})
try{
    for(const [index,source] of ['meridian/assets/marble_bust_01/marble_bust_01.gltf',
        'library/props/Bridge_L1.glb','library/characters/Courier_L2.glb'].entries()){
        const path='assets/'+source.split('/').at(-1)
        const asset=join(samples,source)
        const files=new Map([[path,await readFile(asset)]])
        if(path.endsWith('.gltf')){
            const base=join(asset,'..')
            for(const f of await readdir(base,{recursive:true,withFileTypes:true}))
                if(f.isFile()) {
                    const name=join(f.parentPath,f.name).slice(base.length+1)
                    files.set('assets/'+name,await readFile(join(base,name)))
                }
        }
        const run=part=>runtime(wasm,files,{path,cluster:true,part}).result
        const meta=run()
        assert.deepEqual(meta,JSON.parse(call(asset,'--inspect')))
        assert(meta.parts.length)
        assert.equal(meta.canBake,index!==2)
        if(!meta.canBake){
            assert.throws(()=>run(0),/animation|morphs|skinning/)
            continue
        }
        const part=meta.parts[0].part
        const dest=join(dir,index+'.tvg')
        call(asset,'--part',String(part),'-o',dest)
        const expected=await readFile(dest)
        const {bytes}=run(part)
        assert.equal(bytes.length,expected.length)
        assert.deepEqual(Buffer.from(bytes).compare(expected),0,'TVG bytes differ for '+source)
        readTVG(bytes)
        assert.throws(()=>run(0x7fffffff),/invalid mesh part/)
        console.log(source,meta.parts.length,'parts',expected.readUInt32LE(4),'pages',bytes.length,'identical bytes')
    }
}finally{await rm(dir,{recursive:true,force:true})}
