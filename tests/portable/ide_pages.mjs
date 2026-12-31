/** Verify startup with real textures, retry after an incomplete download and ZIP parity. */
import assert from 'node:assert/strict'
import {browser,navigate} from './chrome.mjs'
import {setTimeout as wait} from 'node:timers/promises'

async function verify(){
    const {act,state,url}=await import('./core.js')
    const {items}=await import('./store.js')
    const {unzipSync}=await import('./vendor.js')
    const {encode}=await import('./archive.js')
    const original=await (await fetch('./tree.json')).json()
    const pages=original.items.filter(i=>i.page)
    const texture=original.items.find(i=>i.kind==='image')
    const thumb=texture&&url('media',texture.path,{tile:1})
    const preview=thumb?.startsWith('data:image/jpeg;base64,')
    if(texture&&preview){
        const tile=new Image()
        tile.src=thumb
        await tile.decode()
        if(!tile.naturalWidth||tile.naturalWidth>144||tile.naturalHeight>144)throw Error('Wrong thumbnail size')
    }
    const early=performance.getEntriesByType('resource').filter(entry=>
        entry.name.includes('/resources/')||entry.name.endsWith('/Meridian.zip'))
    let pixels=0
    if(state.scene.downloadPNG){
        const endpoint=await fetch(state.scene.downloadPNG)
        const source=await endpoint.arrayBuffer()
        const digest=await crypto.subtle.digest('SHA-256',source)
        const hex=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
        if(!endpoint.ok||hex!==state.scene.originalPNG)throw Error('Wrong source PNG')
        const img=document.getElementById('photo')
        const width=img.naturalWidth,height=img.naturalHeight
        const canvas=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true})
        const raw=node=>{
            canvas.drawImage(node,0,0)
            return canvas.getImageData(0,0,width,height).data
        }
        const original=await createImageBitmap(new Blob([source],{type:'image/png'}))
        const expected=raw(original),pixelsBuffer=raw(img)
        if(expected.some((v,i)=>v!==pixelsBuffer[i]))throw Error('Lossless photo mismatch')
        pixels=width*height
        original.close()
    }
    const sources=items().filter(i=>i.editable)
    if(!state.scene?.snapshot||!sources.length||sources.some(i=>!i.data))throw Error('Startup data unavailable')
    const network=window.fetch
    const requests=new Map()
    let failed='',reason=''
    const damaged=async (target,...args)=>{
        const response=await network(target,...args)
        const src=String(target)
        if(!src.includes('resources/'))return response
        requests.set(src,(requests.get(src)||0)+1)
        if(failed)return response
        failed=src
        const payload=new Uint8Array(await response.arrayBuffer())
        payload[0]^=1
        return new Response(payload)
    }
    try{
        if(pages.length){
            window.fetch=damaged
            try{await act.readyItems()}catch(e){reason=e.message}
            const broken=pages.find(i=>i.page===failed)
            if(!broken||items().find(i=>i.path===broken.path).data)throw Error('Accepted damaged page')
        }else if(items().some(i=>i.kind!=='dir'&&!i.data)){
            throw Error('Missing compact asset')
        }
        await Promise.all([act.readyItems(),act.readyItems()])
    }finally{window.fetch=network}
    const zip=unzipSync(encode(items()))
    const bytes=unzipSync(new Uint8Array(await (await network('Meridian.zip')).arrayBuffer()))
    const paths=Object.keys(bytes)
    const match=paths.every(path=>zip[path]?.length===bytes[path].length&&bytes[path].every((v,i)=>v===zip[path][i]))
    if(!match||Object.keys(zip).filter(p=>!p.endsWith('/')).length!==paths.length)throw Error('Export differs from original ZIP')
    for(const target of requests.keys()){
        if(requests.get(target)!==(target===failed?2:1))throw Error('Repeated request '+target)
    }
    return {pixels,early:early.length,requests:requests.size,pages:pages.length,reason,count:paths.length,
        preview:!!preview,full:url('media',texture.path).startsWith('blob:')}
}

await browser(false,async({call,script,errors})=>{
    for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
    await call('Page.addScriptToEvaluateOnNewDocument',{source:'performance.setResourceTimingBufferSize(2048)'})
    const page=new URL(process.argv[2])
    page.searchParams.set('lang','en')
    await navigate(call,()=>call('Page.navigate',{url:page.href}))
    for(let i=0;i<460;i++){
        assert.deepEqual(errors,[])
        if(await script('document.getElementById("photo")?.naturalWidth>0&&document.body.dataset.ready==="true"'))break
        await wait(75)
    }
    const result=await script('('+verify+')()')
    assert.equal(result.requests,result.pages)
    assert(result.full&&result.count>0)
    if(process.argv[3]==='compact'){
        assert.equal(result.pages,0)
        assert.equal(result.early,1)
    }else{
        assert.match(result.reason,/Could not verify sample asset/)
        assert.equal(result.early,0)
        assert(result.pages>0)
        if(process.env.TENON_FFMPEG)assert(result.preview)
    }
    console.log(JSON.stringify(result))
})
