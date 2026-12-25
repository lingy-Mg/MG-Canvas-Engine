const result = document.getElementById("result");
const capacity = location.protocol === "file:"
  ? Promise.resolve({})
  : import("./modules/slots.js").then(module => module.loadSlots());
for (const slot of document.querySelectorAll("button")) {
  slot.addEventListener("click", async () => {
    const counts = await capacity;
    for (const other of document.querySelectorAll("button")) {
      other.setAttribute("aria-pressed", String(other === slot));
    }
    const count = counts[slot.textContent];
    result.textContent = "已选 " + slot.textContent + " 场次" +
      (count ? "，余 " + count + " 席" : "") + "，仅作演示。";
  });
}
