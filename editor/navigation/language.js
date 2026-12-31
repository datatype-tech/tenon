/** Localize the inspector shell before loading any project text or user-defined links.
 * The standalone document supports the same lang query as the embedded panel.
 */
const navEnglish = new URLSearchParams(globalThis.location?.search).get("lang") === "en";
const navText = (zh, en) => navEnglish ? en : zh;

function localizeNav(root) {
    if (!navEnglish) return;
    if (!studio) document.documentElement.lang = "en";
    const phrases = new Map([
        ["导航检查器", "Navigation inspector"], ["撤销", "Undo"], ["保存查询", "Save query"],
        ["导出网格", "Export mesh"], ["导航示意图", "Navigation map"],
        ["选择导航面以更换起终点，拖拽平移，滚轮或双指缩放", "Pick a face to move an endpoint. Drag to pan, scroll or pinch to zoom."],
        ["俯视", "Top"], ["旋转视图", "Rotate"], ["缩小", "Zoom out"], ["放大", "Zoom in"],
        ["恢复视图", "Reset view"], ["路径", "Route"], ["特殊连接", "Off-mesh links"], ["封闭", "Blocked"],
        ["路径分析", "Route analysis"], ["正在计算", "Solving"], ["长度 · m", "Length · m"],
        ["通行代价", "Cost"], ["展开面数", "Expanded"], ["拾取模式", "Pick mode"],
        ["交换起终点 ⇅", "Swap ⇅"], ["起点 A", "Start A"], ["终点 B", "End B"], ["面代价", "Cost"],
        ["面代价 · 0 表示封路", "Face cost · 0 blocks travel"], ["通行宽度 · m", "Clearance · m"],
        ["吸附高度 · m", "Snap height · m"], ["＋ 连接 A 和 B", "＋ Link A to B"],
        ["开关只影响本次查询，增删连接会写入导出的网格。", "Toggles affect this query. Added or removed links are saved on export."],
        ["开关只影响本次查询，增删连接会更新当前文档。", "Toggles affect this query. Adding or removing links updates the document."],
        ["障碍", "Blocker"], ["选择障碍", "Select obstacle"], ["新建障碍", "New obstacle"],
        ["移除", "Remove"], ["形状", "Shape"], ["箱体", "Box"], ["圆柱", "Cylinder"],
        ["高度 · m", "Height · m"], ["宽 · m", "Width · m"], ["深 · m", "Depth · m"], ["旋转 · °", "Yaw · °"],
        ["半径 · m", "Radius · m"], ["角色半径 · m", "Agent radius · m"], ["角色高度 · m", "Agent height · m"],
        ["动作名", "Action"], ["例如 Lift", "e.g. Lift"], ["最大宽度", "Max width"], ["附加代价", "Extra cost"],
        ["双向", "Two-way"], ["取消", "Cancel"], ["创建", "Create"], ["路径明细", "Waypoints"]
    ]);
    for (const element of root.querySelectorAll("*")) {
        if (element.matches("script,style")) continue;
        for (const key of ["title", "aria-label", "placeholder"]) {
            const text = phrases.get(element.getAttribute(key));
            if (text) element.setAttribute(key, text);
        }
        for (const node of element.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE) continue;
            const phrase = node.data.trim();
            if (phrases.has(phrase)) node.data = node.data.replace(phrase, phrases.get(phrase));
        }
    }
}
