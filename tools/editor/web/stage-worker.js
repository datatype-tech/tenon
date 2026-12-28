// TML → engine world → BVH → portable WebGPU or Wasm ray tracing.
// Each job owns a fresh scene. Switching documents cannot reuse stale geometry.
import {runtime,pick} from './stage-runtime.js'
import {pipeline} from './compute.js'
import {pixels} from './pixels.js'

const module=WebAssembly.compileStreaming(fetch('viewport.wasm'))
const surface=new OffscreenCanvas(1,1)
const ctx=surface.getContext('2d',{alpha:false})
let files=new Map(),device,trace,disabled=false
async function prepare(){
    if(device)return true
    if(disabled||!navigator.gpu)return false
    const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
    if(!adapter)return false
    const current=device=await adapter.requestDevice()
    current.lost.then(()=>{
        if(device===current){device=null;trace=null}
    })
    return true
}
function kernel(engine){
    const bytes=new Uint8Array(engine.memory.buffer,engine.tenon_shader())
    return new TextDecoder().decode(bytes.subarray(0,bytes.indexOf(0)))
}
async function compute(frame,photo){
    const {engine,result,packet}=frame
    trace??=await pipeline(device,surface,kernel(engine),true,{dataset:{}})
    trace.invalidate()
    const current=device
    current.pushErrorScope('validation');current.pushErrorScope('out-of-memory')
    try{
        const rendering=trace(engine.memory.buffer,packet)
        if(!frame.modelOnly)pick(engine,result,960)
        await rendering
        if(photo){
            const camera=result.model.camera
            const settings={samples:photo.spp||4,bounces:photo.bounces||2,iris:camera.aperture,focus:camera.focus,ev:0}
            await trace.expose(ctx,settings,new AbortController().signal,()=>{})
        }
    }finally{
        const [oom,invalid]=await Promise.all([current.popErrorScope(),current.popErrorScope()])
        if(oom||invalid)throw Error((oom||invalid).message)
    }
}
function software(frame,photo) {
    const {engine,result,image}=frame
    if(!frame.modelOnly)pick(engine,result,640)
    let {address,w,h}=image
    if(photo){
        address=engine.tenon_photo_begin(photo.spp||4,0,0,result.model.camera.aperture)
        if(!address)throw Error('无法启动 Wasm 光追拍摄')
        let step=0
        while(step<1000){
            step=engine.tenon_photo_work(16)
            if(step<0)throw Error('Wasm 拍摄未能完成')
        }
    }
    surface.width=w;surface.height=h
    pixels(ctx,engine.memory.buffer,address,w,h)
}
async function render(data){
    const program=await module
    if(data.outline)return runtime(program,files,data).result
    let gpu=false,frame
    if(data.renderer!=='wasm'){
        try{gpu=await prepare()}
        catch(e){if(data.renderer==='webgpu')throw e}
        if(!gpu&&data.renderer==='webgpu')throw Error('WebGPU 不可用。可在偏好设置切换 Wasm 光追。')
    }
    if(gpu){
        frame=runtime(program,files,{...data,gpu:true})
        try{await compute(frame,data.photo)}
        catch(e){
            trace?.release();device?.destroy();trace=null;device=null;frame=null
            if(data.renderer==='webgpu')throw e
            disabled=true
        }
    }
    if(!frame){
        frame=runtime(program,files,{...data,gpu:false})
        software(frame,data.photo)
    }
    const result=frame.result
    if(data.movie)return {model:result.model,frame:surface.transferToImageBitmap()}
    const blob=await surface.convertToBlob({type:'image/png'})
    return data.thumbnail?{blob}:{...result,blob}
}

onmessage=async({data:{job,assets}})=>{
    try{
        if(assets)files=new Map(assets.map(({path,data})=>[path,data||files.get(path)]))
        const result=await render(job)
        postMessage({result},result.frame?[result.frame]:result.pixels?[result.pixels.buffer]:[])
    }catch(error){
        postMessage({error:error.message||String(error)})
    }
}
