#!/usr/bin/env node
"use strict";

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

// --- ANSI colors ---
const c = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  white: "\x1b[37m",
  bgRed: "\x1b[41m",
  bgGreen: "\x1b[42m",
};

const BELL = "\x07";
const ALERTS_FILE = path.join(__dirname, ".alerts.json");

// --- Helpers ---
function loadAlerts() {
  if (!fs.existsSync(ALERTS_FILE)) return [];
  return JSON.parse(fs.readFileSync(ALERTS_FILE, "utf-8"));
}

function saveAlerts(alerts) {
  fs.writeFileSync(ALERTS_FILE, JSON.stringify(alerts, null, 2));
}

function exec(cmd) {
  try {
    return execSync(cmd, { encoding: "utf-8", timeout: 15000 });
  } catch (e) {
    return null;
  }
}

function searchToken(query) {
  const raw = exec(`mp token search --query "${query}" --chain solana --json`);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    const tokens = data.items || (Array.isArray(data) ? data : [data]);
    if (tokens.length === 0) return null;
    // Prefer exact symbol match
    const exact = tokens.find(
      (t) => (t.symbol || "").toLowerCase() === query.toLowerCase()
    );
    return exact || tokens[0];
  } catch {
    return null;
  }
}

function getPrice(address) {
  // Use token search by address since retrieve doesn't return market data
  const raw = exec(`mp token search --query "${address}" --chain solana --json`);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    const tokens = data.items || (Array.isArray(data) ? data : [data]);
    const token = tokens.find((t) => t.address === address) || tokens[0];
    if (!token) return null;
    const price = token.marketData?.price ?? token.price ?? null;
    return price !== null ? parseFloat(price) : null;
  } catch {
    return null;
  }
}

function pad(str, len) {
  str = String(str);
  return str.length >= len ? str.slice(0, len) : str + " ".repeat(len - str.length);
}

function fmtPrice(p) {
  if (p === null || p === undefined) return "N/A";
  if (p < 0.0001) return "$" + p.toExponential(4);
  if (p < 1) return "$" + p.toFixed(6);
  return "$" + p.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function conditionStr(alert) {
  if (alert.type === "above") return `above ${fmtPrice(alert.target)}`;
  if (alert.type === "below") return `below ${fmtPrice(alert.target)}`;
  if (alert.type === "change") return `+/-${alert.target}%`;
  return "?";
}

function checkTriggered(alert, price) {
  if (price === null) return false;
  if (alert.type === "above") return price >= alert.target;
  if (alert.type === "below") return price <= alert.target;
  if (alert.type === "change" && alert.basePrice) {
    const pctChange = Math.abs((price - alert.basePrice) / alert.basePrice) * 100;
    return pctChange >= alert.target;
  }
  return false;
}

function printTable(alerts, prices) {
  const header = `${c.bold}${c.cyan} #  ${pad("Token", 10)} ${pad("Condition", 22)} ${pad("Current", 16)} Status${c.reset}`;
  const sep = `${c.dim}${"─".repeat(72)}${c.reset}`;
  console.log(sep);
  console.log(header);
  console.log(sep);
  alerts.forEach((a, i) => {
    const price = prices[i];
    const triggered = checkTriggered(a, price);
    const status = triggered
      ? `${c.bgGreen}${c.bold} TRIGGERED ${c.reset}`
      : `${c.dim} watching ${c.reset}`;
    const priceColor = triggered ? c.green : c.white;
    const line = ` ${c.bold}${pad(String(i + 1), 3)}${c.reset} ${c.yellow}${pad(a.symbol, 10)}${c.reset} ${c.magenta}${pad(conditionStr(a), 22)}${c.reset} ${priceColor}${pad(fmtPrice(price), 16)}${c.reset} ${status}`;
    console.log(line);
  });
  console.log(sep);
}

// --- Commands ---
function cmdAdd(args) {
  const symbol = args[0];
  if (!symbol) {
    console.log(`${c.red}Usage: node index.js add <TOKEN> --above|--below|--change <value>${c.reset}`);
    process.exit(1);
  }

  let type = null;
  let value = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--above" && args[i + 1]) { type = "above"; value = parseFloat(args[++i]); }
    else if (args[i] === "--below" && args[i + 1]) { type = "below"; value = parseFloat(args[++i]); }
    else if (args[i] === "--change" && args[i + 1]) { type = "change"; value = parseFloat(args[++i]); }
  }

  if (!type || isNaN(value)) {
    console.log(`${c.red}Specify one of: --above <price>, --below <price>, --change <percent>${c.reset}`);
    process.exit(1);
  }

  console.log(`${c.cyan}Searching for ${c.bold}${symbol}${c.reset}${c.cyan} on Solana...${c.reset}`);
  const token = searchToken(symbol);
  if (!token) {
    console.log(`${c.red}Token not found: ${symbol}${c.reset}`);
    process.exit(1);
  }

  const address = token.address || token.contractAddress || token.mint;
  const name = token.name || token.symbol || symbol;
  if (!address) {
    console.log(`${c.red}Could not find address for: ${symbol}${c.reset}`);
    process.exit(1);
  }
  console.log(`${c.green}Found: ${c.bold}${name}${c.reset}${c.green} (${address.slice(0, 8)}...)${c.reset}`);

  // Get price from search result directly, fall back to separate lookup
  const price = token.marketData?.price != null
    ? parseFloat(token.marketData.price)
    : getPrice(address);
  console.log(`${c.white}Current price: ${c.bold}${fmtPrice(price)}${c.reset}`);

  const alert = {
    symbol: (token.symbol || symbol).toUpperCase(),
    name,
    address,
    type,
    target: value,
    basePrice: price,
    createdAt: new Date().toISOString(),
    triggered: false,
  };

  const alerts = loadAlerts();
  alerts.push(alert);
  saveAlerts(alerts);

  console.log(
    `\n${c.green}${c.bold}Alert added:${c.reset} ${c.yellow}${alert.symbol}${c.reset} ${c.magenta}${conditionStr(alert)}${c.reset}`
  );
}

