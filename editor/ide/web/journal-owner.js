import {tr,key,log} from './core.js'

let writer=''
export const sessionKey=()=>writer?'session.'+writer:'session'
const secondary=()=>key('windows.')
export const entry=name=>(writer?secondary()+writer+'|':key('buffer.'))+name

/** Keep existing single-window keys. Additional windows use independent slots, also on reload. */
export async function claimJournal(){
    const context=key('writer')
    let previous
    try{previous=sessionStorage.getItem(context)}catch{}
    const unique=()=>[...crypto.getRandomValues(new Uint32Array(4))].map(v=>v.toString(16)).join('-')
    const fresh=()=>writer=unique()
    if(navigator.locks?.request){
        const acquire=id=>new Promise((resolve,reject)=>{
            navigator.locks.request(context+'/'+id,{ifAvailable:true},lock=>{
                resolve(!!lock)
                if(lock)return new Promise(()=>{})
            }).catch(reject)
        })
        try{
            writer=previous||''
            if(!await acquire(writer)){
                do{fresh()}while(!await acquire(writer))
            }
        }catch{fresh()}
    }else{
        const reload=performance.getEntriesByType('navigation')[0]?.type==='reload'
        writer=reload&&previous?previous:unique()
    }
    try{sessionStorage.setItem(context,writer)}catch{}
    if(writer)log(tr('当前窗口使用独立草稿，可在工程菜单查看所有窗口的草稿。','This window has separate drafts. Find all windows’ drafts in the Project menu.'))
}

export function describe(id){
    if(typeof id!=='string')return
    const legacy=key('buffer.')
    let name
    if(id.startsWith(legacy))name=id.slice(legacy.length)
    if(id.startsWith(secondary())&&id.includes('|'))name=id.slice(id.indexOf('|')+1)
    if(name)return {id,name,own:id===entry(name)}
}
