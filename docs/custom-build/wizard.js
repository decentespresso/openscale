const start = document.querySelector("#start-wizard");
const steps = [
  ["firmware-heading", "Keep the recommended stable version for everyday use. Choose WiFi if your scale has a Custom Build menu. Otherwise, choose USB. The main version is for testing only."],
  ["plugins-heading", "Choose the extras you want to keep on your scale. Select a picture to see a larger example. A custom version may not include everything in the official software."],
  ["features-heading", "You can leave these settings alone. If a box is locked, the note below it tells you which choice needs it."],
  ["summary-heading", "Check your choices. Prepare the software if needed, then wait for Ready."],
  ["fleet-heading", "Keep your recovery key safe. Add your scale once, then choose the saved software and the scale. After assigning it, keep your scale on USB power, open Custom Build and hold Square to install."]
].map(([id, description], index) => {
  const heading = document.getElementById(id);
  const number = document.createElement("span");
  number.className = "wizard-step-number";
  number.textContent = `Step ${index + 1}`;
  if (index < 4) heading.prepend(number);
  return {heading, description, panel: heading.closest("section.panel")};
});
const guide = document.createElement("div");
guide.id = "build-wizard";
guide.className = "wizard-guide";
guide.hidden = true;
guide.setAttribute("role", "region");
guide.setAttribute("aria-label", "Build wizard");
guide.innerHTML = `<p class="wizard-progress" tabindex="-1"></p>
  <p class="wizard-explanation"></p>
  <div class="wizard-actions">
    <button type="button" class="ghost-bordered-button" data-action="back">Back</button>
    <button type="button" class="primary-button" data-action="next">Next</button>
    <button type="button" class="ghost-button" data-action="close">Close</button>
  </div>`;
document.body.append(guide);
const progress = guide.querySelector(".wizard-progress");
const explanation = guide.querySelector(".wizard-explanation");
const back = guide.querySelector('[data-action="back"]');
const next = guide.querySelector('[data-action="next"]');
let current = -1;
const stepCount = () => document.querySelector('[name="install-method"]:checked')?.value === "usb" ? 4 : 5;
const show = index => {
  steps.forEach(step => step.panel.classList.remove("wizard-active"));
  current = Math.min(index, stepCount() - 1);
  const step = steps[current];
  step.panel.classList.add("wizard-active");
  step.panel.prepend(guide);
  guide.hidden = false;
  start.setAttribute("aria-expanded", "true");
  progress.textContent = current === 4 ? "WiFi installation" : `Step ${current + 1} of 4`;
  explanation.textContent = step.description;
  if (current === 3) explanation.textContent += stepCount() === 4
    ? " Download the ZIP, then choose it in HDS Updater."
    : " Restore access first if you already have a recovery key. Save to My scales. Saving does not install anything.";
  back.disabled = current === 0;
  next.textContent = current === stepCount() - 1 ? "Finish" : current === 3 ? "My scales" : "Next";
  progress.focus({preventScroll: true});
  guide.scrollIntoView({block: "start", behavior: "instant"});
};
const close = () => {
  current = -1;
  guide.hidden = true;
  steps.forEach(step => step.panel.classList.remove("wizard-active"));
  start.setAttribute("aria-expanded", "false");
  start.focus();
};
start.addEventListener("click", () => current < 0 ? show(0) : close());
back.addEventListener("click", () => show(current - 1));
next.addEventListener("click", () => current === stepCount() - 1 ? close() : show(current + 1));
guide.querySelector('[data-action="close"]').addEventListener("click", close);
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && current >= 0 && !document.querySelector("dialog[open]")) close();
});
document.querySelectorAll('[name="install-method"]').forEach(input => {
  input.addEventListener("change", () => {
    if (current >= 0) show(current);
  });
});
