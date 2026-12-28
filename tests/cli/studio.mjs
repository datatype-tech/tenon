import assert from "node:assert/strict";
import {setTimeout as wait} from "node:timers/promises";
import {browser} from "../portable/chrome.mjs";

await browser(false, async ({call, script, errors}) => {
    const size = (width, height) => call("Emulation.setDeviceMetricsOverride",
        {width, height, mobile: width < 600, deviceScaleFactor: 1});
    const click = selector => script("document.querySelector(" + JSON.stringify(selector) + ").click()");
    async function until(expression) {
        for (let attempt = 0; attempt < 300; ++attempt) {
            if (await script(expression)) return;
            assert.deepEqual(errors, []);
            await wait(100);
        }
        throw Error("Timed out waiting for " + expression + "\n" + await script("document.body.innerText"));
    }
    await call("Page.enable");
    await call("Runtime.enable");
    await size(1280, 870);
    await call("Page.navigate", {url: process.argv[2]});
    await until('document.getElementById("cover")?.naturalWidth > 0');
    assert.equal(await script('document.querySelector("#title").textContent'), "午后 Game");
    assert.equal(await script('document.querySelector("#empty").hidden'), false);
    assert.equal(await script('document.querySelector("#reimport").hidden'), false);
    await click("#reimport");
    await until('document.querySelector("#log").textContent.includes("0 updated") && !document.querySelector("#reimport").disabled');
    await size(350, 820);
    await click("#move-open");
    await until('!document.querySelector("#move-source").disabled && document.querySelector("#move-source").options.length >= 3');
    await script("const from = document.querySelector('#move-source'), dest = document.querySelector('#move-dest');" +
        "from.value='assets/gen/Leaf.tvt'; from.dispatchEvent(new Event('change'));" +
        "dest.value='assets/植物/Leaf.tvt'; dest.dispatchEvent(new Event('input'));");
    assert.equal(await script('document.querySelector("#move-confirm").disabled'), true);
    await click("#move-check");
    await until('!document.querySelector("#move-confirm").disabled');
    assert.ok(await script('document.querySelector("#move-files").textContent.includes("tenon.imports")'));
    assert.ok(await script('document.querySelector("#move").scrollWidth <= document.querySelector("#move").clientWidth'));
    await script("dest.value='assets/植物/Green.tvt'; dest.dispatchEvent(new Event('input'));");
    assert.equal(await script('document.querySelector("#move-confirm").disabled'), true);
    await click("#move-check");
    await until('!document.querySelector("#move-confirm").disabled');
    await click("#move-confirm");
    await until('document.querySelector("#move-note").textContent.includes("已移动到 assets/植物/Green.tvt")');
    await script("from.value='assets/植物'; from.dispatchEvent(new Event('change'));" +
        "dest.value='assets/花园/绿叶'; dest.dispatchEvent(new Event('input'));");
    await click("#move-check");
    await until('!document.querySelector("#move-confirm").disabled');
    assert.match(await script('document.querySelector("#move-note").textContent'), /目录内 1 个文件/);
    await click("#move-confirm");
    await until('document.querySelector("#move-note").textContent.includes("已移动到 assets/花园/绿叶")');
    assert.equal(await script('from.value'), "assets/花园/绿叶");
    assert.ok(await script('[...from.options].some(item => item.value === "assets/花园/绿叶/Green.tvt")'));
    await click("#move-close");
    await size(1280, 870);
    await click("input[value=video]");
    assert.equal(await script('document.querySelector("#movie").disabled'), false);
    assert.equal(await script('document.querySelector("[name=tape]").options[1].text'), "记录.tnr");
    assert.match(await script('document.querySelector("#duration").textContent'), /5\.00/);
    await script('document.querySelector("[name=frames]").value = "0"');
    assert.equal(await script('document.querySelector("#build").checkValidity()'), false);
    await size(350, 820);
    assert.equal(await script("document.documentElement.scrollWidth"), 350);
    await click("input[value=debug]");
    assert.equal(await script('document.querySelector("[name=frames]").value'), "6");
    assert.equal(await script('document.querySelector("[name=format]").disabled'), true);
    assert.equal(await script('document.querySelector("[name=shutter]").value'), "0");
    assert.equal(await script("document.documentElement.scrollWidth"), 350);
    await click("input[value=video]");
    assert.equal(await script('document.querySelector("[name=frames]").value'), "0");
    assert.equal(await script('document.querySelector("[name=format]").disabled'), false);
    await click("input[value=linux]");
    assert.equal(await script('document.querySelector("#build").checkValidity()'), true);
    assert.equal(await script('document.querySelector("[name=linux]").value'), "linux");
    await click("#check");
    // A previous API check already completed with the same target. Wait
    // for this submission to release the form before starting another job.
    await until('!document.querySelector("#build-now").disabled');
    await until('document.querySelector("#log").textContent.includes("--target linux")');
    await until('document.querySelector("#process").dataset.state === "done"');
    await click("input[value=all]");
    await click("#build-now");
    await until('!document.querySelector("#cancel").hidden');
    await click("#cancel");
    await until('document.querySelector("#process").dataset.state === "cancelled"');
    assert.equal(await script('document.querySelector("#build-now").disabled'), false);
    assert.equal(await script('document.querySelector("#feedback").hidden'), true);
});
