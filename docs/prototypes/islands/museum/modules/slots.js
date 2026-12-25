export async function loadSlots() {
  const response = await fetch(new URL("../data/场次.json", import.meta.url));
  if (!response.ok) throw new Error("无法读取展馆场次");
  return response.json();
}
