// Writes public/sample-sales.csv: 1,000 synthetic orders, the same every run.
import { writeFileSync } from 'node:fs'

function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const random = mulberry32(42)
const pick = (items) => items[Math.floor(random() * items.length)]
const regions = ['North', 'South', 'East', 'West']
const regionLift = { North: 1.0, South: 0.85, East: 1.1, West: 1.25 }
const products = [
  ['Desk lamp', 34],
  ['Office chair', 189],
  ['Monitor stand', 59],
  ['Keyboard', 79],
  ['Headphones', 129],
  ['Notebook pack', 12],
]
const channels = ['Online', 'Retail']

const start = Date.UTC(2025, 0, 1)
const rows = ['order_id,order_date,region,product,channel,units,unit_price,discount,revenue']
for (let i = 1; i <= 1000; i++) {
  const day = Math.floor(random() * 365)
  const date = new Date(start + day * 86_400_000).toISOString().slice(0, 10)
  const region = pick(regions)
  const [product, price] = pick(products)
  const channel = random() < 0.62 ? 'Online' : pick(channels)
  // Busier towards the end of the year, so a monthly trend has a shape.
  const season = 1 + (day / 365) * 0.6
  const units = Math.max(1, Math.round(random() * 20 * season * regionLift[region]))
  const discount = random() < 0.03 ? '' : (Math.round(random() * 30) / 100).toFixed(2)
  const revenue = (units * price * (1 - Number(discount || 0))).toFixed(2)
  rows.push(
    [`A${String(i).padStart(4, '0')}`, date, region, product, channel, units, price.toFixed(2), discount, revenue].join(','),
  )
}

writeFileSync(new URL('../public/sample-sales.csv', import.meta.url), rows.join('\n') + '\n')
console.log(`wrote ${rows.length - 1} rows`)
