# MoonAlert

CLI tool to set price alerts for tokens and get notified when they trigger. Uses the MoonPay CLI (`mp`) to fetch token data from Solana.

## Requirements

- Node.js
- MoonPay CLI (`mp`) installed and available in PATH

## Usage

### Add alerts

```bash
# Alert when SOL goes above $200
node index.js add SOL --above 200

# Alert when BONK drops below $0.00001
node index.js add BONK --below 0.00001

# Alert on 5%+ price change in either direction
node index.js add SOL --change 5
```

### List alerts

```bash
node index.js list
```

### Remove an alert

```bash
node index.js remove 1
```

### Watch mode

Monitors all alerts every 30 seconds. Rings terminal bell when an alert triggers.

```bash
node index.js watch
```

## How it works

1. Token search uses `mp token search` to find the token address on Solana.
2. Price checks use `mp token retrieve` to get the current USD price.
3. Alerts are stored locally in `.alerts.json`.
4. Watch mode polls prices in a loop, printing a table and firing bell notifications on trigger.