function cmdList() {
  const alerts = loadAlerts();
  if (alerts.length === 0) {
    console.log(`${c.dim}No alerts set. Use 'node index.js add <TOKEN> --above|--below|--change <value>'${c.reset}`);
    return;
  }

  console.log(`${c.cyan}Fetching prices...${c.reset}`);
  const prices = alerts.map((a) => getPrice(a.address));
  console.log();
  printTable(alerts, prices);
}

function cmdRemove(args) {
  const idx = parseInt(args[0], 10);
  const alerts = loadAlerts();
  if (isNaN(idx) || idx < 1 || idx > alerts.length) {
    console.log(`${c.red}Invalid index. Use 'node index.js list' to see alerts.${c.reset}`);
    process.exit(1);
  }
  const removed = alerts.splice(idx - 1, 1)[0];
  saveAlerts(alerts);
  console.log(`${c.green}Removed alert #${idx}: ${c.yellow}${removed.symbol} ${conditionStr(removed)}${c.reset}`);
}

async function cmdWatch() {
  const INTERVAL = 30000;
  console.log(`${c.bold}${c.cyan}MoonAlert Watch Mode${c.reset}`);
  console.log(`${c.dim}Checking every 30s. Press Ctrl+C to stop.${c.reset}\n`);

  const triggered = new Set();

  const tick = () => {
    const alerts = loadAlerts();
    if (alerts.length === 0) {
      console.log(`${c.dim}No alerts to watch.${c.reset}`);
      return;
    }

    const now = new Date().toLocaleTimeString();
    console.log(`${c.dim}[${now}] Checking ${alerts.length} alert(s)...${c.reset}`);

    const prices = alerts.map((a) => getPrice(a.address));
    printTable(alerts, prices);

    let anyNew = false;
    alerts.forEach((a, i) => {
      const key = `${a.address}-${a.type}-${a.target}`;
      if (checkTriggered(a, prices[i]) && !triggered.has(key)) {
        triggered.add(key);
        anyNew = true;
        console.log(
          `${BELL}${c.bgGreen}${c.bold} ALERT ${c.reset} ${c.yellow}${a.symbol}${c.reset} hit ${c.magenta}${conditionStr(a)}${c.reset} at ${c.green}${fmtPrice(prices[i])}${c.reset}`
        );
      }
    });

    if (anyNew) process.stdout.write(BELL);
    console.log();
  };

  tick();
  setInterval(tick, INTERVAL);
}

// --- Main ---
const [, , command, ...args] = process.argv;

switch (command) {
  case "add":
    cmdAdd(args);
    break;
  case "list":
    cmdList();
    break;
  case "remove":
    cmdRemove(args);
    break;
  case "watch":
    cmdWatch();
    break;
  default:
    console.log(`
${c.bold}${c.cyan}MoonAlert${c.reset} ${c.dim}— Token price alerts via MoonPay CLI${c.reset}

${c.bold}Commands:${c.reset}
  ${c.green}add${c.reset} <TOKEN> --above <price>   Alert when price goes above target
  ${c.green}add${c.reset} <TOKEN> --below <price>   Alert when price drops below target
  ${c.green}add${c.reset} <TOKEN> --change <pct>    Alert on percentage move (+/-)
  ${c.green}list${c.reset}                           Show all alerts with current prices
  ${c.green}remove${c.reset} <index>                 Remove alert by number
  ${c.green}watch${c.reset}                          Monitor loop (30s interval)

${c.bold}Examples:${c.reset}
  node index.js add SOL --above 200
  node index.js add BONK --below 0.00001
  node index.js add SOL --change 5
  node index.js list
  node index.js remove 1
  node index.js watch
`);
}
