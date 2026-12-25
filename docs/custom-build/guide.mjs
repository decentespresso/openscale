const settings = {
  wifi: ["WiFi", "Connect your scale to a wireless network."],
  mdns: ["Find your scale by name", "Use a name like hds.local instead of looking up a network address."],
  webserver: ["Open your scale in a browser", "Change settings from a phone or computer on the same network."],
  websocket: ["Live weight updates", "Let web apps follow weight changes as you pour."],
  littlefs: ["Files for built-in apps", "Store the pages and files your chosen apps need on the scale."],
  "elegant-ota": ["Upload software in a browser", "Upload a firmware file without changing your apps. On supported versions, you can upload app files separately."],
  "pull-ota": ["Update from your scale", "Install saved custom software or official releases over WiFi."],
  grinder: ["Grind by weight", ""],
};

const extras = {
  "default-web-apps": {
    name: "Dashboard and weighing apps",
    description: "See live weight, save measurements and prepare doses from your phone or computer.",
    image: "dashboard.png",
    alt: "The OpenScale dashboard showing 36.4 g, a Tare button and a list of apps.",
    caption: "The dashboard with sample readings. Open it in a browser on the same WiFi network.",
  },
  "grind-by-weight": {
    name: "Grind by weight",
    description: "Stop your grinder automatically at your target dose.",
    image: "dose.jpg",
    alt: "The scale displaying a dose of 18.0 g.",
    caption: "Example dose in the scale simulator. At 18 g the scale tells the smart plug to switch off the grinder. Test with a lamp first, as described in the guide.",
  },
  "hds-drs": {
    name: "Espresso and pour-over tracking",
    description: "Track time, flow and brew ratio with SofronioDRS. Review your shot in a browser.",
    image: "shot.png",
    alt: "SofronioDRS showing weight and flow charts for a 28-second espresso shot.",
    caption: "SofronioDRS with sample readings. The charts show how weight and flow changed during the shot.",
  },
  pressensor: {
    name: "Pressure tracking",
    description: "See pressure, weight, flow and shot time together. Requires a Pressensor connected by Bluetooth.",
    image: "pressure.jpg",
    alt: "Illustration of the four readings: 8.9 bar, 32.6 g, 1.7 g/s and 24 seconds.",
    caption: "Illustration based on the Pressensor display. Pressure and weight appear above flow and time.",
    illustration: true,
  },
  "energy-menu": {
    name: "Energy saving (beta)",
    description: "Try extra display and sleep settings in the Power menu. These options are still being tested.",
    image: "energy.jpg",
    alt: "Illustration of power settings including OLED Idle and Light Sleep.",
    caption: "Illustration of the extra settings under Setup > Power. You choose which ones to turn on.",
    illustration: true,
  },
};

const installExamples = {
  wifi: {name: "Custom Build", caption: "Scale simulator: in Connections, select Custom Build, not WiFi Update."},
  usb: {name: "HDS Updater", caption: "Choose your custom ZIP file first. Then connect your scale with a USB data cable."},
};

export function displayName(id, fallback = id) {
  return extras[id]?.name || settings[id]?.[0] || fallback;
}

export function displayCatalog(catalog) {
  const present = item => ({
    ...item,
    name: displayName(item.id, item.name),
    description: extras[item.id]?.description || settings[item.id]?.[1] || item.description,
    technicalName: item.name + (item.version ? " v" + item.version : ""),
  });
  return {...catalog, features: catalog.features.map(present), plugins: catalog.plugins.map(present)};
}

export function addExample(wrapper, item) {
  const example = extras[item.id];
  if (!example) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "example";
  button.dataset.example = item.id;
  button.setAttribute("aria-label", "Enlarge example: " + item.name);
  const image = new Image();
  image.src = "examples/" + example.image;
  image.alt = example.alt;
  button.append(image);
  const caption = document.createElement("span");
  caption.textContent = example.illustration ? "Illustration" : "Example";
  button.append(caption);
  wrapper.append(button);
}

export function exampleFor(button) {
  const id = button.dataset.example;
  const example = extras[id] || installExamples[id];
  if (!example) return;
  const image = button.querySelector("img");
  return {...example, src: image.src, alt: image.alt};
}

export function showSummary(features, plugins) {
  const list = (selector, items, fallback) => {
    const names = items.length ? items.map(item => item.name) : [fallback];
    document.querySelector(selector).replaceChildren(...names.map(name => {
      const row = document.createElement("li");
      row.textContent = name;
      return row;
    }));
  };
  const options = [...plugins, ...features.filter(item => item.id === "energy-menu")];
  const connections = features.filter(item => item.id !== "energy-menu");
  list("#summary-plugins", options, "No extras selected");
  list("#resolved", connections, "None selected");
  document.querySelector("#plugin-count").textContent = options.length + " selected";
  document.querySelector("#feature-count").textContent = connections.length + " selected";
  document.querySelector("#settings-count").textContent = "Connection and update settings (" + connections.length + ")";
}

export function showInstallMethod(method, grinderNeedsWifi) {
  const wifi = method === "wifi";
  document.querySelector("#summary-method").textContent = wifi ? "WiFi" : "USB cable";
  document.querySelector("#wifi-guide").hidden = !wifi;
  document.querySelector("#usb-guide").hidden = wifi;
  document.querySelector("#install-guide summary").textContent = wifi ? "How to install over WiFi" : "How to install with USB";
  document.querySelector("#method-hint").textContent = wifi
    ? "Look for Setup > Connections > Custom Build on your scale. If it's missing, choose USB."
    : "Download a ZIP file here, then open it in HDS Updater.";
  const grinder = document.querySelector('[data-id="grind-by-weight"] .option-description');
  if (grinder) {
    const connection = grinderNeedsWifi ? "WiFi" : "Bluetooth";
    grinder.textContent = extras["grind-by-weight"].description +
      ` Requires a smart plug running the ${connection} version of Tasmota Auto Doser.`;
  }
}
