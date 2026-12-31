import {tr,$,state as S,act,el,span,btn,icon,api,toast,log,guard} from './core.js'
import {history} from './peer-history.js'
import {conditions} from './peers-settings.js'
import {playerFrame} from './play-window.js'

let view
export const peerOptions=()=>view?.options
export async function closePeers(session){
    if(!session&&view){
        clearTimeout(view.timer)
        session=view.session
        view=null
    }
    if(session)try{await api('multiplayer',{session,op:'stop'})}
    catch(error){if(error.status!==409)log(error.message,'warning','Network')}
}

function address(target,options,index){
    const url=new URL(target)
    const auto=options.pilot==='all'||(options.pilot==='others'&&index>0)
    const q=url.searchParams
    for(const [name,value] of Object.entries({
        peer:index+1,workers:1,width:options.clients===2?448:320,save:0,'no-audio':1,demo:+auto
    }))q.set(name,value)
    if(!q.has('rays'))q.set('rays',options.clients===2?'288':'192')
    return url
}

function cell(target,options,index,select,update){
    const url=address(target,options,index)
    const frame=playerFrame(url,index+1)
    const box=el('section','peer-cell')
    const name=tr((index+1)+' 号','P'+(index+1))
    const header=el('div','row peer-caption')
    const button=btn('Monitor',tr('调试 ','Debug ')+name,()=>select(index),name,'peer-select',14)
    const label=span(url.searchParams.get('demo')==='1'?tr('自动','Auto'):tr('手动','Manual'),'small muted')
    const info=span(tr('启动中','Starting'),'fill truncate small')
    const link=btn('Radio',tr('断开 ','Disconnect ')+name,()=>update({op:'link',index,offline:link.dataset.offline!=='true'}))
    const details=el('div','row peer-footer')
    const state=span(tr('等待首个房间请求','Waiting for the first room request'),'fill truncate')
    const receipt=span('','mono')
    header.append(button,label,info,link)
    details.append(state,receipt)
    const trace=history()
    box.append(header,frame,trace.root,details)
    return {trace,frame,box,button,info,link,state,receipt,name,index}
}

function render({box,info,link,state,receipt,name,trace},p){
    trace.draw(p)
    link.dataset.offline=p.offline
    link.title=(p.offline?tr('恢复 ','Resume '):tr('断开 ','Disconnect '))+name
    link.setAttribute('aria-label',link.title)
    link.setAttribute('aria-pressed',p.offline)
    const active=p.online&&!p.offline
    box.dataset.state=p.offline?'offline':active?'online':'waiting'
    box.dataset.dropped=p.dropped
    box.dataset.ack=p.ack||0
    info.textContent=p.offline?tr('已断开','Disconnected'):active?p.room+' · '+p.count+tr(' 人',' online'):p.sent?tr('等待重连','Reconnecting'):tr('等待加入','Waiting to join')
    info.title=active?p.mode+' · #'+p.player+' · '+p.age+tr(' 步前 · 按键 ',' ticks ago · Keys ')+p.buttons:''
    state.textContent=active?'ACK '+p.ack+'   ·   '+(p.x/1000).toFixed(2)+', '+(p.z/1000).toFixed(2)+
        (p.mode==='tag'?'   ·   '+p.score+tr(' 分',' pts'):''):tr('等待房间消息','Waiting for room messages')
    receipt.textContent=p.delay+' ms  ↓ '+p.dropped+'/'+p.sent
    receipt.title=tr('模拟往返延迟 · 已丢弃 / 总请求','Simulated RTT · Lost / total requests')
    state.title=state.textContent
}

export function multiplayer(target,session,options,activate){
    const root=el('div','peers')
    const grid=el('div','peer-grid')
    grid.dataset.count=options.clients
    const bar=el('div','row peer-bar')
    const summary=span(tr('本机房间','Local room'),'small fill truncate')
    const status=span('','small mono')
    const config=btn('SlidersHorizontal',tr('网络模拟','Network simulation'),guard(async()=>{
        const settings=await conditions(options)
        if(settings&&view===owner){
            await update({op:'configure',settings})
            Object.assign(options,settings)
            display()
        }
    }),tr('网络模拟','Network simulation'),'solid',15)
    function display(){status.textContent=options.lag+' ± '+options.jitter+' ms · '+options.loss+'%'}
    display()
    bar.append(icon('Network'),summary,status,config)
    root.append(bar,grid)
    const cells=[]
    const owner=view={session,cells,options,target,selected:-1,serial:0}
    async function update(data){
        const id=++owner.serial
        const result=await api('multiplayer',{...data,session})
        if(view!==owner||id!==owner.serial)return
        const online=result.clients.filter(p=>p.online&&!p.offline)
        const linked=online.some(p=>p.linked>=0)
        root.dataset.linked=linked
        summary.textContent=tr('本机 · ','Local · ')+online.length+'/'+options.clients+tr(' 在线 · ',' online · ')+result.rooms+
            tr(' 局 · ',' rounds · ')+result.rate+' Hz'+(linked?tr(' · 双信标已同步',' · Both beacons synced'):'')
        summary.title=tr('服务器第 '+result.tick+' 步','Server tick '+result.tick)
        cells.forEach((c,i)=>render(c,result.clients[i]))
    }
    async function refresh(){
        if(view!==owner)return
        try{await update({op:'stats'})}
        catch(error){
            if(view!==owner)return
            summary.textContent=error.message
            if(error.status===409){toast(error.message,'error');return act.stop()}
        }
        if(view===owner)owner.timer=setTimeout(refresh,500)
    }
    function select(index){
        if(view!==owner||index===owner.selected)return
        if(S.hold)return toast(tr('先继续当前客户端的源码断点','Resume this client\'s breakpoint first'))
        owner.selected=index
        cells.forEach(c=>c.button.setAttribute('aria-pressed',index===c.index))
        activate(cells[index].frame)
        cells[index].frame.focus()
    }
    for(let i=0;i<options.clients;i++){
        cells.push(cell(target,options,i,select,update))
        grid.append(cells[i].box)
    }
    $('game').replaceChildren(root)
    select(0)
    guard(refresh)()
}

/** Keep inactive breakpoints from stalling other players while inspecting one client. */
export function peerMessage(e,active){
    if(!view||e.origin!==view.target.origin)return
    const cell=view.cells.find(c=>e.source===c.frame.contentWindow)
    if(!cell)return
    const {type,value}=e.data
    if(type==='stats'&&value){
        cell.box.dataset.phase=cell.trace.stats(value)
        cell.box.dataset.completed=+value.completed||0
        cell.box.dataset.frames=+value.frames||0
    }
    if(active)return
    if(type==='statement'&&value?.pause){
        e.source.postMessage({tenon:'editor',action:'continue',token:value.serial,edits:[]},e.origin)
    }else if(type==='command'&&value==='stop')guard(act.stop)()
    else if(['error','warn'].includes(type))log(String(value).slice(0,8192),type==='warn'?'warning':type,cell.name)
}

export function broadcastRules(info){
    if(view&&info.action==='statements'){
        for(const c of view.cells)c.frame.contentWindow.postMessage({tenon:'editor',...info},view.target.origin)
        return true
    }
}
