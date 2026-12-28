import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {browser} from '../portable/chrome.mjs';

await browser(false,async({call,script})=>{
    await call('Page.navigate',{url:pathToFileURL(process.argv[2]).href});
    for(let i=0;i<100&&!await script('document.querySelectorAll(".asset").length');i++)
        await new Promise(resolve=>setTimeout(resolve,80));
    assert.equal(await script('document.getElementById("imports").hidden'),false);
    await script('document.getElementById("imports").click()');
    assert.equal(await script('document.querySelectorAll(".asset").length'),4);
    await script('document.querySelector(".asset").click()');
    assert.ok(await script('document.getElementById("meta").textContent.includes("已是最新")'));
    for(const width of [360,1280]){
        await call('Emulation.setDeviceMetricsOverride',{width,height:760,deviceScaleFactor:1,mobile:width<600});
        await new Promise(resolve=>setTimeout(resolve,100));
        assert.equal(await script('document.documentElement.scrollWidth'),width);
    }
});
