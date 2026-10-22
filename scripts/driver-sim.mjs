/** CLI driver simulator: node scripts/driver-sim.mjs <driverId> <orderId> */
const [driverId, orderId] = process.argv.slice(2);
if (!driverId || !orderId) { console.error('usage: node scripts/driver-sim.mjs <driverId> <orderId>'); process.exit(1); }
const DISPATCH_URL = process.env.DISPATCH_URL || 'http://localhost:3003';
const from = { lat: 18.4640, lng: 73.8685 }, to = { lat: 18.4700, lng: 73.8760 };
let i = 0;
const t = setInterval(async () => {
  i = Math.min(i + 0.05, 1);
  const lat = from.lat + (to.lat - from.lat) * i;
  const lng = from.lng + (to.lng - from.lng) * i;
  const res = await fetch(`${DISPATCH_URL}/location`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ driverId, orderId, lat, lng, speed: 8.5, heading: 42 }),
  });
  console.log(res.ok ? `ping ${lat.toFixed(5)},${lng.toFixed(5)}` : `failed ${res.status}`);
  if (i >= 1) { clearInterval(t); console.log('arrived'); }
}, 3000);
