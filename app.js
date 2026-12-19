Chart.defaults.font.size = 14;
Chart.defaults.color = "#ddd";

// -----------------------
// Dashboard state
// -----------------------

const charts = {};
const chartConfigs = {};

let expandedChart = null;
let currentChart = null;

let allData = [];
let currentData = [];

const chartOrder = [
    "online",
    "occupancy",
    "public",
    "introvert"
];

const CHART_TITLES = {
    online: "Online Population",
    occupancy: "Game Occupancy",
    public: "Public vs Private Players",
    introvert: "Introvert Index"
};

let currentRange = "7";

async function loadJSONL(url) {
  const res = await fetch(url);
  const text = await res.text();

  return text
    .split("\n")
    .filter(line => line.trim().length > 0)
    .map((line, i) => {
      try {
        return JSON.parse(line);
      } catch (e) {
        console.error("Bad JSONL line at", i, line);
        throw e;
      }
    });
}

function tsLabel(ts) {
  return new Date(ts).toLocaleString();
}

function average(arr) {

    const clean = arr.filter(v =>
        typeof v === "number" && !isNaN(v)
    );

    if (!clean.length)
        return 0;

    return clean.reduce((a, b) => a + b, 0) / clean.length;

}

function calculateTimeSummary(data) {

    const hourly = Array.from({ length: 24 }, () => []);
    const weekdays = Array.from({ length: 7 }, () => []);

    data.forEach(snapshot => {
        const timestamp = new Date(snapshot.timestamp);
        const players = snapshot.totals && snapshot.totals.server_players;

        if (
            Number.isNaN(timestamp.getTime())
            || typeof players !== "number"
            || !Number.isFinite(players)
        )
            return;

        hourly[timestamp.getHours()].push(players);
        weekdays[timestamp.getDay()].push(players);
    });

    const summarize = (buckets, labelForIndex) => {
        const populated = buckets
            .map((values, index) => ({
                label: labelForIndex(index),
                average: average(values),
                count: values.length
            }))
            .filter(bucket => bucket.count > 0);

        if (!populated.length)
            return { busiest: null, slowest: null };

        return {
            busiest: populated.reduce(
                (best, bucket) =>
                    bucket.average > best.average ? bucket : best
            ),
            slowest: populated.reduce(
                (best, bucket) =>
                    bucket.average < best.average ? bucket : best
            )
        };
    };

    return {
        hours: summarize(hourly, hour =>
            new Date(2000, 0, 1, hour).toLocaleTimeString([], {
                hour: "numeric"
            })
        ),
        weekdays: summarize(weekdays, weekday =>
            new Date(2023, 0, 1 + weekday).toLocaleDateString([], {
                weekday: "long"
            })
        )
    };

}

function formatNumber(value, digits = 2) {

    if (typeof value !== "number" || Number.isNaN(value))
        return "N/A";

    return value.toFixed(digits);

}

function formatPercent(value, digits = 0) {

    if (typeof value !== "number" || Number.isNaN(value))
        return "N/A";

    return `${(value * 100).toFixed(digits)}%`;

}

function isPlaceholderNullGame(game) {

    if (!game || typeof game !== "object")
        return true;

    const players = game.players ?? game.plrs;
    const difficulty = game.difficulty ?? game.diff;
    const server = game.server ?? game.gsID;
    const created = game.created ?? game.crtd;

    return (
        game.name == null
        && difficulty == null
        && game.mode == null
        && server == null
        && game.country == null
        && created == null
        && (players == null || Number(players) === 0)
    );

}

function latestTime(data) {

    return new Date(data.at(-1).timestamp);

}

function filterRange(data, days) {

    console.log("filterRange()");
    console.log("Requested range:", days);
    console.log("Snapshots:", data.length);

    if (days === "all") {
        console.log("Returning all snapshots");
        return [...data];
    }

    if (!data.length) {
        console.log("No data!");
        return [];
    }

    if (days === "corrected") {

        const cutoff = new Date("2026-07-19T16:00:00+00:00").getTime();

        console.log("Cutoff:",
            new Date(cutoff).toISOString(),
            cutoff);

        const filtered = data.filter(d => {

            const ts = new Date(d.timestamp).getTime();
            const keep = ts >= cutoff;

            console.log(
                d.timestamp,
                ts,
                keep ? "KEEP" : "DROP"
            );

            return keep;

        });

        console.log("Filtered count:", filtered.length);

        return filtered;

    }

    const newest = new Date(data.at(-1).timestamp).getTime();

    console.log("Newest:",
        new Date(newest).toISOString());

    const filtered = data.filter(d => {

        const age =
            (newest - new Date(d.timestamp).getTime()) / 86400000;

        const keep = age <= Number(days);

        console.log(
            d.timestamp,
            age.toFixed(2) + " days old",
            keep ? "KEEP" : "DROP"
        );

        return keep;

    });

    console.log("Filtered count:", filtered.length);

    return filtered;

}

