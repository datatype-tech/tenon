import assert from 'node:assert/strict'

/** Supply real PNG bytes in a synthetic slot order. This test does not evaluate an NGX model. */
async function exercise(){
    const {viewer,measurements}=await import('./native-picture.js')
    const {unzipSync}=await import('./vendor.js')
    const {archive:exportFrames}=await import('./native-archive.js')
    const images=Array.from(document.querySelectorAll('.frame-thumb img'),img=>img.src.split(',')[1])
    const v=viewer({},null,exportFrames),host=document.createElement('div')
    host.append(v.area,v.tools,v.review)
    document.body.append(host)
    const req={path:'Test.scene',backend:'test',frames:2,width:640,orbit:true}
    const render=n=>{
        const inserts=Array.from({length:n},(_,i)=>({index:1,slot:i+1,slots:n,image:images[i+1]}))
        v.show({backend:'vulkan',width:640,height:360,image:images[3],inputs:['320x180','320x180'],
            trace:{traceEvents:[]},log:'Tenon NGX: generated='+n+' reset=0',
            review:{stride:1,interpolation:true,frames:[{index:0,image:images[0]},...inserts,{index:1}]}},
        req,'Test')
    }
    const pick=s=>host.querySelector(s)
    const matches=()=>!!pick('.native-picture.compare')
    const create=URL.createObjectURL
    try{
        render(2)
        await pick('.native-pin').onclick()
        render(1)
        await pick('.frame-thumb.generated').onclick()
        const mismatch=matches()
        render(2)
        await pick('.frame-thumb.generated').onclick()
        const label=pick('.gfx-original').textContent
        const timing=pick('.frame-position').textContent
        const match=matches()&&pick('.gfx-input').src===pick('.gfx-output').src
        let archive
        URL.createObjectURL=file=>{archive=file;return create.call(URL,file)}
        const save=pick('.frame-export')
        if(save.hidden||save.disabled)throw Error('Generated sequence export is unavailable')
        await save.onclick()
        if(!(archive instanceof Blob)||archive.type!=='application/zip')throw Error('Missing generated sequence ZIP')
        window.slots=archive
        const files=unzipSync(new Uint8Array(await archive.arrayBuffer()))
        const report=JSON.parse(new TextDecoder().decode(files['review.json']))
        const settings=report.items.map(item=>item.file)
        const bytes=settings.map((name,i)=>{
            const raw=atob(images[i]),data=files[name]
            return data.length===raw.length&&data.every((byte,k)=>byte===raw.charCodeAt(k))
        })
        v.show({backend:'vulkan',width:640,height:360,image:images[3],inputs:['320x180','320x180'],
            trace:{traceEvents:[]},log:''},req,'Test')
        const still=matches()&&pick('.gfx-input').src===pick('.gfx-output').src
        const total=measurements({inputs:Array(120).fill('640x360'),trace:{traceEvents:[]},
            session:{generated:595},log:'Tenon NGX: generated=5 reset=0'}).generated
        return {mismatch,label,timing,match,report,settings,bytes,still,total}
    }finally{
        URL.createObjectURL=create
        v.close()
        host.remove()
    }
}

/** Match only identical interpolation phases and retain lossless originals in the ZIP. */
export async function generated(evaluate){
    const result=await evaluate('return await ('+exercise.toString()+')()')
    assert(!result.mismatch&&result.match&&result.still)
    assert.equal(result.total,595)
    assert.match(result.label,/#2 G1\/2/)
    assert.doesNotMatch(result.timing,/ms/)
    assert.equal(result.report.images,'rendered-and-generated')
    assert.equal(result.report.generated,2)
    assert.deepEqual(result.settings,['frame_000000.png','frame_000001.g1.png','frame_000001.g2.png','frame_000001.png'])
    assert.deepEqual(result.bytes,[true,true,true,true])
    assert.deepEqual(result.report.items.slice(1,3).map(item=>[item.source,item.slot,item.slots,item.ms,item.input]),
        [['generated',1,2,null,null],['generated',2,2,null,null]])
}
