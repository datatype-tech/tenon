/** Exercise the packaged developer tool. Optional SDK builds require an explicit local test ID. */
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'

const [url,images]=process.argv.slice(2)
const id=process.env.TENON_TEST_NGX_ID
const os=process.env.TENON_TEST_OS
assert.equal(new URL(url).hostname,'127.0.0.1')
if(images)await mkdir(images,{recursive:true})
await browser(false,async({call,script,errors})=>{
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    const until=async(expression,timeout=15000)=>{
        const end=Date.now()+timeout
        while(Date.now()<end){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(50)
        }
        throw Error('UI did not reach '+expression+' '+await script('document.body.innerText'))
    }
    const capture=async name=>{
        await wait(130)
        assert(await script('document.documentElement.scrollWidth<=innerWidth'))
        if(!images)return
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(images,name+'.png'),Buffer.from(data,'base64'))
    }
    const field=(name,value,type='input')=>script(
        'e("'+name+'").value='+JSON.stringify(value)+';e("'+name+'").dispatchEvent(new Event("'+type+'"))')
    const click=name=>script('e("'+name+'").click()')
    await resize(1080,742)
    for(const event of ['Page','Runtime','Log'])await call(event+'.enable')
    await navigate(call,()=>call('Page.navigate',{url}))
    await script('window.e=name=>document.getElementById(name)')
    await until('e("version").textContent.length>0')
    if(os)assert.match(await script('e("system").textContent'),new RegExp(os,'i'))
    assert.equal(await script('e("project").value'),'')
    const initial=await script('[e("sdk").value,e("folder").value]')
    for(const lang of ['zh','en']){
        await field('language',lang,'change')
        assert.match(await script('document.querySelector("h1").textContent'),lang==='zh'?/构建/:/Build/)
        await resize(1080,742)
        await capture(lang)
        await resize(390,844)
        await capture(lang+'-mobile')
        await resize(320,745)
        await capture(lang+'-small')
    }
    await resize(1080,742)
    assert.deepEqual(await script('[e("sdk").value,e("folder").value]'),initial)
    if(!await script('e("generate").disabled')){
        await field('sdk','not-an-absolute-root')
        await field('project','bad-uuid')
        await click('generate')
        await until('e("sdk").getAttribute("aria-invalid")==="true"')
        await field('sdk',initial[0])
        if(id){
            assert(initial.every(Boolean))
            await click('generate')
            await until('e("project").getAttribute("aria-invalid")==="true"')
            await field('language','zh','change')
            await field('project',id)
            await click('generate')
            await until('!e("success").hidden',180000)
            assert.equal(await script('e("project").value'),'')
            assert.match(await script('e("digest").textContent'),/^[0-9a-f]{64}$/)
            const target=await script('e("module").value')
            assert(target.startsWith(initial[1]))
            await capture('complete')
            const digest=await script('e("digest").textContent')
            console.log('Built',target,digest)
            await click('again')
            await field('project',id)
            await click('generate')
            await until('e("folder").getAttribute("aria-invalid")==="true"')
            assert.match(await script('e("status").textContent'),/同名/)
            await field('language','en','change')
            assert.match(await script('e("status").textContent'),/already exists/)
            assert.equal(await script('localStorage.length+sessionStorage.length'),0)
        }
    }
    assert.deepEqual(errors,[])
    console.log('Language, paths, narrow screens and compile state OK')
})
