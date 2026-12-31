/** Exercise the game library as installed with a subset of titles. */
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'

const [url,phase,shots]=process.argv.slice(2)
await browser(false,async({script,call,errors})=>{
    const ids=[phase==='install'?'meridian':'flux','lantern']
    await call('Emulation.setDeviceMetricsOverride',{width:1180,height:800,deviceScaleFactor:1,mobile:false})
    await navigate(call,()=>call('Page.navigate',{url}))
    for(let n=0;n<180;n++){
        assert.deepEqual(errors,[])
        if(await script('!!document.querySelector("#list button[aria-pressed=true]")'))break
        await wait(100)
    }
    const games=()=>script('Array.from(document.querySelectorAll("#list button"),b=>b.dataset.game)')
    const active=()=>script('document.querySelector("#list button[aria-pressed=true]").dataset.game')
    assert.deepEqual(await games(),ids)
    assert.equal(await active(),ids[0])
    await script('document.querySelector("[data-game=lantern]").click()')
    assert.equal(await active(),ids[1])
    await script('document.getElementById("language").value="en";document.getElementById("language").dispatchEvent(new Event("change"))')
    await wait(300)
    assert.deepEqual(await games(),ids)
    assert.equal(await active(),'lantern')
    if(shots){
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(shots,'Library-'+phase+'.png'),Buffer.from(data,'base64'))
    }
    assert.deepEqual(errors,[])
    console.log('Library displays installed titles',ids.join(', '))
    await script('document.getElementById("close").click()')
})
