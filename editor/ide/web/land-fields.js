import {tr,state as S,act,base,span,icon,btn,el,guard,input} from './core.js'
import {field,choice,axes,toggle} from './rig-input.js'
import {palette,styles,water} from './land-data.js'
import {resize} from './land-grid.js'
import {rgb,linear} from './land-surface.js'
import {materialFields} from './land-materials.js'
import {editRules} from './land-rules.js'
import {fileFields} from './land-files.js'
import {relative} from './structure.js'
import {modelPath} from './rig-data.js'

export const landTab=()=>S.tab?.kind==='terrain'&&S.tab.mode!=='source'?S.tab:null
export function landHeader(body,add){
    const t=landTab()
    body.append(btn('Map',tr('地形参数','Terrain settings'),()=>t.land?.select('world'),base(t.path),'level-title',16))
    add('Route',tr('新建路径','New path'),()=>t.land?.addTrail())
    add('Plus',tr('新建散布层','New scatter layer'),()=>t.land?.addLayer())
}
const name=(item,i)=>item.name||tr('路径 ','Path ')+(i+1)
export function landTree(list,filter,treeRow){
    const v=landTab()?.land
    if(!v?.data)return
    const world=treeRow(tr('地表与高度图','Surface and heightmap'),0,false,false,icon('Layers3',15),v.group==='world','world')
    world.onclick=()=>v.select('world')
    list.append(world)
    for(const group of ['trails','scatter']){
        const items=v.data[group],layer=group==='scatter'
        list.append(span((layer?tr('散布层','Scatter layer'):tr('路径','Path'))+' · '+items.length,'land-category'))
        for(const [i,t] of items.entries()){
            const label=name(t,i),type=layer?styles[t.style]:t.mode==='grade'?tr('整平','Flatten'):tr('清除','Clear')
            if(!(label+' '+type).toLowerCase().includes(filter.toLowerCase()))continue
            const symbol=icon(layer?'Boxes':'Route',15)
            symbol.style.color=layer?rgb(t.color):'#e7b578'
            const row=treeRow(label,0,false,false,symbol,v.group===group&&v.index===i,group+i)
            row.dataset.landItem=group+'-'+i
            row.title=type
            row.append(span(layer?v.totals[i]+' / '+t.count:t.points.length+tr(' 点',' pts'),'land-tag'))
            row.onclick=()=>v.select(group,i)
            row.ondblclick=()=>act.inspect('auto',true)
            list.append(row)
        }
    }
}
function swatch(box,title,value,run){
    const row=el('label','rig-field row')
    const color=input(title,rgb(value),'color')
    color.onchange=guard(()=>run(linear(color.value)))
    row.append(span(title),color)
    box.append(row)
}

