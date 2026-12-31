/** The public sample has no backend. Keep engine work off the input thread
 * and send only added or changed asset bytes to an isolated worker. */
import {tr,state as S} from './core.js'
import {workerURL} from './project-language.js'
import {items,readyItems} from './store.js'

let worker,stamps=new Map(),queue=Promise.resolve(),pending=0
function resources() {
    const updates=[],seen=new Map()
    for(const f of items()){
        if(f.kind==='dir'||!f.path.startsWith('assets/'))continue
        seen.set(f.path,f.stamp)
        updates.push({path:f.path,data:stamps.get(f.path)===f.stamp?undefined:f.data})
    }
    stamps=seen
    return updates
}
function restart(){
    worker?.terminate()
    worker=null
    stamps.clear()
}
function run(job,signal){
    worker??=new Worker(workerURL('game/stage-worker.js',import.meta.url),{type:'module'})
    return new Promise((resolve,reject)=>{
        const abort=()=>fail(tr('已取消导出','Export canceled'))
        signal?.addEventListener('abort',abort,{once:true})
        function fail(text) {
            signal?.removeEventListener('abort',abort)
            clearTimeout(timeout)
            restart();reject(Error(text))
        }
        const timeout=setTimeout(()=>fail(tr('预览超时，请降低分辨率后重试','Preview timed out. Reduce resolution and try again')),job.photo||job.cluster?300000:120000)
        worker.onerror=e=>fail(tr('场景引擎载入失败 · ','Scene engine failed to load · ')+(e.message||tr('请检查 WebAssembly 支持','Check WebAssembly support')))
        worker.onmessage=({data})=>{
            signal?.removeEventListener('abort',abort)
            clearTimeout(timeout)
            if(data.error)reject(Error(data.error))
            else resolve(data.result)
        }
        try{worker.postMessage({job,assets:job.outline||job.effect||job.physics||job.fxPhoto?null:resources()})}
        catch(e){fail(e.message)}
    })
}
export function stage(job,signal){
    const id=job.outline||job.thumbnail||job.cluster?pending:++pending
    const work=queue.then(async()=>{
        signal?.throwIfAborted()
        await readyItems()
        if(id!==pending&&!job.changes&&!job.outline&&!job.cluster)throw new DOMException(tr('预览已过期','Preview expired'),'AbortError')
        signal?.throwIfAborted()
        const renderer=job.thumbnail?'wasm':job.movie?job.renderer:S.settings.viewport
        return run({...job,renderer},signal)
    })
    queue=work.catch(()=>{})
    return work
}
