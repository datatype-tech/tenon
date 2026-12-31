import {tr,span,el,input,btn} from './core.js'
import {navigationClient} from './route-client.js'
import {clamp} from './land-grid.js'
import {walkMenu} from './land-walk-export.js'

/** A query captures the committed draft, the agent settings and at most two local points.
 * Input is never written back to the asset. Discard responses from superseded drafts.
 */
export function walkTest(v){
    const prefs=v.walkOptions??={radius:.3,height:1.8,slope:45,keep:false,points:[]}
    const info=span('','walk-summary')
    info.setAttribute('role','status')
    const clear=btn('RotateCcw',tr('清除起终点','Clear endpoints'),()=>{prefs.points=[];update()},'',undefined,14)
    const out=btn('Download',tr('使用路线','Use route'),()=>walkMenu(out,v,v.walk.data))
    let source,signature,client,timer,pending,reply
    const active=()=>v.tool==='walk'||prefs.keep&&v.tool!=='density'
    function message(status,text){
        info.dataset.status=status
        info.textContent=info.title=text
    }
    function stop(){
        clearTimeout(timer)
        client?.close()
        client=null
        pending=null
    }
    function describe(){
        if(!reply)return
        const label=reply.ratio+tr('% 可走','% open')
        if(prefs.points.length<2)message('idle',label+' · '+(prefs.points.length?
            tr('选择终点','Pick the destination'):tr('选择起点','Pick the start')))
        else if(reply.status==='found')message('found',reply.distance.toFixed(2)+' m · '+reply.route.length+
            tr(' 格',' cells')+' · '+label)
        else message('blocked',tr('无法通过','No path')+' · '+label)
    }
    function update(){
        if(!v.data||!active()){
            if(pending){stop();signature=null}
            return
        }
        const {radius,height,slope}=prefs,half=v.data.span*.5
        if(prefs.points.some(p=>p.some(x=>Math.abs(x)>half)))prefs.points=[]
        const [start,end]=prefs.points
        clear.disabled=!start
        const params={heightfield:true,radius,height,slope,...(end?{start,end}:{})}
        const key=JSON.stringify(params)
        if(source===v.source&&signature===key){describe();v.draw();return}
        if(pending)stop()
        signature=key
        source=v.source
        reply=null
        const token=pending={}
        message('busy',tr('检查通行范围…','Testing walkability…'))
        v.draw()
        timer=setTimeout(async()=>{
            try{
                const mesh=JSON.parse(source)
                client??=navigationClient()
                const r=await client.request(mesh,params)
                if(token!==pending||!v.current()||source!==v.source)return
                if(r.cells!==v.data.cells||r.walkable?.length!==r.cells**2||!/^[01]+$/.test(r.walkable)||
                    !Array.isArray(r.route)||r.route.length>r.cells**2||
                    !r.route.every(i=>Number.isSafeInteger(i)&&r.walkable[i]==='1')||
                    !Number.isFinite(r.distance)||!['idle','blocked','found'].includes(r.status))
                    throw Error(tr('无效的寻路结果','Invalid route result'))
                let open=0
                for(const cell of r.walkable)if(cell==='1')open++
                reply={...r,ratio:Math.round(open*1000/r.walkable.length)/10}
                describe()
                v.draw()
            }catch(e){
                if(token!==pending)return
                signature=null
                message('error',e.message)
            }finally{if(pending===token)pending=null}
        },65)
    }
    function show(panel){
        panel.classList.add('walk-panel')
        for(const [key,title,min,max,step] of [
            ['radius',tr('半径 m','Radius m'),0,1000,.05],
            ['height',tr('身高 m','Height m'),.01,1000,.1],
            ['slope',tr('坡度 °','Slope °'),0,85,1]
        ]){
            const label=el('label','row'),field=input(title,prefs[key],'number')
            field.min=min;field.max=max;field.step='any'
            field.dataset.walk=key
            field.onchange=()=>{
                if(field.value&&field.validity.valid){
                    prefs[key]=+field.value
                    update()
                }else field.value=prefs[key]
            }
            field.onkeydown=e=>{
                if(!['ArrowUp','ArrowDown'].includes(e.key))return
                e.preventDefault()
                field.value=+clamp(+field.value+(e.key==='ArrowUp'?step:-step),min,max).toFixed(6)
                field.onchange()
            }
            label.append(span(title),field)
            panel.append(label)
        }
        const keep=el('label','row'),title=tr('绘制时显示','Pin while painting'),box=input(title,'','checkbox')
        box.checked=prefs.keep
        box.onchange=()=>{prefs.keep=box.checked}
        keep.append(box,span(title))
        panel.append(keep,clear,out,info)
    }
    return {
        show,update,close:stop,
        get data(){
            return active()&&!v.pending&&!v.preview&&v.source===source?reply:null
        },
        pick([x,,z]){
            const h=v.data.span*.5,p=[clamp(x,-h,h),clamp(z,-h,h)]
            prefs.points=prefs.points.length===1?[prefs.points[0],p]:[p]
            update()
        }
    }
}
