const count = document.querySelector("#people")
mgCanvas.on("add", step => {
  count.value = Number(count.value) + step
  mgCanvas.emit("count", { people: Number(count.value) })
})
mgCanvas.on("reply", message => {
  document.querySelector("#reply").textContent = message
})
