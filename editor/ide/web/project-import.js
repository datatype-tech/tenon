import {english} from './project-language.js'

/** Decode a project in a disposable worker. Neither the SDK nor the page runs its scripts. */
export function unpack(bytes,language=english()?'en':'zh',signal) {
    return new Promise((resolve,reject)=>{
        const url=new URL('archive-worker.js',import.meta.url)
        url.searchParams.set('lang',language)
        const worker=new Worker(url,{type:'module'})
        const finish=error=>{
            clearTimeout(timer)
            signal?.removeEventListener('abort',cancel)
            worker.terminate()
            if(error)reject(Error(error))
        }
        const cancel=()=>{
            finish()
            reject(new DOMException('Cancelled','AbortError'))
        }
        const timer=setTimeout(()=>finish(language==='en'?'Read timed out. Split the project and try again.':
            '读取超时，请拆分工程后重试。'),60000)
        if(signal?.aborted)return cancel()
        signal?.addEventListener('abort',cancel,{once:true})
        worker.onmessage=({data})=>{
            finish(data.error)
            if(!data.error)resolve(data.entries)
        }
        worker.onerror=e=>finish(e.message||(language==='en'?'Could not read ZIP':'读取 ZIP 失败'))
        try{worker.postMessage(bytes,[bytes.buffer])}catch(error){
            finish()
            reject(error)
        }
    })
}
