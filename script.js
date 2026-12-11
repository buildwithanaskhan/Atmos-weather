const DEFAULT_PLACE = { name: "Karachi", country: "Pakistan", lat: 24.8607, lon: 67.0011 };

const state = {
  place: loadPlace(),
  unit: "C",
  data: null,
  selectedYear: null,
  requestId: 0,
  searchId: 0,
};

const $ = (id) => document.getElementById(id);
const el = {
  app: $("app"),
  search: $("searchInput"), suggestions: $("suggestions"),
  status: $("status"), statusText: $("statusText"), retry: $("retryBtn"),
  date: $("date"), city: $("city"), temp: $("temp"),
  condition: $("condition"), feels: $("feels"),
  humidity: $("humidity"), wind: $("wind"), uv: $("uv"), sunset: $("sunset"),
  tmTitle: $("tmTitle"), tmRows: $("tmRows"), tmInsight: $("tmInsight"),
  forecast: $("forecastList"),
  unitBtns: document.querySelectorAll(".unit-toggle__btn"),
};

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const WEEKDAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

const toF = (c) => (c * 9) / 5 + 32;

function fmtTemp(c) {
  if (c == null || Number.isNaN(c)) return "--°";
  return `${Math.round(state.unit === "C" ? c : toF(c))}°`;
}

function fmtWind(kmh) {
  if (kmh == null) return "--";
  return state.unit === "C" ? `${Math.round(kmh)} km/h` : `${Math.round(kmh * 0.621371)} mph`;
}

function loadPlace() {
  try {
    const saved = JSON.parse(localStorage.getItem("atmos-place"));
    return saved && saved.name ? saved : DEFAULT_PLACE;
  } catch {
    return DEFAULT_PLACE;
  }
}

function setStatus(message, { error = false, retry = false } = {}) {
  el.status.hidden = !message;
  el.statusText.textContent = message || "";
  el.status.classList.toggle("is-error", error);
  el.retry.hidden = !retry;
}

function describeCode(code) {
  if (code === 0) return { label: "Clear sky", icon: "sun" };
  if (code <= 2) return { label: "Partly cloudy", icon: "sun" };
  if (code === 3) return { label: "Overcast", icon: "cloud" };
  if (code === 45 || code === 48) return { label: "Foggy", icon: "cloud" };
  if (code >= 51 && code <= 57) return { label: "Drizzle", icon: "rain" };
  if (code >= 61 && code <= 67) return { label: "Rain", icon: "rain" };
  if (code >= 71 && code <= 77) return { label: "Snow", icon: "cloud" };
  if (code >= 80 && code <= 82) return { label: "Rain showers", icon: "rain" };
  if (code >= 85 && code <= 86) return { label: "Snow showers", icon: "cloud" };
  if (code >= 95) return { label: "Thunderstorm", icon: "rain" };
  return { label: "Cloudy", icon: "cloud" };
}

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json();
}

function fetchForecast({ lat, lon }) {
  const url = "https://api.open-meteo.com/v1/forecast" +
    `?latitude=${lat}&longitude=${lon}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,uv_index" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunset" +
    "&forecast_days=7&timezone=auto";
  return getJSON(url);
}

async function fetchHistory({ lat, lon }, nowLocal) {
  const [datePart, timePart] = nowLocal.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const hour = Number(timePart.slice(0, 2));

  const years = [];
  for (let y = year - 5; y < year; y++) years.push(y);

  return Promise.all(years.map(async (y) => {
    const d = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const url = "https://archive-api.open-meteo.com/v1/archive" +
      `?latitude=${lat}&longitude=${lon}&start_date=${d}&end_date=${d}` +
      "&hourly=temperature_2m&timezone=auto";
    const json = await getJSON(url);
    const temp = json.hourly.temperature_2m[hour];
    if (temp == null) throw new Error("Missing historical value");
    return { year: y, temp };
  }));
}

async function loadWeather() {
  const id = ++state.requestId;
  el.app.classList.add("is-loading");
  setStatus("Loading weather…");

  let forecast;
  try {
    forecast = await fetchForecast(state.place);
  } catch (err) {
    if (id !== state.requestId) return;
    el.app.classList.remove("is-loading");
    setStatus("Couldn’t load the weather. Check your connection and try again.", { error: true, retry: true });
    return;
  }
  if (id !== state.requestId) return;

  state.data = { place: state.place, forecast, history: undefined };
  state.selectedYear = null;
  el.app.classList.remove("is-loading");
  setStatus("");
  render(true);

  try {
    const history = await fetchHistory(state.place, forecast.current.time);
    if (id !== state.requestId) return;
    state.data.history = history;
  } catch (err) {
    if (id !== state.requestId) return;
    state.data.history = null;
  }
  renderTimeMachine(true);
}

function render(animate) {
  const { forecast, place } = state.data;
  const cur = forecast.current;
  const daily = forecast.daily;
  const now = new Date(cur.time);

  el.date.textContent = `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  el.city.textContent = place.name;
  el.search.value = place.country ? `${place.name}, ${place.country}` : place.name;

  el.temp.textContent = fmtTemp(cur.temperature_2m);
  el.condition.textContent = describeCode(cur.weather_code).label;
  el.feels.textContent =
    `Feels like ${fmtTemp(cur.apparent_temperature)} · H ${fmtTemp(daily.temperature_2m_max[0])} L ${fmtTemp(daily.temperature_2m_min[0])}`;

  el.humidity.textContent = `${Math.round(cur.relative_humidity_2m)}%`;
  el.wind.textContent = fmtWind(cur.wind_speed_10m);
  el.uv.textContent = cur.uv_index == null ? "--" : Math.round(cur.uv_index);
  el.sunset.textContent = daily.sunset[0].slice(11, 16);

  renderForecast(daily);
  renderTimeMachine(animate);
}

