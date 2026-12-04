const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "index"), "utf8");
const fetchCode = source.slice(source.indexOf("async function fetchPublicSpreadsheetTab"), source.indexOf("// Helper: Fetch sheet data"));
const helperCode = source.slice(source.indexOf("const cleanBatchStr"), source.indexOf("const calculateImrLimits"));

test("reads and parses the linked production tab with its column labels", async () => {
  let requestUrl;
  const headers = ["ProductName", "BatchNo", "BatchSize", "BatchUnit", "TargetVolumeL", "InitialTankWeight", "FinalTankWeight", "NetMaterialWeightKg"];
  const row = ["DIASTOP 100ML SUSPENSION", 26062, 4500, "L", 4500, 1800, 7100, 5300];
  const response = {
    status: "ok",
    table: {
      cols: headers.map(label => ({ label })),
      rows: [{ c: row.map(v => ({ v })) }]
    }
  };
  const context = {
    fetch: async url => {
      requestUrl = url;
      return { ok: true, text: async () => `google.visualization.Query.setResponse(${JSON.stringify(response)});` };
    }
  };
  const api = vm.runInNewContext(`(async () => { ${fetchCode} ${helperCode} return { fetchPublicSpreadsheetTab, findProductionColumns, parseProductionNetMaterial }; })()`, context);
  const { fetchPublicSpreadsheetTab, findProductionColumns, parseProductionNetMaterial } = await api;
  const rows = await fetchPublicSpreadsheetTab("sheet-id", "gid=1280802095&headers=1");
  assert.match(requestUrl, /gid=1280802095&headers=1$/);
  const result = parseProductionNetMaterial(rows, findProductionColumns(rows));
  assert.equal(result.error, null);
  assert.equal(result.records[0].batchNo, "26062");
  assert.equal(result.records[0].netMaterialKg, 5300);
});

test("rejects unknown columns and invalid weights instead of guessing", () => {
  const { findProductionColumns, parseProductionNetMaterial } = vm.runInNewContext(`(() => { ${helperCode} return { findProductionColumns, parseProductionNetMaterial }; })()`);
  const unknown = [["Product", "Batch", "Net"], ["DIASTOP", 26062, 5300]];
  assert.match(parseProductionNetMaterial(unknown, findProductionColumns(unknown)).error, /Could not find/);
  const rows = [["ProductName", "BatchNo", "NetMaterialWeightKg"], ["DIASTOP", 26062, "#REF! 5300"]];
  const result = parseProductionNetMaterial(rows, findProductionColumns(rows));
  assert.equal(result.records.length, 0);
  assert.match(result.error, /No net material values/);
});
