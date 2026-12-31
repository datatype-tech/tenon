import {tr,act,state as S,base,join,file,createAsset,el,btn,span,blank,guard,on,debounce,textOf,clamp} from './core.js'
import {isolateHistory} from './vendor.js'
import {ask,chooser} from './dialogs.js'
import {change} from './editor.js'
import {terrainExt,defaults,palette,layer,readTerrain,encodeTerrain} from './land-data.js'
import {decode} from './land-grid.js'
import {island,meadow} from './land-seed.js'
import {newTrail} from './land-brush.js'
import {initial} from './land-space.js'
import {toolbar} from './land-tools.js'
import {viewport} from './land-view.js'
import {walkTest} from './land-walk.js'

export async function createLandscape(folder=''){
    if(folder!=='assets'&&!folder.startsWith('assets/'))folder='assets'
    const prefix=join(folder,'Landscape')
    let path=prefix+terrainExt,n=2
    while(file(path))path=prefix+(n++)+terrainExt
    path=await ask(tr('新建地形','New terrain'),path,tr('在 assets 目录中创建 .terrain.json 文件','Create a .terrain.json file under assets'),tr('选择起点','Starting point'),
        [folder.length+1,path.length-terrainExt.length])
    if(!path)return
    if(!path.startsWith('assets/')||!path.endsWith(terrainExt)||base(path)===terrainExt)
        throw Error(tr('请填写 assets 下的 .terrain.json 文件名','Enter a .terrain.json name under assets'))
    if(file(path))throw Error(tr('已有资源 · ','Existing asset · ')+path)
    async function start(data){
        await createAsset({path,text:encodeTerrain(data),folder:false})
        await act.refresh()
        await act.open(path,'visual')
    }
    chooser(tr('选择地形','Choose terrain'),q=>[
        {label:tr('丘陵草甸','Rolling meadow'),detail:tr('32 m · 1 个散布层','32 m · 1 scatter layer'),icon:'Globe',run:()=>start(meadow())},
        {label:tr('灯塔海岛','Beacon island'),detail:tr('48 m · 1 条步道 · 4 个散布层','48 m · 1 trail · 4 scatter layers'),icon:'Map',run:()=>start(island())},
        {label:tr('空白平原','Blank plain'),detail:'32 m · 64²',icon:'Grid3x3',run:()=>start({...defaults,surface:palette})}
    ].filter(x=>x.label.includes(q)),tr('搜索地形','Search terrain'))
}

function actions(v){
    v.addTrail=()=>v.change(d=>{
        if(d.trails.length>=8)throw Error(tr('每个地形最多 8 条路径','Up to 8 paths per terrain'))
        d.trails.push(newTrail(v.gridData))
        return ['trails',d.trails.length-1,1]
    })
    v.appendPoint=p=>v.change(d=>{
        if(v.group!=='trails')throw Error(tr('请先选中一条路径','Select a path first'))
        const t=d.trails[v.index]
        if(t.points.length>=32)throw Error(tr('每条路径最多 32 个控制点','Up to 32 control points per path'))
        t.points.push(p)
        return ['trails',v.index,t.points.length-1]
    })
    v.addLayer=()=>v.change(d=>{
        if(d.scatter.length>=16)throw Error(tr('每个地形最多 16 个散布层','Up to 16 scatter layers per terrain'))
        const count=clamp(512-d.scatter.reduce((s,a)=>s+a.count,0),0,32)
        let i=1
        while(d.scatter.some(a=>a.name==='Layer'+i))i++
        d.scatter.push({...layer,name:'Layer'+i,seed:379*i,count,spacing:Math.min(1,d.span*.1)})
        return ['scatter',d.scatter.length-1]
    })
}

export function showLandscape(tab,host){
    const root=el('div','land-editor'),stage=el('div','land-stage'),stat=span('','land-stat')
    const v=tab.land={tab,tool:'orbit',camera:initial(),showPlots:true,grid:false,water:true,
        group:'world',index:-1,point:0,...tab.landOptions}
    v.current=()=>tab.land===v&&S.tab===tab&&root.isConnected&&tab.mode!=='source'
    actions(v)
    v.walk=walkTest(v)
    const tools=toolbar(v,root,stat),view=viewport(v,stage,stat)
    root.append(stage,tools.panel,tools.hints)
    const children=[...root.children]
    host.replaceChildren(root)
    function refresh(){
        S.asset=null
        tools.refresh()
        act.refreshTree()
        act.inspect()
    }
    function select(group='world',index=-1,point=0){
        if(!v.data[group]?.[index]){group='world';index=-1}
        Object.assign(v,{group,index,point})
        if(group==='trails'){
            v.point=clamp(point,0,v.data.trails[index].points.length-1)
            v.tool='trails'
        }else if(v.tool==='trails')v.tool='orbit'
    }
    v.select=(...args)=>{
        if(!v.current()||!v.data)return
        select(...args)
        refresh()
        v.draw()
    }
    v.material=layer=>{
        v.brush.layer=layer
        v.tool='paint'
        v.select('world')
    }
    v.change=fn=>{
        if(!v.current()||!v.data||textOf(tab)!==v.source)throw Error(tr('地形已更改，请重试','Terrain changed. Try again'))
        if(!tab.editable)throw Error(tr('地形只读','Read-only terrain'))
        const draft=structuredClone(v.data)
        let next,text
        try{
            next=fn(draft)
            text=encodeTerrain(draft)
        }catch(error){refresh();throw error}
        if(text===v.source)return
        change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'terrain',
            annotations:isolateHistory.of('full')})
        load(Array.isArray(next)?next:undefined)
    }
    function load(selection){
        if(!v.current())return
        changed.cancel()
        const text=textOf(tab)
        if(text===v.source)return
        v.source=text
        try{v.data=readTerrain(text)}
        catch(error){
            v.data=null
            v.walk.update()
            v.cancel()
            const hint=blank('CircleAlert',tr('地形无法读取','Cannot load terrain'),error.message)
            hint.append(btn('CodeXml',tr('修复地形','Repair terrain'),()=>act.open(tab.path,'source'),tr('查看源码','View source'),'solid'))
            root.replaceChildren(hint)
            act.refreshTree()
            act.drawInspector()
            return
        }
        if(stage.parentNode!==root)root.replaceChildren(...children)
        if(v.raw&&v.raw.span!==v.data.span)v.camera=initial()
        v.raw=decode(v.data)
        v.brush??={radius:v.data.span*.08,power:.42,softness:.72,value:255,lock:false,target:v.data.base}
        if(v.brush.layer&&!v.data.surface?.layers?.some(a=>a.name===v.brush.layer))v.brush.layer=''
        select(...(selection??[v.group,v.index,v.point]))
        view.reset()
        refresh()
    }
    const changed=v.changed=debounce(guard(()=>load()),90)
    guard(()=>load())()
    return ()=>{
        const {tool,camera,showPlots,grid,water,group,index,point,brush}=v
        tab.landOptions={tool,camera,showPlots,grid,water,group,index,point,brush,walkOptions:v.walkOptions}
        v.walk.close()
        changed.cancel()
        view.close()
        if(tab.land===v)delete tab.land
    }
}
on('change',t=>t.land?.changed())
