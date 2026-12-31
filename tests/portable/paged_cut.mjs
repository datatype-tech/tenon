import assert from 'node:assert/strict'
import {readFile,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {readTVG} from '../../editor/ide/web/tvg-format.js'
import {tvgLens,tvgCut} from '../../editor/ide/web/tvg-selection.js'

const app=process.argv[2],W=160,H=90
const run=(...args)=>execFileSync(app,args.map(String),{encoding:'utf8',timeout:30000})
const model=fileURLToPath(new URL('../../samples/meridian/assets/marble_bust_01/marble_bust_01.gltf',import.meta.url))
const folder=await mkdtemp(join(tmpdir(),'tenon-paged-cut-'))
const scene=join(folder,'Budget.tnm'),asset=join(folder,'Model.tvg'),image=join(folder,'Frame.png')
function data(log,re){
    const match=log.match(re)
    assert(match,log)
    return match.slice(1).map(Number)
}

/** Compare the editor's cold-cache preview with the renderer, including half-read siblings. */
function inspect(book,cam,config){
    const lens=tvgLens(cam,W,H),{center,radius}=book.root
    const eye=center.map((v,i)=>v+lens.back[i]*radius*cam.distance)
    const {load_pages,gpu_kib,cache_kib,error_px}=config
    const source='level Budget {\n'+
        'entity Camera { type=camera; pos='+eye+'; target='+center+'; fov=42; }\n'+
        'entity Sun { type=sun; direction=-0.53,-0.83,-0.53; color=1.8,1.55,1.32; }\n'+
        'entity Item { type=paged; src="Model.tvg"; cache_kib='+cache_kib+'; gpu_kib='+gpu_kib+
        '; load_pages='+load_pages+'; error_px='+error_px+'; }\n}\n'
    const cut=tvgCut(book,lens,config,load_pages)
    const want=[cut.triangles,cut.selection.length,cut.slots,cut.gpu,cut.pages,cut.resident,cut.encoded,cut.pending,cut.cache]
    return {source,want}
}
try{
    run('cluster',model,'--part',0,'-o',asset)
    const book=readTVG(await readFile(asset))
    const cases=[[0,1],[0,2],[0,13],[0,65535],[.75,65535],[4,65535],[16,65535],[64,65535],
        [0,65535,414],[0,65535,876],[0,65535,98304,120],[0,65535,98304,450],[2,29,2100,1500]]
    let checks=0
    for(const cam of [{yaw:.36,pitch:.12,distance:2.85},{yaw:-1,pitch:.42,distance:1.12}]){
        for(const [error_px,load_pages,gpu_kib=98304,cache_kib=8192] of cases){
            const {source,want}=inspect(book,cam,{error_px,load_pages,gpu_kib,cache_kib})
            await writeFile(scene,source)
            const log=run('render','--headless','--backend','cpu','--scene',scene,'--spp',1,'--bounces',0,
                '--width',W,'--height',H,'-o',image)
            const seen=[...data(log,/model triangles (\d+)\/17456 \| clusters (\d+)\//),
                ...data(log,/geometry slots (\d+)\/.* constrained (\d+)/),
                ...data(log,/pages (\d+)\/525 \| resident (\d+)\/.* reads \d+ \((\d+) bytes\).* pending (\d+) \| limited (\d+)/)]
            assert.deepEqual(want,seen,source+log)
            checks++
        }
    }
    console.log('TVG estimates match native geometry, budgets, reads, cache and pending counts for',checks,'views')
}finally{await rm(folder,{recursive:true,force:true})}
