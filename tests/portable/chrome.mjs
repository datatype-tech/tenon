import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Chrome's local debugging pipe uses NUL-terminated UTF-8 JSON. No port
// file, HTTP discovery or polling of a half-created tab on a busy runner.
function channel(child) {
    const [input, output] = child.stdio.slice(3);
    const pending = new Map(), errors = [];
    let id = 0, ended = null, tail = '', log = '';
    child.stderr.setEncoding('utf8').on('data', text => log = (log + text).slice(-2048));
    function stop(reason) {
        ended ??= new Error('Chrome stopped (' + reason + ')\n' + log);
        for (const {reject} of pending.values()) reject(ended);
        pending.clear();
    }
    child.on('error', stop);
    child.on('close', (code, signal) => stop(signal || code));
    input.on('error', stop);
    output.on('error', stop);
    output.setEncoding('utf8').on('data', text => {
        const frames = (tail + text).split('\0');
        tail = frames.pop();
        for (const frame of frames) {
            if (!frame) continue;
            const msg = JSON.parse(frame);
            const request = pending.get(msg.id);
            if (request) {
                pending.delete(msg.id);
                if (msg.error) request.reject(new Error(request.method + ': ' + msg.error.message));
                else request.resolve(msg.result);
            } else if (msg.method === 'Runtime.exceptionThrown')
                errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
            else if (msg.method === 'Log.entryAdded' && /GPUValidationError|GPUInternalError/.test(msg.params.entry.text))
                errors.push(msg.params.entry.text);
            else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
                errors.push(msg.params.args[0].description || msg.params.args[0].value);
        }
    });
    function send(method, params = {}, sessionId) {
        return new Promise((resolve, reject) => {
            if (ended) return reject(ended);
            pending.set(++id, {method, resolve, reject});
            input.write(JSON.stringify({method, params, id, sessionId}) + '\0');
        });
    }
    return {send, errors, stop};
}

export async function browser(gpu, test, simulatedInput=false) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tenon-browser-'));
    // GPU tests run inside Chrome's own ANGLE/Vulkan loader. The Linux CPU
    // negative test deliberately sets invalid system ICD paths in the parent.
    const env = {...process.env};
    for (const key of ['VK_INSTANCE_LAYERS','VK_DRIVER_FILES','VK_ICD_FILENAMES']) delete env[key];
    const child = spawn(process.env.CHROME || 'google-chrome', [
        ...(simulatedInput ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : []),
        '--headless', ...(gpu ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--enable-unsafe-webgpu','--enable-features=Vulkan','--disable-vulkan-surface'] :
            ['--disable-gpu']), '--disable-background-networking', '--no-proxy-server',
        '--remote-debugging-pipe', '--user-data-dir=' + profile, '--disable-dev-shm-usage',
        '--no-first-run','--no-default-browser-check',
        ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), 'about:blank'
    ], {stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], env});
    const closed = new Promise(resolve => child.once('close', resolve));
    const {send, errors, stop} = channel(child);
    const startup = setTimeout(() => stop('startup timeout'), 20000);
    try {
        const {targetInfos} = await send('Target.getTargets');
        const page = targetInfos.find(t => t.type === 'page') || await send('Target.createTarget', {url:'about:blank'});
        const {sessionId} = await send('Target.attachToTarget', {targetId: page.targetId, flatten: true});
        clearTimeout(startup);
        const call = (method, params) => send(method, params, sessionId);
        async function script(expression) {
            const r = await call('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true, userGesture:true});
            if (r.exceptionDetails) throw r.exceptionDetails;
            return r.result.value;
        }
        await test({call,script,errors});
        assert.deepEqual(errors, []);
    } finally {
        clearTimeout(startup);
        // Let Chrome flush its profile and stop its utility processes before
        // removing Default/. Killing only the parent can race their final writes.
        send('Browser.close').catch(() => child.kill('SIGTERM'));
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
        await closed;
        clearTimeout(timer);
        await fs.promises.rm(profile, {force:true, recursive:true, maxRetries:10, retryDelay:150});
    }
}
