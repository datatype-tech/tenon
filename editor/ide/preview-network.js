/** Module-local override for the Web runtime in a multiplayer preview only. */
async function fetch(url, options) {
    const target = new URL(url, location.href)
    const peer = new URLSearchParams(location.search).get('peer')
    if (target.pathname !== '/room' || !/^[1-4]$/.test(peer)) throw Error('多人试玩仅允许访问本机会话 /room')
    const result = await globalThis.fetch(new URL('./__room/' + peer, import.meta.url), options)
    if (result.status === 204) throw TypeError('模拟丢包')
    return result
}
