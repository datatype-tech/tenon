/** Each editor tab keeps its locale in the URL and passes it to opened projects.
 * CLI utility tests can also load modules in a worker without a document.
 */
const query=globalThis.location?.search
const selected=query&&typeof URLSearchParams!=='undefined'&&new URLSearchParams(query).get('lang')
export const english=()=>selected==='en'
export const tr=(zh,en)=>english()?en:zh

/** New workers have an independent location, including when loaded through the sample wrapper. */
export function workerURL(path,base){
    const url=new URL(path,base)
    if(english())url.searchParams.set('lang','en')
    return url
}
