import {tr,act,demo,base,el,span,file,textOf} from './core.js'
import {panel} from './dialogs.js'
import {hasAudio} from './timeline-format.js'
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
    if(!data||view.source!==textOf(tab))throw Error(tr('请先修正时间轴中的错误','Fix timeline errors first'))
    if(file(view.path)?.kind!=='scene')throw Error(tr('请选择预览关卡','Choose a preview level'))
    view.pause()
    await view.checkAudio()
    if(view.data!==data||view.source!==textOf(tab))throw Error(tr('时间轴已更新，请重试','Timeline changed. Try again.'))
    const body=el('div','cut-output stack scroller')
    const grid=el('div','cut-grid')
    const fields={}
    const field=(label,key,input)=>fields[key]=row(grid,label,input,key)
    const add=(label,key,list,initial)=>field(label,key,choice(list,initial))
    const yesno=(label,key,value)=>add(label,key,[['yes',tr('开启','On')],['no',tr('关闭','Off')]],value?'yes':'no')
    const info=span('','cut-info')
    body.append(span(base(view.path)+'   /   '+base(tab.path),'muted truncate'),grid,info)
    field(tr('开始秒数','Start (s)'),'start',number(0,0,data.duration))
    field(tr('结束秒数','End (s)'),'end',number(data.duration,0,data.duration))
    const widths=[320,640,960,1280,1920,2560,3840]
    add(tr('分辨率','Resolution'),'width',widths.map(w=>[w,w+' × '+w*9/16]),1280)
    add(tr('帧率','Frame rate'),'fps',[24,25,30,50,60],view.fps)
    add(tr('格式','Format'),'format',[['mp4','MP4 · H.264'],['webm',demo?'WebM':'WebM · VP9']],demo&&hasAudio(data)?'webm':'mp4')
    add(tr('后端','Backend'),'backend',[['auto',tr('自动选择','Automatic')],['cpu','CPU']],'auto')
    add(tr('光追模式','Ray tracing'),'quality',[['live',tr('实时光追','Real-time RT')],['photo',tr('路径追踪','Path tracing')]],'live')
    add(tr('快门角度','Shutter angle'),'shutter',[0,90,180,270,360].map(n=>[n,n+'°']),0)
    add(tr('每像素采样','Samples per pixel'),'spp',[1,2,4,8,16,32,64,128,256],16)
    add(tr('反弹次数','Bounces'),'bounces',[1,2,3,4,6,8],4)
    yesno(tr('混音轨道','Mix audio'),'audio',true)
    yesno(tr('画面叠加','Overlays'),'hud',true)
    add(tr('字幕语言','Caption language'),'language',[['zh',tr('中文','Chinese')],['en','English']],tab.cutLang||'zh')
    if(tab.cutOutput)for(const [k,v] of Object.entries(tab.cutOutput)){
        if(['start','end'].includes(k)&&tab.cutLength!==data.duration)continue
        fields[k].value=v
    }
    const note=demo?tr('浏览器在本机编码，自动后端优先使用 WebGPU。可下载工程，在工程目录执行下面的 SDK 命令。',
        'The browser encodes locally. Auto prefers WebGPU. To use the SDK, download the project and run the command below in its folder.'):tr('启动前会保存所有文件。可在发布工作台查看以往导出。','All files are saved before export. See previous exports in the release dashboard.')
    const script=el('pre','cut-cli')
    body.append(span(note,'small muted'))
    if(demo)body.append(script)
    const buttons=demo?[['zip',tr('下载工程','Download project'),'solid','Package'],['copy',tr('复制命令','Copy command'),'solid','Clipboard'],
        ['browser',tr('浏览器导出','Browser export'),'primary','Film']]:
        [['',tr('取消','Cancel')],['video',tr('开始导出','Start export'),'primary','Film']]
    const result=panel(tr('导出影片','Export movie'),body,buttons,'cut-panel')
    const submit=body.parentElement.querySelector('.modal-actions .primary')
    const copy=body.parentElement.querySelector('[data-answer=copy]')
    const reason=span('','small muted')
    reason.setAttribute('role','status')
    if(demo)info.after(reason)
    let options,token=0
    async function check(p,id){
        submit.disabled=true
        reason.className='small muted';reason.textContent=tr('正在检查编码器…','Checking encoders…')
        try{
            const {profile}=await import('./film-media.js')
            const {codec,audioCodec,useAudio}=await profile(p,data)
            if(id!==token)return
            reason.textContent=tr('浏览器可导出 ','Browser formats · ')+(codec==='avc'?'H.264':codec.toUpperCase())+
                (useAudio?' ＋ '+audioCodec.toUpperCase():'')+(p.quality==='photo'?tr(' · 需要 WebGPU',' · Requires WebGPU'):'')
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
        info.textContent=ok?p.frames+tr(' 帧   ·   ',' frames   ·   ')+(p.frames/p.fps).toFixed(3)+tr(' 秒   ·   ',' s   ·   ')+
            (p.audio&&hasAudio(data)?tr('含混音','With mix'):tr('无声','Silent')):tr('请检查时间范围，一次可导出 1 至 36 000 帧','Check the time range. Export 1 to 36,000 frames at once.')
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
