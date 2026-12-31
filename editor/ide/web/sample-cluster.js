import {tr} from './core.js'
import {items,get,write} from './store.js'
import {stage} from './stage.js'
import {readTVG} from './tvg-format.js'

/** Capture the in-memory project that populated the worker. Recheck it inside
 * the IndexedDB write transaction so a second tab cannot replace the inputs. */
export async function bakeInWorker({path,part,revision,output},signal){
    if(!/^assets\/.+\.(glb|gltf)$/.test(path)||!get(path))
        throw Error(tr('请先选择模型','Choose a model first'))
    if(part===undefined){
        const stamps=new Map(items().map(row=>[row.path,row.stamp]))
        return {...await stage({path,cluster:true},signal),revision:stamps}
    }
    if(!Number.isInteger(part)||part<0||part>0x7fffffff||!(revision instanceof Map)||
        !/^assets\/.+\.tvg$/.test(output))
        throw Error(tr('部件或目标文件名无效','Invalid part or output path'))
    const key=output.normalize().toLowerCase()
    if(items().some(row=>row.path.normalize().toLowerCase()===key))
        throw Error(tr('文件名已被占用','Name is already in use'))
    const {bytes}=await stage({path,cluster:true,part},signal)
    readTVG(bytes)
    signal?.throwIfAborted()
    return write('upload',{path:output,data:bytes,mime:'application/octet-stream',revision})
}
