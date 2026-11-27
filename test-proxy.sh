#!/bin/bash
# Test GoldBank -> GTK API proxy
set -e

# Start GTK API
cd /home/amos/dev/gb/GTK
PORT=3001 NODE_ENV=development node src/api/server.js &
GTK_PID=$!
sleep 3

# Test GTK API
echo "=== GTK API Health ==="
curl -s http://localhost:3001/health || echo "FAILED"
echo ""
echo "=== Direct System Info ==="
curl -s --max-time 15 http://localhost:3001/api/v1/system/info -H "x-api-key: gtk_api_key_prod_2026_a1b2c3d4e5" || echo "FAILED"
echo ""

# Start GoldBank
cd /home/amos/dev/server-goldbank
node serve.js &
GB_PID=$!
sleep 3

echo "=== GoldBank Health ==="
curl -s http://localhost:8082/health || echo "FAILED"
echo ""

# Login
LOGIN=$(curl -s -X POST http://localhost:8082/api/auth/login -H "Content-Type: application/json" -d '{"email":"test@goldbank.com.br","password":"12345678"}')
TOKEN=$(node -e "console.log(JSON.parse(process.argv[1]).token)" "$LOGIN" 2>&1)
echo "Token OK: ${#TOKEN} chars"

echo ""
echo "=== GTK PRICE via GoldBank ==="
curl -s --max-time 30 http://localhost:8082/api/gtk/price
echo ""

echo ""
echo "=== GTK BALANCE via GoldBank ==="
curl -s --max-time 30 -H "Authorization: Bearer $TOKEN" "http://localhost:8082/api/gtk/balance/0x40E006c4F132fEC2AC273Ea7CC802766136Bc236"
echo ""

# Cleanup
kill $GTK_PID $GB_PID 2>/dev/null || true
