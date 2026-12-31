/** An optional project module is appended at export. Game text is always
 * assigned as text content, including when used by a custom wrapper. */
export function mount(canvas, game) {
    for (const label of document.querySelectorAll('[data-tenon-name]')) label.textContent = game;
    const title = document.title;
    document.title = !title || title==='Tenon' ? game + ' · Tenon' : title.split('{{TENON_TITLE}}').join(game);
    document.dispatchEvent(new CustomEvent('tenon-ready',{detail:{game,canvas}}));
}

/** Emitted once after all outstanding compute, display and query work. */
export function complete(canvas, result) {
    canvas.dataset.result = result;
    canvas.dataset.state = 'complete';
    const game = document.getElementById('tenon-title').textContent;
    document.dispatchEvent(new CustomEvent('tenon-complete',{detail:{game,canvas,result}}));
}

/** Keep a failed startup visible even if a final GPU submission is draining. */
export function showFailure(canvas,panel,status,english,err) {
    console.error(err);
    canvas.dataset.state = 'error';
    panel.hidden = false;
    panel.querySelector('progress').hidden = true;
    document.querySelector('#retry').hidden = false;
    status.textContent = location.protocol === 'file:' && !document.querySelector('script[src^="data:"]') ?
        (english ? 'Open this game through an HTTP server.' : '请通过本地 HTTP 服务打开游戏。') :
        (english ? 'Could not start game. ' : '游戏运行失败。') + err.message;
}