function worldFields(root,v,group){
    const g=v.data,box=group(root,'Map',tr('地形参数','Terrain settings'))
    choice(box,tr('每边网格数','Grid size'),[8,16,32,64,128,256],g.cells,x=>v.change(d=>resize(d,+x)))
    field(box,tr('跨度（米）','Span (m)'),g.span,x=>v.change(d=>{
        const k=x/d.span
        if(d.water)d.water.extent=d.water.extent===d.span?x:Math.max(x,d.water.extent)
        for(const t of d.trails){
            t.width*=k;t.feather*=k
            for(const p of t.points){p[0]*=k;p[2]*=k}
        }
        for(const a of d.scatter)a.spacing=Math.min(a.spacing,x)
        d.span=x
    }),[.1,1e4,'any'])
    function elevation(key,title,lo,hi){
        field(box,title,g[key],x=>v.change(d=>{
            d[key]=x
            if(d.water)d.water.height=d.base+(d.water.height-g.base)*d.relief/g.relief
            for(const t of d.trails)for(const p of t.points)p[1]=d.base+(p[1]-g.base)*d.relief/g.relief
            v.camera.focus=undefined
        }),[lo,hi,'any'])
    }
    elevation('base',tr('基准高度','Base height'),-1e4,1e4)
    elevation('relief',tr('高度范围 ±','Height range ±'),.001,1e4)
    field(box,tr('地形页预算','Terrain pages'),g.pages,x=>v.change(d=>{d.pages=x}),[1,2048,1])
    field(box,tr('像素误差','Pixel error'),g.detail,x=>v.change(d=>{d.detail=x}),[.000001,64,'any'])
    const colors=group(root,'Palette',tr('地表颜色','Surface color'))
    toggle(colors,tr('自动混合','Auto blend'),!!g.surface,x=>v.change(d=>{
        if(x)d.surface=structuredClone(palette)
        else if(d.surface.layers?.length)throw Error(tr('请先移除已绘制的地表材质层','Remove painted surface layers first'))
        else if(d.paint)throw Error(tr('地形含手绘颜色，请先清除涂色层','Clear the painted colors first'))
        else delete d.surface
    }))
    if(g.surface){
        for(const [key,title] of [['ground',tr('草地','Grass')],['stone',tr('陡坡','Rock face')],['path',tr('步道','Trail')],['brush',tr('涂色笔刷','Paint brush')]])
            swatch(colors,title,g.surface[key],x=>v.change(d=>{d.surface[key]=x}))
        for(const [key,title] of [['start',tr('坡度起点 °','Slope start °')],['end',tr('坡度终点 °','Slope end °')]])
            field(colors,title,g.surface[key],x=>v.change(d=>{d.surface[key]=x}),[0,90,'any'])
        if(g.paint)colors.append(btn('Eraser',tr('清除涂色层','Clear paint'),()=>v.change(d=>{delete d.paint}),tr('清除涂色层','Clear paint'),'solid'))
    }
    materialFields(v,group(root,'Layers3',tr('地表材质层','Surface layers')),swatch)
    const liquid=group(root,'Layers',tr('水面','Water'))
    toggle(liquid,tr('生成水面','Enable water'),!!g.water,on=>v.change(d=>{
        if(on){d.water={...water,height:d.base,extent:d.span};v.water=true}
        else delete d.water
    }))
    if(g.water){
        const set=k=>x=>v.change(d=>{d.water[k]=x})
        field(liquid,tr('水位','Water level'),g.water.height,set('height'),[g.base-g.relief,g.base+g.relief,'any'])
        field(liquid,tr('水域跨度','Water span'),g.water.extent,set('extent'),[g.span,100000,'any'])
        swatch(liquid,tr('颜色','Color'),g.water.color,set('color'))
        swatch(liquid,tr('波纹颜色','Ripple color'),g.water.tint,set('tint'))
        field(liquid,tr('粗糙度','Roughness'),g.water.roughness,set('roughness'),[0,1,'any'])
        field(liquid,tr('金属度','Metallic'),g.water.metallic,set('metallic'),[0,1,'any'])
    }
    const actions=el('div','row land-actions')
    actions.append(btn('Route',tr('新建路径','New path'),v.addTrail,tr('路径','Path'),'solid'),
        btn('Plus',tr('新建散布层','New scatter layer'),v.addLayer,tr('散布层','Scatter layer'),'solid'))
    root.append(actions)
    fileFields(v,group(root,'Import',tr('高度与遮罩','Height and masks')))
}

function layers(box,v,t,edit){
    const set=k=>value=>edit(row=>{row[k]=value})
    field(box,tr('名称','Name'),t.name,set('name'))
    const graph=btn('Network',tr('编辑散布规则','Edit scatter rules'),()=>editRules(v),tr('规则图','Rule graph'),'solid rule-launch')
    graph.append(span(t.filter?t.filter.nodes.length+tr(' 个节点',' nodes'):tr('未启用','Disabled'),'muted'))
    graph.disabled=!v.tab.editable
    box.append(graph)
    const models=[...S.files.values()].filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')&&modelPath(f.path))
        .map(f=>relative(v.tab.path,f.path))
    choice(box,tr('种类','Kind'),Object.entries(styles),t.style,x=>edit(row=>{
        row.style=x
        if(x!=='tree'&&row.collider==='trunk')row.collider='none'
        if(x!=='model')delete row.src
        else if(models.length)row.src=models[0]
        else throw Error(tr('请先导入 GLB 或 glTF 模型','Import a GLB or glTF model first'))
    }))
    if(t.style==='model'){
        if(!models.includes(t.src))models.push(t.src)
        choice(box,tr('模型','Model'),models,t.src,set('src'))
        box.append(span(tr('蓝色方框标记模型位置，场景中显示实际模型。','Blue boxes mark placement. The scene shows the actual models.'),'small muted'))
    }else swatch(box,tr('颜色','Color'),t.color,set('color'))
    const shapes=[['none',tr('无 · 装饰','None · decor')],['box',tr('包围盒','Box')],['sphere',tr('包围球','Sphere')]]
    if(t.style==='tree')shapes.push(['trunk',tr('仅树干','Trunk only')])
    choice(box,tr('静态碰撞体','Static collider'),shapes,t.collider,set('collider'))
    axes(box,tr('尺寸','Dimensions'),t.size,set('size'))
    for(const [k,label,min,max,step] of [['count',tr('数量','Count'),0,512,1],['seed',tr('随机种子','Random seed'),1,2147483646,1],
        ['spacing',tr('最小间距','Min spacing'),0,v.data.span],['low',tr('最低高度','Min height'),-2e4,2e4],['high',tr('最高高度','Max height'),-2e4,2e4],
        ['slope',tr('最大坡度 °','Max slope °'),0,90],['variation',tr('尺寸变化','Size variation'),0,.95]])
        field(box,label,t[k],set(k),[min,max,step??'any'])
    toggle(box,tr('对齐坡面','Align to slope'),t.align,set('align'))
}

