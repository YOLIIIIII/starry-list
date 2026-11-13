/* global window, document */
const invoke = window.__TAURI__.core.invoke;
const $ = (id) => document.getElementById(id);
async function refresh() {
  const m = await invoke("model");
  $("task").textContent = `${m.done ? "✓ " : "○ "}${m.text || "测试任务"}`;
  $("text").value = m.text;
  $("done").checked = m.done;
}
for (const action of ["enter", "normal", "exit"])
  $(action).onclick = async () => {
    try {
      $("error").textContent = "";
      $("state").textContent = JSON.stringify(
        await invoke("host_action", { action }),
        null,
        2,
      );
    } catch (e) {
      $("error").textContent = String(e);
    }
  };
$("save").onclick = async () => {
  const m = await invoke("save", {
    text: $("text").value,
    done: $("done").checked,
  });
  $("saved").textContent = `已保存 #${m.revision}`;
  await refresh();
};
refresh().catch((e) => {
  $("error").textContent = String(e);
});
// Read back actual mode after the external rescue/watchdog; never overwrite a draft.
window.setInterval(() => {
  invoke("host_action", { action: "status" })
    .then((v) => {
      $("state").textContent = JSON.stringify(v, null, 2);
    })
    .catch((e) => {
      $("error").textContent = String(e);
    });
}, 1000);
