/* global window, document */
const invoke = window.__TAURI__.core.invoke;
let count = 0;
document.querySelector("#counter").onclick = (e) => {
  e.target.textContent = String(++count);
};
document.querySelector("#exit").onclick = () => invoke("end");
void invoke("sample", { stage: "ui-ready" }).then((v) => {
  document.querySelector("#output").textContent = JSON.stringify(v, null, 2);
});
