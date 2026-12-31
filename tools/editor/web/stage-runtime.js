import {wasi} from './host.js'

/** A fresh instance owns its allocator, object handles and scene cache. Only
 * the compiled module and the immutable project file data are reused. */
const encoder=new TextEncoder()
export function load(engine,assets){
    const names=[]
    let bytes=0
    for(const [name,data] of assets){
        const encoded=encoder.encode(name)
        const offset=Math.ceil((bytes+encoded.length+1)/16)*16
        names.push({encoded,data,name:bytes,offset})
        bytes=offset+data.length+1
    }
    const address=engine.stage_begin(names.length,bytes)
    if(!address)throw Error('视口资源超出限制 · 最多 8192 项、192 MiB')
    const pack=new Uint8Array(engine.memory.buffer,address,bytes)
    for(const {encoded,data,name,offset} of names){
        pack.set(encoded,name)
        pack[name+encoded.length]=0
        pack.set(data,offset)
        pack[offset+data.length]=0
        if(!engine.stage_file(name,offset,data.length))throw Error('无法载入资源包')
    }
}
function rows(text,result,model){
    const entities=[]
    for(const line of text.split('\n')){
        if(line[0]==='N'&&line[1]==='{')result.nodes.push(JSON.parse(line.slice(1)))
        if(line[0]==='E'&&line[1]==='{')entities.push(JSON.parse(line.slice(1)))
        if(line[0]==='T'&&line[1]==='"')result.text=JSON.parse(line.slice(1))
        if(line[0]==='G'&&line[1]==='{')result.motion=JSON.parse(line.slice(1))
        if(line[0]==='M'&&line[1]==='{')Object.assign(result.model,JSON.parse(line.slice(1)))
    }
    result.model.entities=entities
    if(model&&!result.model.mesh)throw Error('未读取到模型数据')
    if(!model&&!result.nodes.length)throw Error('未读取到 TML 场景')
}
export function runtime(module,files,data) {
    let engine,out='',error='',packet=0,image
    const size=data.width||640,shape=data.model&&data.shape
    const width=shape==='portrait'||shape==='square'?size*3/4:size
    const height=shape==='portrait'?size:shape==='square'?width:size*9/16
    const model={width,height}
    const usage=[128<<20,0,0]
    const memory=()=>engine.memory
    const tenon={
        /** Speech analysis opens an offline mixer. A still has no queued device audio. */
        drain(){},
        rows:()=>0,meshBlock:()=>0,fetchSave:()=>-1,
        graphics:()=>data.gpu?1:0,
        storage:key=>usage[key]||0,
        open(_,address,count){
            const options=new Int32Array(memory().buffer,address,count)
            options[0]=width;options[1]=height;options[14]=2;options[22]=width
            return 1
        },
        geometry(address){packet=address;return 1},
        present(address){if(!packet&&!image)image={address,w:width,h:height}},
        rays(address,w,h){
            image={address,w,h}
        }
    }
    function log(fd,text){if(fd===1)out+=text;else error+=text}
    engine=new WebAssembly.Instance(module,{tenon,wasi_snapshot_preview1:wasi(memory,log)}).exports
    const assets=new Map(data.outline||data.effect||data.physics||data.fxPhoto?[]:files)
    if(data.fxPhoto)assets.set('assets/Draft.tnfx',encoder.encode(data.fxPhoto))
    const path=data.swatch&&data.path.endsWith('.material.json')?
        data.path.slice(0,data.path.lastIndexOf('/')+1)+'TenonFinish.tnm':data.path
    assets.set('editor.json',encoder.encode(JSON.stringify({path,changes:data.changes||[],
        timeline:data.timeline||'',film:data.film||'',
        matchSources:data.matchSources||[],
        poseSource:data.poseSource||'',motion:data.motion||'',camera:data.camera||null,clip:data.clip||'',time:data.time||0,
        frames:data.frames||1,fire:data.fire||'',fxPhoto:!!data.fxPhoto,
        body:data.body||'',impulse:data.impulse||[0,0,0],
        part:data.part??-1,mode:data.cluster?'cluster':data.physics?'physics':data.effect?'effect':data.model?'model':data.outline?'outline':'render'})))
    assets.set('draft.tnm',encoder.encode(data.text||''))
    load(engine,assets)
    let status
    try{status=engine.__main_void()}catch(e){throw Error(error.trim()||'引擎无法打开场景 · '+e.message)}
    if(status!==0)throw Error(error.trim()||'视口初始化失败')
    if(data.cluster){
        if(data.part===undefined)return {result:JSON.parse(out),engine}
        const start=engine.stage_pages(),size=engine.stage_page_bytes()
        if(!start||!size||size>32<<20)throw Error('TVG encoding failed')
        const bytes=new Uint8Array(engine.memory.buffer,start,size).slice()
        return {result:{bytes},engine}
    }
    if(data.effect||data.physics)return {result:JSON.parse(out),engine}
    const result={model,text:data.text,nodes:[],prefabs:{links:[],owners:{},items:[],problems:[]}}
    rows(out,result,data.model)
    if(data.outline)return {result,engine}
    if(!packet&&!image)throw Error('引擎未返回光追数据')
    model.triangles=engine.tenon_triangles()
    model.backend=packet?'WebGPU':'Wasm'
    return {result,engine,usage,packet,image,modelOnly:data.model||data.thumbnail||data.swatch||!!data.film||!!data.fxPhoto}
}
export function pick(engine,result,columns=640) {
    const w=Math.min(result.model.width,columns),h=w*9/16
    result.cols=w;result.rows=h
    const at=engine.stage_ids(w,h)
    result.pixels=at?new Uint32Array(engine.memory.buffer,at,w*h).slice():new Uint32Array(w*h)
}
