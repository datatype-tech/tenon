import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

export async function browser(gpu,test) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-browser-'));
    // GPU tests run inside Chrome's own ANGLE/Vulkan loader. The Linux CPU
    // negative test deliberately sets invalid system ICD paths in the parent.
    const env = {...process.env};
    for (const key of ['VK_INSTANCE_LAYERS','VK_DRIVER_FILES','VK_ICD_FILENAMES']) delete env[key];
    const child = spawn(process.env.CHROME || 'google-chrome', [
        '--headless', ...(gpu ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface'] :
            ['--disable-gpu']), '--disable-background-networking', '--no-proxy-server',
        '--remote-debugging-port=0', '--user-data-dir=' + profile, '--disable-dev-shm-usage',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'
    ], {stdio: 'ignore', env});
    const closed = new Promise(resolve => child.once('close', resolve));
    let socket;
    try {
        const port = path.join(profile, 'DevToolsActivePort');
        for (let i=0; i<150 && !fs.existsSync(port); ++i) await wait(50);
        const address = 'http://127.0.0.1:' + fs.readFileSync(port, 'utf8').split('\n')[0];
        const tab = (await (await fetch(address + '/json/list')).json()).find(t => t.type === 'page');
        socket = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
        const pending = new Map(), errors = [];
        let id = 0;
        socket.onmessage = event => {
            const msg = JSON.parse(event.data);
            if (msg.id) {
                pending.get(msg.id)(msg);
                pending.delete(msg.id);
            } else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
            else if (msg.method === 'Log.entryAdded' && /GPUValidationError|GPUInternalError/.test(msg.params.entry.text))
                errors.push(msg.params.entry.text);
            else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
                errors.push(msg.params.args[0].description || msg.params.args[0].value);
        };
        const call = (method, params={}) => new Promise((resolve, reject) => {
            pending.set(++id, msg => msg.error ? reject(msg.error) : resolve(msg.result));
            socket.send(JSON.stringify({method, params, id}));
        });
        async function script(expression) {
            const r = await call('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true, userGesture:true});
            if (r.exceptionDetails) throw r.exceptionDetails;
            return r.result.value;
        }
        await test({call,script,errors});
        assert.deepEqual(errors, []);
    } finally {
        // Let Chrome flush its profile and stop its utility processes before
        // removing Default/. Killing only the parent can race their final writes.
        if (socket?.readyState === WebSocket.OPEN) {
            socket.onmessage = null;
            socket.send(JSON.stringify({id:1, method:'Browser.close'}));
        } else child.kill('SIGTERM');
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
        await closed;
        clearTimeout(timer);
        socket?.close();
        await fs.promises.rm(profile, {force:true, recursive:true, maxRetries:10, retryDelay:150});
    }
}
