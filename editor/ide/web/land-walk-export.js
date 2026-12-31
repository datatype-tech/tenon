import {act,api,base,blob,dir,dirty,file,join,tabFor,textOf,tr} from './core.js'
import {ask,menu} from './dialogs.js'
import {ground,height} from './land-grid.js'

const format=n=>Number(n.toFixed(8))
const place=(g,x,z)=>[x,height(g,x,z),z].map(format)
const center=(g,id)=>place(g,ground(g,id%g.cells+.5),ground(g,Math.floor(id/g.cells)+.5))

/** Match the game solver's centre and edge sequence, including diagonal corner crossings. */
export function coordinates(g,route){
    const out=[]
    let last
    for(const id of route){
        const p=center(g,id)
        if(last)out.push(place(g,(last[0]+p[0])*.5,(last[2]+p[2])*.5))
        out.push(p)
        last=p
    }
    return out
}

/** Straight runs share a heading. Keep every change in horizontal direction at its original cell. */
export function tourText(name,terrain,g,route){
    if(route.length<2)throw Error(tr('请先选择两个不同的通行格','Pick two different reachable cells first'))
    const stops=route.filter((id,i)=>!i||i+1===route.length||id-route[i-1]!==route[i+1]-id)
    const [a,b]=stops.slice(0,2).map(id=>center(g,id))
    const yaw=format(Math.atan2(a[0]-b[0],a[2]-b[2])*180/Math.PI)
    const eye=[.55*g.span,g.high+.55*g.span,.73*g.span].map(format)
    const aim=[0,format((g.high+g.low)*.5),0]
    const lines=[
        'level '+name+' {',
        '    entity Camera { type=camera; pos='+eye+'; target='+aim+'; fov=53; }',
        '    entity Sky { type=sky; zenith=0.18,0.34,0.61; horizon=0.86,0.85,0.8; ground=0.23,0.19,0.14; }',
        '    entity Sun { type=sun; direction=-0.63,-0.74,0.3; color=1,0.87,0.71; intensity=3; angle=1; }',
        '    entity Ground { type=terrain; src='+JSON.stringify(terrain)+'; }',
        '    entity PlayerStart { pos='+a+'; rot=0,'+yaw+',0; }'
    ]
    for(let i=1;i<stops.length;i++)lines.push('    entity WalkTo'+i+' { pos='+center(g,stops[i])+'; }')
    return lines.join('\n')+'\n}\n'
}

async function create(v,result,g){
    const label=tr('新建漫游场景','Create walking scene')
    const name=await ask(label,'Walk',
        tr('在地形旁新建场景。保留起点与转弯路点，进入场景后可按 Enter 自动漫游。',
            'Create a scene beside the terrain. Press Enter in first-person preview to follow the waypoints.'),
        tr('创建','Create'))
    if(!name)return
    if(!/^[A-Za-z_]\w{0,199}$/.test(name))throw Error(tr('请输入英文标识符，不带扩展名','Use an identifier without a file extension'))
    if(!v.current()||v.walk.data!==result||v.source!==textOf(v.tab))throw Error(tr('请重新测量路线','Please test the route again'))
    if(dirty(v.tab))throw Error(tr('请先保存地形，以便场景引用这一版','Save the terrain before referencing it in a scene'))
    const path=join(dir(v.tab.path),name+'.tnm')
    if(file(path)||tabFor(path))throw Error(tr('这个场景已存在','This scene already exists'))
    const text=tourText(name,base(v.tab.path),g,result.route)
    await api('create',{path,text,folder:false})
    await act.refresh()
    if(v.current())await act.open(path,'visual')
}

/** Export local measurements without writing to the terrain or the current level. */
export function walkMenu(target,v,result){
    const {height,radius,slope,points:[start,end]}=v.walkOptions
    const query={height,radius,slope,...(end?{start,end}:{})}
    const name=base(v.tab.path).replace(/\.terrain\.json$/i,'')
    const g=v.gridData,route=result?.route
    menu(target,[
        ['FilePlus',tr('新建漫游场景…','New walking scene…'),route?.length>1?()=>create(v,result,g):null],
        ['Download',tr('下载三维路线 CSV','Download 3D route CSV'),route?.length?()=>{
            const rows=coordinates(g,route).map(p=>p.join(','))
            blob('x,y,z\n'+rows.join('\n')+'\n',name+'.route.csv','text/csv;charset=utf-8')
        }:null],
        ['Braces',tr('下载查询 JSON','Download query JSON'),()=>
            blob(JSON.stringify(query,null,2)+'\n',name+'.route.json','application/json')]
    ])
}
