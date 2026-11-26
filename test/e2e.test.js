/**
 * End-to-End & Privacy Audit Test Suite for `sec-form4-insider-cluster-buys`.
 *
 * Validates:
 * 1. Apify Store `.actor/` schemas (`actor.json`, `input_schema.json`, `output_schema.json`, `dataset_schema.json`) & `Dockerfile`.
 * 2. Adversarial Form 4 XML Test:
 *    - Proves 100% stripping of `<rptOwnerStreet1>`, `<rptOwnerStreet2>`, `<rptOwnerCity>`, `<rptOwnerZipCode>`, `<ownerSignature>`.
 *    - Proves strict Code 'P' isolation (discards `A`, `M`, `F`, `S` noise transactions).
 *    - Proves weighted average price, total USD value, cluster-buy detection, and conviction scoring.
 * 3. Live US SEC EDGAR Form 4 E2E extraction (last 7-10 days, real Code 'P' open-market buys, <= 4 req/s rate limit)
 *    AND saves live feed JSON to `/home/antigravity/idea-team/stock-division/data/sec_insider_buys_latest.json` (when directory exists).
 * 4. Full Actor (`src/main.js`) subprocess E2E: Zero-Charge Protection (`ChargedEvents=0` when 0 buys match) + real charged dataset verification.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import { parseForm4Xml, assertZeroAddressPiiRecord } from '../src/xmlParser.js';
import { collectInsiderClusterBuys, enrichClusterBuySignals } from '../src/collector.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const STOCK_DIVISION_EXPORT_PATH =
  '/home/antigravity/idea-team/stock-division/data/sec_insider_buys_latest.json';

function scanJsonForForbiddenAddressPii(records) {
  const forbiddenKeys = [
    'street',
    'rptownercity',
    'rptownerzipcode',
    'rptownerstate',
    'reportingowneraddress',
    'zipcode',
    'postal',
    'phone',
    'email',
    'signature',
    'signer',
  ];

  for (const rec of records) {
    assertZeroAddressPiiRecord(rec);
    const jsonStr = JSON.stringify(rec);
    assert.equal(
      jsonStr.includes('@'),
      false,
      `Output JSON must NEVER contain '@' character: ${jsonStr}`
    );

    const keyMatches = [...jsonStr.matchAll(/"([^"]+)":/g)].map((m) => m[1].toLowerCase());
    for (const k of keyMatches) {
      for (const bad of forbiddenKeys) {
        assert.equal(
          k.includes(bad),
          false,
          `Forbidden address/PII key "${k}" found in output record`
        );
      }
    }
  }
}

async function testActorSchemas() {
  console.log('1️⃣  Validating .actor/ schemas & Dockerfile...');

  const actorJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, '.actor/actor.json'), 'utf8')
  );
  assert.equal(actorJson.actorSpecification, 1);
  assert.equal(actorJson.input, './input_schema.json');
  assert.equal(actorJson.output, './output_schema.json');
  assert.equal(actorJson.storages?.dataset, './dataset_schema.json');
  assert.equal(actorJson.dockerfile, '../Dockerfile');

  const outputSchema = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, '.actor/output_schema.json'), 'utf8')
  );
  assert.equal(outputSchema.actorOutputSchemaVersion, 1);
  assert.equal(
    outputSchema.properties?.results?.template,
    '{{links.apiDefaultDatasetUrl}}/items?view=overview'
  );

  const inputSchema = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, '.actor/input_schema.json'), 'utf8')
  );
  const expectedProps = [
    'daysBack',
    'maxFilingsToScan',
    'minPurchaseValueUsd',
    'tickers',
    'onlyOfficersAndDirectors',
  ];
  for (const prop of expectedProps) {
    assert.ok(inputSchema.properties[prop], `Missing input property: ${prop}`);
  }
  assert.equal(inputSchema.properties.daysBack.default, 7);
  assert.equal(inputSchema.properties.daysBack.prefill, 7);
  assert.equal(inputSchema.properties.maxFilingsToScan.default, 40);
  assert.equal(inputSchema.properties.maxFilingsToScan.prefill, 30);
  assert.equal(inputSchema.properties.minPurchaseValueUsd.default, 25000);
  assert.equal(inputSchema.properties.onlyOfficersAndDirectors.default, true);

  const datasetSchema = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, '.actor/dataset_schema.json'), 'utf8')
  );
  assert.ok(datasetSchema.views?.overview, 'Missing dataset overview view');

  const dockerfile = fs.readFileSync(path.join(ROOT_DIR, 'Dockerfile'), 'utf8');
  assert.ok(dockerfile.includes('FROM apify/actor-node:22'));

  console.log('   ✅ .actor/ schemas & Dockerfile passed 100%!\n');
}

async function testAdversarialForm4Parser() {
  console.log('2️⃣  Running Adversarial Form 4 Address-Stripping & Code-P Isolation Test...');

  // 2A: Pure noise Form 4 (grants A, exercises M, tax withholding F, sale S) -> must return null
  const noiseXml = `<?xml version="1.0"?>
  <ownershipDocument>
    <documentType>4</documentType>
    <periodOfReport>2026-11-24</periodOfReport>
    <issuer>
      <issuerCik>0001045810</issuerCik>
      <issuerName>NVIDIA CORP</issuerName>
      <issuerTradingSymbol>NVDA</issuerTradingSymbol>
    </issuer>
    <reportingOwner>
      <reportingOwnerId><rptOwnerCik>0001999111</rptOwnerCik></reportingOwnerId>
      <reportingOwnerRelationship>
        <isDirector>false</isDirector>
        <isOfficer>true</isOfficer>
        <officerTitle>EVP Operations</officerTitle>
      </reportingOwnerRelationship>
    </reportingOwner>
    <nonDerivativeTable>
      <nonDerivativeTransaction>
        <transactionCoding><transactionCode>A</transactionCode></transactionCoding>
        <transactionAmounts><transactionShares><value>10000</value></transactionShares><transactionPricePerShare><value>0</value></transactionPricePerShare></transactionAmounts>
      </nonDerivativeTransaction>
      <nonDerivativeTransaction>
        <transactionCoding><transactionCode>M</transactionCode></transactionCoding>
        <transactionAmounts><transactionShares><value>5000</value></transactionShares><transactionPricePerShare><value>15.00</value></transactionPricePerShare></transactionAmounts>
      </nonDerivativeTransaction>
      <nonDerivativeTransaction>
        <transactionCoding><transactionCode>F</transactionCode></transactionCoding>
        <transactionAmounts><transactionShares><value>2200</value></transactionShares><transactionPricePerShare><value>140.00</value></transactionPricePerShare></transactionAmounts>
      </nonDerivativeTransaction>
      <nonDerivativeTransaction>
        <transactionCoding><transactionCode>S</transactionCode></transactionCoding>
        <transactionAmounts><transactionShares><value>3000</value></transactionShares><transactionPricePerShare><value>141.50</value></transactionPricePerShare></transactionAmounts>
      </nonDerivativeTransaction>
    </nonDerivativeTable>
  </ownershipDocument>`;

  const noiseResult = parseForm4Xml(noiseXml);
  assert.equal(noiseResult, null, 'Expected Form 4 with only A/M/F/S codes to return null');

  // 2B: Mixed Form 4 with sensitive home address + Code F noise + 2x Code P buys
  const mixedXml = `<?xml version="1.0"?>
  <ownershipDocument>
    <documentType>4</documentType>
    <periodOfReport>2026-11-25</periodOfReport>
    <issuer>
      <issuerCik>0001999777</issuerCik>
      <issuerName>Apex Quantum Corp insider@apex.io</issuerName>
      <issuerTradingSymbol>AQTM</issuerTradingSymbol>
    </issuer>
    <reportingOwner>
      <reportingOwnerId>
        <rptOwnerCik>0002000111</rptOwnerCik>
        <rptOwnerName>Doe Executive</rptOwnerName>
      </reportingOwnerId>
      <reportingOwnerAddress>
        <rptOwnerStreet1>742 Secret Mansion Ave</rptOwnerStreet1>
        <rptOwnerStreet2>Penthouse 9B</rptOwnerStreet2>
        <rptOwnerCity>ATHERTON</rptOwnerCity>
        <rptOwnerState>CA</rptOwnerState>
        <rptOwnerZipCode>94027</rptOwnerZipCode>
      </reportingOwnerAddress>
      <reportingOwnerRelationship>
        <isDirector>1</isDirector>
        <isOfficer>1</isOfficer>
        <isTenPercentOwner>0</isTenPercentOwner>
        <officerTitle>Chief Executive Officer</officerTitle>
      </reportingOwnerRelationship>
    </reportingOwner>
    <nonDerivativeTable>
      <nonDerivativeTransaction>
        <transactionDate><value>2026-11-24</value></transactionDate>
        <transactionCoding><transactionCode>F</transactionCode></transactionCoding>
        <transactionAmounts>
          <transactionShares><value>99999</value></transactionShares>
          <transactionPricePerShare><value>50.00</value></transactionPricePerShare>
        </transactionAmounts>
        <postTransactionAmounts><sharesOwnedFollowingTransaction><value>100000</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
      </nonDerivativeTransaction>
      <nonDerivativeTransaction>
        <transactionDate><value>2026-11-24</value></transactionDate>
        <transactionCoding><transactionCode>P</transactionCode></transactionCoding>
        <transactionAmounts>
          <transactionShares><value>10000</value></transactionShares>
          <transactionPricePerShare><value>10.00</value></transactionPricePerShare>
        </transactionAmounts>
        <postTransactionAmounts><sharesOwnedFollowingTransaction><value>110000</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
      </nonDerivativeTransaction>
      <nonDerivativeTransaction>
        <transactionDate><value>2026-11-25</value></transactionDate>
        <transactionCoding><transactionCode>P</transactionCode></transactionCoding>
        <transactionAmounts>
          <transactionShares><value>10000</value></transactionShares>
          <transactionPricePerShare><value>12.00</value></transactionPricePerShare>
        </transactionAmounts>
        <postTransactionAmounts><sharesOwnedFollowingTransaction><value>120000</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
      </nonDerivativeTransaction>
    </nonDerivativeTable>
    <ownerSignature>
      <signatureName>/s/ Secret Signer 650-555-0199</signatureName>
      <signatureDate>2026-11-25</signatureDate>
    </ownerSignature>
  </ownershipDocument>`;

  const parsed = parseForm4Xml(mixedXml, {
    filingDate: '2026-11-25',
    accessionNumber: '0001999777-26-000001',
    secFilingUrl: 'https://www.sec.gov/Archives/edgar/data/1999777/000199977726000001/ownership.xml',
  });

  assert.ok(parsed);
  assert.equal(parsed.ticker, 'AQTM');
  assert.equal(parsed.sharesPurchased, 20000);
  assert.equal(parsed.weightedAvgPriceUsd, 11);
  assert.equal(parsed.totalPurchaseValueUsd, 220000);
  assert.equal(parsed.postTransactionShares, 120000);
  assert.equal(parsed.isClusterBuy, true);
  assert.equal(parsed.signalConviction, 'HIGH');

  const [enriched] = enrichClusterBuySignals([parsed]);
  const serialized = JSON.stringify(enriched);
  assert.equal(serialized.includes('742 Secret Mansion Ave'), false);
  assert.equal(serialized.includes('Penthouse 9B'), false);
  assert.equal(serialized.includes('ATHERTON'), false);
  assert.equal(serialized.includes('94027'), false);
  assert.equal(serialized.includes('Secret Signer'), false);
  assert.equal(serialized.includes('@'), false);
  scanJsonForForbiddenAddressPii([enriched]);

  console.log('   ✅ Adversarial Form 4 address-stripping & Code-P isolation passed 100%!\n');
}

async function testLiveSecEdgarForm4Extraction() {
  console.log('3️⃣  Running Live US SEC EDGAR Form 4 Open-Market Buy (Code P) Scan...');

  const t0 = Date.now();
  const { results, stats } = await collectInsiderClusterBuys({
    daysBack: 10,
    maxFilingsToScan: 60,
    minPurchaseValueUsd: 25000,
    onlyOfficersAndDirectors: true,
  });
  const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);

  console.log(
    `   📊 Live SEC Stats (${elapsedSec}s): EFTS Hits=${stats.totalEftsHits}, XMLs Scanned=${stats.xmlScannedCount}, Non-P Noise Filtered=${stats.nonPurchaseSkippedCount}, Qualifying Code-P Buys=${results.length}`
  );

  assert.ok(results.length >= 2, `Expected >= 2 real Code 'P' insider buys >= $25k, got ${results.length}`);
  assert.ok(
    stats.nonPurchaseSkippedCount > 0,
    'Expected Form 4 noise filter to discard non-P (A/M/F/S) filings'
  );

  // Verify <= 4 req/sec Fair Access compliance
  const totalRequests = 1 + stats.xmlScannedCount;
  const effectiveReqPerSec = totalRequests / ((Date.now() - t0) / 1000);
  assert.ok(
    effectiveReqPerSec <= 4.5,
    `Effective request rate ${effectiveReqPerSec.toFixed(2)} req/s exceeded SEC Fair Access budget`
  );

  for (const item of results) {
    assert.equal(item.transactionCode, 'P');
    assert.ok(item.ticker && item.ticker.length >= 1);
    assert.ok(item.companyName && item.companyName.length >= 2);
    assert.ok(item.sharesPurchased > 0);
    assert.ok(item.totalPurchaseValueUsd >= 25000);
    assert.ok(item.isOfficer || item.isDirector);
    assert.ok(['HIGH', 'MEDIUM', 'STANDARD'].includes(item.signalConviction));
    assert.ok(item.secFilingUrl.startsWith('https://www.sec.gov/Archives/edgar/data/'));
    assert.equal(/\/xsl[^/]+\//i.test(item.secFilingUrl), false);
  }

  scanJsonForForbiddenAddressPii(results);

  console.log('   📋 Real US Insider Open-Market Buys Extracted:');
  for (const r of results) {
    console.log(
      `      - ${r.ticker} (${r.companyName}) | ${r.roleSummary} | ${r.sharesPurchased.toLocaleString()} sh @ $${r.weightedAvgPriceUsd} = $${r.totalPurchaseValueUsd.toLocaleString()} | Cluster=${r.isClusterBuy} | Conviction=${r.signalConviction}`
    );
  }

  // Feed Alpha Stock Division directly if target directory exists
  const stockDir = path.dirname(STOCK_DIVISION_EXPORT_PATH);
  if (fs.existsSync(stockDir)) {
    const payload = {
      generatedAtUtc: new Date().toISOString(),
      source: 'SEC EDGAR Form 4 (Transaction Code P - Open-Market Purchases Only)',
      actorRepo: 'howardKung/sec-form4-insider-cluster-buys',
      scanStats: stats,
      signals: results,
    };
    fs.writeFileSync(STOCK_DIVISION_EXPORT_PATH, JSON.stringify(payload, null, 2));
    console.log(`   🥩 Saved Alpha Stock Division feed -> ${STOCK_DIVISION_EXPORT_PATH}`);
  }

  console.log('   ✅ Live SEC EDGAR Form 4 Code-P extraction & address-stripping verified!\n');
  return { results, stats, elapsedSec, effectiveReqPerSec };
}

async function runActorSubprocess(inputObj) {
  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-form4-test-'));
  const kvDir = path.join(tmpStorage, 'key_value_stores', 'default');
  fs.mkdirSync(kvDir, { recursive: true });
  fs.writeFileSync(path.join(kvDir, 'INPUT.json'), JSON.stringify(inputObj));

  try {
    const { stdout, stderr } = await execFileAsync('node', ['src/main.js'], {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        CRAWLEE_STORAGE_DIR: tmpStorage,
        APIFY_LOCAL_STORAGE_DIR: tmpStorage,
      },
      timeout: 60000,
    });

    const datasetDir = path.join(tmpStorage, 'datasets', 'default');
    let items = [];
    if (fs.existsSync(datasetDir)) {
      const files = fs
        .readdirSync(datasetDir)
        .filter((f) => f.endsWith('.json'))
        .sort();
      items = files.map((f) =>
        JSON.parse(fs.readFileSync(path.join(datasetDir, f), 'utf8'))
      );
    }

    return { stdout: `${stdout}\n${stderr}`, items };
  } finally {
    fs.rmSync(tmpStorage, { recursive: true, force: true });
  }
}

async function testZeroChargeAndActorMain() {
  console.log('4️⃣  Testing Actor Entrypoint (`src/main.js`) & Zero-Charge Protection...');

  // 4A: Non-existent ticker -> 0 matches -> ChargedEvents=0
  const emptyRun = await runActorSubprocess({
    daysBack: 7,
    maxFilingsToScan: 10,
    minPurchaseValueUsd: 25000,
    tickers: ['ZZZZNONEXISTENT999'],
  });
  assert.equal(emptyRun.items.length, 0, 'Expected 0 dataset items for non-matching ticker');
  assert.ok(
    emptyRun.stdout.includes('ChargedEvents=0'),
    `Expected ChargedEvents=0 in Actor log, got:\n${emptyRun.stdout}`
  );
  console.log('   ✅ Zero-Charge Protection verified (0 results -> ChargedEvents=0)!');

  // 4B: Real Form 4 Actor CLI run -> >=1 charged item
  const liveRun = await runActorSubprocess({
    daysBack: 10,
    maxFilingsToScan: 35,
    minPurchaseValueUsd: 25000,
    onlyOfficersAndDirectors: true,
  });
  assert.ok(liveRun.items.length >= 1, `Expected >= 1 charged dataset item, got ${liveRun.items.length}`);
  assert.ok(liveRun.stdout.includes(`ChargedEvents=${liveRun.items.length}`));
  assert.ok(liveRun.items.every((i) => i.charged === true && i.transactionCode === 'P'));
  scanJsonForForbiddenAddressPii(liveRun.items);
  console.log(
    `   ✅ Full Actor \`npm start\` E2E run verified (ChargedEvents=${liveRun.items.length}, Zero-Address-PII)!\n`
  );
}

async function main() {
  console.log('==================================================================');
  console.log('🚀 SEC Form 4 Insider Cluster-Buy Radar — E2E & Privacy Suite');
  console.log('==================================================================\n');

  await testActorSchemas();
  await testAdversarialForm4Parser();
  await testLiveSecEdgarForm4Extraction();
  await testZeroChargeAndActorMain();

  console.log('🎉 ALL TESTS PASSED 100% (Address-Stripped, Code-P Verified, 0-Charge Protected)!');
}

main().catch((err) => {
  console.error('❌ Test Suite Failed:', err);
  process.exit(1);
});
