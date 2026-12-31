/** Each instance shares only linear memory. No worker owns I/O, the allocator,
 * or Bid's event loop. An unexpected host import fails the job immediately. */
let instance, id, stride;
onmessage = async ({data}) => {
    try {
        if (data.module) {
            const imports = {env:{memory:data.memory}};
            for (const entry of WebAssembly.Module.imports(data.module)) {
                if (entry.kind !== 'function') continue;
                const group = imports[entry.module] ??= {};
                group[entry.name] = () => { throw Error('Unexpected ray worker import '+entry.name); };
            }
            instance = (await WebAssembly.instantiate(data.module, imports)).exports;
            instance.__stack_pointer.value = data.stack;
            id = data.id;
            stride = data.stride;
        } else {
            const slice = data.photo ? instance.tenon_photo_rows : instance.tenon_trace_rows;
            slice(id,stride,data.count);
        }
        postMessage({done:true});
    } catch (error) { postMessage({error:error.message}); }
};
