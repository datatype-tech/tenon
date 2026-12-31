import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {writeFile,readFile,mkdir,readdir,stat} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {detection} from './setup_detection.mjs'
import {checkSpace} from './setup_space.mjs'
import {paths} from './setup_picker.mjs'
import {browser} from './chrome.mjs'

/** Check a real local setup window. The caller chooses an unused scratch directory. */
const [url,folder,images,desktop]=process.argv.slice(2)
const target=resolve(folder)
await mkdir(target,{recursive:true})
const occupied=join(target,'Existing')
await mkdir(occupied)
await writeFile(join(occupied,'data.txt'),'untouched')
const destination=join(target,'安装 测试')
await mkdir(destination)
const shots=images&&resolve(images)
if(shots)await mkdir(shots,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const until=async(expr,steps=300)=>{
        for(let k=0;k<steps;k++){
            assert.deepEqual(errors,[])
            if(await script(expr))return
            await wait(80)
        }
        throw Error('Waiting for '+expr+'\n'+await script('document.body.innerText'))
    }
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const click=sel=>script('document.querySelector('+JSON.stringify(sel)+').click()')
    const input=(sel,v,kind='input')=>script('((el)=>{el.value='+JSON.stringify(v)+';el.dispatchEvent('+
        'new Event("'+kind+'"))})(document.querySelector('+JSON.stringify(sel)+'))')
    const shot=async name=>{
        await wait(180)
        if(!shots)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'setup-'+name+'.png'),Buffer.from(data,'base64'))
    }
    const ready=()=>until('document.querySelector("#install")?.disabled===false')
    try{
        for(const name of ['Page','Runtime','Log'])await call(name+'.enable')
        await resize(1180,800)
        await call('Page.navigate',{url})
        await ready()
        await until('document.querySelector(".emblem").naturalWidth===1024')
        await input('#path',shots?'/opt/Tenon':join(target,'Tenon'))
        await ready()
        await shot('zh')
        if(desktop==='--detection'){
            await checkSpace({input,until,script,ready})
            await detection({target,click,input,until,script,ready})
        }
        assert(await script('document.getElementById("bid").checked'))
        const total=await script('document.querySelector("#required").textContent')
        await click('#bid')
        await ready()
        assert.notEqual(await script('document.getElementById("required").textContent'),total)
        await input('#language','en','change')
        await ready()
        await shot('en')
        await input('#language','zh','change')
        await ready()
        assert.equal(await script('document.getElementById("auto").hidden'),false)
        await click('#auto')
        await ready()
        assert(await script('document.getElementById("bid").checked && document.getElementById("auto").hidden'))
        await resize(390,844)
        await shot('mobile')
        assert(await script('document.documentElement.scrollWidth<=390'))
        await resize(1180,800)
        await input('#path',occupied)
        await until('document.querySelector("#install").disabled&&!document.querySelector("#error").hidden')
        await click('#browse')
        await until('document.querySelector("#picker").open&&!document.querySelector("#choose").disabled')
        await click('#parent')
        await until('document.querySelector("#directories").innerText.includes("安装 测试")')
        await until('!document.querySelector("#choose").disabled')
        await shot('folders')
        await paths({target,click,input,until,script,shot,resize})
        await script('[...document.querySelectorAll("#directories button")].find(b=>b.innerText.trim()==="安装 测试").click()')
        await until('!document.querySelector("#choose").disabled&&document.querySelector("#selection").textContent.endsWith("/安装 测试/Tenon")')
        await click('#choose')
        await ready()
        assert.equal(await script('document.querySelector("#path").value'),join(destination,'Tenon'))
        await click('#install')
        await until('!document.querySelector("#status").hidden')
        await shot('progress')
        await until('document.querySelector("#status h1").innerText==="安装完成"',1000)
        assert.equal(await script('document.querySelectorAll("#play button").length'),2)
        assert.deepEqual(await script('[...document.querySelector("#sample").options].map(o=>o.value)'),
            ['meridian','crossing','voyage','counterform','relay','flux','duet','cloister','beacon','motion','optics','showcase','lantern'])
        await shot('done')
        await input('#sample','counterform','change')
        assert.match(await script('document.querySelector("#sample-help").textContent'),/左盘/)
        await input('#language','en','change')
        assert.equal(await script('document.querySelector("#sample").value'),'counterform')
        assert.match(await script('document.querySelector("#sample-help").textContent'),/left dial/)
        await shot('games-en')
        await resize(390,844)
        await input('#language','zh','change')
        assert(await script('document.documentElement.scrollWidth===innerWidth'))
        await shot('games-mobile')
        await resize(1180,800)
        assert.equal(await script('document.querySelector("#status .actions .primary").textContent'),'项目工作区')
        if(desktop==='--sdk'){
            await click('#status .actions .primary')
            let peer
            for(let retry=0;retry<150;retry++){
                const {targetInfos}=await call('Target.getTargets')
                peer=targetInfos.find(x=>x.type==='page'&&/^http:\/\/127\.0\.0\.1:\d+\/\?lang=zh$/.test(x.url))
                if(peer)break
                await wait(100)
            }
            assert(peer,await script('document.querySelector("#detail").innerText'))
            const info=await (await fetch(new URL('/projects',peer.url))).json()
            assert(info.desktop&&info.language==='zh')
            assert.deepEqual([...info.templates].sort(),['beacon','cloister','coop','counterform','crossing','duet','flux','lantern',
                'meridian','motion','optics','relay','scene','showcase','starter','voyage'])
            console.log('Workspace opened',peer.url)
        }
        const receipt=JSON.parse(await readFile(join(destination,'Tenon','.tenon-install.json'),'utf8'))
        assert.deepEqual([...new Set(receipt.files.map(e=>e.group))].sort(),['bid','editor','engine','games'])
        let bytes=0
        for(const f of receipt.files){
            const s=await stat(join(destination,'Tenon',f.path))
            assert.equal(s.size,f.bytes)
            bytes+=f.bytes
        }
        assert.equal(await readFile(join(occupied,'data.txt'),'utf8'),'untouched')
        assert.deepEqual(await readdir(destination),['Tenon'])
        console.log('Installer wrote',receipt.files.length,'verified files,',bytes,'bytes. Displayed total',total)
        await click('#close')
    }catch(e){
        await shot('failure')
        console.error(await script('document.body.innerText'))
        throw e
    }
})
