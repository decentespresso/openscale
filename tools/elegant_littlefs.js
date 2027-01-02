async function uploadAppFiles(file) {
  const blockSize = 8192;
  const input = document.getElementById("fileInput");
  input.value = "";
  if (file.size !== 0x180000 || await file.slice(8, 16).text() !== "littlefs") {
    alert("Choose the OpenScale littlefs.bin file, not firmware.bin.");
    return;
  }
  if (!confirm("Replace all app files on the scale? Only use a file you trust. This cannot be undone. If interrupted, return to /update and upload again.")) return;

  B("uploadColumn");
  B("settingsColumn");
  v("progressColumn");
  const progress = document.getElementById("progressBar");
  let failure = "Could not start. Check that this build supports LittleFS and no update is running.";
  try {
    const hash = await D(file);
    const start = await fetch("/ota/littlefs/start", {
      method: "POST",
      headers: {
        "X-HDS-Confirm": "replace-app-files",
        "X-HDS-Size": String(file.size),
        "X-HDS-MD5": hash,
      },
    });
    if (start.status !== 200) throw new Error();
    const headers = { "X-HDS-Upload": await start.text() };
    w("Check code " + hash.slice(0, 6) + " on the scale. Hold Square to confirm or press Circle to cancel.");
    failure = "Not confirmed. Check the scale and try again.";
    let offset = 0;
    for (;;) {
      const status = await fetch("/ota/littlefs/status", { headers, cache: "no-store" });
      if (status.status === 202) {
        await new Promise(resolve => setTimeout(resolve, offset ? 40 : 250));
        continue;
      }
      if (status.status === 201 && offset === file.size) break;
      if (status.status !== 200 || offset >= file.size || await status.text() !== String(offset)) {
        throw new Error();
      }
      w("Replacing app files");
      failure = "Update not confirmed. Wait for the scale to restart, then return to /update and retry with a trusted littlefs.bin.";
      const result = await fetch("/ota/littlefs/block", {
        method: "POST",
        headers: { ...headers, "X-HDS-Offset": String(offset), "Content-Type": "application/octet-stream" },
        body: file.slice(offset, offset + blockSize),
      });
      if (result.status !== 202) throw new Error();
      offset += blockSize;
      const percent = Math.floor(offset * 99 / file.size) + "%";
      progress.style.width = percent;
      progress.textContent = percent;
    }
    B("progressColumn");
    v("successColumn");
  } catch {
    B("progressColumn");
    v("errorColumn");
    E("App files");
    T(failure);
  }
}
