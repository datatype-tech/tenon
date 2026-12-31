import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

/** The exported matrix enforces the same profile rules when importing offline evidence. */
const source=['ngx_notes.js','ngx_matrix.js'].map(file=>
    readFileSync(new URL('../../editor/qualification/'+file,import.meta.url),'utf8')).join('\n')
const {validNgx,ngxRows,timingDetails,archiveDetails,capabilityDetails}=vm.runInNewContext(source+
    '\n;({validNgx,ngxRows,timingDetails,archiveDetails,capabilityDetails})')
const driverNotes=[]
capabilityDetails((label,text)=>driverNotes.push([label,text]),{
    sr:{available:true},fg:{available:null,queryError:'0xbad00005'},
    rr:{available:false,minimumDriver:'580.07',needsDriverUpdate:true,initialization:'0xbad0000c'}
})
assert.deepEqual(driverNotes,[['驱动 · 超分 / DLAA','可用'],
    ['驱动 · 光线重建','不可用 · 请更新 NVIDIA 驱动 · 最低版本 580.07 · 初始化 0xbad0000c'],
    ['驱动 · 帧生成','未知 · 查询 0xbad00005']])
const memory=[]
capabilityDetails((label,text)=>memory.push([label,text]),{
    sr:{available:true,memory:{kind:'allocated',bytes:8589934592}},
    rr:{available:true,memory:{kind:'allocated',bytes:null,queryError:'0xbad0000c'}},
    fg:{available:true,memory:{kind:'estimated',bytes:131072000}},
})
assert.deepEqual(memory,[['驱动 · 超分 / DLAA','可用 · 已分配显存（含缓存） 8192.00 MiB'],
    ['驱动 · 光线重建','可用 · 已分配显存（含缓存）未知 · 查询 0xbad0000c'],
    ['驱动 · 帧生成','可用 · 估算显存 125.00 MiB']])
const names=new Set(ngxRows.map(row=>row[0]))
const records=JSON.parse(readFileSync(0,'utf8'))
for(const [name,metrics,result] of records){
    assert(names.has(name))
    assert.equal(validNgx(name,metrics),result,JSON.stringify([name,metrics,result]))
}
assert.equal(new Set(records.map(r=>r[0])).size,names.size)
for(const [key,stride,count] of [['dlss-fg2',1,5],['dlss-fg3',1,7],['dlss-fg4',2,5],['dlss-fg6',2,7],
    ['dlss-adaptive',2,6],['dlss-dynamic-fg',6,7],['dlss-hud',1,5],['dlss-combined',1,5]]){
    const m=records.find(([name,,ok])=>name===key&&ok)[1]
    const data={stride,input:m.input,sha256:'7'.repeat(64),digests:Array(count).fill('8'.repeat(64))}
    if(key==='dlss-adaptive')Object.assign(data,{factors:m.factors,maximum:m.maximum})
    if(key==='dlss-dynamic-fg')Object.assign(data,{inputs:m.inputs,minimum:m.minimum,targetFps:m.targetFps})
    const row=frameEvidence=>({...m,frameEvidence})
    assert(validNgx(key,row(data)),key)
    assert(!validNgx(key,row(data),true))
    for(const change of [{stride:0},{digests:[]},{sha256:false},{input:'8x8'},{digests:['1']}])
        assert(!validNgx(key,row({...data,...change})))
    const summary=[]
    archiveDetails((k,v)=>summary.push(v),key,data)
    assert.equal(summary[1],key+'-frames.zip')
    assert.equal(summary[2],data.sha256)
}
const labels=[]
timingDetails((...parts)=>labels.push(parts),[{id:2,simUs:2424,gpuUs:3500}])
timingDetails((...parts)=>labels.push(parts),[])
assert.deepEqual(labels,[['帧 2 · 模拟','2.424 ms'],['帧 2 · GPU 执行','3.500 ms'],['驱动计时','未返回完整数据']])
