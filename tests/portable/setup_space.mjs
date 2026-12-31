import assert from 'node:assert/strict'

/** Exercise the capacity display while the backend checks the byte boundary in TestDiskBudget.
 * Replace only the quote in the isolated detection fixture and never start a write here.
 */
export async function checkSpace({input,until,script,ready}){
    await script(`window.quoteFetch=window.fetch
        window.fetch=async(...args)=>{
            const result=await window.quoteFetch(...args)
            if(!String(args[0]).endsWith('api/quote'))return result
            const q=await result.json()
            if(q.error||q.required!==q.size+16*1024**2)throw Error('Missing installation reserve')
            window.quotedBytes=q.required
            return Response.json({...q,error:'space',free:q.required-1})
        };true`)
    try{
        await input('#language','en','change')
        await until('document.getElementById("error").innerText.includes("Free up another 0.1 MiB")')
        assert(await script('document.getElementById("install").disabled'))
        assert(await script('document.getElementById("error").innerText.includes("Includes 16.0 MiB")'))
        assert(await script('document.getElementById("required").textContent===(quotedBytes/1024**2).toFixed(1)+" MiB"'))
        await input('#language','zh','change')
        await until('document.getElementById("error").innerText.includes("还需腾出 0.1 MiB")')
        assert(await script('document.getElementById("required").title.includes("16.0 MiB")'))
    }finally{
        await script('window.fetch=window.quoteFetch;delete window.quoteFetch;delete window.quotedBytes;true')
    }
    await input('#language','zh','change')
    await ready()
}
