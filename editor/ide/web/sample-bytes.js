/** Only the shipped sample may use deferred pages. Browser projects always carry their own bytes. */
import {tr} from './project-language.js'

const sources=new WeakMap()
const pending=new WeakMap()
const retry=new WeakSet()
const tiles=new WeakMap()
const hex=data=>Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,'0')).join('')
const failed=item=>Error(tr('示例资源校验失败 · ','Could not verify sample asset · ')+item.path)

export function initialEntries(items,startup){
    return items.map(item=>{
        if(item.kind==='dir')return item
        const {page,tile,...row}=item
        if(tile)tiles.set(row,'data:image/jpeg;base64,'+tile)
        if(!page){
            if(!Object.hasOwn(startup,row.path))throw failed(row)
            row.data=Uint8Array.from(atob(startup[row.path]),c=>c.charCodeAt(0))
            if(row.data.length!==row.size)throw failed(row)
            return row
        }
        const match=/^resources\/([0-9a-f]{64})\.(?:jpg|png|bin)$/.exec(page)
        if(!match||match[1]!==row.stamp||row.editable||!row.path.startsWith('assets/'))throw failed(row)
        sources.set(row,page)
        return row
    })
}

export const tileURL=item=>tiles.get(item)
export const pageURL=item=>sources.get(item)

/** Keep the current project untouched until a complete page has passed both length and digest checks. */
async function fetchPage(item){
    const response=await fetch(sources.get(item),{cache:retry.has(item)?'reload':'default'})
    if(!response.ok)throw Error(tr('无法获取示例资源 · ','Could not load sample asset · ')+item.path)
    const bytes=new Uint8Array(await response.arrayBuffer())
    if(bytes.length!==item.size||hex(await crypto.subtle.digest('SHA-256',bytes))!==item.stamp)throw failed(item)
    retry.delete(item)
    item.data=bytes
}

async function load(item){
    if(item.data||!sources.has(item))return
    if(!pending.has(item)){
        const task=fetchPage(item).catch(e=>{
            retry.add(item)
            throw e
        }).finally(()=>pending.delete(item))
        pending.set(item,task)
    }
    await pending.get(item)
}

/** Share concurrent requests. After a failed transfer, retry only the missing assets. */
export async function materialize(items){
    const work=items.filter(item=>!item.data&&sources.has(item))
    async function consume(){
        while(work.length)await load(work.pop())
    }
    const results=await Promise.allSettled(Array.from({length:Math.min(5,work.length)},consume))
    const error=results.find(result=>result.status==='rejected')
    if(error)throw error.reason
}
