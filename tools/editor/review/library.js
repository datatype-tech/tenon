/** Read only the completed run selected in the local game library. */
async function localFile(route,input){
    const response=await fetch('api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(input)})
    if(!response.ok)throw Error()
    return response
}

async function captureFiles(report,paired){
    const files=[]
    if(paired&&(!report.reference||!report.device))throw Error()
    const passes=paired?['device','reference']:report.device?['native','device']:['native']
    for(const pass of passes){
        const size=report[pass].bytes
        if(!Number.isSafeInteger(size)||size<=0||size>64*1024**2)throw Error()
        const response=await localFile('frame-file',{id:report.id,pass})
        if(response.headers.get('Content-Type')!=='application/zip')throw Error()
        const blob=await response.blob()
        if(blob.size!==size)throw Error()
        const name='Tenon-'+report.settings.game+'-'+report.id+'-'+pass+'-frames.zip'
        files.push(new File([blob],name,{type:'application/zip'}))
    }
    return files
}

/** Never substitute the latest report when a session or archive has expired. */
async function reviewFromLibrary(){
    const query=new URLSearchParams(location.search)
    const capture=query.has('capture')
    const run=query.get(capture?'capture':'report')
    let missing=false,frames,test=false
    locale.disabled=true
    try{
        if(run!==null){
            if(!/^[1-9][0-9]{0,14}$/.test(run)||capture&&query.has('report'))throw Error()
            const response=await localFile(capture?'capture-status':'benchmark-status',{id:Number(run)})
            const report=await response.json()
            if(!report.native||String(report.id)!==run||['native','device','reference','stopping'].includes(report.phase))throw Error()
            if(capture){
                frames=await captureFiles(report,query.get('paired')==='1')
                test=!!report.device?.test
            }else{
                const format=report.settings.series?'tenon.benchmark-series.v1':'tenon.benchmark.v1'
                const name='Tenon-'+report.settings.game+'-'+run+'.json'
                const content=JSON.stringify({format,clock:'vkQueuePresentKHR',...report})
                current.files=[new File([content],name,{type:'application/json'})]
                current.budget=true
            }
        }
    }catch{missing=true}
    locale.disabled=false
    change()
    if(missing)document.querySelector('.evidence-status').textContent=locale.value==='en'?
        'This run is no longer available. Open an exported report or ZIP.':'本轮结果已不可用。请打开已导出的报告或 ZIP。'
    if(frames){
        const notice=locale.value==='en'?'Test adapter · No DLSS inference':'测试适配器 · 无 DLSS 推理'
        await current.showFrames(frames,test?notice:'')
    }
}

reviewFromLibrary()