function renderTimeMachine(animate) {
  const { forecast, history } = state.data;
  const now = new Date(forecast.current.time);
  const currentTemp = forecast.current.temperature_2m;

  el.tmTitle.textContent = `${now.getDate()} ${MONTHS[now.getMonth()]}, through the years`;

  if (history === undefined) {
    el.tmRows.innerHTML = skeletonRows();
    el.tmInsight.textContent = "Loading history…";
    return;
  }

  if (history === null) {
    el.tmRows.innerHTML = `<li class="tm-empty">Historical data isn’t available for this location right now.</li>`;
    el.tmInsight.textContent = "Switch city or try again in a moment.";
    return;
  }

  const rows = [...history, { year: now.getFullYear(), temp: currentTemp, current: true }];
  const temps = rows.map((r) => r.temp);
  const lo = Math.min(...temps) - 10;
  const hi = Math.max(...temps) + 2;

  el.tmRows.innerHTML = rows.map((r) => {
    const width = ((r.temp - lo) / (hi - lo)) * 100;
    const classes = ["tm-row", r.current ? "is-current" : "", r.year === state.selectedYear ? "is-selected" : ""].join(" ");
    return `
      <li>
        <button type="button" class="${classes}" data-year="${r.year}" ${r.current ? "disabled" : ""}
                aria-label="${r.year}: ${fmtTemp(r.temp)}">
          <span class="tm-row__year">${r.year}</span>
          <span class="tm-row__track"><span class="tm-row__fill" style="width:${animate ? 0 : width}%" data-w="${width}"></span></span>
          <span class="tm-row__temp">${fmtTemp(r.temp)}</span>
        </button>
      </li>`;
  }).join("");

  if (animate) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.tmRows.querySelectorAll(".tm-row__fill").forEach((bar) => (bar.style.width = bar.dataset.w + "%"));
    }));
  }

  updateInsight();
}

function skeletonRows() {
  const year = new Date().getFullYear();
  let html = "";
  for (let i = 5; i >= 0; i--) {
    html += `
      <li>
        <div class="tm-row">
          <span class="tm-row__year">${year - i}</span>
          <span class="tm-row__track"><span class="tm-row__fill" style="width:55%"></span></span>
          <span class="tm-row__temp">--°</span>
        </div>
      </li>`;
  }
  return html;
}

function describeDiff(diffC, subject) {
  const diff = state.unit === "C" ? diffC : diffC * 1.8;
  if (Math.abs(diff) < 0.3) return `${subject} <strong>about the same</strong>`;
  return `${subject} <strong>${Math.abs(diff).toFixed(1)}° ${diff > 0 ? "warmer" : "cooler"}</strong>`;
}

function updateInsight() {
  const { forecast, history } = state.data;
  if (!history) return;
  const currentTemp = forecast.current.temperature_2m;

  if (state.selectedYear) {
    const row = history.find((r) => r.year === state.selectedYear);
    if (row) {
      el.tmInsight.innerHTML =
        `${describeDiff(row.temp - currentTemp, `In ${row.year} it was`)} than today at this hour.`;
      return;
    }
  }

  const avg = history.reduce((sum, r) => sum + r.temp, 0) / history.length;
  const diff = currentTemp - avg;
  el.tmInsight.innerHTML = Math.abs(diff) < 0.3
    ? `Today is <strong>right on</strong> the 5-year average for this date.`
    : `${describeDiff(diff, "Today runs")} than the 5-year average for this date.`;
}

