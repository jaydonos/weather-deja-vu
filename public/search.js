const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search"
const LOOKUP_DELAY = 500


const form = document.querySelector("#weatherForm")
const searchInput = document.querySelector("#citySearch")
const suggestions = document.querySelector("#citySuggestions")
const status = document.querySelector("#searchStatus")

const hiddenFields = {
    name: form.elements.namedItem("name"),
    admin1: form.elements.namedItem("admin1"),
    country: form.elements.namedItem("country"),
    latitude: form.elements.namedItem("latitude"),
    longitude: form.elements.namedItem("longitude"),
    timezone: form.elements.namedItem("timezone")
}


// Changing state
let debounceTimer;
let activeController;
let selectedLocationReady = false;


//Parse the search text
function parseSearchText(value) {
    //Split array (Turns strings separated by commas to an array)
    const parts = value.split(",")
    for (let i = 0; i < parts.length; i++) {
        parts[i] = parts[i].trim();
    }

    return  {
        city: parts[0],
        admin1: parts[1],
        country: parts[2],
    }   
}

function clearLookupDisplay() {
    //Empty suggestions
    suggestions.replaceChildren();
    //Hide suggestions
    suggestions.hidden = true;
    //Clear status text
    status.textContent = "";
    //Remove search error-class from status
    status.classList.remove('error-class')
}

function resetLookup() {
    clearTimeout(debounceTimer)
    activeController?.abort()
    activeController = undefined
    clearLookupDisplay()
}

function showRetryMessage() {
    status.textContent = "Please try again."
    status.classList.add("error-class")
}

function normalizeCountry(country) {
    return country.toLowerCase().replace(/\s+/g, "")
}

function selectLocation(place, label) {
    resetLookup()
    searchInput.value = label

    for (const [name, field] of Object.entries(hiddenFields)) {
        field.value = String(place[name] ?? "")
    }

    selectedLocationReady = true
    form.requestSubmit()
}

async function lookupCities(query, { city, admin1, country }) {
    const controller = new AbortController()
    activeController = controller
    const isCurrentLookup = () =>
        activeController === controller && searchInput.value === query

    const url = new URL(GEOCODING_URL)
    url.searchParams.set("name", [city, admin1].filter(Boolean).join(", "))

    let data
    try {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) {
            throw new Error("City lookup failed")
        }
        data = await response.json()
    } catch {
        if (isCurrentLookup()) {
            showRetryMessage()
        }
        return
    }

    if (!isCurrentLookup()) {
        return
    }

    const results = Array.isArray(data?.results) ? data.results : []
    const matchingCities = country
        ? results.filter(place => normalizeCountry(place.country ?? "") === normalizeCountry(country))
        : results

    if (matchingCities.length === 0) {
        showRetryMessage()
        return
    }

    for (const place of matchingCities) {
        const suggestion = document.createElement("li")
        const button = document.createElement("button")
        const label = [place.name, place.admin1, place.country].filter(Boolean).join(", ")
        button.type = "button"
        button.textContent = label
        button.addEventListener("click", () => selectLocation(place, label))
        suggestion.append(button)
        suggestions.append(suggestion)
    }
    suggestions.hidden = false
}

searchInput.addEventListener("input", () => {
    resetLookup()
    selectedLocationReady = false
    for (const field of Object.values(hiddenFields)) {
        field.value = ""
    }
    const query = searchInput.value
    const search = parseSearchText(query)
    if (search.city.length >= 2) {
        debounceTimer = setTimeout(() => lookupCities(query, search), LOOKUP_DELAY)
    }
})

form.addEventListener("submit", event => {
    if (selectedLocationReady) {
        return
    }

    event.preventDefault()
    resetLookup()
    const query = searchInput.value
    const search = parseSearchText(query)
    if (search.city.length >= 2) {
        lookupCities(query, search)
    }
})
