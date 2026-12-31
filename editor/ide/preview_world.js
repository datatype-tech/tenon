/** Installed next to the event pump in local F5 builds. No editor command advances simulation
 * time. A request waits for the current Asyncify call and GPU submission to finish. */
function worldInspector(canvas,monitor,gpu,studio,memory,tick) {
    const origin=document.querySelector('script[data-ide]')?.dataset.ide;
    const active=origin && parent!==window;
    const decoder=new TextDecoder();
    const send=(type,value)=>parent.postMessage({tenon:'player',type,value},origin);
    let pending,task,snapshot,selected,local,serial=0;
    const message=(q,error)=>send('world',{token:q.token,error});
    function read(pointer,limit=1024){
        const buffer=memory().buffer,start=pointer>>>0;
        const data=new Uint8Array(buffer,start,Math.min(buffer.byteLength-start,limit+1));
        const end=data.indexOf(0);
        return end<0?'':decoder.decode(data.slice(0,end));
    }
    function transform(m){
        if(!Array.isArray(m)||m.length!==12||!m.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e8))return false;
        const det=m[0]*(m[5]*m[10]-m[6]*m[9])-m[1]*(m[4]*m[10]-m[6]*m[8])+m[2]*(m[4]*m[9]-m[5]*m[8]);
        return Math.abs(det)>1e-12;
    }
    if(active)addEventListener('message',e=>{
        const q=e.data;
        if(e.source!==parent||e.origin!==origin||q?.tenon!=='editor'||q.action!=='world')return;
        if(!Number.isSafeInteger(q.token)||typeof q.search!=='string'||q.search.length>128||
            !Number.isSafeInteger(q.start)||q.start<0||q.start>65536)return;
        if(task||pending)return message(q,'请等待上一次重绘完成');
        if(canvas.dataset.state!=='running'||!+canvas.dataset.frames||canvas.dataset.suspended||studio.active())
            return message(q,'请先完成首帧并退出拍摄或源码断点');
        if(q.change){
            const c=q.change;
            if(!monitor.frozen()||q.serial!==serial||q.tick!==tick()||!Number.isSafeInteger(c.id)||c.id<=0||
                !transform(c.pose)||typeof c.enabled!=='boolean'||!Array.isArray(c.prior))
                return message(q,'暂停画面已过期或变换无效，请重新读取');
        }
        if(!monitor.frozen())document.getElementById('freeze').click();
        pending=q;
    });
    const imports={
        worldRedraw:()=>+(!!task&&!snapshot),
        worldStart(ptr,authored,count){
            const path=read(ptr);
            snapshot={token:task.token,serial:++serial,tick:tick(),path,authored,count,matched:0,
                rows:[],start:task.start,search:task.search};
            if(!task.change)return 0n;
            return path===task.path&&tick()===task.tick?BigInt(task.change.id):-1n;
        },
        worldMatch(id,pid,name,kind,enabled){
            const c=task.change;
            return +(Number(id)===c.id&&Number(pid)===c.parent&&read(name)===c.name&&read(kind)===c.kind&&
                c.wasEnabled===!!enabled&&local.every((v,i)=>v===c.prior[i]));
        },
        worldField:i=>i===12?Number(task.change.enabled):task.change.pose[i],
        worldSelect(id,name,kind){
            const n=read(name),type=read(kind);
            if(task.filter&&!(n+' '+type+' #'+id).toLowerCase().includes(task.filter))return 0;
            if(snapshot.matched++<task.start||snapshot.rows.length>=256)return 0;
            selected={id:Number(id),name:n,kind:type};
            return 1;
        },
        worldMatrix(ptr){local=Array.from(new Float64Array(memory().buffer,ptr>>>0,12));},
        worldNode(pid,owner,material,enabled,visible,x,y,z){
            snapshot.rows.push({...selected,parent:Number(pid),owner:read(owner),material,enabled:!!enabled,visible:!!visible,
                local,position:[x,y,z]});
        },
        worldFinish(ok){if(!ok)snapshot.error='实体或局部变换已变化，未应用编辑';}
    };
    return {imports,rendering:()=>!!task,
        request(restoring,limit){
            if(!pending)return;
            if(restoring||limit||!monitor.frozen()||studio.active()||!monitor.skip()){
                message(pending,'请在暂停的本机试玩中重试');
                pending=null;
                return;
            }
            if(gpu.busy(true))return;
            task=pending;pending=null;
            task.filter=task.search.trim().toLowerCase();
            return {steps:0,skip:false};
        },
        presented(){
            if(!task)return;
            if(snapshot)send('world',snapshot);
            else message(task,'这一帧没有可检查的场景');
            snapshot=task=null;
        }
    };
}
