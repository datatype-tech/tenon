import {tr,el,btn,blank,span,base,bytes,url,timeout,act,demo} from './core.js'
import {readTVG} from './tvg-format.js'
import {tvgStage} from './tvg-stage.js'
import {tvgControls} from './tvg-controls.js'

const maxBytes=256*1024**2

/** Read a binary project asset without changing its path or handing it to the code editor. */
async function load(tab,signal){
    if(tab.size>maxBytes)throw RangeError('size')
    if(demo){
        const data=await act.sampleBytes(tab.path)
        signal.throwIfAborted()
        if(data.length>maxBytes)throw RangeError('size')
        const book=readTVG(data)
        book.verify(book.root)
        return book
    }
    signal.throwIfAborted()
    const path=url('download',tab.path)
    if(!path)throw Error('path')
    const reply=await fetch(path,{signal})
    if(!reply.ok)throw Error('download')
    const length=Number(reply.headers.get('content-length')||tab.size)
    if(!Number.isSafeInteger(length)||length<20||length>maxBytes){
        await reply.body?.cancel()
        throw RangeError('size')
    }
    const data=new Uint8Array(length),reader=reply.body.getReader()
    let written=0
    while(true){
        const {value,done}=await reader.read()
        if(done)break
        if(written+value.length>length){await reader.cancel();throw Error('length')}
        data.set(value,written)
        written+=value.length
    }
    if(written!==length)throw Error('length')
    const book=readTVG(data)
    book.verify(book.root)
    return book
}

/** Yield between batches so a close or file switch interrupts full verification. */
async function verify(book,signal,label,button){
    if(button.disabled)return
    button.disabled=true
    try{
        let slice=performance.now()
        for(const node of book.nodes){
            signal.throwIfAborted()
            book.verify(node)
            if(performance.now()-slice>10){
                label.textContent=node.i+1+' / '+book.nodes.length
                await timeout(0)
                slice=performance.now()
            }
        }
        label.textContent=tr('校验通过 · ','Verified · ')+book.nodes.length
    }catch{
        if(signal.aborted)return
        label.textContent=tr('校验失败 · 页 ','Invalid page ')+book.nodes.findIndex(n=>!n.verified)
        label.classList.add('tvg-bad')
    }
}

/** A changing file selection disposes observers, GPU buffers and pending I/O together. */
export function showTVG(tab,target){
    const controller=new AbortController(),signal=controller.signal
    let stage
    target.replaceChildren(blank('LoaderCircle',tr('读取分页网格','Opening paged mesh')))
    load(tab,signal).then(book=>{
        if(signal.aborted)return
        const root=el('section','tvg-reader'),panel=el('div','tvg-panel'),header=el('div','tvg-header row')
        const title=span(base(tab.path),'truncate'),summary=span('','small muted')
        summary.textContent=book.source.toLocaleString()+tr(' 三角形',' tris')+' · '+bytes(book.decoded)
        const mode=el('select','tvg-mode')
        mode.setAttribute('aria-label',tr('网格着色方式','Mesh shading'))
        const labels=[tr('素模','Clay'),tr('分页','Pages'),tr('层级','Depth'),tr('线框','Wireframe')]
        labels.forEach((label,i)=>mode.append(new Option(label,i)))
        mode.value=1
        mode.onchange=()=>stage.mode(Number(mode.value))
        const report=span('TVG1','mono small')
        const test=btn('Check',tr('校验每一页的数据和索引','Verify page data and indices'),()=>verify(book,signal,report,test),
            tr('校验','Verify'),'solid tvg-verify',14)
        header.append(title,summary,el('div','fill'),report,test,mode)
        const controls=tvgControls(tab,book,()=>stage?.refresh())
        stage=tvgStage(book,controls)
        panel.append(stage.box,controls.root)
        root.append(header,panel)
        target.replaceChildren(root)
    }).catch(e=>{
        if(signal.aborted)return
        const reason=e.message==='size'?tr('预览支持最大 256 MiB 的单个网格。','Preview supports one mesh up to 256 MiB.'):
            tr('请检查文件是否完整，并确认资源为 TVG1。','Check that this is a complete TVG1 file.')
        target.replaceChildren(blank('Box',tr('分页网格读取失败','Cannot read paged mesh'),reason))
    })
    return ()=>{controller.abort();stage?.close()}
}
