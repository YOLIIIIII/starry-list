/* global document, window */
const invoke = window.__TAURI__.core.invoke;
for (const action of ["enter", "normal"])
  document.querySelector("#" + action).onclick = () =>
    invoke("host_action", { action, origin: "ui-button" })
      .then((v) => {
        document.querySelector("#state").textContent = JSON.stringify(
          v,
          null,
          2,
        );
      })
      .catch((e) => {
        document.querySelector("#state").textContent = String(e);
      });
document.querySelector("#exit").onclick = () => invoke("end");
