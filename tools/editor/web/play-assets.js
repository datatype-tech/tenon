/** Only installed in the static editor. Executable code and SDK resources
 * stay inside game.wasm. Only project assets are provided by the parent. */
import {load} from './stage-runtime.js'
async function standalone(){
    const {unzipSync}=await import('../vendor.js')
    const response=await fetch('../Meridian.zip')
    if(!response.ok)throw Error('缺少示例资源包')
    const zip=unzipSync(new Uint8Array(await response.arrayBuffer()))
    return Object.entries(zip).filter(([name])=>name.startsWith('assets/'))
}
function fromEditor(){
    return new Promise((resolve,reject)=>{
        const expire=setTimeout(()=>{
            removeEventListener('message',receive)
            reject(Error('编辑器没有提供游戏资源'))
        },15000)
        function receive(e){
            if(e.origin!==location.origin||e.source!==parent||e.data?.tenon!=='editor'||e.data.action!=='assets')return
            removeEventListener('message',receive);clearTimeout(expire)
            const files=e.data.entries.filter(([path])=>path.startsWith('assets/'))
            const level=e.data.level
            if(level){
                if(!level.endsWith('.tnm')||!files.some(([path])=>path===level))return reject(Error('未找到试玩关卡'))
                files.push(['editor.scene',new TextEncoder().encode(level)])
                if(e.data.walk){
                    const mode=new TextEncoder().encode(JSON.stringify(e.data.walk))
                    if(mode.length>1024)return reject(Error('无效的试玩落点'))
                    files.push(['editor.walk',mode])
                }
            }else if(e.data.preset){
                const key=e.data.preset
                if(!['starter','crossing','voyage','showcase','beacon','relay','flux','lantern','celadon','counterform','cloister','optics','duet','coop'].includes(key))
                    return reject(Error('未知的预编译模板'))
                files.push(['editor.template',new TextEncoder().encode(key)])
            }else if(e.data.motion)files.push(['editor.motion',new Uint8Array([1])])
            resolve(files)
        }
        addEventListener('message',receive)
        parent.postMessage({tenon:'player',type:'assets'},location.origin)
    })
}
export async function install(engine) {
    const files=await (parent===self?standalone():fromEditor())
    load(engine,files)
    console.log('Tenon · 从工程载入 '+files.length+' 项资源')
}
