import {tr} from './project-language.js'
/** The active scene's already traced image is uploaded once. Run the same
 * full-resolution pass as the native export without blocking editing. */
import {looks} from './looks-module.js'

let kernel,w,h
function upload(image){
    w=image.width;h=image.height
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>1920*1080||image.data.length!==w*h*4)
        throw Error(tr('画面大小无效','Invalid image size'))
    new Uint8Array(kernel.memory.buffer,kernel.photo_input(),w*h*4).set(image.data)
    if(!kernel.photo_prepare(w,h))throw Error(tr('无法读取光追图像','Cannot read ray-traced image'))
}
function process(style,strength,fxaa){
    const offset=kernel.photo_preview(w,h,fxaa?1:0,style,strength)
    if(!offset)throw Error(tr('画质参数无效','Invalid graphics settings'))
    const data=new Uint8ClampedArray(kernel.memory.buffer,offset,w*h*4)
    return new ImageData(data.slice(),w,h)
}
self.onmessage=async({data})=>{
    try{
        if(data.frame){
            kernel=await looks()
            upload(data.thumbnail)
            const samples=Array.from({length:8},(_,i)=>process(i,100,false))
            upload(data.frame)
            postMessage({samples},samples.map(s=>s.data.buffer))
        }else{
            const image=process(data.style,data.strength,data.fxaa)
            postMessage({image,id:data.id},[image.data.buffer])
        }
    }catch(e){postMessage({error:e.message})}
}
