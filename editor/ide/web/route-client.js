import {workerURL} from './project-language.js'
import {tr,api,demo} from './core.js'

/** Desktop projects use the installed CLI, so inspecting a mesh doesn't
 * require a Web toolchain. The static edition carries the same Bid solver. */
let compiled
async function kernel(){
    const res=await fetch(new URL('nav-kernel.json',import.meta.url))
    if(!res.ok)throw Error(tr('无法加载导航模块','Cannot load the navigation module'))
    return (await res.json()).wasm
}
export function navigationClient(){
    let worker,id=0,task,timer,closed=false
    const stop=new AbortController()
    function finish(error,result){
        const current=task
        clearTimeout(timer);task=null
        if(error)current?.reject(error)
        else current?.resolve(result)
    }
    function reset(error){
        finish(error)
        worker?.terminate();worker=null
    }
    return {
        async request(mesh,query){
            if(!demo)return api('navigation',{mesh,query},stop.signal)
            if(!worker){
                const wasm=await (compiled??=kernel().catch(e=>{compiled=null;throw e}))
                if(closed)throw new DOMException(tr('关闭了导航检查器','Navigation inspector closed'),'AbortError')
                worker=new Worker(workerURL('game/nav-worker.js',import.meta.url))
                worker.onmessage=({data})=>{
                    if(task&&data.id===id)finish(data.error?Error(data.error):null,data.result)
                }
                worker.onerror=e=>reset(Error(e.message||tr('无法启动导航模块','Cannot start navigation')))
                return send(mesh,query,wasm)
            }
            return send(mesh,query)
        },
        close(){
            closed=true;stop.abort()
            reset(new DOMException(tr('关闭了导航检查器','Navigation inspector closed'),'AbortError'))
        }
    }
    function send(mesh,query,wasm){
        if(task)throw Error(tr('正在计算导航，请稍后重试','Navigation busy. Try again later'))
        return new Promise((resolve,reject)=>{
            timer=setTimeout(()=>reset(Error(tr('导航计算超时，请调大网格尺寸','Navigation timed out. Increase cell size'))),30000)
            task={resolve,reject}
            worker.postMessage({id:++id,mesh,query,wasm,language:tr('zh','en')})
        })
    }
}

/** Check all indexing and drawing inputs before letting the panel draw.
 * The Bid solver owns geometric checks and connectivity. */
export function readNavigation(text) {
    const m=JSON.parse(text)
    const list=(a,max)=>Array.isArray(a)&&a.length<=max
    const vec=(p,n)=>Array.isArray(p)&&p.length===n&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e6)
    const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n
    if(!m||![1,2].includes(m.version)||!list(m.points,262144)||m.points.length<3||
        !m.points.every(p=>vec(p,m.version+1)))throw Error(tr('检查导航版本和顶点坐标','Check navigation version and vertex positions'))
    let edges=0
    if(!list(m.faces,131072)||!m.faces.length||!m.faces.every(f=>list(f,32)&&f.length>=3&&
        (edges+=f.length)<=524288&&f.every(i=>index(i,m.points.length))))throw Error(tr('导航面或顶点编号无效','Invalid face or vertex index'))
    if(m.costs!==undefined&&(!list(m.costs,m.faces.length)||m.costs.length!==m.faces.length||
        !m.costs.every(i=>index(i,256))))throw Error(tr('每个面需要 0 到 255 之间的整数代价','Use an integer cost from 0 to 255 for each face'))
    if(m.links!==undefined){
        const utf8=new TextEncoder()
        if(m.version!==2||!list(m.links,8192)||!m.links.every(l=>l&&typeof l.name==='string'&&l.name&&
            utf8.encode(l.name).length<=96&&index(l.from,m.faces.length)&&index(l.to,m.faces.length)&&
            l.from!==l.to&&vec(l.start,2)&&vec(l.end,2)&&Number.isFinite(l.width)&&l.width>0&&l.width<=3e6&&
            (l.both===undefined||typeof l.both==='boolean')&&
            (l.extra===undefined||Number.isFinite(l.extra)&&l.extra>=0&&l.extra<=1e9)))
            throw Error(tr('请检查连接的版本、名称、端点与通行宽度','Check link version, name, endpoints and clearance'))
    }
    return m
}
