const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const form = document.querySelector("#weatherForm");
const input = form.querySelector("#citySearch");
const clearButton = form.querySelector(".clear-search");
const suggestions = form.querySelector("#citySuggestions");
const optionTemplate = form.querySelector("#cityOption");
const status = form.querySelector("#searchStatus");

let debounceTimer;
let activeController;
let activeIndex = -1;
let submitting = false;
let matches = [];

function resetLookup() {
    clearTimeout(debounceTimer);
    activeController?.abort();
    activeIndex = -1;
    matches = [];
    input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-expanded", "false");
    suggestions.replaceChildren();
    suggestions.hidden = true;
    status.textContent = "";
    status.classList.remove("error");
}

function showRetryMessage() {
    status.textContent = "Please try again.";
    status.classList.add("error");
}

function highlight(index, scroll = false) {
    suggestions.children[activeIndex]?.setAttribute("aria-selected", "false");
    const option = suggestions.children[index];
    option.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", option.id);
    activeIndex = index;
    if (scroll) option.scrollIntoView({ block: "nearest" });
}

function selectLocation(place) {
    resetLookup();
    input.value = [place.name, place.admin1, place.country].filter(Boolean).join(", ");
    for (const field of form.querySelectorAll('input[type="hidden"]')) {
        field.value = place[field.name] ?? "";
    }
    submitting = true;
    status.textContent = "Loading weather…";
}

function renderSuggestions(places) {
    matches = places;
    places.forEach((place, index) => {
        const option = optionTemplate.content.firstElementChild.cloneNode(true);
        option.id = "city-" + index;
        option.querySelector("strong").textContent = place.name;
        option.querySelector(".place span").textContent = [place.admin1, place.country].filter(Boolean).join(", ");
        option.addEventListener("pointermove", () => highlight(index));
        option.addEventListener("mousedown", event => event.preventDefault());
        option.addEventListener("click", () => {
            highlight(index);
            form.requestSubmit();
        });
        suggestions.append(option);
    });
    suggestions.hidden = false;
    suggestions.scrollTop = 0;
    input.setAttribute("aria-expanded", "true");
    highlight(0);
}

const normalize = value => value.toLowerCase().replace(/\s+/g, "");

async function lookupCities(city, admin1, country) {
    const controller = new AbortController();
    activeController = controller;
    const url = new URL(GEOCODING_URL);
    url.searchParams.set("name", [city, admin1].filter(Boolean).join(", "));
    status.textContent = "Searching…";
    try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("City lookup failed");
        const data = await response.json();
        if (controller.signal.aborted) return;
        const results = Array.isArray(data?.results) ? data.results : [];
        const filtered = country
            ? results.filter(place => normalize(place.country ?? "") === normalize(country))
            : results;
        status.textContent = "";
        if (filtered.length) renderSuggestions(filtered);
        else showRetryMessage();
    } catch {
        if (!controller.signal.aborted) showRetryMessage();
    }
}

function search(delay) {
    resetLookup();
    clearButton.hidden = !input.value;
    const [city, admin1, country] = input.value.split(",").map(part => part.trim());
    if (city.length >= 2) {
        debounceTimer = setTimeout(() => lookupCities(city, admin1, country), delay);
    } else if (!delay) {
        status.textContent = "Enter at least two characters.";
    }
}

input.addEventListener("input", () => search(300));
input.addEventListener("keydown", event => {
    if (event.key === "Escape" && !suggestions.hidden) {
        event.preventDefault();
        resetLookup();
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const count = suggestions.childElementCount;
        if (!count) return search(0);
        const step = event.key === "ArrowDown" ? 1 : -1;
        highlight((activeIndex + step + count) % count, true);
    }
});

clearButton.addEventListener("click", () => {
    input.value = "";
    search(300);
    input.focus();
});

form.addEventListener("submit", event => {
    if (activeIndex >= 0) {
        selectLocation(matches[activeIndex]);
        return;
    }
    event.preventDefault();
    if (!submitting) search(0);
});

document.addEventListener("pointerdown", event => {
    if (!form.contains(event.target) && !submitting) resetLookup();
});
form.addEventListener("focusout", event => {
    if (event.relatedTarget && !form.contains(event.relatedTarget) && !submitting) resetLookup();
});
window.addEventListener("pageshow", event => {
    if (event.persisted) {
        submitting = false;
        resetLookup();
    }
    clearButton.hidden = !input.value;
});
