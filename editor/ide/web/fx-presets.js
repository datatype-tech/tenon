import {tr,act,createAsset,base,file,join} from './core.js'
import {ask,chooser} from './dialogs.js'
import {encodeEffect,unique} from './fx-data.js'

const presets=[
    [tr('火花喷泉','Spark fountain'),{name:'Fountain',type:'spark',shape:'disc',extent:[.16,0,.16],velocity:[0,4.3,0],
        burst:24,rate:62,spread:1.84,gravity:-6.3,lifetime:1.74,bounce:.51,drag:.46,stretch:.027,
        density:1.38,color:[9,3.1,.54],endColor:[1.4,.14,.015],radius:.024,endRadius:.006}],
    [tr('薄雾','Mist'),{name:'Mist',type:'smoke',shape:'sphere',extent:[.17,.096,.17],rate:11,
        velocity:[0,.43,0],turbulence:1.1,gravity:.33,spread:.14,density:.25,color:[.47,.59,.8]}],
    [tr('焰芯','Flame core'),{name:'Flame',type:'fire',rate:41,burst:3,spread:.3,gravity:.86,density:.54,
        radius:.15,endRadius:.01,lifetime:.76,velocity:[0,1,0],color:[4.2,.98,.15],endColor:[.42,.03,.012]}],
    [tr('短促闪光','Short flash'),{name:'Flash',type:'flash',burst:1,velocity:[0,0,0],spread:0,gravity:0,density:3.5,
        lifetime:.23,offset:[0,.2,0],color:[8,3,.25],endColor:[1,.1,.02],radius:.13,endRadius:.49}],
    [tr('浮游微光','Fireflies'),{name:'Motes',type:'spark',shape:'box',extent:[.86,.17,.63],rate:18,burst:18,
        gravity:.071,velocity:[0,.42,0],spread:.21,turbulence:1.17,lifetime:2.5,density:1.85,
        color:[.14,2.7,4.6],endColor:[.018,.56,.86],radius:.02,endRadius:.003}]
]
export function addEmitter(v){
    chooser(tr('添加发射器','Add emitter'),q=>presets.filter(([label])=>label.includes(q)).map(([label,item])=>({
        label,detail:item.name,icon:'Sparkles',run:()=>v.change((e,d)=>{
            if(d.emitters.length>=32)throw Error(tr('每个系统最多 32 个发射器','Up to 32 emitters per system'))
            d.emitters.push({...structuredClone(item),name:unique(d,item.name)})
            return d.emitters.length-1
        })
    })),tr('搜索发射器预设','Find emitter presets'))
}
export async function createEffect(folder=''){
    if(folder!=='assets'&&!folder.startsWith('assets/'))folder='assets'
    const prefix=join(folder,'Sparks')
    let path=prefix+'.tnfx',n=2
    while(file(path))path=prefix+(n++)+'.tnfx'
    path=await ask(tr('新建粒子系统','New particle system'),path,tr('保存在 assets 的已有目录中，使用 .tnfx 后缀','Save a .tnfx file in an existing folder under assets'),tr('创建','Create'),
        [folder.length+1,path.length-5])
    if(!path)return
    if(!path.startsWith('assets/')||!path.endsWith('.tnfx')||base(path)==='.tnfx')
        throw Error(tr('请填写 assets 下的 .tnfx 文件名','Enter a .tnfx file name under assets'))
    if(file(path))throw Error(tr('已有资源 · ','Existing asset · ')+path)
    const data={version:1,seed:127,duration:3,loop:true,floor:0,emitters:[presets[0][1],presets[4][1]]}
    await createAsset({path,text:encodeEffect(data),folder:false})
    await act.refresh()
    await act.open(path,'visual')
}
