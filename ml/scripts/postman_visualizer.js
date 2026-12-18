/* Each view is calculated exclusively from the current response. No external libraries. */
(function () {
  const data = pm.response.json();
  const status = pm.response.code;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const number = value => typeof value === "number" && Number.isFinite(value)
    ? value.toFixed(4).replace(/\.?0+$/, "") : "Unavailable";
  const percent = value => typeof value === "number" && Number.isFinite(value)
    ? (value * 100).toFixed(1) + "%" : "Unavailable";
  const table = (headers, rows) => "<table><thead><tr>" +
    headers.map(h => "<th>" + esc(h) + "</th>").join("") +
    "</tr></thead><tbody>" + rows.map(row => "<tr>" +
      row.map(cell => "<td>" + esc(cell) + "</td>").join("") +
      "</tr>").join("") + "</tbody></table>";
  const card = (name, value) => "<div class='card'><span>" + esc(name) +
    "</span><strong>" + esc(value) + "</strong></div>";
  const list = values => "<ul>" + values.map(v => "<li>" + esc(v) + "</li>").join("") + "</ul>";
  let title = "Service response", content = "";

  if (data.error) {
    title = "Required input unavailable";
    content = "<div class='cards'>" + card("HTTP status", status) +
      card("Error code", data.error.code) + "</div><p>" + esc(data.error.message) + "</p>" +
      table(["Field", "Value"], [["Request ID", data.requestId],
        ["Schema version", data.schemaVersion]]) +
      "<p>For request 06, HTTP 503 is expected because tumourPurity is missing. " +
      "The demo also has null ploidy, which does not cause this error when local copy number is supplied.</p>";
  } else if (Array.isArray(data.clones)) {
    const hasTrees = Array.isArray(data.alternativeTrees) && data.alternativeTrees.length > 0;
    title = hasTrees ? "Conditional phylogeny reconstruction" : "Mutation-based population grouping";
    content = table(
      ["Population", "Cellular prevalence (overlaps descendants)", "Exclusive fraction",
        "Mutation count", "Classification", "Read-count assignment stability"],
      data.clones.map(c => [c.cloneId, percent(c.cellularPrevalence),
        percent(c.exclusivePopulationFraction), c.mutationIds.length, c.classification,
        percent(c.confidence)]));
    content += "<p>Assignment stability measures read-count perturbations at fixed mixture centers. " +
      "100% means all sampled perturbations retained assignment in this model. " +
      "It is not a probability that the population or tree is biologically correct.</p>";
    if (hasTrees) {
      content += "<h3>Selected parent relationships</h3>" + table(
        ["Parent", "Child", "Interpretation"],
        data.clones.filter(c => c.parentCloneId !== null).map(c =>
          [c.parentCloneId, c.cloneId, "Conditional relationship"]));
      content += "<p>The demo has one feasible topology under exact prevalence and infinite-sites assumptions. " +
        "Biological ancestry remains uncertain. clone-1 stays UNRESOLVED because its prevalence " +
        "is below the 95% trunk-candidate threshold.</p>";
      content += "<h3>Candidate trees</h3>" + table(["Tree", "Directed edges"],
        data.alternativeTrees.map(t => [t.treeId,
          t.edges.map(e => e.parentCloneId + " ? " + e.childCloneId).join(", ") || "No edges"]));
    } else {
      content += "<p>This grouping endpoint leaves parents and exclusive fractions unavailable. " +
        "Use phylogeny reconstruction for conditional topology enumeration.</p>";
    }
    content += "<p>For the shipped synthetic input, prevalence 90% and 20% can overlap. " +
      "After reconstruction, exclusive fractions 70% and 20% sum to 90%; 10% is unrepresented.</p>";
  } else if (Array.isArray(data.relationships)) {
    title = "Paired quantitative assay response";
    content = table(["Population", "Agent", "Evidence status", "Treated/control ratio", "Metric"],
      data.relationships.map(r => [r.cloneId, r.drugId, r.status, number(r.score), r.metricDefinition]));
    content += "<p>Ratio 0.5 means half as much treated population as the paired untreated control at day two. " +
      "Ratio 1.0 means treated and untreated populations match. " +
      "SUPPORTED refers to the supplied quantitative assay and matching evidence context. " +
      "All records in this demo are synthetic. These ratios are not clinical resistance probabilities.</p>";
  } else if (Array.isArray(data.populationTrajectories)) {
    title = "Conditional population simulation";
    const times = data.timePoints, total = data.totalTumourBurden;
    const initial = total[0], final = total[total.length - 1];
    const change = initial > 0 ? ((final / initial - 1) * 100).toFixed(2) + "%" : "Unavailable";
    content = "<div class='cards'>" + card("Initial modeled relative burden", number(initial)) +
      card("Final modeled relative burden", number(final)) + card("Relative change", change) + "</div>";
    const series = [{ cloneId: "Total modeled", values: total }, ...data.populationTrajectories];
    const colors = ["#155eef", "#a15c00", "#007a60", "#7c3aed"];
    const max = Math.max(...series.flatMap(s => s.values), .01) * 1.12;
    const x = t => 65 + (t - times[0]) / (times[times.length - 1] - times[0] || 1) * 700;
    const y = v => 290 - v / max * 245;
    let svg = "<svg viewBox='0 0 830 365' role='img' aria-label='Relative burden by time'>";
    for (let tick = 0; tick <= 4; tick++) {
      const value = max * tick / 4, py = y(value);
      svg += "<line x1='65' x2='765' y1='" + py + "' y2='" + py + "' stroke='#ddd'/>" +
        "<text x='55' y='" + (py+4) + "' text-anchor='end'>" + esc(number(value)) + "</text>";
    }
    times.forEach(time => { svg += "<text x='" + x(time) +
      "' y='315' text-anchor='middle'>" + esc(number(time)) + "</text>"; });
    series.forEach((s, i) => {
      const color = colors[i % colors.length];
      svg += "<polyline fill='none' stroke='" + color + "' stroke-width='3' points='" +
        s.values.map((v, j) => x(times[j]) + "," + y(v)).join(" ") + "'/>";
      s.values.forEach((v, j) => { svg += "<circle fill='" + color + "' cx='" + x(times[j]) +
        "' cy='" + y(v) + "' r='4'><title>" + esc(s.cloneId + ", day " +
        number(times[j]) + ", burden " + number(v)) + "</title></circle>"; });
      svg += "<text x='" + (65 + i * 180) + "' y='20' fill='" + color + "'>" + esc(s.cloneId) + "</text>";
    });
    svg += "<text x='410' y='350' text-anchor='middle'>Time (" + esc(data.timeUnit) +
      ") ? vertical axis is relative population burden</text></svg>";
    content += svg + table(["Time (" + data.timeUnit + ")", ...series.map(s => s.cloneId)],
      times.map((time, j) => [number(time), ...series.map(s => number(s.values[j]))]));
    content += "<p>In this demo clone-1 stays at 0.7, clone-2 doubles from 0.2 to 0.4, " +
      "and modeled burden rises from 0.9 to 1.1 (+22.22%). The unrepresented 10% is excluded. " +
      "Burden is an amount relative to the initial scale and can exceed one. " +
      "Lines join sampled outputs; they do not imply piecewise-linear population growth.</p>";
  } else {
    title = "Service health";
    content = table(["Field", "Value"], [["HTTP status", status], ["Service", data.service],
      ["Status", data.status], ["Version", data.version], ["Timestamp", data.timestamp]]);
    content += "<p>A healthy process is running. This does not certify clinical validity.</p>";
  }

  if (Array.isArray(data.warnings) && data.warnings.length)
    content += "<h3>Warnings</h3>" + list(data.warnings.map(w => w.code + " ? " + w.message));
  if (Array.isArray(data.assumptions) && data.assumptions.length)
    content += "<h3>Assumptions</h3>" + list(data.assumptions);
  const html = "<style>body{font:15px system-ui;color:#172b4d;background:#fff;padding:18px}" +
    "h2{margin:12px 0}p,li{line-height:1.55}table{border-collapse:collapse;width:100%;margin:18px 0}" +
    "td,th{padding:10px;border:1px solid #dfe3e8;text-align:left;vertical-align:top}" +
    "th{background:#f4f6fa}svg{width:100%;max-width:1000px}svg text{font:13px system-ui}" +
    ".cards{display:flex;gap:12px;flex-wrap:wrap}.card{padding:14px;background:#f4f6fa;" +
    "border:1px solid #dfe3e8;border-radius:7px;min-width:180px}.card span{display:block}" +
    ".card strong{font-size:25px}.banner{background:#fff4ce;padding:10px;border-radius:5px}</style>" +
    "<div class='banner'>Synthetic research demo ? current response ? HTTP " + esc(status) +
    " ? request " + esc(data.requestId || data.analysisId || data.service) + "</div>" +
    "<h2>" + esc(title) + "</h2>" + content;
  pm.visualizer.set("{{{html}}}", { html: html });
}());
