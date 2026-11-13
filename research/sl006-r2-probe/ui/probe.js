/* global window, document */
const invoke = window.__TAURI__.core.invoke;
document.querySelector("#identity").textContent =
  window.__TAURI__.window.getCurrentWindow().label;
const sample = async (stage) => {
  document.querySelector("#output").textContent = JSON.stringify(
    await invoke("sample", { stage }),
    null,
    2,
  );
};
document.querySelector("#before").onclick = () =>
  sample("manual-before-two-win-d");
document.querySelector("#after").onclick = () =>
  sample("manual-after-two-win-d");
document.querySelector("#snapshot").onclick = () => sample("manual-snapshot");
document.querySelector("#exit").onclick = () => invoke("end");
let count = 0;
document.querySelector("#counter").onclick = (e) => {
  e.target.textContent = String(++count);
};
void sample("ui-ready");