function refreshCurrentData() {

    const baseData = filterRange(
        allData,
        currentRange
    );

    currentData = baseData;

}

function buildChartData(data) {

    return {

        labels: data.map(d => tsLabel(d.timestamp)),

        online: data.map(d => d.totals.server_players),

        publicPlayers: data.map(d => d.totals.public_players),

        privatePlayers: data.map(d => d.totals.private_players_est),

        avgPublic: data.map(
            d => d.metrics.avg_public_players_per_game
        ),

        avgPrivate: data.map(
            d => d.metrics.avg_private_players_per_game_est
        ),

        introvert: data.map(
            d => d.metrics.introvert_index
        )

    };

}

function calculateRollingStats(data, now = Date.now()) {

    const week = data.filter(d => {
        const timestamp = new Date(d.timestamp).getTime();
        return timestamp >= now - 7 * 86400000 && timestamp <= now;
    });

    const metricAverage = key => {
        const values = week.map(d => d.metrics[key]).filter(Number.isFinite);
        return values.length ? average(values) : null;
    };

    return {

        snapshotCount: week.length,

        sevenDayPublicOcc: metricAverage("avg_public_players_per_game"),
        sevenDayPrivateOcc: metricAverage("avg_private_players_per_game_est"),
        sevenDayIntrovert: metricAverage("introvert_index")

    };

}

function renderRollingSummary(data) {

    const rolling = calculateRollingStats(data);
    const content = rolling.snapshotCount
        ? `<p>Based on ${rolling.snapshotCount} snapshots from the last 7 days, independent of the selected history range.</p>
           <p>Public: ${formatNumber(rolling.sevenDayPublicOcc, 2)} players/game<br>
           Private (estimated): ${formatNumber(rolling.sevenDayPrivateOcc, 2)} players/game<br>
           Introvert Index: ${formatPercent(rolling.sevenDayIntrovert, 0)}</p>
           <p>The Introvert Index is the share of server players not counted in the captured public games, not a measure of solo play.</p>`
        : "<p>No snapshots are available from the last 7 days.</p>";

    document.getElementById("rollingSummary").innerHTML =
        `<h2>Last 7 Days: Snapshot Averages</h2>${content}`;

}

function updateStatus(data) {

    const status = document.getElementById("status");

    if (data.length < 2) {
        status.textContent =
            "📡 Awaiting enough samples to judge the whims of the GitHub gods.";
        return;
    }

    const latest = data.at(-1);
    const previous = data.at(-2);

    const minutes = Math.round(
        (
            new Date(latest.timestamp) -
            new Date(previous.timestamp)
        ) / 60000
    );

    let text = "Scheduled every 15 minutes. ";

    if (minutes <= 20)
        text +=
            `✨ The GitHub gods are smiling upon us. Last updated ${minutes} minutes ago.`;

    else if (minutes <= 45)
        text +=
            `📜 Snapshots collected approximately whenever the GitHub gods allow. Last updated ${minutes} minutes ago.`;

    else if (minutes <= 90)
        text +=
            `😴 The GitHub gods appear to be napping. Last updated ${minutes} minutes ago.`;

    else if (minutes <= 180)
        text +=
            `⚠️ The GitHub gods have been distracted by shiny things. Last updated ${minutes} minutes ago.`;

    else
        text +=
            `🔥 Sanctuary trembles... the GitHub gods have abandoned us. Last updated ${minutes} minutes ago.`;

    status.textContent = text;

}

function redrawDashboard() {

    renderRollingSummary(allData);

    if (!currentData.length) {
        destroyCharts();
        document.getElementById("summary").innerHTML =
            "No data found for selected range.";
        document.getElementById("rightNow").innerHTML =
            "No data found for selected range.";
        updateStatus(currentData);
        return;
    }

    const chartData = buildChartData(currentData);

    renderCharts(chartData);

    renderSummary(
        currentData.at(-1),
        currentData
    );

    renderRightNow(currentData.at(-1));

    updateStatus(currentData);

}

