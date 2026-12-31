import {tr,act,el,span,input,icon,btn} from './core.js'
import {panel} from './dialogs.js'

const presets=[
    [tr('本机','Local'),0,0,0],
    [tr('家用网络','Home network'),48,12,1],
    [tr('拥挤的无线网','Busy Wi-Fi'),160,65,8],
    [tr('长距离','Long distance'),380,90,3]
]
let last={clients:2,pilot:'others',lag:0,jitter:0,loss:0}

function choice(box,key,title,values,value){
    const row=el('label','row')
    const select=el('select')
    select.id='peers-'+key
    for(const [v,label] of values)select.add(new Option(label,v))
    select.value=String(value)
    row.append(span(title,'fill'),select)
    box.append(row)
    return select
}

export async function conditions(current){
    const start=!current, config={...(current||last)}
    const box=el('div','stack peer-setup')
    let count, pilot
    if(start){
        count=choice(box,'clients',tr('客户端','Clients'),[2,3,4].map(n=>[n,n+tr(' 个独立窗口',' separate windows')]),config.clients)
        pilot=choice(box,'pilot',tr('控制方式','Control'),[
            ['others',tr('手动控制 1 号 · 其余自动','Manual player 1 · Others automatic')],['all',tr('全部自动演示','Autoplay all')],['manual',tr('全部手动控制','Manual all')]
        ],config.pilot)
    }
    const head=el('div','row peer-subhead')
    head.append(icon('Network'),span(tr('网络模拟 · 双向合计','Network simulation · Round trip')))
    const buttons=el('div','row')
    box.append(head,buttons)
    const sliders=[]
    for(const [key,title,max,unit] of [['lag',tr('往返延迟','Round trip'),800,' ms'],['jitter',tr('延迟抖动 ±','Jitter ±'),200,' ms'],['loss',tr('输入丢包','Input loss'),30,'%']]){
        const row=el('label','row')
        const field=input(title,'','range'), number=el('output')
        field.min=0;field.max=max;field.step=1;field.id='peers-'+key
        field.className='fill'
        row.append(span(title),field,number)
        box.append(row)
        field.oninput=()=>{config[key]=+field.value;number.textContent=field.value+unit}
        function set(n){field.value=n;field.oninput()}
        set(config[key]);sliders.push(set)
    }
    for(const [name,...values] of presets)buttons.append(btn('',name,()=>sliders.forEach((set,i)=>set(values[i])),name,'peer-preset'))
    box.append(el('p','small',tr('房间服务仅在本机运行。请求 /room 会转到本次试玩，其他游戏网络请求将失败。自动演示使用项目的 pilot()。',
        'The room runs locally. Only /room requests reach this play session. Other game requests fail. Autoplay calls the project’s pilot().')))
    if(await panel(start?tr('多人试玩','Multiplayer'):tr('网络模拟','Network simulation'),box,[
        ['cancel',tr('取消','Cancel')],['apply',start?tr('编译并试玩','Build and play'):tr('应用','Apply'),'primary',start?'Play':'Network']
    ])!=='apply')return
    if(start){config.clients=+count.value;config.pilot=pilot.value}
    last={...config}
    return config
}

export async function openPeers(){
    const peers=await conditions()
    if(peers)return act.run('preview',{peers})
}
