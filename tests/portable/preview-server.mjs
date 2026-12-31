import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';

/** Give the server a pipe owned by this runner. EOF stops it even if a parent kills Node. */
export async function previewServer(root) {
    const tool = fileURLToPath(new URL('../../portable/serve.py',import.meta.url));
    const child = spawn('python3',['-B',tool,root,'--port','0','--exit-on-eof'],
        {stdio:['pipe','pipe','pipe']});
    const lines = createInterface({input:child.stdout});
    let log='';
    child.stderr.setEncoding('utf8').on('data', text=>log=(log+text).slice(-1024));
    const timer=setTimeout(()=>child.kill(),15000);
    try {
        const url=await new Promise((resolve,reject)=>{
            child.once('error',reject);
            child.once('exit',()=>reject(new Error('Preview stopped\n'+log)));
            lines.once('line',s=>resolve(s.trim().split(/\s+/).pop()));
        });
        if(!/^http:\/\/127\.0\.0\.1:\d+\/$/.test(url))throw Error('Invalid preview address');
        return {url,close:()=>child.stdin.end()};
    } catch(e) {
        child.kill();
        throw e;
    } finally {
        lines.close();
        clearTimeout(timer);
    }
}
