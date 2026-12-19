/* Verify Postman assertions and rendered labels without adding Node dependencies. */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const directory = path.join(root, "demo", "clonal");
const collection = JSON.parse(fs.readFileSync(path.join(directory, "Clonal.postman_collection.json"), "utf8"));
let checks = 0;

function render(item, body, status, includeAssertions = true) {
  let rendered = "";
  const pm = {
    response: { code: status, json: () => body, to: { have: {
      status: expected => assert.equal(status, expected)
    } } },
    test: (name, check) => { check(); checks++; },
    expect: value => ({ to: {
      eql: expected => assert.deepEqual(value, expected),
      be: { closeTo: (expected, tolerance) => assert.ok(Math.abs(value-expected) <= tolerance) }
    } }),
    visualizer: { set: (template, data) => {
      assert.equal(template, "{{{html}}}");
      rendered = data.html;
    } }
  };
  const source = includeAssertions
    ? item.event.find(event => event.listen === "test").script.exec.join("\n")
    : fs.readFileSync(path.join(root, "scripts", "postman_visualizer.js"), "utf8");
  vm.runInNewContext(source, { pm }, { timeout: 3000 });
  assert.ok(rendered.includes("Synthetic research demo"));
  return rendered;
}

for (const item of collection.item) {
  const body = JSON.parse(fs.readFileSync(path.join(directory, item.name + ".expected.json"), "utf8"));
  const status = item.name.startsWith("06") ? 503 : 200;
  const html = render(item, body, status);
  if (item.name.startsWith("02")) {
    assert.ok(html.includes("Read-count assignment stability"));
    assert.ok(html.includes("Exclusive fraction"));
    assert.ok(html.includes("Unavailable"));
    assert.ok(!html.includes(">BRANCH<"));
  }
  if (item.name.startsWith("03")) {
    assert.ok(html.includes(">BRANCH<"));
    assert.ok(html.includes("Conditional phylogeny reconstruction"));
    assert.ok(html.includes("70.0%"));
  }
  if (item.name.startsWith("04")) assert.ok(html.includes("not clinical resistance probabilities"));
  if (item.name.startsWith("05")) {
    assert.ok(html.includes("22.22%"));
    assert.ok(html.includes("relative population burden"));
    assert.ok(html.includes("<svg"));
  }
  if (item.name.startsWith("06")) {
    assert.ok(html.includes("purity") || html.includes("tumourPurity"));
    assert.ok(html.includes("ploidy"));
  }
}
const unknown = {
  relationships: [{cloneId:"<script>BAD</script>", drugId:"synthetic:agent",
    status:"UNKNOWN", score:null, metricDefinition:"No measurement"}]
};
const unknownHtml = render(null, unknown, 200, false);
assert.ok(unknownHtml.includes("Unavailable"));
assert.ok(unknownHtml.includes("&lt;script&gt;BAD&lt;/script&gt;"));
assert.ok(!unknownHtml.includes("<script>BAD"));
console.log("Six visualizations and", checks, "Postman assertions passed; null handling and HTML escaping passed.");
