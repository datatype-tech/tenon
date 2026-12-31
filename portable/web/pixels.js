/** ImageData cannot alias a SharedArrayBuffer. Copy only for shared players.
 * Never keep a typed array across a Wasm memory growth or a canvas resize. */
const views = new WeakMap();
export function pixels(ctx,buffer,ptr,w,h) {
    const data = new Uint8ClampedArray(buffer,ptr,w*h*4);
    const copy = !(buffer instanceof ArrayBuffer);
    /** The final page still owns each canvas context. Key the cache by
     * memory instead so an ended session can collect even the last ImageData. */
    let contexts = views.get(buffer);
    if (!contexts) views.set(buffer,contexts=new WeakMap());
    let view = contexts.get(ctx);
    if (!view || view.width!==w || view.height!==h || (!copy &&
            (view.data.buffer!==buffer || view.data.byteOffset!==ptr))) {
        view = copy ? new ImageData(w,h) : new ImageData(data,w,h);
        contexts.set(ctx,view);
    }
    if (copy) view.data.set(data);
    ctx.putImageData(view,0,0);
}
