import { useEffect, useMemo, useRef, useState } from 'react'
import { NavIcon, SidebarLogo, type AdminTab } from '../components/AdminChrome'
import { HOURS_DATA, REV_DATA, UNITS_DATA } from '../data/mock'
import {
  fetchCustomerPhones,
  fetchEmailSends,
  fetchEmailTemplates,
  readEmailBanner,
  recordEmailSend,
  saveEmailTemplate,
  writeEmailBanner,
  type EmailSendRow,
} from '../lib/backend'
import { readShopSettings, writeShopSettings, type ShopSettings } from '../lib/shopSettings'
import { setUseMock, supabase, supabaseConfigured } from '../lib/supabase'
import type { BoxSizeOption, Flavour, Order, OrderStatus, StockMap } from '../types'

const CLOCK_HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18]
const CLOCK_LABELS = ['10', '11', '12', '1', '2', '3', '4', '5', '6']

function localDay(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
}

function parseSlot(slot: string, pickupDate: string | undefined, now: number): Date | null {
  const match = slot.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i)
  if (!match) return null
  let hours = Number(match[1])
  const minutes = Number(match[2] ?? '0')
  const ap = match[3].toLowerCase()
  if (ap === 'pm' && hours < 12) hours += 12
  if (ap === 'am' && hours === 12) hours = 0
  const when = pickupDate ? new Date(`${pickupDate}T12:00:00`) : new Date(now)
  when.setHours(hours, minutes, 0, 0)
  return when
}

function boxName(order: Order) {
  if (order.boxes.length !== 1) return order.boxes.length ? `${order.boxes.length} boxes` : 'Box'
  return order.boxes[0].size === 'large' ? 'Large Box' : 'Small Box'
}

function formatWait(seconds: number) {
  const total = Math.max(0, Math.round(seconds))
  return `${Math.floor(total / 60)} min ${total % 60} sec`
}

function flavourName(id: string, flavours: Flavour[]) {
  return flavours.find(f => f.id === id)?.name ?? id
}

/** A small box is the free box, so the order line only describes the large boxes. */
function orderLines(order: Order, flavours: Flavour[]) {
  const large = order.boxes.filter(b => b.size === 'large')
  const shown = large.length ? large : order.boxes
  return shown.map(b => ({
    label: large.length ? 'Large Box' : null,
    flavours: b.slots.filter((id): id is string => Boolean(id)).map(id => flavourName(id, flavours)),
  }))
}

type DirectoryCustomer = {
  key: string
  name: string
  email: string | null
  phone: string | null
  orders: Order[]
  orderCount: number
  spend: number
  loyaltyBoxes: number
}

function customerKey(order: Order) {
  const email = order.email?.trim().toLowerCase()
  if (email) return `email:${email}`
  const name = order.name.trim().toLowerCase()
  if (name && name !== 'walk-in' && name !== 'walk in') return `name:${name}`
  return `order:${order.id}`
}

/** Walk-ins have one clock: when the order was placed. A pre-order also has a collection slot. */
function orderClock(order: Order) {
  const ordered = order.placedAt
  const slot = order.slot?.replace(/\s*slot$/i, '').trim()
  if (order.source === 'preorder' && slot && slot.toLowerCase() !== ordered.toLowerCase()) {
    return { time: slot, ordered }
  }
  return { time: ordered, ordered: undefined as string | undefined }
}

function formatMoney(n: number) {
  return Number.isInteger(n) ? `£${n}` : `£${n.toFixed(2)}`
}

function startOfDay(date: Date) {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  return next
}

function inRange(createdAt: string, range: 'today' | '7d' | '30d' | 'all', now: number) {
  if (range === 'all') return true
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  if (range === '7d') start.setDate(start.getDate() - 6)
  if (range === '30d') start.setDate(start.getDate() - 29)
  const t = Date.parse(createdAt)
  return t >= start.getTime() && t <= now
}

const TABS: Array<{ id: AdminTab; label: string; title: string }> = [
  { id: 'dashboard', label: 'Dashboard', title: 'Dashboard' },
  { id: 'liveops', label: 'Live ops', title: 'Live Ops' },
  { id: 'orders', label: 'Orders', title: 'Orders' },
  { id: 'customers', label: 'Customers', title: 'Customers' },
  { id: 'menu', label: 'Menu', title: 'Menu' },
  { id: 'emails', label: 'Notifications', title: 'Notifications' },
  { id: 'settings', label: 'Settings', title: 'Settings' },
]

const AVATAR_COLORS = ['#1A4FA0', '#7B3F6E', '#D4697A', '#5C7A5C', '#4A2C2A', '#C4882D', '#B5651D', '#153E82']

type MailCard = {
  id: string
  title: string
  reason: string
  emoji: string
  tint: string
  subject: string
  body: string
  delayDays: number
  active: boolean
}

const MAIL_CARDS: MailCard[] = [
  {
    id: 'nudge',
    title: 'Loyalty nudge',
    reason: 'Sent after order 4 — "you\'re one away"',
    emoji: '🎁',
    tint: '#ede9fe',
    subject: "You're SO close to a free Puffie box 🎁",
    body: "Hey {{first_name}} 👋\n\nYou've had 4 Puffies boxes so far — you're literally ONE order away from a FREE box on us. 🎉\n\nNext time you see us, just mention your email at the counter and we'll stamp you over the line.\n\nSee you soon,\nThe Puffies team 🫧",
    delayDays: 2,
    active: true,
  },
  {
    id: 'free_box',
    title: 'Free box thank you',
    reason: 'Sent after order 5 — redeem your free box',
    emoji: '🫧',
    tint: '#fef3c7',
    subject: 'Your FREE Puffies box is waiting 🎁',
    body: "Hey {{first_name}} 🎉\n\nYou did it! You've had 5 Puffies boxes — your next box is completely FREE on us.\n\nJust come find us at the next pop-up, mention your email and we'll sort you out. No catch, just love.\n\nCan't wait to see you,\nThe Puffies team 🫧",
    delayDays: 0,
    active: true,
  },
  {
    id: 'welcome',
    title: 'Welcome email',
    reason: 'Sent after first order',
    emoji: '👋',
    tint: '#f3f0eb',
    subject: 'Welcome to the Puffies fam 🫧',
    body: "Hey {{first_name}} 👋\n\nThanks so much for trying Puffies — hope you loved it!\n\nKeep an eye on our Instagram to find out where we pop up next.\n\nSee you soon,\nThe Puffies team",
    delayDays: 1,
    active: false,
  },
]

function daysAgo(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return '1 day ago'
  return `${days} days ago`
}

