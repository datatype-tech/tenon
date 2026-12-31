import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Add a private compiler after setup opens. Only the installer test passes this directory. */
export async function detection({target,click,input,until,script,ready}){
    const folder=join(target,'SDK Tools 工具')
    const bid=join(folder,'bid'),binder=join(folder,'bid-bind')
    await mkdir(folder)
    const tool=(path,body)=>writeFile(path,'#!/bin/sh\n'+body+'\n',{mode:0o755})
    const probe=async text=>{
        await click('#runtime-details')
        await click('#runtime-detect')
        await until('!document.getElementById("runtime-detect").disabled')
        const report=await script('document.getElementById("runtime-report").innerText')
        assert(report.includes(text),report)
        assert(report.includes(bid),report)
        assert(await script('document.querySelector("#runtime-result").innerText.length>0'))
        await click('#runtime-close')
        await ready()
    }
    await tool(bid,"echo 'bid 0.5.0 (LLVM 18.1.3)'")
    await tool(binder,'exit 0')
    await probe('绑定生成测试失败')
    assert(await script('document.getElementById("bid").checked'))
    await tool(binder,`read -r sample symbol abi
printf '"%s", "%s"\\n' "$symbol" "$abi" > "$3"`)
    await probe('类型检查失败')
    assert(await script('document.getElementById("bid").checked'))
    await tool(bid,`if [ "$1" = "--version" ]; then echo 'bid 0.5.0 (LLVM 18.1.3)'; exit 0; fi
[ "$*" = "check main.bid --no-cache -q" ] && [ -s main.bid ] && [ -s probe.bid ]`)
    await probe('绑定及标准库类型检查通过')
    assert(!await script('document.getElementById("bid").checked'))
    await click('#bid')
    await ready()
    await input('#language','en','change')
    await ready()
    await probe('Binding and standard library type check passed')
    assert(await script('document.getElementById("bid").checked&&!document.getElementById("auto").hidden'))
    assert.equal(await script('document.getElementById("path").value'),join(target,'Tenon'))
    await click('#auto')
    await ready()
    assert(!await script('document.getElementById("bid").checked'))
    await tool(bid,"echo 'bid 0.4.0'")
    await probe('Installed Bid 0.4.0')
    assert(await script('document.getElementById("bid").checked'))
    await input('#language','zh','change')
    await ready()
}