function destroyCharts() {

    Object.values(charts).forEach(chart => {

        if (chart)
            chart.destroy();

    });

}

function renderCharts(chartData) {

    // Destroy existing charts if they exist
    Object.values(charts).forEach(chart => {
        if (chart)
            chart.destroy();
    });

    chartConfigs.online = () => ({
        type: "line",
        data: {
            labels: chartData.labels,
            datasets: [{
                label: "Online Players",
                data: chartData.online,
                borderColor: "cyan",
                fill: false
            }]
        }
    });

    chartConfigs.occupancy = () => ({
        type: "line",
        data: {
            labels: chartData.labels,
            datasets: [
                {
                    label: "Avg Public Occupancy",
                    data: chartData.avgPublic,
                    borderColor: "lime",
                    fill: false
                },
                {
                    label: "Avg Private Occupancy",
                    data: chartData.avgPrivate,
                    borderColor: "orange",
                    fill: false
                }
            ]
        }
    });

    chartConfigs.public = () => ({
        type: "line",
        data: {
            labels: chartData.labels,
            datasets: [
                {
                    label: "Public Players",
                    data: chartData.publicPlayers,
                    borderColor: "yellow",
                    fill: false
                },
                {
                    label: "Private Players (est)",
                    data: chartData.privatePlayers,
                    borderColor: "red",
                    fill: false
                }
            ]
        }
    });

    chartConfigs.introvert = () => ({
        type: "line",
        data: {
            labels: chartData.labels,
            datasets: [{
                label: "Introvert Index",
                data: chartData.introvert,
                borderColor: "magenta",
                fill: false
            }]
        },
        options: {
            scales: {
                y: {
                    min: 0,
                    max: 1
                }
            }
        }
    });

    charts.online = new Chart(
        document.getElementById("onlineChart"),
        chartConfigs.online()
    );

    charts.occupancy = new Chart(
        document.getElementById("occupancyChart"),
        chartConfigs.occupancy()
    );

    charts.public = new Chart(
        document.getElementById("publicChart"),
        chartConfigs.public()
    );

    charts.introvert = new Chart(
        document.getElementById("introvertChart"),
        chartConfigs.introvert()
    );

    wireChartClicks();

}

function renderSummary(latest, data) {

    const metrics = latest.metrics;
    const timeSummary = calculateTimeSummary(data);
    const formatTimeBucket = bucket => bucket
        ? `<strong>${bucket.label}</strong> (avg ${formatNumber(bucket.average, 0)} players across ${bucket.count} snapshots)`
        : "Unavailable";

    const spanHours = (
        new Date(data.at(-1).timestamp) -
        new Date(data[0].timestamp)
    ) / 3600000;

    document.getElementById("summary").innerHTML = `

        <h2>Range Summary
            <span class="help" title="Statistics are derived from public game listings and estimated private games.">
                ⓘ
            </span>
        </h2>

        <p>
            Showing <strong>${data.length}</strong> snapshots over
            <strong>${spanHours.toFixed(1)}h</strong>. (${(spanHours / 24).toFixed(0)} Days)<br>
            Total public games: ${data.reduce((sum, d) => sum + (d.totals.public_games ?? 0), 0)} <br>
            Total private games: ${data.reduce((sum, d) => sum + (d.totals.private_games_est ?? 0), 0)}


        </p>

        <p>
            <strong>Average Players by Time</strong>
            <span class="help" title="Based on average server-wide players per snapshot in the selected range. Times and weekdays use your browser's local timezone.">
                ⓘ
            </span>
            <br>
            Busiest hour: ${formatTimeBucket(timeSummary.hours.busiest)}<br>
            Slowest hour: ${formatTimeBucket(timeSummary.hours.slowest)}<br>
            Busiest day: ${formatTimeBucket(timeSummary.weekdays.busiest)}<br>
            Slowest day: ${formatTimeBucket(timeSummary.weekdays.slowest)}
        </p>

        <p>

            Introvert Index (not seen in public games)
            <span class="help"
                title="Percentage of server players not counted in the captured public games. This is not a measure of solo play.">
                ⓘ 
            </span>
            <strong>

            ${formatPercent(metrics.introvert_index, 0)}

            </strong>

        </p>

    `;

}

