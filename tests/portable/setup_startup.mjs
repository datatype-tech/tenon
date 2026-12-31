/** Drive a blocked SDK probe. The UI must open and close without waiting for the compiler. */
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'

const [program,work,pictures]=process.argv.slice(2)
const folder=join(work,'Slow SDK 工具')
const compiler=join(folder,'bid')
await mkdir(folder)
await writeFile(compiler,`#!/bin/sh
printf '%s' "$$" > "$TENON_MARK"
if [ "$TENON_ABORT" = 1 ]; then exec sleep 60; fi
while [ ! -f "$TENON_RELEASE" ]; do sleep 0.05; done
echo 'bid 0.1.0'
`,{mode:0o700})
if(pictures)await mkdir(pictures,{recursive:true})

await browser(false,async({call,script,errors})=>{
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const shot=async name=>{
        if(!pictures)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(pictures,'setup-detect-'+name+'.png'),Buffer.from(data,'base64'))
    }
    async function until(expression){
        for(let i=0;i<160;i++){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(40)
        }
        throw Error(expression+' '+await script('document.body.innerText'))
    }
    for(const abort of [false,true]){
        const marker=join(folder,'pid-'+Number(abort)),release=join(folder,'release-'+Number(abort))
        await resize(1180,800)
        const start=performance.now()
        const host=spawn(program,['--no-browser','--lang',abort?'en':'zh'],{env:{
            ...process.env,BID:compiler,TENON_MARK:marker,TENON_RELEASE:release,TENON_ABORT:String(Number(abort))
        },stdio:['ignore','pipe','inherit']})
        const exit=once(host,'close')
        try{
            const lines=createInterface({input:host.stdout})
            const [url]=await once(lines,'line')
            assert.match(url,/^http:\/\/127\.0\.0\.1:/)
            const ready=performance.now()
            await navigate(call,()=>call('Page.navigate',{url}))
            await until('document.querySelector("#prepare")?.hidden===false')
            const shown=performance.now()
            await script('window.el=id=>document.getElementById(id)')
            assert(await script('el("plan").hidden&&el("install").disabled&&!el("language").disabled&&!el("close").disabled'))
            assert.equal(await script('document.documentElement.lang'),abort?'en':'zh-CN')
            if(!abort){
                await shot('zh')
                await script('el("language").value="en";el("language").dispatchEvent(new Event("change"))')
                assert.match(await script('el("prepare").innerText'),/Checking your system/)
                await resize(360,780)
                assert(await script('document.documentElement.scrollWidth<=innerWidth'))
                await shot('en-mobile')
                await writeFile(release,'go')
                await until('!el("plan").hidden&&el("prepare").hidden&&el("bid")?.checked')
                assert.equal(await script('el("language").value'),'en')
                assert.match(await script('el("items").innerText'),/0\.1\.0/)
                assert(await script('el("engine").checked'))
            }
            const pid=Number(await readFile(marker,'utf8'))
            const closing=performance.now()
            await script('el("close").click()')
            const [status]=await exit
            assert.equal(status,0)
            const elapsed=performance.now()-closing
            assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
            if(abort)assert(elapsed<3000,'Setup waited for the pending probe')
            console.log('Slow Bid',abort?'cancelled':'resolved','URL',Math.round(ready-start),
                'ms, UI',Math.round(shown-start),'ms, exit',Math.round(elapsed),'ms')
        }finally{
            if(host.exitCode===null)host.kill()
        }
    }
})