function renderForecast(daily) {
  el.forecast.innerHTML = daily.time.map((iso, i) => {
    const d = new Date(iso + "T12:00");
    const info = describeCode(daily.weather_code[i]);
    return `
      <div class="day">
        <span class="day__name">${WEEKDAYS[d.getDay()].slice(0, 3)}</span>
        <span class="day__icon is-${info.icon}" title="${info.label}" role="img" aria-label="${info.label}"></span>
        <span class="day__hi">${fmtTemp(daily.temperature_2m_max[i])}</span>
        <span class="day__lo">${fmtTemp(daily.temperature_2m_min[i])}</span>
      </div>`;
  }).join("");
}

function renderForecastSkeleton() {
  el.forecast.innerHTML = Array.from({ length: 7 }, () => `
    <div class="day">
      <span class="day__name">---</span>
      <span class="day__icon"></span>
      <span class="day__hi">--°</span>
      <span class="day__lo">--°</span>
    </div>`).join("");
}

el.tmRows.addEventListener("click", (e) => {
  const btn = e.target.closest(".tm-row[data-year]");
  if (!btn || btn.disabled || !state.data || !state.data.history) return;
  const year = Number(btn.dataset.year);
  state.selectedYear = state.selectedYear === year ? null : year;
  el.tmRows.querySelectorAll(".tm-row").forEach((row) =>
    row.classList.toggle("is-selected", Number(row.dataset.year) === state.selectedYear)
  );
  updateInsight();
});

let debounceTimer;

el.search.addEventListener("input", () => {
  clearTimeout(debounceTimer);
  const query = el.search.value.trim();
  if (query.length < 2) return hideSuggestions();
  debounceTimer = setTimeout(() => searchCities(query), 300);
});

el.search.addEventListener("focus", () => el.search.select());

el.search.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(debounceTimer);
    const query = el.search.value.trim();
    if (query.length < 2) {
      setStatus("Type at least 2 letters to search for a city.", { error: true });
      return;
    }
    searchCities(query, true);
  }
  if (e.key === "Escape") hideSuggestions();
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".search")) hideSuggestions();
});

async function searchCities(query, pickFirst = false) {
  const id = ++state.searchId;
  try {
    const name = query.split(",")[0].trim();
    const json = await getJSON(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=5&language=en`
    );
    if (id !== state.searchId) return;
    const results = json.results || [];

    if (!results.length) {
      showNoResults();
      if (pickFirst) setStatus(`No city found for “${name}”. Check the spelling and try again.`, { error: true });
      return;
    }
    if (pickFirst) return choosePlace(results[0]);
    showSuggestions(results);
  } catch (err) {
    if (id !== state.searchId) return;
    hideSuggestions();
    setStatus("City search is unavailable right now. Check your connection.", { error: true });
  }
}

function showSuggestions(results) {
  el.suggestions.innerHTML = results.map((r, i) =>
    `<li data-i="${i}">${r.name}<small>${[r.admin1, r.country].filter(Boolean).join(", ")}</small></li>`
  ).join("");
  el.suggestions.hidden = false;
  el.suggestions.querySelectorAll("li").forEach((li) =>
    li.addEventListener("click", () => choosePlace(results[li.dataset.i]))
  );
}

function showNoResults() {
  el.suggestions.innerHTML = `<li class="is-empty">No matching city found</li>`;
  el.suggestions.hidden = false;
}

function hideSuggestions() {
  el.suggestions.hidden = true;
}

function choosePlace(r) {
  state.place = { name: r.name, country: r.country || "", lat: r.latitude, lon: r.longitude };
  try {
    localStorage.setItem("atmos-place", JSON.stringify(state.place));
  } catch {}
  hideSuggestions();
  el.search.blur();
  loadWeather();
}

el.unitBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.unit = btn.dataset.unit;
    el.unitBtns.forEach((b) => {
      const active = b === btn;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    if (state.data) render(false);
  });
});

el.retry.addEventListener("click", loadWeather);

renderForecastSkeleton();
el.tmRows.innerHTML = skeletonRows();
loadWeather();