function trailFields(box,v,t,edit){
    choice(box,tr('模式','Mode'),[['grade',tr('整平步道','Level trail')],['clear',tr('清除植被','Clear vegetation')]],t.mode,x=>edit(r=>{r.mode=x}))
    toggle(box,tr('闭合路径','Closed path'),t.closed,x=>edit(r=>{r.closed=x}))
    field(box,tr('宽度（米）','Width (m)'),t.width,x=>edit(r=>{r.width=x}),[.000001,v.data.span,'any'])
    field(box,tr('羽化（米）','Feather (m)'),t.feather,x=>edit(r=>{r.feather=x}),[0,v.data.span,'any'])
    const k=v.point
    choice(box,tr('控制点','Control points'),t.points.map((_,i)=>[i,tr('点 ','Point ')+(i+1)]),k,i=>v.select('trails',v.index,+i))
    axes(box,tr('位置','Position'),t.points[k],x=>edit(r=>{r.points[k]=x}))
    const actions=el('div','row')
    actions.append(btn('Plus',tr('插入控制点','Insert control point'),()=>v.change(d=>{
        const points=d.trails[v.index].points
        const j=k===points.length-1&&!t.closed?k-1:k
        const a=points[j],b=points[(j+1)%points.length]
        points.splice(j+1,0,a.map((value,i)=>(value+b[i])/2))
        return ['trails',v.index,j+1]
    }),tr('插入点','Insert point'),'solid'),btn('Minus',tr('移除控制点','Remove control point'),()=>edit(r=>{r.points.splice(k,1)}),tr('移除点','Remove point'),'solid'))
    box.append(actions)
}

export function landFields(root,v,group,heading){
    const t=v.data[v.group]?.[v.index],layer=v.group==='scatter'
    heading(root,'Map',base(v.tab.path),tr('地形 · ','Terrain · ')+v.data.cells+'² · '+v.plots.length+tr(' 个实例',' instances'))
    if(!t)return worldFields(root,v,group)
    const box=group(root,layer?'Boxes':'Route',name(t,v.index))
    const edit=fn=>v.change(d=>{fn(d[v.group][v.index])})
    if(layer)layers(box,v,t,edit)
    else trailFields(box,v,t,edit)
    const row=el('div','row land-actions')
    for(const delta of [-1,1]){
        const i=v.index+delta,label=delta>0?tr('下移','Move down'):tr('上移','Move up')
        const b=btn(delta>0?'ArrowDown':'ArrowUp',label,()=>v.change(d=>{
            const items=d[v.group]
            items.splice(i,0,items.splice(v.index,1)[0])
            return [v.group,i,v.point]
        }))
        b.disabled=i<0||i>=v.data[v.group].length
        row.append(b)
    }
    row.append(el('span','fill'),btn('Trash2',tr('删除图层','Delete layer'),()=>v.change(d=>{
        d[v.group].splice(v.index,1)
        return ['world']
    }),tr('删除','Delete'),'solid danger'))
    root.append(row)
}