function sentOn(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

type ChartPoint = { l: string; v: number }

function AxisChart({
  data,
  formatTick,
  formatTip,
  showAllTips = false,
  barWidth = '72%',
}: {
  data: ReadonlyArray<ChartPoint>
  formatTick: (n: number) => string
  formatTip?: (n: number) => string
  showAllTips?: boolean
  barWidth?: string
}) {
  const max = Math.max(...data.map(d => d.v), 1)
  const ticks = [max, Math.round(max / 2), 0]
  return (
    <div className="axis-chart">
      <div className="axis-y">
        {ticks.map(t => (
          <span key={t}>{formatTick(t)}</span>
        ))}
      </div>
      <div className="axis-plot">
        <div className="axis-grid" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <div className="axis-bars">
          {data.map((d, i) => {
            const peak = showAllTips ? d.v === max : i === data.length - 1
            const showTip = showAllTips || peak
            return (
              <div className="axis-col" key={`${d.l}-${i}`}>
                <div className="axis-bar-wrap">
                  <span className="axis-tip">{showTip ? (formatTip ?? formatTick)(d.v) : ''}</span>
                  <div className="axis-bar-slot">
                    <div
                      className="axis-bar"
                      style={{
                        height: `${Math.max(6, (d.v / max) * 100)}%`,
                        width: barWidth,
                        opacity: peak ? 1 : 0.35 + 0.45 * (d.v / max),
                      }}
                    />
                  </div>
                </div>
                <span className={`axis-x${peak ? ' peak' : ''}`}>{d.l}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function StatusPill({ status }: { status: OrderStatus }) {
  const label =
    status === 'collected' ? 'Collected ✓' : status === 'ready' ? 'Ready' : status === 'in_queue' ? 'In queue' : status === 'pending' ? 'Awaiting' : 'Cancelled'
  return <span className={`status-pill ${status}`}>{label}</span>
}

interface Props {
  orders: Order[]
  stock: StockMap
  flavours: Flavour[]
  boxSizes: BoxSizeOption[]
  noNav: boolean
  useMock: boolean
  onSetStatus: (id: number, status: OrderStatus) => void
  onStockChange: (id: string, qty: number) => void
  onToggleOut: (id: string) => void
  onSaveCustomerEmail: (orderIds: number[], email: string, name: string, previousEmail?: string) => void
  onSaveFlavour: (flavour: Flavour) => void
  onAddFlavour: (flavour: Flavour, qty: number) => void
  onBoxChange: (id: BoxSizeOption['id'], price: number, active: boolean) => void
}

export default function AdminScreen({
  orders,
  stock,
  flavours,
  boxSizes,
  noNav,
  useMock,
  onSetStatus,
  onStockChange,
  onToggleOut,
  onSaveCustomerEmail,
  onSaveFlavour,
  onAddFlavour,
  onBoxChange,
}: Props) {
  const [tab, setTab] = useState<AdminTab>('dashboard')
  const [revRange, setRevRange] = useState<'7d' | '30d' | 'all'>('7d')
  const [hoursRange, setHoursRange] = useState<'today' | '7d' | '30d' | 'all'>('today')
  const [unitsRange, setUnitsRange] = useState<'today' | '7d' | '30d' | 'all'>('today')
  const [ordSearch, setOrdSearch] = useState('')
  const [ordFilter, setOrdFilter] = useState<'all' | 'till' | 'kiosk' | 'preorder'>('all')
  const [ordRange, setOrdRange] = useState<'today' | 'week' | 'month' | 'custom'>('today')
  const [ordFrom, setOrdFrom] = useState('')
  const [ordTo, setOrdTo] = useState('')
  const [appliedFrom, setAppliedFrom] = useState('')
  const [appliedTo, setAppliedTo] = useState('')
  const [orderPage, setOrderPage] = useState({ key: '', count: 8 })
  const [custSearch, setCustSearch] = useState('')
  const [custFilter, setCustFilter] = useState<'all' | 'repeat' | 'loyalty' | 'noemail'>('all')
  const [openCustomer, setOpenCustomer] = useState<string | null>(null)
  const [emailDraft, setEmailDraft] = useState('')
  const [emailDraftKey, setEmailDraftKey] = useState<string | null>(null)
  const [phones, setPhones] = useState<Record<string, string>>({})
  const [stockOverride, setStockOverride] = useState<number | null>(null)
  const [batchValue, setBatchValue] = useState('')
  const [stockNote, setStockNote] = useState<string | null>(null)
  const [addFlavourOpen, setAddFlavourOpen] = useState(false)
  const [editingFlavour, setEditingFlavour] = useState<string | null>(null)
  const [nfName, setNfName] = useState('')
  const [nfEmoji, setNfEmoji] = useState('')
  const [nfType, setNfType] = useState<'sweet' | 'savoury'>('sweet')
  const [nfNote, setNfNote] = useState('')
  const [nfPhoto, setNfPhoto] = useState('')
  const [nfStock, setNfStock] = useState('20')
  const [mailCards, setMailCards] = useState<MailCard[]>(MAIL_CARDS)
  const [mailSends, setMailSends] = useState<EmailSendRow[]>([])
  const [openMail, setOpenMail] = useState<string | null>(null)
  const [mailDraft, setMailDraft] = useState<MailCard | null>(null)
  const [mailBanner, setMailBanner] = useState('')
  const [mailPreview, setMailPreview] = useState(false)
  const [logFilter, setLogFilter] = useState('all')
  const [shop, setShop] = useState<ShopSettings>(() => readShopSettings())
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const pushedIds = useRef(new Set<number>())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const stockAlerts: Array<Flavour & { kind: 'out' | 'low'; qty: number }> = []
  for (const flavour of flavours) {
    const row = stock[flavour.id]
    if (!row) continue
    if (row.isOut || row.qty === 0) stockAlerts.push({ ...flavour, kind: 'out', qty: row.qty })
    else if (row.qty <= 4) stockAlerts.push({ ...flavour, kind: 'low', qty: row.qty })
  }

  const collected = orders.filter(o => o.status === 'collected')
  const liveOrders = orders.some(o => o.createdAt)
  const todayKey = localDay(new Date(now))
  const todayOrders = orders.filter(o => {
    if (o.status === 'cancelled') return false
    if (!o.createdAt) return !liveOrders
    return localDay(new Date(o.createdAt)) === todayKey
  })
  const paidToday = todayOrders.filter(o => o.status !== 'pending')
  const revenueToday = paidToday.reduce((sum, o) => sum + o.total, 0)
  const avgOrder = paidToday.length ? revenueToday / paidToday.length : 0
  const customerCounts = new Map<string, number>()
  for (const order of orders) {
    if (order.status === 'cancelled') continue
    const key = (order.email || order.name).trim().toLowerCase()
    if (!key) continue
    customerCounts.set(key, (customerCounts.get(key) ?? 0) + 1)
  }
  const repeatCustomers = [...customerCounts.values()].filter(count => count > 1).length
  const kitchenOrders = orders.filter(o => (o.status === 'in_queue' || o.status === 'ready') && o.createdAt)
  const avgWaitSec = kitchenOrders.length
    ? kitchenOrders.reduce((sum, o) => sum + (now - Date.parse(o.createdAt!)) / 1000, 0) / kitchenOrders.length
    : null

  const upcoming = useMemo(() => {
    return orders
      .filter(o => o.source === 'preorder' && o.status === 'pending' && o.slot)
      .map(order => {
        const at = parseSlot(order.slot!, order.pickupDate, now)
        const pushSec = shop.autoPushMinutes * 60
        return { order, secondsLeft: at ? Math.round((at.getTime() - pushSec * 1000 - now) / 1000) : null }
      })
      .filter((item): item is { order: Order; secondsLeft: number } => item.secondsLeft !== null)
      .sort((a, b) => a.secondsLeft - b.secondsLeft)
  }, [orders, now, shop.autoPushMinutes])

  useEffect(() => {
    if (shop.autoPushMinutes === 0) return
    for (const item of upcoming) {
      if (item.secondsLeft > 0 || pushedIds.current.has(item.order.id)) continue
      pushedIds.current.add(item.order.id)
      onSetStatus(item.order.id, 'in_queue')
    }
  }, [upcoming, onSetStatus, shop.autoPushMinutes])

  const revenueSeries = useMemo(() => {
    if (!liveOrders) return REV_DATA[revRange]
    const paid = orders.filter(o => o.createdAt && o.status !== 'cancelled' && o.status !== 'pending')
    if (revRange === '7d') {
      return Array.from({ length: 7 }, (_, i) => {
        const day = new Date(now)
        day.setHours(12, 0, 0, 0)
        day.setDate(day.getDate() - (6 - i))
        const key = localDay(day)
        const v = paid.filter(o => localDay(new Date(o.createdAt!)) === key).reduce((sum, o) => sum + o.total, 0)
        return { l: day.toLocaleDateString([], { weekday: 'short' }), v: Math.round(v) }
      })
    }
    if (revRange === '30d') {
      return Array.from({ length: 4 }, (_, i) => {
        const end = new Date(now)
        end.setHours(23, 59, 59, 999)
        end.setDate(end.getDate() - (3 - i) * 7)
        const start = new Date(end)
        start.setDate(start.getDate() - 6)
        start.setHours(0, 0, 0, 0)
        const v = paid
          .filter(o => {
            const t = Date.parse(o.createdAt!)
            return t >= start.getTime() && t <= end.getTime()
          })
          .reduce((sum, o) => sum + o.total, 0)
        return { l: `W${i + 1}`, v: Math.round(v) }
      })
    }
    const months = new Map<string, { l: string; v: number }>()
    for (const order of paid) {
      const day = new Date(order.createdAt!)
      const key = `${day.getFullYear()}-${day.getMonth()}`
      const row = months.get(key) ?? { l: day.toLocaleDateString([], { month: 'short' }), v: 0 }
      row.v += order.total
      months.set(key, row)
    }
    const series = [...months.values()].map(row => ({ ...row, v: Math.round(row.v) }))
    return series.length ? series : [{ l: 'Now', v: 0 }]
  }, [liveOrders, orders, revRange, now])

  const hoursSeries = useMemo(() => {
    if (!liveOrders) return HOURS_DATA[hoursRange]
    const counts = CLOCK_HOURS.map(() => 0)
    for (const order of orders) {
      if (!order.createdAt || order.status === 'cancelled') continue
      if (!inRange(order.createdAt, hoursRange, now)) continue
      const hour = new Date(order.createdAt).getHours()
      const index = CLOCK_HOURS.indexOf(hour)
      if (index >= 0) counts[index] += 1
    }
    return CLOCK_LABELS.map((l, i) => ({ l, v: counts[i] }))
  }, [liveOrders, orders, hoursRange, now])

  const unitSeries = useMemo(() => {
    if (!liveOrders) return UNITS_DATA[unitsRange]
    const counts = new Map<string, number>()
    for (const order of orders) {
      if (!order.createdAt || order.status === 'cancelled' || order.status === 'pending') continue
      if (!inRange(order.createdAt, unitsRange, now)) continue
      for (const box of order.boxes) {
        for (const id of box.slots) {
          if (!id) continue
          counts.set(id, (counts.get(id) ?? 0) + 1)
        }
      }
    }
    return [...counts.entries()]
      .map(([id, v]) => {
        const flavour = flavours.find(f => f.id === id)
        return { name: flavour?.name ?? id, emoji: flavour?.emoji ?? '🍡', hex: flavour?.hex ?? '#1A4FA0', v }
      })
      .sort((a, b) => b.v - a.v)
      .slice(0, 6)
  }, [liveOrders, orders, unitsRange, now, flavours])

  const walkInOrders = orders.filter(o => o.source !== 'preorder')
  const preOrders = orders.filter(o => o.source === 'preorder')
  const walkInCount = walkInOrders.length
  const preCount = preOrders.length
  const splitPct = walkInCount + preCount ? Math.round((walkInCount / (walkInCount + preCount)) * 100) : 50
  const walkInAvg = walkInCount ? walkInOrders.reduce((s, o) => s + o.total, 0) / walkInCount : 0
  const preAvg = preCount ? preOrders.reduce((s, o) => s + o.total, 0) / preCount : 0

  const units = unitSeries
  const maxUnit = Math.max(1, ...units.map(u => u.v))

  const filteredOrders = useMemo(() => {
    const q = ordSearch.trim().toLowerCase()
    const nowDate = new Date(now)
    const todayStart = startOfDay(nowDate).getTime()
    const weekStart = startOfDay(nowDate)
    const weekday = weekStart.getDay()
    weekStart.setDate(weekStart.getDate() - (weekday === 0 ? 6 : weekday - 1))
    const monthStart = startOfDay(nowDate)
    monthStart.setDate(1)
    const customFrom = appliedFrom ? Date.parse(`${appliedFrom}T00:00:00`) : null
    const customTo = appliedTo ? Date.parse(`${appliedTo}T23:59:59`) : null
    return orders.filter(o => {
      if (ordFilter !== 'all' && o.source !== ordFilter) return false
      if (q && !o.name.toLowerCase().includes(q) && !String(o.id).includes(q)) return false
      if (!o.createdAt) return ordRange === 'today'
      const t = Date.parse(o.createdAt)
      if (ordRange === 'today') return t >= todayStart
      if (ordRange === 'week') return t >= weekStart.getTime()
      if (ordRange === 'month') return t >= monthStart.getTime()
      if (customFrom !== null && customTo !== null) return t >= customFrom && t <= customTo
      return true
    })
  }, [orders, ordSearch, ordFilter, ordRange, appliedFrom, appliedTo, now])

  const orderQueryKey = `${ordSearch}|${ordFilter}|${ordRange}|${appliedFrom}|${appliedTo}`
  const ordVisible = orderPage.key === orderQueryKey ? orderPage.count : 8

  const exportOrders = () => {
    const rows = [
      ['Order', 'Name', 'Type', 'Box', 'Total', 'Time', 'Status'],
      ...filteredOrders.map(o => [
        `#${o.id}`,
        o.name,
        o.source === 'preorder' ? 'Pre-order' : o.source === 'kiosk' ? 'Kiosk' : 'Walk-in',
        orderLines(o, flavours)
          .map(line => (line.label ? `${line.label} (${line.flavours.join(', ')})` : line.flavours.join(', ')))
          .join(' + '),
        `£${o.total.toFixed(2)}`,
        o.placedAt,
        o.status,
      ]),
    ]
    const csv = rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
    const link = document.createElement('a')
    link.href = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`
    link.download = `puffies-orders-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
  }

  const directory = useMemo(() => {
    const groups = new Map<string, DirectoryCustomer>()
    for (const order of orders) {
      const key = customerKey(order)
      const existing = groups.get(key)
      const kept = order.status !== 'cancelled'
      if (!existing) {
        const email = order.email?.trim() || null
        groups.set(key, {
          key,
          name: order.name,
          email,
          phone: email ? phones[email.toLowerCase()] ?? null : null,
          orders: [order],
          orderCount: kept ? 1 : 0,
          spend: kept ? order.total : 0,
          loyaltyBoxes: kept ? 1 : 0,
        })
      } else {
        existing.orders.push(order)
        if (kept) {
          existing.orderCount += 1
          existing.spend += order.total
          existing.loyaltyBoxes += 1
        }
        if (!existing.email && order.email) existing.email = order.email.trim()
      }
    }
    return [...groups.values()].sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name))
  }, [orders, phones])

  const visibleCustomers = useMemo(() => {
    const q = custSearch.trim().toLowerCase()
    return directory.filter(c => {
      if (custFilter === 'repeat' && c.orderCount < 2) return false
      if (custFilter === 'loyalty' && (!shop.loyaltyActive || c.loyaltyBoxes < Math.max(1, shop.stampsToFree - 2))) return false
      if (custFilter === 'noemail' && c.email) return false
      if (!q) return true
      return (
        c.name.toLowerCase().includes(q) ||
        (c.email ?? '').toLowerCase().includes(q) ||
        (c.phone ?? '').includes(q)
      )
    })
  }, [directory, custSearch, custFilter, shop.loyaltyActive, shop.stampsToFree])

  const repeatCustomersAll = directory.filter(c => c.orderCount > 1).length

  const soldByFlavour = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const order of orders) {
      if (order.status === 'cancelled') continue
      for (const box of order.boxes) {
        for (const id of box.slots) {
          if (!id) continue
          counts[id] = (counts[id] ?? 0) + 1
        }
      }
    }
    return counts
  }, [orders])

  const stockTotal = useMemo(() => Object.values(stock).reduce((sum, row) => sum + row.qty, 0), [stock])
  const totalStock = stockOverride ?? stockTotal

  useEffect(() => {
    if (useMock) return
    void fetchEmailTemplates().then(rows => {
      if (!rows) return
      setMailCards(current =>
        current.map(card => {
          const live = rows.find(row => row.id === card.id)
          if (!live) return card
          return {
            ...card,
            subject: live.subject,
            body: live.body,
            delayDays: live.delayHours <= 0 ? 0 : Math.min(3, Math.round(live.delayHours / 24)),
            active: live.active,
          }
        }),
      )
    })
    void fetchEmailSends().then(rows => {
      if (rows) setMailSends(rows)
    })
  }, [useMock])

  useEffect(() => {
    if (useMock) return
    void fetchCustomerPhones().then(rows => {
      const next: Record<string, string> = {}
      for (const row of rows) {
        if (row.email && row.phone) next[row.email.trim().toLowerCase()] = row.phone
      }
      setPhones(next)
    })
  }, [useMock])

  const heading = TABS.find(t => t.id === tab)?.title ?? 'Dashboard'
  const stockColor = totalStock === 0 ? '#ef4444' : totalStock <= 20 ? '#f59e0b' : '#22c55e'
  const stockLabel =
    totalStock === 0
      ? 'None left — sold out!'
      : totalStock <= 20
        ? `Only ${totalStock} left — running low`
        : `${totalStock} puff puffs ready · In stock`

  const openFlavourModal = (id?: string) => {
    const flavour = id ? flavours.find(item => item.id === id) : undefined
    setEditingFlavour(flavour?.id ?? null)
    setNfName(flavour?.name ?? '')
    setNfEmoji(flavour?.emoji ?? '')
    setNfType(flavour?.type ?? 'sweet')
    setNfNote(flavour?.note ?? '')
    setNfPhoto(flavour?.photo ?? '')
    setNfStock('20')
    setAddFlavourOpen(true)
  }

  const readPhoto = (file: File, apply: (url: string) => void) => {
    const reader = new FileReader()
    reader.onload = () => apply(String(reader.result ?? ''))
    reader.readAsDataURL(file)
  }

  const patchShop = (patch: Partial<ShopSettings>) => {
    const next = { ...shop, ...patch }
    setShop(next)
    writeShopSettings(next)
  }

  const endPopupDay = () => {
    const today = new Date()
    const month = String(today.getMonth() + 1).padStart(2, '0')
    const day = String(today.getDate()).padStart(2, '0')
    patchShop({ popupEndedOn: `${today.getFullYear()}-${month}-${day}` })
    setStockNote('Popup day ended')
  }

  const updatePassword = async () => {
    if (newPassword.length < 6) {
      setStockNote('Password must be at least 6 characters')
      return
    }
    if (newPassword !== confirmPassword) {
      setStockNote('Passwords do not match')
      return
    }
    if (!supabase) {
      setStockNote('Supabase is not connected')
      return
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) {
      setStockNote(error.message)
      return
    }
    setNewPassword('')
    setConfirmPassword('')
    setStockNote('Password updated')
  }

  // Stock toast auto-hides after 2.2s, matching the wireframe.
  useEffect(() => {
    if (!stockNote) return
    const t = window.setTimeout(() => setStockNote(null), 2200)
    return () => window.clearTimeout(t)
  }, [stockNote])

  return (
    <div className={`admin-shell${noNav ? ' no-nav' : ''}`}>
      <aside className="admin-sidebar">
        <div className="admin-sidebar-logo">
          <SidebarLogo />
        </div>
        <nav className="admin-sidenav">
          {TABS.map(t => (
            <button
              key={t.id}
              className={`admin-sidenav-item${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              <NavIcon id={t.id} />
              {t.label}
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-foot">
          <div className="live-badge">
            <span className="live-dot" /> {useMock ? 'Mock data' : 'Live · Supabase'}
          </div>
          {!useMock && (
            <button
              type="button"
              className="admin-signout"
              onClick={() => {
                void supabase?.auth.signOut()
              }}
            >
              Sign out →
            </button>
          )}
        </div>
      </aside>

      <main className="admin-content">
        <div className="admin-page-title">{heading}</div>
        {tab === 'emails' && openMail && mailDraft && (
          <div className="note-editor-bar">
            <button type="button" onClick={() => setOpenMail(null)} aria-label="Back">
              ←
            </button>
            <div>{mailDraft.title}</div>
            <input
              className="note-check"
              type="checkbox"
              checked={mailDraft.active}
              aria-label={mailDraft.active ? 'Active' : 'Off'}
              onChange={e => setMailDraft({ ...mailDraft, active: e.target.checked })}
            />
          </div>
        )}

        <div className="admin-body">
          {tab === 'dashboard' && (
            <>
              <div className="dash-stats-top">
                <div className="dash-card">
                  <div className="dash-num">{formatMoney(revenueToday)}</div>
                  <div className="dash-label">Today's revenue</div>
                </div>
                <div className="dash-card">
                  <div className="dash-num" style={{ color: '#4ED68A' }}>{todayOrders.length}</div>
                  <div className="dash-label">Orders today</div>
                </div>
              </div>
              <div className="dash-stats-bottom">
                <div className="dash-card center">
                  <div className="dash-num" style={{ color: '#f59e0b' }}>{formatMoney(avgOrder)}</div>
                  <div className="dash-label">Avg order</div>
                </div>
                <div className="dash-card center">
                  <div className="dash-num" style={{ color: '#7B3F6E' }}>{customerCounts.size}</div>
                  <div className="dash-label">Customers</div>
                </div>
                <div className="dash-card center">
                  <div className="dash-num" style={{ color: '#1A4FA0' }}>{repeatCustomers}</div>
                  <div className="dash-label">Repeat</div>
                </div>
              </div>

              <div className="panel dash-panel">
                <div className="panel-head">
                  <div className="panel-title">Revenue</div>
                  <div className="rev-ranges">
                    {(['7d', '30d', 'all'] as const).map(r => (
                      <button key={r} className={`rev-range-btn${revRange === r ? ' active' : ''}`} onClick={() => setRevRange(r)}>
                        {r === 'all' ? 'All' : r}
                      </button>
                    ))}
                  </div>
                </div>
                <AxisChart data={revenueSeries} formatTick={n => `£${n}`} />
              </div>

              <div className="panel">
                <div className="panel-head">
                  <div className="panel-title">Order type split · today</div>
                </div>
                <div style={{ display: 'flex', borderRadius: 8, overflow: 'hidden', height: 28, marginBottom: 10 }}>
                  <div
                    style={{
                      background: '#1A4FA0',
                      width: `${splitPct}%`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'white' }}>Walk-in {splitPct}%</span>
                  </div>
                  <div
                    style={{
                      background: '#fbbf24',
                      width: `${100 - splitPct}%`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <span style={{ fontSize: 11, fontWeight: 700, color: 'white' }}>Pre {100 - splitPct}%</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <div style={{ width: 10, height: 10, borderRadius: 3, background: '#1A4FA0' }} />
                    <span style={{ fontSize: 11, color: '#6b6456', fontWeight: 600 }}>
                      {walkInCount} walk-in · £{walkInAvg.toFixed(2)} avg
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <div style={{ width: 10, height: 10, borderRadius: 3, background: '#fbbf24' }} />
                    <span style={{ fontSize: 11, color: '#6b6456', fontWeight: 600 }}>
                      {preCount} pre-order · £{preAvg.toFixed(2)} avg
                    </span>
                  </div>
                </div>
              </div>

              <div className="panel dash-panel">
                <div className="panel-head">
                  <div className="panel-title">Busiest hours</div>
                  <select className="dash-select" value={hoursRange} onChange={e => setHoursRange(e.target.value as typeof hoursRange)}>
                    <option value="today">Today</option>
                    <option value="7d">Last 7 days</option>
                    <option value="30d">Last 30 days</option>
                    <option value="all">All time</option>
                  </select>
                </div>
                <AxisChart data={hoursSeries} formatTick={n => String(n)} showAllTips barWidth="84%" />
              </div>

              <div className="panel dash-panel">
                <div className="panel-head">
                  <div className="panel-title">Units sold</div>
                  <select className="dash-select" value={unitsRange} onChange={e => setUnitsRange(e.target.value as typeof unitsRange)}>
                    <option value="today">Today</option>
                    <option value="7d">Last 7 days</option>
                    <option value="30d">Last 30 days</option>
                    <option value="all">All time</option>
                  </select>
                </div>
                {units.map(u => (
                  <div className="unit-row" key={u.name}>
                    <span className="unit-emoji">{u.emoji}</span>
                    <div className="unit-name">{u.name}</div>
                    <div className="unit-track">
                      <div className="unit-fill" style={{ width: `${(u.v / maxUnit) * 100}%`, background: u.hex }} />
                    </div>
                    <div className="unit-val">{u.v}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'liveops' && (
            <>
              <div className="ops-counts">
                <div className="ops-count">
                  <div className="ops-count-num" style={{ color: '#f59e0b' }}>
                    {orders.filter(o => o.status === 'pending').length}
                  </div>
                  <div className="ops-count-label">Awaiting payment</div>
                </div>
                <div className="ops-count">
                  <div className="ops-count-num" style={{ color: '#1A4FA0' }}>
                    {orders.filter(o => o.status === 'in_queue').length}
                  </div>
                  <div className="ops-count-label">In queue</div>
                </div>
                <div className="ops-count">
                  <div className="ops-count-num" style={{ color: '#4ED68A' }}>
                    {orders.filter(o => o.status === 'ready').length}
                  </div>
                  <div className="ops-count-label">Ready</div>
                </div>
                <div className="ops-count">
                  <div className="ops-count-num" style={{ color: '#9a9488' }}>
                    {collected.length}
                  </div>
                  <div className="ops-count-label">Collected</div>
                </div>
              </div>

              <div className="ops-wait">
                <div>
                  <div className="ops-wait-label">Avg wait time today</div>
                  <div className="ops-wait-value">{avgWaitSec === null ? '—' : formatWait(avgWaitSec)}</div>
                </div>
                <div className="ops-wait-side">
                  <div className="ops-wait-peak">
                    {kitchenOrders.length ? `${kitchenOrders.length} open in the kitchen` : 'No open tickets'}
                  </div>
                </div>
              </div>

              <div className="ops-card">
                <div className="ops-card-head">
                  <div className="ops-card-title">Pre-orders coming up</div>
                  <div className="ops-card-note">
                    {shop.autoPushMinutes === 0 ? 'Manual only' : `Auto-push ${shop.autoPushMinutes} min before slot`}
                  </div>
                </div>
                {upcoming.length === 0 && <div className="ops-empty">No pre-orders coming up</div>}
                {upcoming.map(item => {
                  const mins = Math.max(0, Math.ceil(item.secondsLeft / 60))
                  const urgent = item.secondsLeft <= (shop.autoPushMinutes || 15) * 60
                  return (
                    <div className="ops-row" key={item.order.id} style={{ borderLeftColor: urgent ? '#fbbf24' : '#ede8df' }}>
                      <div className="ops-clock" aria-hidden>
                        ⏰
                      </div>
                      <div className="ops-row-info">
                        <div className="ops-row-name">
                          {item.order.name} · {boxName(item.order)}
                        </div>
                        <div className="ops-row-meta">
                          {item.order.slot} slot ·{' '}
                          {urgent ? (
                            <>
                              pushing in <strong style={{ color: '#f59e0b' }}>{mins} min</strong>
                            </>
                          ) : (
                            <>in {mins} min</>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`ops-pull${urgent ? ' now' : ''}`}
                        onClick={() => {
                          pushedIds.current.add(item.order.id)
                          onSetStatus(item.order.id, 'in_queue')
                        }}
                      >
                        Pull now
                      </button>
                    </div>
                  )
                })}
              </div>

              <div className="ops-card">
                <div className="ops-card-head">
                  <div className="ops-card-title">Stock alerts</div>
                </div>
                {stockAlerts.length === 0 && <div className="ops-empty">No stock alerts</div>}
                {stockAlerts.map(alert => (
                  <div
                    className="ops-row"
                    key={alert.id}
                    style={{ borderLeftColor: alert.kind === 'out' ? '#ef4444' : '#fbbf24' }}
                  >
                    <div className="ops-clock" aria-hidden>
                      {alert.emoji}
                    </div>
                    <div className="ops-row-info">
                      <div className="ops-row-name" style={{ color: alert.kind === 'out' ? '#ef4444' : '#f59e0b' }}>
                        {alert.name} — {alert.kind === 'out' ? 'SOLD OUT' : 'Low stock'}
                      </div>
                      <div className="ops-row-meta">
                        {alert.kind === 'out' ? 'Marked sold out' : `~${alert.qty} portions remaining`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className={alert.kind === 'out' ? 'ops-stock out' : 'ops-stock low'}
                      onClick={() => onToggleOut(alert.id)}
                    >
                      {alert.kind === 'out' ? 'Back in' : 'Mark out'}
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'orders' && (
            <>
              <div className="ord-tools">
                <input
                  className="ord-search"
                  placeholder="🔍  Search by name, order number…"
                  value={ordSearch}
                  onChange={e => setOrdSearch(e.target.value)}
                />
                <div className="ord-filters">
                  {(
                    [
                      ['all', 'All'],
                      ['till', 'Walk-in'],
                      ['preorder', 'Pre-order'],
                      ['kiosk', 'Kiosk'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`ord-filter-btn${ordFilter === id ? ' active' : ''}`}
                      onClick={() => setOrdFilter(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="ord-filters">
                  {(
                    [
                      ['today', 'Today'],
                      ['week', 'This week'],
                      ['month', 'Month'],
                      ['custom', 'Custom range'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`ord-range-btn${ordRange === id ? ' active' : ''}`}
                      onClick={() => setOrdRange(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {ordRange === 'custom' && (
                  <div className="ord-custom">
                    <div className="ord-custom-label">Custom date range</div>
                    <div className="ord-custom-row">
                      <div>
                        <label htmlFor="ord-from">From</label>
                        <input id="ord-from" type="date" value={ordFrom} onChange={e => setOrdFrom(e.target.value)} />
                      </div>
                      <div>
                        <label htmlFor="ord-to">To</label>
                        <input id="ord-to" type="date" value={ordTo} onChange={e => setOrdTo(e.target.value)} />
                      </div>
                      <button
                        type="button"
                        className="ord-apply"
                        onClick={() => {
                          if (ordFrom && ordTo) {
                            setAppliedFrom(ordFrom)
                            setAppliedTo(ordTo)
                          }
                        }}
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                )}
                <div className="ord-summary-row">
                  <div className="ord-summary">
                    {filteredOrders.length} order{filteredOrders.length === 1 ? '' : 's'} · £
                    {filteredOrders.reduce((sum, o) => sum + o.total, 0).toFixed(2)}
                  </div>
                  <button type="button" className="ord-export" onClick={exportOrders}>
                    ↓ Export CSV
                  </button>
                </div>
              </div>

              <div className="ord-list">
                {filteredOrders.length === 0 && <div className="ops-empty">No orders match</div>}
                {filteredOrders.slice(0, ordVisible).map(o => {
                  const isPre = o.source === 'preorder'
                  const isKiosk = o.source === 'kiosk'
                  const accent = isPre ? '#1A4FA0' : isKiosk ? '#b45309' : undefined
                  const lines = orderLines(o, flavours)
                  const typeLabel = isPre ? 'Pre-order' : isKiosk ? 'Kiosk' : 'Walk-in'
                  return (
                    <div
                      key={o.id}
                      className="ord-item"
                      style={{
                        borderLeft: isPre ? '3px solid #1A4FA0' : isKiosk ? '3px solid #fbbf24' : undefined,
                        background: isPre ? 'rgba(26,79,160,.03)' : isKiosk ? 'rgba(251,191,36,.04)' : undefined,
                      }}
                    >
                      <div className="ord-row">
                        <div className="ord-num" style={{ color: accent }}>
                          #{o.id}
                        </div>
                        <div className="ord-main">
                          <div className="ord-name">
                            {o.name} {o.loyalty ? '🎁' : ''}
                          </div>
                          {lines.map((line, i) => (
                            <div key={i} className="ord-box">
                              {line.label && <div className="ord-box-size">{line.label}</div>}
                              <div className="ord-chips">
                                {line.flavours.map((name, j) => (
                                  <span key={j}>{name}</span>
                                ))}
                              </div>
                            </div>
                          ))}
                          <div className="ord-meta" style={{ color: accent }}>
                            {isPre ? '⏰ ' : isKiosk ? '🖥️ ' : ''}
                            {typeLabel} · {o.placedAt}
                          </div>
                          {o.note && <div className="ord-note">📝 {o.note}</div>}
                        </div>
                        <div className="ord-price">£{o.total.toFixed(2)}</div>
                        <StatusPill status={o.status} />
                      </div>
                    </div>
                  )
                })}
                {filteredOrders.length > ordVisible && (
                  <div className="ord-more">
                    <button type="button" onClick={() => setOrderPage({ key: orderQueryKey, count: ordVisible + 8 })}>
                      Load more orders ↓
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'customers' && (
            <>
              <div className="ord-tools">
                <input
                  className="ord-search"
                  placeholder="🔍  Search by name, email or phone…"
                  value={custSearch}
                  onChange={e => setCustSearch(e.target.value)}
                />
                <div className="ord-filters">
                  {(
                    [
                      ['all', 'All'],
                      ['repeat', 'Repeat ★'],
                      ['loyalty', 'Loyalty 🎁'],
                      ['noemail', 'No email'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`ord-filter-btn${custFilter === id ? ' active' : ''}`}
                      onClick={() => setCustFilter(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="ord-summary">
                  {directory.length} customer{directory.length === 1 ? '' : 's'} · {repeatCustomersAll} repeat
                </div>
              </div>
              <div className="ord-list">
                {visibleCustomers.length === 0 && <div className="ops-empty">No customers found</div>}
                {visibleCustomers.map(c => {
                  const open = openCustomer === c.key
                  const adding = emailDraftKey === c.key
                  return (
                    <div key={c.key} className="cust-block">
                      <div
                        className="cust-row"
                        onClick={() => {
                          setOpenCustomer(open ? null : c.key)
                          if (!open) setEmailDraft(c.email ?? '')
                        }}
                      >
                        <div
                          className="cust-avatar"
                          style={{ background: AVATAR_COLORS[c.name.charCodeAt(0) % AVATAR_COLORS.length] }}
                        >
                          {c.name.charAt(0)}
                        </div>
                        <div className="cust-main">
                          <div className="cust-name">
                            {c.name}
                            {shop.loyaltyActive && c.loyaltyBoxes >= shop.stampsToFree && (
                              <span className="cust-badge owed">🎁 Free box owed</span>
                            )}
                            {shop.loyaltyActive &&
                              c.loyaltyBoxes >= Math.max(1, shop.stampsToFree - 2) &&
                              c.loyaltyBoxes < shop.stampsToFree && (
                                <span className="cust-badge loyalty">★ {c.loyaltyBoxes} boxes</span>
                              )}
                          </div>
                          {c.email ? (
                            <div className="cust-contact">
                              {c.email}
                              {c.phone ? ` · ${c.phone}` : ''}
                            </div>
                          ) : (
                            <div className="cust-add-email" onClick={e => e.stopPropagation()}>
                              {!adding && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEmailDraftKey(c.key)
                                    setEmailDraft('')
                                  }}
                                >
                                  ＋ Add email
                                </button>
                              )}
                              {adding && (
                                <form
                                  onSubmit={e => {
                                    e.preventDefault()
                                    const next = emailDraft.trim()
                                    if (!next.includes('@')) return
                                    onSaveCustomerEmail(
                                      c.orders.map(order => order.id),
                                      next,
                                      c.name,
                                      c.email ?? undefined,
                                    )
                                    setEmailDraftKey(null)
                                  }}
                                >
                                  <input
                                    type="email"
                                    placeholder="their@email.com"
                                    value={emailDraft}
                                    onChange={e => setEmailDraft(e.target.value)}
                                  />
                                  <button type="submit">Save</button>
                                </form>
                              )}
                            </div>
                          )}
                          <div className="cust-orders-line">
                            {c.orderCount} order{c.orderCount === 1 ? '' : 's'} · {open ? '▲' : '▼'}
                          </div>
                        </div>
                        <div className="cust-spend">
                          <div>£{c.spend.toFixed(2)}</div>
                          <div>lifetime</div>
                        </div>
                      </div>
                      {open && (
                        <div className="cust-detail">
                          <div className="cust-detail-label">Order history · £{c.spend.toFixed(2)} lifetime</div>
                          {c.orders.map(order => {
                            const clock = orderClock(order)
                            const type =
                              order.source === 'preorder' ? 'Pre-order' : order.source === 'kiosk' ? 'Kiosk' : 'Walk-in'
                            const boxes = orderLines(order, flavours)
                              .map(line => line.label ?? 'Box')
                              .join(' + ')
                            return (
                              <div key={order.id} className="cust-hist">
                                <div>
                                  <div className="cust-hist-name">
                                    #{order.id}
                                    {boxes ? ` · ${boxes}` : ''}
                                  </div>
                                  <div className="cust-hist-meta">
                                    {clock.time} · {type}
                                    {clock.ordered ? ` · ordered ${clock.ordered}` : ''}
                                  </div>
                                </div>
                                <div className="cust-hist-total">£{order.total.toFixed(2)}</div>
                              </div>
                            )
                          })}
                          {c.email && (
                            <form
                              className="cust-email-form"
                              onClick={e => e.stopPropagation()}
                              onSubmit={e => {
                                e.preventDefault()
                                const next = emailDraft.trim()
                                if (!next.includes('@')) return
                                onSaveCustomerEmail(
                                  c.orders.map(order => order.id),
                                  next,
                                  c.name,
                                  c.email ?? undefined,
                                )
                              }}
                            >
                              <input
                                type="email"
                                aria-label="Email"
                                placeholder="their@email.com"
                                value={emailDraft}
                                onChange={e => setEmailDraft(e.target.value)}
                              />
                              <button type="submit">Save</button>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {tab === 'menu' && (
            <>
              <div className="menu-card">
                <div className="menu-card-head">
                  <div className="menu-card-title">Box sizes</div>
                </div>
                <div className="menu-box-list">
                  {boxSizes
                    .filter(box => box.id === 'small' || box.id === 'large')
                    .map((box, index, list) => (
                      <div key={box.id} className={`menu-box-row${index < list.length - 1 ? ' split' : ''}`}>
                        <div>
                          <div className="menu-box-name">{box.name}</div>
                          <div className="menu-box-desc">{box.slots} puffies</div>
                        </div>
                        <div className="menu-box-controls">
                          <label className="menu-price">
                            <span>£</span>
                            <input
                              type="number"
                              min={0}
                              value={box.priceFrom}
                              onChange={e => onBoxChange(box.id, Number(e.target.value), box.active)}
                            />
                          </label>
                          <button
                            type="button"
                            className={`menu-toggle${box.active ? ' on' : ''}`}
                            aria-pressed={box.active}
                            aria-label={box.active ? `Turn ${box.name} off` : `Turn ${box.name} on`}
                            onClick={() => onBoxChange(box.id, box.priceFrom, !box.active)}
                          />
                          <span className="menu-active-label">{box.active ? 'Active' : 'Off'}</span>
                        </div>
                      </div>
                    ))}
                </div>
              </div>

              <div className="menu-card">
                <div className="menu-card-head">
                  <div className="menu-card-title">🍡 Total puff puffs today</div>
                </div>
                <div className="menu-batch-row">
                  <div>
                    <div className="menu-stepper">
                      <button type="button" onClick={() => setStockOverride(Math.max(0, totalStock - 10))}>
                        −10
                      </button>
                      <button type="button" onClick={() => setStockOverride(Math.max(0, totalStock - 1))}>
                        −
                      </button>
                      <div className="menu-stepper-num">{totalStock}</div>
                      <button type="button" onClick={() => setStockOverride(totalStock + 1)}>
                        +
                      </button>
                      <button type="button" onClick={() => setStockOverride(totalStock + 10)}>
                        +10
                      </button>
                    </div>
                    <div className="menu-stock-caption">stock today</div>
                    <div className="menu-card-sub">Total dough balls baked for this session</div>
                  </div>
                  <div className="menu-batch-side">
                    <input
                      className="menu-batch-input"
                      type="number"
                      min={0}
                      placeholder="e.g. 200"
                      aria-label="Set stock today"
                      value={batchValue}
                      onChange={e => setBatchValue(e.target.value)}
                      onKeyDown={e => {
                        if (e.key !== 'Enter') return
                        const next = parseInt(batchValue, 10)
                        if (!Number.isNaN(next) && next >= 0) setStockOverride(next)
                        setBatchValue('')
                      }}
                    />
                    <div className="menu-stock-status" style={{ color: stockColor }}>
                      {stockLabel}
                    </div>
                  </div>
                </div>
              </div>

              <div className="menu-card">
                <div className="menu-card-head menu-card-head-row">
                  <div className="menu-card-title">Flavours</div>
                  <button type="button" className="menu-add" onClick={() => openFlavourModal()}>
                    + Add flavour
                  </button>
                </div>
                {(['sweet', 'savoury'] as const).map(type => (
                  <div key={type}>
                    <div className={`menu-section${type === 'savoury' ? ' next' : ''}`}>{type}</div>
                    {flavours
                      .filter(flavour => flavour.type === type)
                      .map(flavour => {
                        const row = stock[flavour.id]
                        const qty = row?.qty ?? 0
                        const soldOut = Boolean(row?.isOut)
                        const low = !soldOut && qty > 0 && qty <= 5
                        return (
                          <div key={flavour.id} className={`menu-flavour${soldOut ? ' out' : ''}`}>
                            <div className="menu-swatch-wrap">
                              <div className="menu-swatch" style={{ background: flavour.hex }}>
                                {flavour.photo ? <img src={flavour.photo} alt="" /> : <span>{flavour.emoji}</span>}
                              </div>
                              <label className="menu-cam" title="Upload photo">
                                📷
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={e => {
                                    const file = e.target.files?.[0]
                                    if (!file) return
                                    readPhoto(file, photo => onSaveFlavour({ ...flavour, photo }))
                                  }}
                                />
                              </label>
                            </div>
                            <div className="menu-flavour-info">
                              <div className="menu-flavour-title">
                                <span style={{ color: soldOut ? '#9a9488' : undefined }}>{flavour.name}</span>
                                {soldOut && <span className="menu-tag out">SOLD OUT</span>}
                                {low && <span className="menu-tag low">LOW</span>}
                              </div>
                              {flavour.note && <div className="menu-flavour-note">{flavour.note}</div>}
                              <div className="menu-flavour-stock">
                                <span className="menu-sold">{soldByFlavour[flavour.id] ?? 0} sold</span>
                                <label>
                                  Stock:
                                  <input
                                    type="number"
                                    min={0}
                                    value={qty}
                                    style={{
                                      borderColor: low ? '#fbbf24' : soldOut ? '#fecaca' : '#ede8df',
                                      background: soldOut ? '#fef2f2' : 'white',
                                    }}
                                    onChange={e => {
                                      const next = parseInt(e.target.value, 10) || 0
                                      onStockChange(flavour.id, next)
                                      setStockNote(
                                        `${flavour.emoji} ${flavour.name} — ${next === 0 ? 'auto sold out' : `stock set to ${next}`}`,
                                      )
                                    }}
                                  />
                                </label>
                              </div>
                            </div>
                            <div className="menu-flavour-side">
                              <button
                                type="button"
                                className={`menu-toggle${soldOut ? '' : ' on'}`}
                                aria-label={soldOut ? 'Mark in stock' : 'Mark sold out'}
                                onClick={() => {
                                  onToggleOut(flavour.id)
                                  setStockNote(
                                    `${flavour.emoji} ${flavour.name} — ${soldOut ? 'back in stock' : 'marked sold out'}`,
                                  )
                                }}
                              />
                              <span>{soldOut ? 'Off' : 'On'}</span>
                              <button type="button" className="menu-edit" onClick={() => openFlavourModal(flavour.id)}>
                                Edit
                              </button>
                            </div>
                          </div>
                        )
                      })}
                  </div>
                ))}
              </div>
            </>
          )}

          {tab === 'emails' && !openMail && (
            <>
              <div className="note-label">Email notifications</div>
              <div className="note-list">
                {mailCards.map(card => {
                  const sent = mailSends.filter(row => row.templateId === card.id)
                  const latest = sent[0]
                  return (
                    <button
                      key={card.id}
                      type="button"
                      className="note-card"
                      style={{ opacity: card.active ? 1 : 0.6 }}
                      onClick={() => {
                        setOpenMail(card.id)
                        setMailDraft(card)
                        setMailBanner(readEmailBanner(card.id))
                      }}
                    >
                      <span className="note-icon" style={{ background: card.tint }}>
                        {card.emoji}
                      </span>
                      <span className="note-copy">
                        <span className="note-title">{card.title}</span>
                        <span className="note-reason">{card.reason}</span>
                        <span className="note-meta">
                          <span className={card.active ? 'note-pill on' : 'note-pill'}>{card.active ? 'Active' : 'Off'}</span>
                          <span>
                            {sent.length === 0
                              ? '0 sent yet'
                              : `${sent.length} sent · last ${daysAgo(latest.sentAt)}`}
                          </span>
                        </span>
                      </span>
                      <span className="note-chevron">›</span>
                    </button>
                  )
                })}
              </div>

              <div className="note-label">Send log</div>
              <div className="ord-filters">
                <button
                  type="button"
                  className={`ord-filter-btn${logFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setLogFilter('all')}
                >
                  All
                </button>
                {mailCards.map(card => (
                  <button
                    key={card.id}
                    type="button"
                    className={`ord-filter-btn${logFilter === card.id ? ' active' : ''}`}
                    onClick={() => setLogFilter(card.id)}
                  >
                    {card.title}
                  </button>
                ))}
              </div>
              <div className="note-log">
                <div className="note-log-head">
                  <span>Customer</span>
                  <span>Type</span>
                  <span>Date</span>
                  <span>Status</span>
                </div>
                {mailSends.filter(row => logFilter === 'all' || row.templateId === logFilter).length === 0 && (
                  <div className="ops-empty">No emails sent yet</div>
                )}
                {mailSends
                  .filter(row => logFilter === 'all' || row.templateId === logFilter)
                  .map(row => (
                    <div key={row.id} className="note-log-row">
                      <span>
                        <strong>{row.name}</strong>
                        <em>{row.email}</em>
                      </span>
                      <span>{mailCards.find(card => card.id === row.templateId)?.title ?? row.templateId}</span>
                      <span>{sentOn(row.sentAt)}</span>
                      <span>
                        <span className="note-pill on">{row.status === 'failed' ? 'Failed' : 'Sent ✓'}</span>
                      </span>
                    </div>
                  ))}
              </div>
            </>
          )}

          {tab === 'emails' && openMail && mailDraft && (
            <div className="note-editor">
              <div className="note-panel">
                <div className="note-panel-title">Email banner</div>
                {mailBanner && (
                  <div className="note-banner">
                    <img src={mailBanner} alt="" />
                    <button type="button" onClick={() => setMailBanner('')}>
                      ✕ Remove
                    </button>
                  </div>
                )}
                {!mailBanner && (
                  <label className="note-upload">
                    <span>🖼</span>
                    <span>Upload banner</span>
                    <span>600px wide ideal</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={e => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        readPhoto(file, setMailBanner)
                      }}
                    />
                  </label>
                )}
              </div>

              <div className="note-panel">
                <div className="note-panel-title">Content</div>
                <label>
                  Subject line
                  <input
                    value={mailDraft.subject}
                    onChange={e => setMailDraft({ ...mailDraft, subject: e.target.value })}
                  />
                </label>
                <label>
                  Body <span>— use {'{{first_name}}'}</span>
                  <textarea
                    rows={6}
                    value={mailDraft.body}
                    onChange={e => setMailDraft({ ...mailDraft, body: e.target.value })}
                  />
                </label>
              </div>

              <div className="note-panel">
                <div className="note-panel-title">Send timing</div>
                <label>
                  Send delay
                  <select
                    value={mailDraft.delayDays}
                    onChange={e => setMailDraft({ ...mailDraft, delayDays: Number(e.target.value) })}
                  >
                    <option value={0}>Same day as trigger</option>
                    <option value={1}>1 day after</option>
                    <option value={2}>2 days after</option>
                    <option value={3}>3 days after</option>
                  </select>
                </label>
              </div>

              <div className="note-actions">
                <button
                  type="button"
                  className="note-save"
                  onClick={() => {
                    setMailCards(prev => prev.map(card => (card.id === mailDraft.id ? mailDraft : card)))
                    writeEmailBanner(mailDraft.id, mailBanner)
                    if (!useMock) {
                      void saveEmailTemplate({
                        id: mailDraft.id,
                        title: mailDraft.title,
                        trigger: mailDraft.reason,
                        subject: mailDraft.subject,
                        body: mailDraft.body,
                        delayHours: mailDraft.delayDays * 24,
                        active: mailDraft.active,
                      })
                    }
                    setStockNote('Email saved ✓')
                  }}
                >
                  Save changes
                </button>
                <button type="button" className="note-preview" onClick={() => setMailPreview(true)}>
                  👁 Preview
                </button>
              </div>

              <button
                type="button"
                className="note-send"
                onClick={() => {
                  const need =
                    mailDraft.id === 'nudge' ? 4 : mailDraft.id === 'free_box' ? 5 : 1
                  const already = new Set(
                    mailSends.filter(row => row.templateId === mailDraft.id).map(row => row.email.toLowerCase()),
                  )
                  const eligible = directory.filter(
                    customer =>
                      customer.email &&
                      !already.has(customer.email.toLowerCase()) &&
                      (mailDraft.id === 'free_box' ? customer.orderCount >= need : customer.orderCount === need),
                  )
                  if (!eligible.length) {
                    setStockNote('No new eligible customers right now')
                    return
                  }
                  void (async () => {
                    for (const customer of eligible) {
                      if (customer.email) await recordEmailSend(mailDraft.id, customer.email, customer.name)
                    }
                    const next = await fetchEmailSends()
                    if (next) setMailSends(next)
                    setStockNote(`Sending "${mailDraft.title}" to eligible customers… ✓`)
                  })()
                }}
              >
                ↗ Send now to eligible customers
              </button>

              {mailPreview && (
                <div className="note-modal" onClick={() => setMailPreview(false)}>
                  <div className="note-modal-card" onClick={e => e.stopPropagation()}>
                    <div className="note-modal-bar">
                      <div>Email preview</div>
                      <button type="button" onClick={() => setMailPreview(false)} aria-label="Close">
                        ✕
                      </button>
                    </div>
                    <div className="note-letter">
                      <div>
                        <div className="note-kicker">FROM</div>
                        <div>Puffies 🫧 &lt;hello@eatpuffies.com&gt;</div>
                      </div>
                      <div>
                        <div className="note-kicker">SUBJECT</div>
                        <div>{mailDraft.subject}</div>
                      </div>
                      {mailBanner && <img src={mailBanner} alt="" />}
                      <pre>{mailDraft.body.replace(/\{\{first_name\}\}/g, directory.find(c => c.name)?.name.split(' ')[0] || 'Khadija')}</pre>
                      <div className="note-letter-foot">Puffies · Birmingham · Unsubscribe</div>
                    </div>
                    <button type="button" onClick={() => setMailPreview(false)}>
                      Done
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'settings' && (
            <div className="set-page">
              <section className="set-card">
                <div className="set-row">
                  <div>
                    <div className="set-name">Use mock data</div>
                    <div className="set-hint">
                      {supabaseConfigured
                        ? useMock
                          ? 'Wireframe data only — Supabase is paused in this browser.'
                          : 'Live Supabase data — turn on to demo without writing to the DB.'
                        : 'Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable live mode.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`set-toggle${useMock ? ' on' : ''}`}
                    disabled={!supabaseConfigured}
                    aria-pressed={useMock}
                    onClick={() => {
                      setUseMock(!useMock)
                      window.location.reload()
                    }}
                  >
                    {useMock ? 'On' : 'Off'}
                  </button>
                </div>
              </section>

              <section className="set-card">
                <h2>Popup dates</h2>
                <div className="set-stack">
                  <label>
                    Start date
                    <input
                      type="date"
                      value={shop.startDate}
                      onChange={e => patchShop({ startDate: e.target.value })}
                    />
                  </label>
                  <label>
                    End date
                    <input type="date" value={shop.endDate} onChange={e => patchShop({ endDate: e.target.value })} />
                  </label>
                  <div>
                    <div className="set-label">Opening hours</div>
                    <div className="set-hours">
                      <input type="time" value={shop.openTime} onChange={e => patchShop({ openTime: e.target.value })} />
                      <span>to</span>
                      <input type="time" value={shop.closeTime} onChange={e => patchShop({ closeTime: e.target.value })} />
                    </div>
                  </div>
                </div>
              </section>

              <section className="set-card">
                <h2>Pre-order slots</h2>
                <div className="set-stack">
                  <label>
                    Slot interval
                    <select
                      value={shop.slotInterval}
                      onChange={e => patchShop({ slotInterval: Number(e.target.value) as ShopSettings['slotInterval'] })}
                    >
                      <option value={30}>Every 30 minutes</option>
                      <option value={60}>Every 60 minutes</option>
                      <option value={15}>Every 15 minutes</option>
                    </select>
                  </label>
                  <label>
                    Orders per slot
                    <input
                      type="number"
                      min={1}
                      value={shop.ordersPerSlot}
                      onChange={e => patchShop({ ordersPerSlot: Math.max(1, Number(e.target.value) || 1) })}
                    />
                  </label>
                  <div>
                    <div className="set-label">Time of day</div>
                    <div className="set-hours">
                      <input type="time" value={shop.openTime} onChange={e => patchShop({ openTime: e.target.value })} />
                      <span>to</span>
                      <input type="time" value={shop.closeTime} onChange={e => patchShop({ closeTime: e.target.value })} />
                    </div>
                  </div>
                  <label>
                    Auto-push to kitchen
                    <select
                      value={shop.autoPushMinutes}
                      onChange={e => patchShop({ autoPushMinutes: Number(e.target.value) as ShopSettings['autoPushMinutes'] })}
                    >
                      <option value={15}>15 minutes before slot</option>
                      <option value={10}>10 minutes before slot</option>
                      <option value={20}>20 minutes before slot</option>
                      <option value={0}>Manual only</option>
                    </select>
                  </label>
                </div>
              </section>

              <section className="set-card">
                <h2>Loyalty programme</h2>
                <div className="set-stack">
                  <div className="set-row">
                    <div>
                      <div className="set-name">Loyalty active</div>
                      <div className="set-hint">Email-based, carries across all popups</div>
                    </div>
                    <input
                      className="note-check"
                      type="checkbox"
                      checked={shop.loyaltyActive}
                      aria-label="Loyalty active"
                      onChange={e => patchShop({ loyaltyActive: e.target.checked })}
                    />
                  </div>
                  <label>
                    Stamps to free box
                    <input
                      type="number"
                      min={1}
                      value={shop.stampsToFree}
                      onChange={e => patchShop({ stampsToFree: Math.max(1, Number(e.target.value) || 1) })}
                    />
                  </label>
                  <label>
                    Free box reward
                    <select
                      value={shop.freeBox}
                      onChange={e => patchShop({ freeBox: e.target.value as ShopSettings['freeBox'] })}
                    >
                      <option value="small">Small Box (free)</option>
                      <option value="large">Large Box (free)</option>
                    </select>
                  </label>
                  <div className="set-note">
                    Email notifications like the loyalty nudge are managed in the{' '}
                    <button type="button" onClick={() => setTab('emails')}>
                      Email Notifications tab →
                    </button>
                  </div>
                </div>
              </section>

              <section className="set-card">
                <h2>Admin password</h2>
                <div className="set-stack">
                  <input
                    type="password"
                    placeholder="New password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                  />
                  <input
                    type="password"
                    placeholder="Confirm password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                  />
                  <button type="button" className="set-primary" onClick={() => void updatePassword()}>
                    Update password
                  </button>
                </div>
              </section>

              <button type="button" className="set-end" onClick={endPopupDay}>
                ⚠ End popup day early
              </button>
            </div>
          )}
        </div>
      </main>

      {stockNote && (
        <div
          style={{
            position: 'fixed',
            bottom: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            background: '#1a1a2e',
            color: 'white',
            padding: '10px 18px',
            borderRadius: 20,
            fontFamily: 'Poppins',
            fontSize: 12,
            fontWeight: 700,
            zIndex: 400,
            whiteSpace: 'nowrap',
          }}
        >
          {stockNote}
        </div>
      )}

      {addFlavourOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            zIndex: 500,
            display: 'flex',
            alignItems: 'flex-end',
          }}
          onClick={() => setAddFlavourOpen(false)}
        >
          <div
            style={{ background: 'white', borderRadius: '20px 20px 0 0', padding: '24px 20px', width: '100%', boxSizing: 'border-box' }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
              <div style={{ fontFamily: 'Poppins', fontSize: 16, fontWeight: 700, color: '#1a1a2e' }}>
                {editingFlavour ? 'Edit flavour' : 'Add flavour'}
              </div>
              <button
                onClick={() => setAddFlavourOpen(false)}
                style={{ background: '#f3f0eb', border: 'none', borderRadius: '50%', width: 28, height: 28, fontSize: 14, cursor: 'pointer' }}
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label className="field-label">Name</label>
                <input
                  className="menu-field"
                  placeholder="e.g. Lotus Biscoff Crunch"
                  value={nfName}
                  onChange={e => setNfName(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Emoji (fallback)</label>
                <input className="menu-field" placeholder="🍰" value={nfEmoji} onChange={e => setNfEmoji(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Photo (optional — replaces emoji)</label>
                <label className="menu-photo-pick">
                  <span className="menu-photo-preview">
                    {nfPhoto ? <img src={nfPhoto} alt="" /> : '📷'}
                  </span>
                  <span>{nfPhoto ? 'Photo uploaded' : 'Tap to upload photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={e => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      readPhoto(file, setNfPhoto)
                    }}
                  />
                </label>
              </div>
              <div>
                <label className="field-label">Type</label>
                <div className="menu-type-picks">
                  {(
                    [
                      ['sweet', '🍬 Sweet'],
                      ['savoury', '🧂 Savoury'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={nfType === id ? 'on' : ''}
                      onClick={() => setNfType(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {!editingFlavour && (
                <div>
                  <label className="field-label">Starting stock</label>
                  <input className="menu-field" type="number" placeholder="20" value={nfStock} onChange={e => setNfStock(e.target.value)} />
                </div>
              )}
              <div>
                <label className="field-label">Notes (optional)</label>
                <input
                  className="menu-field"
                  placeholder="e.g. Inject syrup · dust with sugar"
                  value={nfNote}
                  onChange={e => setNfNote(e.target.value)}
                />
              </div>
              <button
                className="btn-blue"
                style={{ width: '100%', padding: 14, borderRadius: 12, marginTop: 4 }}
                disabled={!nfName.trim()}
                onClick={() => {
                  const name = nfName.trim()
                  if (editingFlavour) {
                    const current = flavours.find(item => item.id === editingFlavour)
                    if (current) {
                      onSaveFlavour({
                        ...current,
                        name,
                        emoji: nfEmoji.trim() || current.emoji,
                        note: nfNote.trim(),
                        type: nfType,
                        photo: nfPhoto || current.photo,
                      })
                    }
                    setAddFlavourOpen(false)
                    setStockNote(`${nfEmoji.trim() || '🍡'} ${name} — updated ✓`)
                    return
                  }
                  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `custom-${Date.now()}`
                  const next: Flavour = {
                    id,
                    name,
                    emoji: nfEmoji.trim() || '🍩',
                    note: nfNote.trim(),
                    hex: nfType === 'sweet' ? '#D4697A' : '#C4882D',
                    type: nfType,
                    active: true,
                    photo: nfPhoto || undefined,
                  }
                  onAddFlavour(next, parseInt(nfStock, 10) || 20)
                  setAddFlavourOpen(false)
                  setStockNote(`${next.emoji} ${next.name} — added to menu`)
                }}
              >
                {editingFlavour ? 'Save changes' : 'Add to menu'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
