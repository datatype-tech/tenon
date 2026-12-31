import {tr} from './project-language.js'
const db=[tr('增益','Gain'),'dB',-60,18,0,.5]
const hz=[tr('频率','Frequency'),'Hz',20,20000,1800,1]
const quality=[tr('Q 值','Q'),'',.2,8,.707,.001]
const wet=[tr('湿声','Wet'),'%',0,1,.3,.01]

/** Parameter ranges and initial values for each 48 kHz bus insert. */
export const types={
    gain:[tr('增益','Gain'),db],
    lowpass:[tr('低通','Low-pass'),hz,quality],
    highpass:[tr('高通','High-pass'),[tr('频率','Frequency'),'Hz',20,20000,80,1],quality],
    peak:[tr('峰值均衡','Peaking EQ'),hz,quality,[tr('增益','Gain'),'dB',-18,18,2,.5]],
    delay:[tr('延迟','Delay'),[tr('时长','Duration'),'ms',1,1000,145,.1],[tr('反馈','Feedback'),'%',-.95,.95,.34,.01],wet],
    compressor:[tr('压缩','Compressor'),[tr('阈值','Threshold'),'dB',-60,0,-18,.5],[tr('压缩比','Ratio'),':1',1,20,3,.1],
        [tr('启动','Attack'),'ms',.1,200,8,.1],[tr('释放','Release'),'ms',5,2000,120,1]],
    width:[tr('立体声宽度','Stereo width'),[tr('宽度','Width'),'%',0,2,1.2,.01]],
    pan:[tr('声像','Pan'),[tr('平衡','Balance'),'%',-1,1,0,.01]],
    blend:[tr('并行混合','Parallel blend'),[tr('输入 B','Input B'),'%',0,1,.5,.01]],
    ceiling:[tr('限幅','Limiter'),[tr('上限','Ceiling'),'dB',-60,0,-1,.1]],
    drive:[tr('软饱和','Soft saturation'),[tr('驱动','Drive'),'dB',0,24,3,.5]]
}

types.duck=[tr('侧链压缩','Sidechain'),...types.compressor.slice(1)]
export const keyBuses=['music','effects','ambience','dialogue']
export const keyNames=rows=>[...new Set(rows.filter(row=>row[0]==='duck').map(row=>row[2]))]
export const params=op=>op==='blend'||op==='duck'?3:2
export function processorRow(op,index,bus){
    const links=op==='blend'?[0,index]:op==='duck'?[index,bus==='dialogue'?'music':'dialogue']:[index]
    return [op,...links,...types[op].slice(1).map(p=>p[4])]
}

/** Validate every row. Input zero is the original signal, subsequent inputs are one-based. */
export function checkProcessors(rows,bus='master'){
    if(!Array.isArray(rows)||rows.length>16)throw Error(tr('每条总线最多可用 16 个处理节点','Each bus supports up to 16 processors'))
    let history=0
    rows.forEach((row,i)=>{
        const op=row?.[0],first=params(op),label=tr('音频节点 ','Processor ')+(i+1)+' · '
        if(!Array.isArray(row)||typeof op!=='string'||!Object.hasOwn(types,op)||
            row.length!==types[op].length-1+first)throw Error(label+tr('检查类型和参数个数','Check processor type and parameter count'))
        if(op==='duck'&&(bus==='master'||row[2]===bus||!keyBuses.includes(row[2])))
            throw Error(label+tr('请选择另一条音轨作为侧链输入','Choose a different audio bus for the sidechain'))
        for(let j=1;j<(op==='blend'?3:2);j++){
            if(!Number.isInteger(row[j])||row[j]<0||row[j]>i)throw Error(label+tr('输入须来自原声或前面的节点','Use the original signal or an earlier node'))
        }
        for(let j=first;j<row.length;j++){
            const [name,,lo,hi]=types[op][j-first+1]
            if(!Number.isFinite(row[j])||row[j]<lo||row[j]>hi)throw Error(label+name+tr(' 范围为 ',' range · ')+lo+tr(' 到 ',' and ')+hi)
        }
        if(op==='delay')history+=Math.round(row[2]*48)
    })
    if(history>96000)throw Error(tr('延迟节点的总时长不能超过 2 秒','Combined delay cannot exceed 2 seconds'))
}
