import {act,demo,base,el,span,file,textOf} from './core.js'
import {panel} from './dialogs.js'
import {number,row,choice} from './timeline-inspector.js'

function command(options){
    const p=options,quote=value=>"'"+value.replaceAll("'","'\\''")+"'"
    const args=['tenon render --headless --once --tone filmic','--scene',quote(p.scene),'--timeline',quote(p.timeline),
        '--quality',p.quality,'--backend',p.backend,'--width',p.width,'--height',p.width*9/16,
        '--fps',p.fps,'--frames',p.frames,'--time',p.start,'--lang',p.language]
    if(p.quality==='photo')args.push('--spp',p.spp,'--bounces',p.bounces)
    if(p.shutter)args.push('--shutter',p.shutter)
    if(!p.hud)args.push('--no-hud')
    if(!p.audio)args.push('--no-audio')
    return [...args,'-o','movie.'+p.format].join(' ')
}
export async function exportFilm(view){
    const {tab,data}=view
    if(!data||view.source!==textOf(tab))throw Error('请先修正时间轴中的错误')
    if(file(view.path)?.kind!=='scene')throw Error('请选择预览关卡')
    view.pause()
    const body=el('div','cut-output stack scroller')
    const grid=el('div','cut-grid')
    const fields={}
    const field=(label,key,input)=>fields[key]=row(grid,label,input,key)
    const add=(label,key,list,initial)=>field(label,key,choice(list,initial))
    const yesno=(label,key,value)=>add(label,key,[['yes','开启'],['no','关闭']],value?'yes':'no')
    const info=span('','cut-info')
    body.append(span(base(view.path)+'   /   '+base(tab.path),'muted truncate'),grid,info)
    field('开始秒数','start',number(0,0,data.duration))
    field('结束秒数','end',number(data.duration,0,data.duration))
    const widths=[320,640,960,1280,1920,2560,3840]
    add('分辨率','width',widths.map(w=>[w,w+' × '+w*9/16]),1280)
    add('帧率','fps',[24,25,30,50,60],view.fps)
    add('格式','format',[['mp4','MP4 · H.264'],['webm',demo?'WebM':'WebM · VP9']],demo&&data.speech?.length?'webm':'mp4')
    add('后端','backend',[['auto','自动选择'],['cpu','CPU']],'auto')
    add('光追模式','quality',[['live','实时光追'],['photo','路径追踪']],'live')
    add('快门角度','shutter',[0,90,180,270,360].map(n=>[n,n+'°']),0)
    add('每像素采样','spp',[1,2,4,8,16,32,64,128,256],16)
    add('反弹次数','bounces',[1,2,3,4,6,8],4)
    yesno('语音轨道','audio',true)
    yesno('画面叠加','hud',true)
    add('字幕语言','language',[['zh','中文'],['en','English']],tab.cutLang||'zh')
    if(tab.cutOutput)for(const [k,v] of Object.entries(tab.cutOutput)){
        if(['start','end'].includes(k)&&tab.cutLength!==data.duration)continue
        fields[k].value=v
    }
    const note=demo?'浏览器在本机编码，自动后端优先使用 WebGPU。可下载工程，在工程目录执行下面的 SDK 命令。':'启动前会保存所有文件。可在发布工作台查看以往导出。'
    const script=el('pre','cut-cli')
    body.append(span(note,'small muted'))
    if(demo)body.append(script)
    const buttons=demo?[['zip','下载工程','solid','Package'],['copy','复制命令','solid','Clipboard'],
        ['browser','浏览器导出','primary','Film']]:
        [['','取消'],['video','开始导出','primary','Film']]
    const result=panel('导出影片',body,buttons,'cut-panel')
    const submit=body.parentElement.querySelector('.modal-actions .primary')
    const copy=body.parentElement.querySelector('[data-answer=copy]')
    const reason=span('','small muted')
    reason.setAttribute('role','status')
    if(demo)info.after(reason)
    let options,token=0
    async function check(p,id){
        submit.disabled=true
        reason.className='small muted';reason.textContent='正在检查编码器…'
        try{
            const {profile}=await import('./film-media.js')
            const {codec,audioCodec,useAudio}=await profile(p,data)
            if(id!==token)return
            reason.textContent='浏览器可导出 '+(codec==='avc'?'H.264':codec.toUpperCase())+
                (useAudio?' ＋ '+audioCodec.toUpperCase():'')+(p.quality==='photo'?' · 需要 WebGPU':'')
            submit.disabled=false
        }catch(e){
            if(id!==token)return
            reason.className='small cut-unsupported'
            reason.textContent=e.message
        }
    }
    function update(){
        const raw=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value]))
        const p={...raw}
        for(const k of ['start','end','width','fps','spp','bounces','shutter'])p[k]=Number(p[k])
        fields.spp.disabled=fields.bounces.disabled=p.quality!=='photo'
        p.audio=p.audio==='yes';p.hud=p.hud==='yes';fields.language.disabled=!p.hud
        p.frames=Math.max(1,Math.ceil((p.end-p.start)*p.fps-1e-7))
        const ok=fields.start.validity.valid&&fields.end.validity.valid&&p.end>p.start&&p.frames<=36000
        info.textContent=ok?p.frames+' 帧   ·   '+(p.frames/p.fps).toFixed(3)+' 秒   ·   '+
            (p.audio&&data.speech?.length?'含语音':'无声'):'请检查时间范围，一次可导出 1 至 36 000 帧'
        info.classList.toggle('danger',!ok)
        token++
        submit.disabled=!ok
        if(ok){tab.cutLength=data.duration;tab.cutOutput=raw}
        if(demo){
            reason.hidden=!ok;copy.disabled=!ok
            if(ok)check(p,token)
        }
        delete p.end
        options={...p,scene:view.path,timeline:tab.path}
        if(demo)script.textContent=ok?command(options):''
    }
    grid.oninput=grid.onchange=update
    update()
    const answer=await result
    token++
    if(answer==='zip')return act.downloadProject()
    if(!submit.disabled&&answer==='browser')return (await import('./film-download.js')).renderFilm(view,options)
    if(!copy?.disabled&&answer==='copy')return act.copyText(command(options))
    if(!submit.disabled&&answer==='video')return act.run('video',options)
}
