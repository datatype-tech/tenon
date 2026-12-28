// The public sample has no backend. Keep engine work off the input thread
// and send only added or changed asset bytes to an isolated worker.
import {state as S} from './core.js'
import {items} from './store.js'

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
function run(job){
    worker??=new Worker(new URL('game/stage-worker.js',import.meta.url),{type:'module'})
    return new Promise((resolve,reject)=>{
        function fail(text) {
            clearTimeout(timeout)
            restart();reject(Error(text))
        }
        const timeout=setTimeout(()=>fail('预览超时，请降低分辨率后重试'),job.photo?300000:120000)
        worker.onerror=e=>fail('场景引擎载入失败 · '+(e.message||'请检查 WebAssembly 支持'))
        worker.onmessage=({data})=>{
            clearTimeout(timeout)
            if(data.error)reject(Error(data.error))
            else resolve(data.result)
        }
        try{worker.postMessage({job,assets:job.outline?null:resources()})}
        catch(e){fail(e.message)}
    })
}
export function stage(job){
    const id=job.outline||job.thumbnail?pending:++pending
    const work=queue.then(()=>{
        if(id!==pending&&!job.changes&&!job.outline)throw new DOMException('预览已过期','AbortError')
        return run({...job,renderer:job.thumbnail?'wasm':S.settings.viewport})
    })
    queue=work.catch(()=>{})
    return work
}
