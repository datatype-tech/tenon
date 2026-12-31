import {loadModule} from './shell.js';
import {hydrate} from './bundles.js';

function ask(worker,data,timeout) {
    return new Promise((resolve,reject) => {
        const done = error => {
            clearTimeout(timer);
            worker.onmessage = worker.onerror = worker.onmessageerror = null;
            if (error) reject(error);
            else resolve();
        };
        const timer = setTimeout(() => done(Error('Ray worker timed out')), timeout);
        worker.onerror = e => { e.preventDefault(); done(Error(e.message || 'Worker failed')); };
        worker.onmessageerror = () => done(Error('Worker message failed'));
        worker.onmessage = ({data}) => done(data.done ? null : Error(data.error || 'Ray worker failed'));
        try { worker.postMessage(data); }
        catch (e) { done(e); }
    });
}

export function team(canvas,query) {
    const pool = [], deferred = new Set();
    let engine, stack, pending=0, busy=false, jobs=0, photos=0;
    const status = canvas.dataset;
    status.workers = 1;
    function defer(action) {
        if (busy) deferred.add(action);
        return busy;
    }
    function flush() {
        if (busy) return;
        for (const fn of deferred) fn();
        deferred.clear();
    }
    function close() {
        deferred.clear();
        for (const w of pool) w.terminate();
        pool.length=0;
        /** Event handlers keep the controller alive even after the last
         * frame. Drop its private exports reference as well as the pool. */
        engine=null;
        pending=stack=0;
    }
    async function dispatch(count,photo) {
        if (busy) throw Error('Overlapping ray passes');
        busy=true;
        try {
            await Promise.all(pool.map(w=>ask(w,{count,photo},60000)));
            status.workerPasses = ++jobs;
            if (photo) status.photoPasses = ++photos;
        } finally { busy=false; }
    }
    /** Reuse the same continuation machinery as the browser event pump.
     * Once all rows are written, resume the same call exactly once. */
    function rows(count) {
        if (engine?.asyncify_get_state()===2) {
            engine.asyncify_stop_rewind();
            return 1;
        }
        if (!pool.length || count<pool.length*2) return 0;
        pending=count;
        stack=engine.tenon_stack();
        engine.asyncify_start_unwind(stack);
        return 0;
    }
    function resume(run,fail) {
        if (!pending) return false;
        const count=pending;
        pending=0;
        dispatch(count,false).then(()=>{
            engine.asyncify_start_rewind(stack);
            run();
        }).catch(fail);
        return true;
    }
    function requested() {
        const value=document.querySelector('meta[name="tenon-workers"]')?.content;
        if (!value || document.getElementById('tenon-wasm')) return null;
        const [max,pages]=value.split(',').map(Number);
        if (!Number.isInteger(max) || max<2 || max>8 || !Number.isInteger(pages) || pages<1 || pages>32768)
            throw Error('Invalid Tenon worker configuration');
        const selected=query.get('workers')??'auto';
        if (selected!=='auto' && !/^[1-8]$/.test(selected)) throw Error('workers must be auto or 1 to 8');
        const n=selected==='auto' ? Math.min(6,Math.max(1,(navigator.hardwareConcurrency||2)-1)) : +selected;
        if (n<2) return null;
        if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer==='undefined' || !globalThis.Worker) {
            status.workerFallback='isolation';
            return null;
        }
        /** Validate a tiny module that splats a byte and drops the result before fetching
         * the shared build. The ordinary player has no SIMD dependency.
         */
        const packet=new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,9,1,7,0,65,0,253,15,26,11]);
        if (!WebAssembly.validate(packet)) {
            status.workerFallback='simd';
            return null;
        }
        return {n:Math.min(n,max),pages};
    }
    async function load(imports) {
        imports.tenon.rows=rows;
        const config=requested();
        if (config) {
            try {
                const {n,pages}=config;
                const memory=new WebAssembly.Memory({shared:true,initial:pages,maximum:32768});
                const wasm=await loadModule({...imports,env:{memory}},'./game.parallel.wasm');
                engine=wasm.instance.exports;
                if (engine.memory!==memory) throw Error('Wrong shared memory');
                engine._initialize();
                for (let i=0;i<n;i++) pool.push(new Worker(new URL('./trace-worker.js', import.meta.url),
                    {type:'module',name:'Tenon rays '+(i+1)}));
                await Promise.all(pool.map((w,id)=>{
                    const stack=engine.tenon_worker_stack();
                    if (!stack) throw Error('Worker stack allocation failed');
                    return ask(w,{id,stride:n,stack,module:wasm.module,memory},15000);
                }));
                status.workers=n;
                return hydrate(engine,status);
            } catch(e) {
                close();
                status.workerFallback='startup';
                console.warn('Tenon workers:',e.message);
            }
        }
        engine=(await loadModule(imports)).instance.exports;
        return hydrate(engine,status);
    }
    async function photograph(n) {
        await dispatch(n,true);
        return engine.tenon_photo_commit(n);
    }
    return {load,close,resume,photograph,defer,flush,size:()=>pool.length};
}
