const unit = document.querySelector("#unit");
const range = document.querySelector("#years");
const plot = document.querySelector(".plot");
const years = plot ? JSON.parse(plot.dataset.years) : [];
const readings = document.querySelectorAll("[data-celsius]");

function temperature(value, difference = false) {
    const converted = unit.value === "F" ? value * 1.8 + (difference ? 0 : 32) : value;
    return Math.round(converted * 10) / 10 + "°";
}

function updateUnits() {
    readings.forEach(node => {
        if (node.dataset.celsius === "") return;
        const output = node.querySelector("strong, td") ?? node;
        const suffix = node.hasAttribute("data-degrees-only") ? "" : unit.value;
        output.textContent = temperature(Number(node.dataset.celsius), node.hasAttribute("data-difference")) + suffix;
    });
    if (plot) updateHistory();
}

function updateHistory() {
    const entries = years.slice(0, Number(range.value)).reverse();
    const values = entries.filter(entry => entry.temperature !== null);
    const sorted = values.toSorted((a, b) => a.temperature - b.temperature);
    const low = sorted.at(0)?.temperature;
    const high = sorted.at(-1)?.temperature;

    document.querySelectorAll(".extreme").forEach((panel, index) => {
        const value = index === 0 ? high : low;
        panel.querySelector("strong").textContent = value == null ? "—" : temperature(value) + unit.value;
        panel.querySelector("p").textContent = values.filter(item => item.temperature === value)
            .map(item => item.year).join(", ");
    });

    drawChart(entries, low, high);
}

function drawChart(entries, low, high) {
    const svg = plot.querySelector("svg");
    const layer = svg.querySelector("g");
    const width = plot.clientWidth;
    const height = plot.clientHeight;
    const font = parseFloat(getComputedStyle(plot).fontSize);
    const margin = Math.min(width * .09, font * 2.5);
    const baseline = height - font * 1.8;
    const top = baseline * .35;
    const bottom = baseline - font * 1.25;
    layer.replaceChildren();
    svg.setAttribute("aria-label", entries.map(({ year, temperature: value }) =>
        year + ": " + (value === null ? "Unavailable" : temperature(value) + unit.value)
    ).join(", "));

    function add(tag, attributes, content) {
        const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        if (content !== undefined) node.textContent = content;
        layer.append(node);
    }

    for (let i = 0; i <= 4; i++) {
        const y = 1 + i * (baseline - 1) / 4;
        add("line", { x1: 0, x2: width, y1: y, y2: y });
    }

    const points = entries.map(({ year, temperature: value }, i) => {
        const x = entries.length === 1 ? width / 2 : margin + i * (width - 2 * margin) / (entries.length - 1);
        add("text", { x, y: height - font * .25, class: "year" }, year);
        if (value === null) {
            add("text", { x, y: baseline / 2 }, "—");
            return null;
        }
        const fraction = high === low ? .5 : (value - low) / (high - low);
        return { x, y: bottom - fraction * (bottom - top), value };
    });

    // Keep the curve smooth and flatten it at local extrema.
    function slope(index) {
        const before = points[index - 1];
        const after = points[index + 1];
        const y = points[index].y;
        if (!before) return after.y - y;
        if (!after) return y - before.y;
        const a = y - before.y;
        const b = after.y - y;
        return a * b > 0 ? 2 * a * b / (a + b) : 0;
    }

    // Leave gaps where an observation is missing.
    let path = "";
    let start;
    points.forEach((point, index) => {
        if (!point) return;
        const { x, y } = point;
        const prev = points[index - 1];
        if (!prev) {
            start = x;
            path = `M${x} ${y}`;
        } else {
            const dx = (x - prev.x) / 3;
            const y1 = prev.y + slope(index - 1) / 3;
            const y2 = y - slope(index) / 3;
            path += ` C${prev.x + dx} ${y1} ${x - dx} ${y2} ${x} ${y}`;
        }
        if (prev && !points[index + 1]) {
            add("path", { d: path + ` V${baseline} H${start} Z`, class: "shade" });
            add("path", { d: path, class: "curve" });
        }
    });
    points.forEach((point, index) => {
        if (!point) return;
        const { x, y, value } = point;
        const last = index === points.length - 1;
        add("circle", { cx: x, cy: y, r: font * (last ? .45 : .29), class: last ? "latest" : "" });
        add("text", { x, y: y - font * 1.05 }, temperature(value));
    });
}

try {
    if (localStorage.getItem("temperatureUnit") === "F") unit.value = "F";
} catch { /* Storage can be disabled in private browsing. */ }
unit.addEventListener("change", () => {
    updateUnits();
    try { localStorage.setItem("temperatureUnit", unit.value); } catch { /* Use the page setting. */ }
});
updateUnits();
if (plot) {
    range.addEventListener("change", updateHistory);
    new ResizeObserver(updateHistory).observe(plot);
}