function renderRightNow(latest) {

    if (!latest) {
        document.getElementById("rightNow").innerHTML =
            "No snapshots available yet.";
        return;
    }

    const totals = latest.totals;
    const metrics = latest.metrics;
    const publicGames = Array.isArray(latest.public_games)
        ? latest.public_games
        : [];

    const knownPublicGames = publicGames.filter(
        game => !isPlaceholderNullGame(game)
    ).length;

    const latestTime = new Date(latest.timestamp);

    const ageMinutes = Math.max(
        Math.round((Date.now() - latestTime.getTime()) / 60000),
        0
    );

    document.getElementById("rightNow").innerHTML = `
        <h2>Latest Snapshot</h2>
        <p>
            Latest captured snapshot in selected range:
            <strong>${latestTime.toLocaleString()}</strong>
            (${ageMinutes} minutes ago)
        </p>
        <ul>
            <li><strong>${totals.server_games}</strong> games live server-wide</li>
            <li><strong>${knownPublicGames}</strong> known public games listed</li>
            <li><strong>${totals.private_games_est}</strong> private games estimated</li>
            <li><strong>${totals.server_players}</strong> players online</li>
            <li>Public Avg: <strong>${formatNumber(metrics.avg_public_players_per_game, 2)}</strong> players/game</li>
            <li>Private Avg: <strong>${formatNumber(metrics.avg_private_players_per_game_est, 2)}</strong> players/game</li>
        </ul>
    `;

}

function wireChartClicks() {

    document.querySelectorAll(".chart-card").forEach(card => {

        card.onclick = () => {

            card.style.transform = "scale(.97)";

            requestAnimationFrame(() => {
                card.style.transform = "";
            });

            openChart(card.dataset.chart);

        };

    });

}

function openChart(name) {

    currentChart = name;

    document.getElementById("modalTitle").textContent =
        CHART_TITLES[name];

    document.getElementById("chartModal").classList.add("show");

    if (expandedChart)
        expandedChart.destroy();

    const config = chartConfigs[name]();

    config.options ??= {};
    config.options.responsive = true;
    config.options.maintainAspectRatio = false;

    expandedChart = new Chart(
        document.getElementById("modalChart"),
        config
    );

    setTimeout(() => expandedChart.resize(), 200);

}

(async function () {

    // allData = [
    //     ...await loadJSONL("./data/social/2026-06.jsonl"),
    //     ...await loadJSONL("./data/social/2026-07.jsonl"),
    //     ...await loadJSONL("./data/social/2026-08.jsonl")
    // ];

    // allData.sort(
    //     (a, b) =>
    //         new Date(a.timestamp) - new Date(b.timestamp)
    // );

    const files = await fetch("./data/social-files.json")
        .then(response => response.json());

    allData = (
        await Promise.all(
            files.map(file => loadJSONL(`./data/social/${file}`))
        )
    ).flat();

    allData.sort(
        (a, b) =>
            new Date(a.timestamp) - new Date(b.timestamp)
    );


    refreshCurrentData();

    document.querySelectorAll(".range-btn").forEach(btn => {

        btn.onclick = () => {

            document
                .querySelector(".range-btn.active")
                ?.classList.remove("active");

            btn.classList.add("active");

            currentRange = btn.dataset.days;

            refreshCurrentData();

            redrawDashboard();

        };

    });

    function closeChartModal() {

        document.getElementById("chartModal").classList.remove("show");

        if (expandedChart) {
            expandedChart.destroy();
            expandedChart = null;
        }

        currentChart = null;
    }

    document.getElementById("closeModal").onclick = closeChartModal;
    document.getElementById("modalChart").ondblclick = closeChartModal;

    document.getElementById("chartModal").onclick = e => {
        if (e.target.id === "chartModal")
            closeChartModal();
    };

    document.addEventListener("keydown", e => {

        if (!expandedChart)
            return;

        if (e.key === "Escape") {
            closeChartModal();
            return;
        }

        let index = chartOrder.indexOf(currentChart);

        if (e.key === "ArrowRight") {
            openChart(chartOrder[(index + 1) % chartOrder.length]);
        }

        if (e.key === "ArrowLeft") {
            openChart(chartOrder[(index + chartOrder.length - 1) % chartOrder.length]);
        }

    });    

    redrawDashboard();

})();